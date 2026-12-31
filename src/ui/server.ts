import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import getPort from 'get-port';
import { type Context, Hono } from 'hono';
import { csrf } from 'hono/csrf';
import open from 'open';
import { ZodError, z } from 'zod';
import { FramingWindow, suggestFraming } from '../analysis/reframe.js';
import { buildThumbnailArgs } from '../ffmpeg/args/preview.js';
import { probe } from '../ffmpeg/probe.js';
import { runFfmpeg } from '../ffmpeg/run.js';
import { ProductionRequest } from '../production/schema.js';
import { runProduction } from '../production/service.js';
import { appendOp, readSession, SessionCorruptError, snapshotsDir } from '../session/store.js';
import type { SessionEntry } from '../session/types.js';
import { buildFrameAtPlan, CompileError, checkExportable } from '../timeline/compile.js';
import { findClip } from '../timeline/composition.js';
import { canRedo, canUndo } from '../timeline/doc-op-log.js';
import {
  applyVerbs,
  CompositionConflictError,
  deleteTimeline,
  listTimelines,
  NoTimelineError,
  readComposition,
  readDocOpLog,
  redoDocOp,
  TimelineIdError,
  undoLastDocOp,
} from '../timeline/document-store.js';
import { planRipple } from '../timeline/group-edit.js';
import {
  exportInterchange,
  InterchangeError,
  InterchangeFormatSchema,
  interchangeExtension,
} from '../timeline/interchange.js';
import { buildMediaMap } from '../timeline/media-registry.js';
import { CompositionOpError } from '../timeline/ops.js';
import { previewCanvas } from '../timeline/preview-proxy.js';
import { ReframeError } from '../timeline/reframe.js';
import { exportTimelines, renderCover, renderTimeline, runPlan } from '../timeline/run-plan.js';
import { MAIN_TIMELINE, type MediaId, TimelineIdSchema } from '../timeline/schema.js';
import { CandidateOptionsSchema, discoverClipCandidates } from '../timeline/short-candidates.js';
import { ShortError } from '../timeline/shorts.js';
import { isReviewPlaybackName, reviewPlaybackPath } from '../timeline/shot-review.js';
import { SilenceAnalysisError } from '../timeline/silence.js';
import { socialPreflight } from '../timeline/social-check.js';
import {
  SOCIAL_CATALOG,
  SocialProfileSchema,
  SubtitleModeSchema,
} from '../timeline/social-profiles.js';
import { exportSrt } from '../timeline/subtitle-export.js';
import {
  repeatedTranscriptPhrases,
  TranscriptError,
  transcribeClip,
  transcriptSuggestion,
} from '../timeline/transcript.js';
import { CompositionVerbSchema } from '../timeline/verbs.js';
import { ingest } from '../tools/ingest.js';
import { preview } from '../tools/preview.js';
import { snapshot } from '../tools/snapshot.js';
import { undo } from '../tools/undo.js';
import { TranscriptionUnavailableError, WhisperLanguageSchema } from '../transcribe/whisper.js';
import {
  ensureWorkspace,
  getWorkspace,
  newOutputPath,
  resolveInWorkspace,
  WorkspaceBoundaryError,
} from '../workspace.js';
import {
  clipConfinedMedia,
  confinedMediaMap,
  confinedMediaRefs,
  makeVerbContext,
} from './timeline-tools.js';

/** Errors about the clip or its setup, not the server: silence removal or
 *  transcription can't work on this clip, whisper.cpp isn't set up, a reframe
 *  asks for a size or position that can't be, or a short can't be made. */
function isClipConditionError(err: unknown): boolean {
  return (
    err instanceof ReframeError ||
    err instanceof ShortError ||
    err instanceof SilenceAnalysisError ||
    err instanceof TranscriptError ||
    err instanceof TranscriptionUnavailableError
  );
}

import { isRegisteredTool, TOOL_REGISTRY } from './tool-registry.js';

/** The timeline a `/api/timeline*` request names with `?timeline=` (default
 *  `main`); the middleware has already refused a malformed id. */
function timelineOf(c: Context): string {
  return c.req.query('timeline') ?? MAIN_TIMELINE;
}

/** A timeline that doesn't exist, or a malformed id: `onError` answers 404 or 400. */
function isTimelineError(err: unknown): boolean {
  return err instanceof NoTimelineError || err instanceof TimelineIdError;
}

const HERE = dirname(fileURLToPath(import.meta.url));
// `HERE` resolves to different paths depending on whether we're running
// the bundled `dist/cli.js` (everything is flattened so `HERE === dist/`)
// or the un-bundled `src/ui/server.ts` via tsx (HERE === src/ui/). The
// static UI is built by Vite into `dist/web/` in both cases.
const STATIC_DIR_CANDIDATES = [
  resolve(HERE, 'web'), // bundled cli.js — dist/web/ is alongside cli.js
  resolve(HERE, '../../dist/web'), // tsx src/ui/server.ts — two levels up
];

function findStaticDir(): string | null {
  for (const candidate of STATIC_DIR_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost']);

/** Any port is fine: the Vite dev proxy forwards the browser's own Host
 *  (`localhost:5173`). Only the name matters for DNS rebinding. */
function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  try {
    return LOOPBACK_HOSTNAMES.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/**
 * Parse a single-range `Range: bytes=a-b` header. Returns null for no (or a
 * multi-range) header and for an empty file, which are answered with the whole
 * file, and 'invalid' for a range outside the file.
 */
export function parseRange(
  header: string | undefined,
  size: number,
): [number, number] | null | 'invalid' {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/i);
  // An empty file has no bytes to range over; it is sent whole (and empty).
  if (!m || size === 0) return null;
  const [, a = '', b = ''] = m;
  if (a === '' && b === '') return 'invalid';
  let start: number;
  let end: number;
  if (a === '') {
    start = Math.max(0, size - Number(b));
    end = size - 1;
  } else {
    start = Number(a);
    end = b === '' ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (start >= size || start > end) return 'invalid';
  return [start, end];
}

export interface UiServerOptions {
  /** Preferred port. Auto-picks a free port if this one is taken. */
  port?: number;
  /** If true, open the system browser after the server starts. */
  openBrowser?: boolean;
}

export interface UiServer {
  url: string;
  port: number;
  /** Stop the server (releases the port). */
  stop: () => Promise<void>;
}

/**
 * Resolve an op entry by id for the per-op routes, folding a corrupt session log
 * into a typed result instead of letting `readSession` throw a raw 500.
 */
async function resolveOpEntry(
  opId: string,
): Promise<
  | { kind: 'ok'; entry: SessionEntry }
  | { kind: 'corrupt'; error: SessionCorruptError }
  | { kind: 'notfound' }
> {
  try {
    const session = await readSession();
    const entry = session.entries.find((e) => e.id === opId);
    return entry ? { kind: 'ok', entry } : { kind: 'notfound' };
  } catch (err) {
    if (err instanceof SessionCorruptError) return { kind: 'corrupt', error: err };
    throw err;
  }
}

export function buildUiApp() {
  const app = new Hono();

  // ─── API ────────────────────────────────────────────────────────────

  // Keep web pages the user visits from driving the API. A DNS-rebinding page
  // is same-origin to the browser, so only the Host name gives it away;
  // `csrf()` rejects cross-site writes that skip the CORS preflight
  // (text/plain, form, or no Content-Type), which the JSON-parsing handlers
  // would otherwise accept.
  app.use('/api/*', async (c, next) => {
    if (!isLoopbackHost(c.req.header('host'))) {
      return c.json({ error: 'Forbidden: clip ui only answers to 127.0.0.1 or localhost.' }, 403);
    }
    await next();
  });
  app.use('/api/*', csrf());

  app.onError((err, c) => {
    if (err instanceof NoTimelineError) return c.json({ error: err.message }, 404);
    if (err instanceof TimelineIdError) return c.json({ error: err.message }, 400);
    // Otherwise answer as Hono does by default.
    if ('getResponse' in err && typeof err.getResponse === 'function') {
      const res = (err.getResponse as () => Response)();
      return c.newResponse(res.body, res);
    }
    console.error(err);
    return c.text('Internal Server Error', 500);
  });

  app.get('/api/workspace', async (c) => {
    const path = resolve(getWorkspace());
    return c.json({ path, imports: resolve(path, 'imports') });
  });

  app.get('/api/session', async (c) => {
    try {
      const session = await readSession();
      return c.json(session);
    } catch (err) {
      // A corrupt session.json now surfaces (instead of silently resetting).
      // Translate it into an actionable 409 so the pane shows the path + how to
      // recover rather than a raw 500.
      if (err instanceof SessionCorruptError) {
        return c.json({ error: err.message, path: err.path, corrupt: true }, 409);
      }
      throw err;
    }
  });

  /**
   * List the tools the UI can dispatch via POST. Lets the frontend build
   * a picker without hardcoding the registry on its side.
   */
  app.get('/api/tools', (c) => {
    return c.json({ tools: Object.keys(TOOL_REGISTRY).sort() });
  });

  /**
   * Run a tool. Body is JSON matching the tool's Zod input schema.
   * Validates → calls → appends to session log → returns the result.
   * Zod errors become 400s with structured details; everything else 500.
   */
  app.post('/api/tools/:name', async (c) => {
    const name = c.req.param('name');
    if (!isRegisteredTool(name)) {
      return c.json({ error: `Unknown tool: ${name}` }, 404);
    }
    const entry = TOOL_REGISTRY[name];
    if (!entry) return c.json({ error: `Unknown tool: ${name}` }, 404);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Body must be JSON' }, 400);
    }

    try {
      const validated = entry.schema.parse(body);
      const result = await entry.fn(validated);
      await appendOp({
        tool: name,
        args: body as Record<string, unknown>,
        result: result as Record<string, unknown>,
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof ZodError) {
        return c.json({ error: 'Validation failed', issues: err.issues }, 400);
      }
      if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  // ─── Timeline document (op-aware, undoable) ───────────────────────

  // Every /api/timeline route works on the timeline `?timeline=` names: `main`
  // when it names none, or a short.
  app.use('/api/timeline/*', async (c, next) => {
    const id = c.req.query('timeline') ?? MAIN_TIMELINE;
    if (!TimelineIdSchema.safeParse(id).success) {
      return c.json({ error: `Invalid timeline id "${id}".` }, 400);
    }
    await next();
  });

  /** GET /api/timeline — the timeline's composition document. */
  app.get('/api/timeline', async (c) => {
    return c.json({ document: await readComposition(timelineOf(c)) });
  });

  app.get('/api/timeline/ripple-preview', async (c) => {
    const doc = await readComposition(timelineOf(c));
    try {
      return c.json(planRipple(doc, c.req.query('clipId') ?? '').preview);
    } catch (error) {
      if (error instanceof CompositionOpError) return c.json({ error: error.message }, 422);
      throw error;
    }
  });

  /**
   * POST /api/timeline/verbs — apply editing verbs to the document as ONE
   * undoable change (the same op-aware path the agent and CLI use). Body:
   * `{ verbs: CompositionVerb[] }`.
   */
  app.post('/api/timeline/verbs', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Body must be JSON' }, 400);
    }
    try {
      const verbs = z
        .array(CompositionVerbSchema)
        .min(1)
        .parse((body as { verbs?: unknown }).verbs);
      const expectedRevision = z
        .number()
        .int()
        .nonnegative()
        .optional()
        .parse((body as { expectedRevision?: unknown }).expectedRevision);
      const { doc, ops, warnings } = await applyVerbs(
        verbs,
        makeVerbContext(),
        timelineOf(c),
        expectedRevision,
      );
      return c.json({ applied: ops.length, document: doc, warnings });
    } catch (err) {
      if (isTimelineError(err)) throw err;
      if (err instanceof ZodError) {
        return c.json({ error: 'Validation failed', issues: err.issues }, 400);
      }
      // A lost write race is retriable (409); a stale/bad clip reference, or a clip
      // silence removal or transcription can't work on, is a client condition
      // (422) — neither is a server fault.
      if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
      if (err instanceof CompositionConflictError) return c.json({ error: err.message }, 409);
      if (err instanceof CompositionOpError) return c.json({ error: err.message }, 422);
      if (isClipConditionError(err)) return c.json({ error: (err as Error).message }, 422);
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  /**
   * GET /api/timeline/transcript/:clipId — the clip's words on the timeline and
   * any repeated takes, transcribing its source with the local whisper.cpp on
   * first use (optional; 422 with the setup steps when it isn't set up).
   */
  app.get('/api/timeline/transcript/:clipId', async (c) => {
    const options = CandidateOptionsSchema.safeParse({
      query: c.req.query('query'),
      ranking: c.req.query('ranking'),
      goal: c.req.query('goal'),
      minSec: c.req.query('minSec') === undefined ? undefined : Number(c.req.query('minSec')),
      maxSec: c.req.query('maxSec') === undefined ? undefined : Number(c.req.query('maxSec')),
      limit: c.req.query('limit') === undefined ? undefined : Number(c.req.query('limit')),
      scenes: c.req.query('scenes') === 'true',
    });
    const language = WhisperLanguageSchema.optional().safeParse(c.req.query('language'));
    if (!options.success || !language.success)
      return c.json({ error: 'Invalid candidate search settings.' }, 400);
    try {
      const comp = await readComposition(timelineOf(c));
      const clipId = c.req.param('clipId');
      const media = await clipConfinedMedia(comp, clipId);
      const transcript = await transcribeClip(comp, clipId, media, { language: language.data });
      return c.json({
        ...transcript,
        reviewWarnings: repeatedTranscriptPhrases(transcript.words),
        revision: comp.rev,
        ...(await discoverClipCandidates(comp, media, transcript, options.data)),
      });
    } catch (err) {
      if (isTimelineError(err)) throw err;
      if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
      if (isClipConditionError(err)) return c.json({ error: (err as Error).message }, 422);
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  app.get('/api/social-profiles', (c) => c.json(SOCIAL_CATALOG));
  app.get('/api/review-playback/:file', async (c) => {
    const file = c.req.param('file');
    if (!isReviewPlaybackName(file)) return c.notFound();
    let path: string;
    try {
      path = reviewPlaybackPath(file);
    } catch {
      return c.notFound();
    }
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile()) return c.notFound();
    const isHead = c.req.method === 'HEAD';
    const range = isHead ? null : parseRange(c.req.header('range'), info.size);
    if (range === 'invalid') return c.body(null, 416, { 'Content-Range': `bytes */${info.size}` });
    const [start, end] = range ?? [0, info.size - 1];
    const headers: Record<string, string> = {
      'Content-Type': 'video/mp4',
      'Content-Length': String(end - start + 1),
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'bytes',
    };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
    if (isHead) return c.body(null, 200, headers);
    const body = Readable.toWeb(
      createReadStream(path, { ...(range ? { start, end } : {}), signal: c.req.raw.signal }),
    ) as ReadableStream;
    return c.body(body, range ? 206 : 200, headers);
  });
  app.post('/api/production', async (c) => {
    const request = ProductionRequest.safeParse(await c.req.json().catch(() => null));
    if (!request.success)
      return c.json(
        { error: request.error.issues[0]?.message ?? 'Invalid production request.' },
        400,
      );
    try {
      return c.json(
        await runProduction(request.data, { allowMediaContext: true, interactive: true }),
      );
    } catch (error) {
      return c.json(
        { error: error instanceof Error ? error.message : String(error) },
        error instanceof WorkspaceBoundaryError ? 403 : 422,
      );
    }
  });
  app.get('/api/timeline/social-check', async (c) => {
    const profile = SocialProfileSchema.safeParse(c.req.query('profile'));
    if (!profile.success) return c.json({ error: 'Choose an organic delivery profile.' }, 400);
    const comp = await readComposition(timelineOf(c));
    const media = await confinedMediaMap(comp);
    const rates = comp.tracks.flatMap((track) =>
      track.clips.flatMap((clip) =>
        clip.kind === 'media' ? media.get(clip.mediaId)?.fps || [] : [],
      ),
    );
    return c.json({ revision: comp.rev, ...socialPreflight(comp, profile.data, rates) });
  });
  app.post('/api/timeline/speech-review', async (c) => {
    const input = z
      .object({
        clipId: z.string(),
        startSec: z.number().nonnegative(),
        endSec: z.number().positive(),
        expectedRevision: z.number().int().nonnegative(),
        language: WhisperLanguageSchema.optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      return c.json({ error: 'Select a bounded speech window and revision.' }, 400);
    const { clipId, startSec, endSec, expectedRevision, language } = input.data;
    const comp = await readComposition(timelineOf(c));
    if (comp.rev !== expectedRevision)
      return c.json({ error: 'The draft changed. Select the cue again.' }, 409);
    try {
      return c.json(
        await transcriptSuggestion(
          comp,
          await clipConfinedMedia(comp, clipId),
          clipId,
          startSec,
          endSec,
          language,
        ),
      );
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  });

  app.get('/api/timeline/audition/:clipId', async (c) => {
    const comp = await readComposition(timelineOf(c));
    const id = c.req.param('clipId');
    const clip = findClip(comp, id)?.clip;
    const from = Number(c.req.query('from'));
    const to = Number(c.req.query('to'));
    if (Number(c.req.query('rev')) !== comp.rev)
      return c.json({ error: 'The source timeline changed. Reload the candidate list.' }, 409);
    if (
      clip?.kind !== 'media' ||
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      to <= from ||
      to - from > 180 ||
      from < clip.startSec - 0.001 ||
      to > clip.startSec + clip.sourceOutSec - clip.sourceInSec + 0.001
    ) {
      return c.json({ error: 'Choose a bounded range within the source clip.' }, 400);
    }
    const media = (await clipConfinedMedia(comp, id)).get(clip.mediaId);
    if (!media || media.hasVideo === false)
      return c.json({ error: 'This clip has no video.' }, 422);
    const context = c.req.query('exact') === '1' ? 0 : 2;
    const start = Math.max(clip.sourceInSec, clip.sourceInSec + from - clip.startSec - context);
    const end = Math.min(clip.sourceOutSec, clip.sourceInSec + to - clip.startSec + context);
    const target = newOutputPath('audition', 'mp4');
    try {
      await runFfmpeg([
        '-n',
        '-ss',
        String(start),
        '-i',
        media.path,
        '-t',
        String(end - start),
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        'scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=24',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-b:v',
        '460k',
        '-maxrate',
        '620k',
        '-bufsize',
        '1240k',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '64k',
        '-movflags',
        '+faststart',
        target,
      ]);
      return c.body(await readFile(target), 200, {
        'Content-Type': 'video/mp4',
        'Cache-Control': 'no-store',
      });
    } finally {
      await unlink(target).catch(() => undefined);
    }
  });

  app.post('/api/timeline/framing-suggestion', async (c) => {
    const parsed = z.object(FramingWindow).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Select a valid clip time range.' }, 400);
    const comp = await readComposition(timelineOf(c));
    try {
      return c.json(
        await suggestFraming(comp, await clipConfinedMedia(comp, parsed.data.clipId), parsed.data),
      );
    } catch (error) {
      if (error instanceof WorkspaceBoundaryError) return c.json({ error: error.message }, 403);
      throw error;
    }
  });

  /**
   * GET /api/timeline/exportable — dry-run the export compiler (pure, no FFmpeg)
   * to report whether the document can render and, if not, the blocking reasons.
   * The viewer surfaces this so a not-yet-renderable doc reads as such, not broken.
   */
  app.get('/api/timeline/exportable', async (c) => {
    const comp = await readComposition(timelineOf(c));
    const media = await buildMediaMap();
    return c.json(checkExportable(comp, media, getWorkspace()));
  });

  /**
   * GET /api/timeline/frame?at=<sec> — the composited frame at <sec>, rendered
   * through the REAL export compiler (buildFrameAtPlan) so the preview can't
   * diverge from the export. Returns image/jpeg; 422 with the reason when the doc
   * can't render a frame there (gap, past the end, an unsupported clip).
   */
  app.get('/api/timeline/frame', async (c) => {
    const atSec = Number(c.req.query('at') ?? '0');
    if (Number.isNaN(atSec)) return c.json({ error: 'at must be a number' }, 400);
    const output = newOutputPath('timeline-frame', 'jpg');
    // Per-request tag so this preview's intermediate segments can't collide with
    // a concurrent export's — both run unsynchronized `ffmpeg -y` in the workspace.
    const tag = `frame-${randomBytes(4).toString('hex')}`;
    try {
      const comp = await readComposition(timelineOf(c));
      const media = await confinedMediaMap(comp);
      const { doc, scale } = previewCanvas(comp, c.req.query('proxy') === '1');
      const plan = buildFrameAtPlan(
        doc,
        { media, dir: getWorkspace(), output, tag, previewScale: scale },
        atSec,
      );
      const result = await runPlan(plan);
      const jpeg = await readFile(result.output);
      await unlink(result.output).catch(() => {}); // transient preview frame
      return c.body(jpeg, 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
    } catch (err) {
      await unlink(output).catch(() => {});
      if (isTimelineError(err)) throw err;
      if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
      if (err instanceof CompileError) return c.json({ error: err.message }, 422);
      // Not a document problem — a transient render failure (e.g. an FFmpeg
      // hiccup). Surface it as retryable instead of leaking a raw 500.
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 503);
    }
  });

  /**
   * GET /api/media/thumb?mediaId=&t=&h= — a single small still from a SOURCE media
   * file (not the composited timeline), for the timeline filmstrip. Each thumb is
   * keyed by (mediaId, t, h) and cached under the workspace, so the row of frames a
   * clip shows is generated once and then served from disk. Cheap: one fast
   * input-seek frame extract per cache miss.
   */
  app.get('/api/media/thumb', async (c) => {
    const mediaId = c.req.query('mediaId') ?? '';
    const t = Number(c.req.query('t') ?? '0');
    const h = Math.min(Math.max(Math.round(Number(c.req.query('h') ?? '48')), 16), 240);
    if (!mediaId || Number.isNaN(t) || t < 0)
      return c.json({ error: 'mediaId and t≥0 required' }, 400);

    const thumbsDir = resolve(getWorkspace(), '.thumbs');
    const safeKey = `${mediaId}-${t.toFixed(2)}-${h}`.replace(/[^\w.-]/g, '_');
    const out = resolve(thumbsDir, `${safeKey}.jpg`);

    const serve = async () =>
      c.body(await readFile(out), 200, {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });

    // Cache hit — the file's existence means this mediaId was already validated.
    if (existsSync(out)) return serve();

    const info = (await buildMediaMap()).get(mediaId as MediaId);
    if (!info) return c.json({ error: `Unknown media: ${mediaId}` }, 404);
    try {
      await mkdir(thumbsDir, { recursive: true });
      // Generate to a unique temp path then atomically rename, so concurrent
      // requests for the same thumb never serve a half-written file.
      const tmp = resolve(thumbsDir, `${safeKey}.${randomBytes(4).toString('hex')}.tmp.jpg`);
      await runFfmpeg(buildThumbnailArgs({ input: info.path, output: tmp, atSec: t, height: h }));
      await rename(tmp, out);
      return serve();
    } catch (err) {
      // A non-thumbnailable source (e.g. audio-only) or a transient FFmpeg failure
      // — the clip just falls back to its gradient block. Clean error, not a 500.
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 422);
    }
  });

  /**
   * POST /api/timeline/export — compile the whole document to a rendered file and
   * log it to the session so it appears in Outputs and is playable. Returns the
   * op id + output path. With `{ format: 'fcpxml' | 'xmeml' }` it writes an editor
   * project instead (optionally to `output`, confined to the workspace) and
   * returns its files and notes; a project isn't playable, so it isn't logged.
   */
  app.post('/api/timeline/export', async (c) => {
    const parsed = z
      .object({
        format: z.union([z.enum(['mp4', 'srt', 'cover']), InterchangeFormatSchema]).default('mp4'),
        output: z.string().min(1).optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
        profile: SocialProfileSchema.optional(),
        subtitles: SubtitleModeSchema.optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', issues: parsed.error.issues }, 400);
    }
    const { format, output, expectedRevision, profile, subtitles } = parsed.data;
    const timeline = timelineOf(c);
    const comp = await readComposition(timeline);
    if (expectedRevision !== undefined && expectedRevision !== comp.rev)
      return c.json(
        { error: 'The draft changed. Review the updated timeline before export.' },
        409,
      );
    if (format === 'srt' || format === 'cover') {
      try {
        const target = output
          ? resolveInWorkspace(output)
          : newOutputPath(format, format === 'cover' ? 'jpg' : 'srt');
        const result =
          format === 'srt'
            ? await exportSrt(comp, target)
            : await renderCover(comp, await confinedMediaMap(comp), target);
        return c.json({ ...result, format, files: [target] });
      } catch (error) {
        return c.json(
          { error: error instanceof Error ? error.message : String(error) },
          error instanceof WorkspaceBoundaryError ? 403 : 422,
        );
      }
    }
    if (format !== 'mp4') {
      try {
        const target = output
          ? resolveInWorkspace(output)
          : newOutputPath('timeline-export', interchangeExtension(format));
        const result = await exportInterchange(comp, await confinedMediaRefs(comp), {
          format,
          output: target,
          confine: resolveInWorkspace,
        });
        return c.json({
          format,
          output: target,
          files: result.files.map((f) => f.path),
          durationSec: result.durationSec,
          notes: result.notes,
        });
      } catch (err) {
        if (isTimelineError(err)) throw err;
        if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
        if (err instanceof InterchangeError) return c.json({ error: err.message }, 422);
        const message = err instanceof Error ? err.message : String(err);
        return c.json({ error: message }, 500);
      }
    }
    try {
      const media = await confinedMediaMap(comp);
      const target = output ? resolveInWorkspace(output) : newOutputPath('timeline-export', 'mp4');
      const result = await renderTimeline(comp, media, target, timeline, {
        profile,
        subtitles,
        confine: true,
      });
      const loudness = result.loudness ? { loudness: result.loudness } : {};
      const entry = await appendOp({
        tool: 'timeline_export',
        args: { timeline, rev: comp.rev },
        result: { path: result.output, durationSec: result.durationSec, ...loudness },
      });
      return c.json({
        id: entry.id,
        output: result.output,
        durationSec: result.durationSec,
        revision: result.revision,
        manifest: result.manifest,
        ...(result.srt ? { srt: result.srt } : {}),
        ...(result.social
          ? { social: result.social, cover: result.cover, coverSec: result.coverSec }
          : {}),
        ...loudness,
      });
    } catch (err) {
      if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
      if (err instanceof CompileError) return c.json({ error: err.message }, 422);
      // A render failure (not a bad document) — clean retryable error, not a raw 500.
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 503);
    }
  });

  /** POST /api/timeline/undo — undo the most recent document edit (op-log). */
  app.post('/api/timeline/undo', async (c) => {
    const { undone, label } = await undoLastDocOp(timelineOf(c));
    return c.json({ undone, label: label ?? null });
  });

  /** POST /api/timeline/redo — redo the most recently undone document edit. */
  app.post('/api/timeline/redo', async (c) => {
    const { redone, label } = await redoDocOp(timelineOf(c));
    return c.json({ redone, label: label ?? null });
  });

  /** GET /api/timeline/history — undo/redo availability for the doc op-log. */
  app.get('/api/timeline/history', async (c) => {
    const log = await readDocOpLog(timelineOf(c));
    return c.json({
      canUndo: canUndo(log),
      canRedo: canRedo(log),
    });
  });

  // ─── The workspace's timelines: main and every short ──────────────

  /** GET /api/timelines — main first, then every short, with its shape. */
  app.get('/api/timelines', async (c) => {
    try {
      return c.json({ timelines: await listTimelines() });
    } catch (err) {
      if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
      throw err;
    }
  });

  /** DELETE /api/timelines/:id — remove a short and its undo history. Main can't go. */
  app.delete('/api/timelines/:id', async (c) => {
    const id = c.req.param('id');
    try {
      await deleteTimeline(id);
      return c.json({ deleted: id });
    } catch (err) {
      if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
      throw err;
    }
  });

  /**
   * POST /api/timelines/export — render every short, one at a time, to
   * `shorts-<hex>/<id>.mp4` in the workspace, and log each to the session so it
   * shows in Outputs. A short that can't render is reported with its error.
   */
  app.post('/api/timelines/export', async (c) => {
    try {
      const shorts = (await listTimelines()).map((t) => t.id).filter((id) => id !== MAIN_TIMELINE);
      if (shorts.length === 0) {
        return c.json({ error: 'No shorts to export yet. Make one from the transcript.' }, 422);
      }
      const dir = resolve(getWorkspace(), `shorts-${randomBytes(4).toString('hex')}`);
      const exported = [];
      for (const result of await exportTimelines(shorts, dir, confinedMediaMap)) {
        if ('error' in result) {
          exported.push(result);
          continue;
        }
        const { timeline, rev, output, durationSec, loudness } = result;
        const entry = await appendOp({
          tool: 'timeline_export',
          args: { timeline, rev },
          result: { path: output, durationSec, ...(loudness ? { loudness } : {}) },
        });
        exported.push({ ...result, id: entry.id });
      }
      return c.json({ dir, exported });
    } catch (err) {
      if (err instanceof WorkspaceBoundaryError) return c.json({ error: err.message }, 403);
      throw err;
    }
  });

  /**
   * Session safety endpoints. These intentionally live outside the
   * /api/tools/:name registry because snapshot/undo are meta-operations on
   * the session log itself — they shouldn't appear as ops *in* the log.
   */

  /** POST /api/session/snapshot — body: { label?: string }. */
  app.post('/api/session/snapshot', async (c) => {
    let body: { label?: unknown };
    try {
      body = (await c.req.json()) as { label?: unknown };
    } catch {
      body = {};
    }
    const label = typeof body.label === 'string' && body.label.length > 0 ? body.label : undefined;
    try {
      const result = await snapshot({ label });
      return c.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 400);
    }
  });

  /**
   * POST /api/session/undo — body: { snapshotLabel?: string }. Pops the
   * last op when label is absent, or restores the named snapshot otherwise.
   */
  app.post('/api/session/undo', async (c) => {
    let body: { snapshotLabel?: unknown };
    try {
      body = (await c.req.json()) as { snapshotLabel?: unknown };
    } catch {
      body = {};
    }
    const snapshotLabel =
      typeof body.snapshotLabel === 'string' && body.snapshotLabel.length > 0
        ? body.snapshotLabel
        : undefined;
    try {
      const result = await undo({ snapshotLabel });
      return c.json(result);
    } catch (err) {
      // A corrupt snapshot is a recoverable bad-input condition, not a server
      // fault — surface it as a 409 with the path, like the other read paths.
      if (err instanceof SessionCorruptError) {
        return c.json({ error: err.message, path: err.path, corrupt: true }, 409);
      }
      const message = err instanceof Error ? err.message : String(err);
      // "nothing to undo" / "snapshot not found" → 400, server faults → 500.
      const status = /empty|nothing|not found/i.test(message) ? 400 : 500;
      return c.json({ error: message }, status);
    }
  });

  /**
   * GET /api/session/snapshots — list of available labels. We just read the
   * filenames; reading each file to count entries would be wasted I/O for
   * the header dropdown's purposes.
   */
  app.get('/api/session/snapshots', async (c) => {
    const dir = snapshotsDir();
    if (!existsSync(dir)) return c.json({ snapshots: [] });
    const files = await readdir(dir);
    const labels = files
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
    return c.json({ snapshots: labels });
  });

  // ─── Duration probe (Timeline scrub slider) ───────────────────────

  // In-memory cache: session entries are append-only and clip files don't
  // change, so a duration we measured once stays valid for the lifetime
  // of the server.
  const durationCache = new Map<string, number>();

  /**
   * GET /api/duration/:opId — { durationSec } for the op's playable file.
   * Used by the Timeline scrub slider so each card knows its range.
   */
  app.get('/api/duration/:opId', async (c) => {
    const opId = c.req.param('opId');
    const cached = durationCache.get(opId);
    if (cached !== undefined) return c.json({ durationSec: cached });

    const resolved = await resolveOpEntry(opId);
    if (resolved.kind === 'corrupt') {
      return c.json(
        { error: resolved.error.message, path: resolved.error.path, corrupt: true },
        409,
      );
    }
    if (resolved.kind === 'notfound') return c.json({ error: `No op ${opId}` }, 404);
    const entry = resolved.entry;

    const path = playablePathOf(entry);
    if (!path || !existsSync(path)) {
      return c.json({ error: `No playable path for op ${opId}` }, 404);
    }
    try {
      const probed = await probe(path);
      durationCache.set(opId, probed.durationSec);
      return c.json({ durationSec: probed.durationSec });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message }, 500);
    }
  });

  /**
   * Drag-drop / Browse upload. Streams each file into `<workspace>/imports/`
   * under a uniquified name, runs `ingest` to probe + register it, and
   * appends one session entry per file — mirroring exactly what
   * `clip ingest <path>` does. Returns the new entries so the UI can refresh
   * without waiting for the next poll.
   *
   * Filename safety: we take only `basename(file.name)` (no traversal),
   * replace any remaining separators with underscores, and prefix with 4
   * random hex bytes so concurrent uploads of the same name don't collide.
   */
  app.post('/api/import', async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.parseBody({ all: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: `Could not parse upload: ${message}` }, 400);
    }

    // Accept either repeated `files` (preferred) or a single `file` key.
    const raw = body.files ?? body.file;
    const files: File[] = (Array.isArray(raw) ? raw : [raw]).filter(
      (f): f is File => f instanceof File,
    );
    if (files.length === 0) {
      return c.json(
        { error: 'No files in upload — expected multipart field "files" or "file".' },
        400,
      );
    }

    const workspace = await ensureWorkspace();
    const importsDir = resolve(workspace, 'imports');
    await mkdir(importsDir, { recursive: true });

    const imported: Array<{ entry: unknown; originalName: string; path: string }> = [];
    try {
      for (const file of files) {
        const safeBase = basename(file.name).replace(/[/\\]/g, '_') || 'upload';
        const id = randomBytes(4).toString('hex');
        const destPath = resolve(importsDir, `${id}-${safeBase}`);

        // Stream the upload to disk so multi-GB screen recordings don't sit
        // in memory. `Readable.fromWeb` adapts the web ReadableStream that
        // File.stream() returns into a Node stream `pipeline` can drive.
        const nodeStream = Readable.fromWeb(
          file.stream() as Parameters<typeof Readable.fromWeb>[0],
        );
        await pipeline(nodeStream, createWriteStream(destPath));

        const result = await ingest({ path: destPath });
        const entry = await appendOp({
          tool: 'ingest',
          args: { path: destPath },
          result: result as unknown as Record<string, unknown>,
        });
        imported.push({ entry, originalName: file.name, path: destPath });
      }
      return c.json({ imported });
    } catch (err) {
      // Partial-success is possible — earlier files are already on disk and
      // logged. Surface the failing filename so the user knows where it broke.
      const message = err instanceof Error ? err.message : String(err);
      return c.json({ error: message, imported }, 500);
    }
  });

  /**
   * Pull the on-disk path out of an op result, accounting for the different
   * shapes each tool produces. Ingest hides its file under `result.ref.path`;
   * split has two halves (we play the first); most others use `result.path`.
   */
  function playablePathOf(entry: { tool: string; result: Record<string, unknown> }): string | null {
    if (entry.tool === 'ingest') {
      const ref = entry.result.ref as { path?: unknown } | undefined;
      return typeof ref?.path === 'string' ? ref.path : null;
    }
    if (typeof entry.result.path === 'string') return entry.result.path;
    if (typeof entry.result.before === 'string') return entry.result.before;
    return null;
  }

  /**
   * Stream the output file recorded under an op. We resolve the path from
   * `session.json` rather than accepting it from the client so the server
   * never serves files outside the workspace, even though it's localhost-only.
   */
  app.get('/api/output/:opId', async (c) => {
    const opId = c.req.param('opId');
    const resolved = await resolveOpEntry(opId);
    if (resolved.kind === 'corrupt') return c.text(resolved.error.message, 409);
    if (resolved.kind === 'notfound') return c.text(`No op ${opId}`, 404);
    const entry = resolved.entry;

    const path = playablePathOf(entry);
    if (!path) return c.text(`Op ${opId} has no playable output`, 404);
    if (!existsSync(path)) return c.text(`Output file missing: ${path}`, 410);

    const { size } = await stat(path);
    const ext = path.split('.').pop()?.toLowerCase() ?? 'bin';
    const mime =
      ext === 'mp4' || ext === 'mov'
        ? 'video/mp4'
        : ext === 'webm'
          ? 'video/webm'
          : ext === 'jpg' || ext === 'jpeg'
            ? 'image/jpeg'
            : ext === 'png'
              ? 'image/png'
              : 'application/octet-stream';

    // Our exports keep the mp4 index at the end, so a player without ranges
    // downloads the whole file before the first frame. Ranges apply to GET
    // only. `If-Range` asks for the range only if the file is unchanged, which
    // this route can't check, so such a request gets the whole file.
    const isHead = c.req.method === 'HEAD';
    const range =
      isHead || c.req.header('if-range') ? null : parseRange(c.req.header('range'), size);
    if (range === 'invalid') {
      return c.body(null, 416, { 'Content-Range': `bytes */${size}` });
    }
    const [start, end] = range ?? [0, size - 1];
    const headers: Record<string, string> = {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
    };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    const status = range ? 206 : 200;
    // A HEAD reply has no body; opening the file for it would leave it open.
    if (isHead) return c.body(null, status, headers);
    // No range means the whole file, which also covers an empty one (end -1).
    // The signal closes the file when the player drops the request.
    const body = Readable.toWeb(
      createReadStream(path, {
        ...(range ? { start, end } : {}),
        signal: c.req.raw.signal,
      }),
    ) as ReadableStream;
    return c.body(body, status, headers);
  });

  /**
   * Generate a preview thumbnail for an op's output and return the JPEG.
   * We re-call our `preview` tool — it's already idempotent for the same
   * input + timecode, and the JPEG lives in the workspace afterward.
   */
  app.get('/api/preview/:opId', async (c) => {
    const opId = c.req.param('opId');
    const atSec = Number(c.req.query('atSec') ?? '0');

    const resolved = await resolveOpEntry(opId);
    if (resolved.kind === 'corrupt') return c.text(resolved.error.message, 409);
    if (resolved.kind === 'notfound') return c.text(`No op ${opId}`, 404);
    const entry = resolved.entry;

    const path = playablePathOf(entry);
    if (!path || !existsSync(path)) return c.text(`No preview-able output for op ${opId}`, 404);

    const { path: jpegPath } = await preview({ input: path, atSec });
    const { createReadStream } = await import('node:fs');
    const { size } = await stat(jpegPath);
    const nodeStream = createReadStream(jpegPath);
    const webStream = new ReadableStream({
      start(controller) {
        nodeStream.on('data', (chunk) => controller.enqueue(chunk as Uint8Array));
        nodeStream.on('end', () => controller.close());
        nodeStream.on('error', (err) => controller.error(err));
      },
      cancel() {
        nodeStream.destroy();
      },
    });
    return new Response(webStream, {
      headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(size) },
    });
  });

  // ─── Static (built React app) ──────────────────────────────────────

  const staticDir = findStaticDir();
  if (staticDir) {
    app.use(
      '*',
      serveStatic({
        root: staticDir,
        // Hono's serveStatic expects a relative root; we pass absolute via path resolver.
        rewriteRequestPath: (path) => path,
      }),
    );
    // SPA fallback: any non-asset path should serve index.html so React Router (if added later) works.
    app.get('*', async (c) => {
      const { readFile } = await import('node:fs/promises');
      try {
        const html = await readFile(resolve(staticDir, 'index.html'), 'utf-8');
        return c.html(html);
      } catch {
        return c.text('UI assets not built. Run `pnpm build` first.', 500);
      }
    });
  } else {
    app.get('*', (c) =>
      c.text(
        'UI assets not found. Run `pnpm build` in the editor package (or `pnpm dev:ui` for dev).',
        500,
      ),
    );
  }

  return app;
}

export async function startUiServer(options: UiServerOptions = {}): Promise<UiServer> {
  const preferredPort = options.port ?? 5573;
  const port = await getPort({ port: [preferredPort, preferredPort + 1, preferredPort + 2] });
  const server = serve({ fetch: buildUiApp().fetch, hostname: '127.0.0.1', port });
  const url = `http://127.0.0.1:${port}`;

  if (options.openBrowser !== false) {
    // Don't block server startup on browser-open failures (e.g. headless env).
    open(url).catch(() => undefined);
  }

  return {
    url,
    port,
    stop: () =>
      new Promise<void>((resolveStop) => {
        server.close(() => resolveStop());
      }),
  };
}
