import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { FramingWindow, suggestFraming } from '../analysis/reframe.js';
import { ProductionRequest } from '../production/schema.js';
import { runProduction } from '../production/service.js';
import { buildFrameAtPlan, CompileError, checkExportable } from '../timeline/compile.js';
import type { Composition } from '../timeline/composition.js';
import { historyBlockedMessage } from '../timeline/doc-op-log.js';
import {
  applyVerbs,
  CompositionConflictError,
  listTimelines,
  NoTimelineError,
  readComposition,
  redoDocOp,
  undoLastDocOp,
} from '../timeline/document-store.js';
import {
  exportInterchange,
  InterchangeError,
  InterchangeFormatSchema,
  interchangeExtension,
} from '../timeline/interchange.js';
import { buildMediaMap } from '../timeline/media-registry.js';
import { checkCuts, reviewCuts } from '../timeline/review.js';
import {
  RenderVerificationError,
  renderCover,
  renderTimeline,
  runPlan,
} from '../timeline/run-plan.js';
import { MAIN_TIMELINE, TimelineIdSchema } from '../timeline/schema.js';
import { candidateOptions, discoverClipCandidates } from '../timeline/short-candidates.js';
import { ShortError } from '../timeline/shorts.js';
import { socialPreflight } from '../timeline/social-check.js';
import {
  SOCIAL_CATALOG,
  SocialProfileSchema,
  SubtitleModeSchema,
} from '../timeline/social-profiles.js';
import { exportSrt } from '../timeline/subtitle-export.js';
import {
  repeatedTranscriptPhrases,
  timelineOutline,
  transcribeClip,
  transcriptSuggestion,
} from '../timeline/transcript.js';
import { EditableVerbSchema } from '../timeline/verbs.js';
import { DoctorInput, doctor } from '../tools/doctor.js';
import { WhisperLanguageSchema } from '../transcribe/whisper.js';
import {
  type CompositionSummary,
  confinedMediaMap,
  confinedMediaRefs,
  makeVerbContext,
  summarizeComposition,
} from '../ui/timeline-tools.js';
import {
  ensureWorkspace,
  getWorkspace,
  newOutputPath,
  resolveInWorkspace,
  WorkspaceBoundaryError,
} from '../workspace.js';

const MCP_NAME = 'reel-shark';

function allowsMediaContext(): boolean {
  return process.env.VIDEO_EDITOR_MCP_MEDIA_CONTEXT === '1';
}

/**
 * Read the package's own version, walking up from this module so it resolves both
 * from source (src/mcp/server.ts under vitest) and bundled (dist/cli.js at runtime)
 * — the depth to package.json differs between the two, so a fixed relative path
 * would break one of them.
 */
function resolvePackageVersion(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    const pkgPath = join(dir, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
          name?: string;
          version?: string;
        };
        if (pkg.name === '@luka-duj/reel-shark' && pkg.version) return pkg.version;
      } catch {
        // not our package.json (or unreadable) — keep walking up
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return '0.0.0';
}

const MCP_VERSION = resolvePackageVersion();

/** Wrap any JSON-able value as an MCP text result. */
function jsonResult(value: unknown): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

/** A JPEG on disk as MCP image content, so the client's model can look at it. */
async function jpegContent(
  path: string,
): Promise<{ type: 'image'; data: string; mimeType: 'image/jpeg' }> {
  return { type: 'image', data: (await readFile(path)).toString('base64'), mimeType: 'image/jpeg' };
}

/**
 * The document summary plus whether it can render — the SAME renderability signal
 * the CLI `timeline show` and the `clip ui` give, so the MCP agent isn't blind to
 * a gap/blocker until it tries to export.
 */
async function describeComposition(
  comp: Composition,
  timeline: string,
): Promise<CompositionSummary & { timeline: string; exportable: boolean; blockers: string[] }> {
  const media = await buildMediaMap();
  const { exportable, blockers } = checkExportable(comp, media, getWorkspace());
  return { timeline, ...summarizeComposition(comp), exportable, blockers };
}

/** Answer a missing timeline or a short that can't be made with `{ error }`:
 *  both are the agent's to fix, like an export it can't render. */
async function answeringTimelineErrors<T>(
  run: () => Promise<T>,
): Promise<T | ReturnType<typeof jsonResult>> {
  try {
    return await run();
  } catch (err) {
    if (
      err instanceof NoTimelineError ||
      err instanceof ShortError ||
      err instanceof CompositionConflictError
    ) {
      return jsonResult({ error: err.message });
    }
    throw err;
  }
}

const timelineInput = TimelineIdSchema.optional();

/**
 * Build the MakeMyClip Editor MCP server — a second front door onto the SAME
 * op-aware, undoable CompositionDoc the CLI, the `clip ui`, and the Claude Code
 * skill edit. Exposes the verb layer + introspection so an MCP client (Claude
 * Desktop, Cursor, …) can drive the editor with no API key. Media paths are
 * confined to the workspace via `makeVerbContext` (AGENTS.md non-negotiable #3).
 */
export function buildMcpServer(): McpServer {
  const server = new McpServer({ name: MCP_NAME, version: MCP_VERSION });

  server.registerTool(
    'timeline_show',
    {
      title: 'Show the timeline',
      description:
        'Read timeline revision, tracks, timings, and renderability. An optional atSec image requires media context opt-in. The local browser editor can preview frames without sharing them with the agent.',
      inputSchema: {
        timeline: timelineInput,
        atSec: z
          .number()
          .nonnegative()
          .optional()
          .describe(
            'Also return the frame export would render at this timeline time, as an image.',
          ),
      },
    },
    async ({ timeline = MAIN_TIMELINE, atSec }) =>
      answeringTimelineErrors(async () => {
        const comp = await readComposition(timeline);
        const timelines = (await listTimelines()).map((t) => t.id);
        const summary = jsonResult({ ...(await describeComposition(comp, timeline)), timelines });
        if (atSec === undefined) return summary;
        if (!allowsMediaContext()) {
          return jsonResult({
            ...(await describeComposition(comp, timeline)),
            timelines,
            frameError: 'Frame sharing is off. Open the local browser editor to preview.',
          });
        }
        const output = newOutputPath('mcp-frame', 'jpg');
        try {
          const plan = buildFrameAtPlan(
            comp,
            {
              media: await confinedMediaMap(comp),
              dir: getWorkspace(),
              output,
              tag: `mcp${randomBytes(4).toString('hex')}`,
            },
            atSec,
          );
          await runPlan(plan);
          return { content: [...summary.content, await jpegContent(output)] };
        } catch (err) {
          if (!(err instanceof CompileError)) throw err;
          const frameError = {
            type: 'text' as const,
            text: JSON.stringify({ frameError: err.message }),
          };
          return { content: [...summary.content, frameError] };
        } finally {
          await unlink(output).catch(() => undefined);
        }
      }),
  );

  server.registerTool(
    'timeline_check',
    {
      title: 'Check the cuts',
      description:
        'Report hard cuts with loud audio at the edge. A frame contact sheet requires media context opt-in. Run this after cutting and before exporting.',
      inputSchema: { timeline: timelineInput },
    },
    async ({ timeline = MAIN_TIMELINE }) =>
      answeringTimelineErrors(async () => {
        const comp = await readComposition(timeline);
        const media = await confinedMediaMap(comp);
        if (!allowsMediaContext()) return jsonResult(await checkCuts(comp, media));
        const output = newOutputPath('cut-sheet', 'jpg');
        try {
          const { sheet, ...review } = await reviewCuts(comp, media, output, getWorkspace());
          const summary = jsonResult({
            ...review,
            sheet: sheet ? { cuts: sheet.cuts, truncated: sheet.truncated } : null,
          });
          return sheet ? { content: [...summary.content, await jpegContent(sheet.path)] } : summary;
        } finally {
          await unlink(output).catch(() => undefined);
        }
      }),
  );

  server.registerTool(
    'timeline_edit',
    {
      title: 'Edit the timeline',
      description:
        'Apply one or more editing verbs to the document as ONE undoable change. Verbs: add_media, add_text, edit_text, set_duration, add_color, trim, move, split, remove, remove_silence, cut_words, remove_retakes, caption_speech, reframe, set_framing, set_loudness, transition. remove_silence cuts the pauses out of a media clip (sensitivity 0–1, default 0.5) and moves later clips on its track up; it applies nothing when no pause is found. edit_text changes the text or style of a text clip after it is placed; set_duration sets how long a text or color clip stays on screen. cut_words cuts words fromIndex..toIndex out of a clip, sending the transcriptId from the timeline_transcript call they came from; remove_retakes cuts the earlier take of each phrase said twice in a row. caption_speech turns stored transcripts into captions on a track above the video (short phrases, or one word at a time with maxWords 1), replacing captions already there; export burns them in. New speech captions follow source words through trims and splits. Use correct_caption to keep the confirmed wording and timing through caption regeneration when a cue still matches. On a portrait canvas they sit above the bottom quarter and stay narrow enough to keep clear of the Shorts, Reels and TikTok overlays (margin sets the distance from the edge), and their width follows the font size. reframe changes the output shape (aspect 9:16 for Shorts/Reels/TikTok, 1:1, 4:5, 16:9) and fills it (fit cover, the default, crops; contain shows bars); x/y (0 = left/top, 0.5 = center, 1 = right/bottom) pick the part of every current media clip that shows. set_framing sets the fit, zoom (scale 0.1–4) and position of one media clip. Check the result with timeline_show atSec. set_loudness sets the integrated loudness the mp4 export normalizes to (targetLufs -14 for YouTube/Shorts/Reels/TikTok, -16 for podcasts, null for off). ' +
        'Use make_short for transcript selections on a fresh timeline. Set aspect 16:9 for standard landscape video with full-picture fit, or omit aspect for the 9:16 Shorts default. Supply ranges from timeline_transcript with source and sourceRevision. For complete clips including silence, use production assemble with selection unit clip. Use apply_social_profile with standard-landscape for 1920x1080 delivery. ' +
        'Use set_music for a ducked mix, music-only export, gain automation or removal. Use set_panels for independently framed stacked views of a clip, and set_cover to save a JPEG frame time. Use apply_social_profile for a destination format, apply_brand_kit for an approved local kit, and put_graphic to add or replace a timed title or PNG by ID. Batch related verbs into a single call. Media paths must be inside the workspace.',
      inputSchema: {
        timeline: timelineInput,
        expectedRevision: z.number().int().nonnegative().optional(),
        verbs: z.array(EditableVerbSchema).min(1),
      },
    },
    async ({ timeline = MAIN_TIMELINE, expectedRevision, verbs }) =>
      answeringTimelineErrors(async () => {
        const { doc, ops, warnings, warningDetails } = await applyVerbs(
          verbs,
          makeVerbContext(),
          timeline,
          expectedRevision,
        );
        return jsonResult({
          applied: ops.length,
          ...(warnings.length > 0
            ? {
                warnings: allowsMediaContext()
                  ? warnings
                  : warningDetails.map(({ code, range, wordIndex }) => ({
                      code,
                      range,
                      wordIndex,
                    })),
              }
            : {}),
          document: await describeComposition(doc, timeline),
        });
      }),
  );

  server.registerTool(
    'timeline_candidates',
    {
      title: 'Find video highlights locally',
      description:
        'Rank editable highlight ranges using local speech timings and audio. Optionally search for a topic with query or detect scene cuts. Returns time ranges, scores, and make_short range arguments while keeping transcript text local.',
      inputSchema: {
        timeline: timelineInput,
        clipId: z.string().min(1),
        language: WhisperLanguageSchema.optional(),
        includeExcerpts: z
          .boolean()
          .optional()
          .describe('Include only the shortlisted words, with media context explicitly enabled.'),
        aspect: z
          .enum(['9:16', '16:9'])
          .optional()
          .describe('Draft shape for the browser review queue.'),
        ...candidateOptions,
      },
    },
    async ({ timeline = MAIN_TIMELINE, clipId, language, includeExcerpts, aspect, ...options }) =>
      answeringTimelineErrors(async () => {
        const comp = await readComposition(timeline);
        const media = await confinedMediaMap(comp);
        const transcript = await transcribeClip(comp, clipId, media, {
          language,
        });
        const { coverage, candidates } = await discoverClipCandidates(
          comp,
          media,
          transcript,
          options,
        );
        const url = new URLSearchParams({ timeline, review: clipId });
        if (language) url.set('language', language);
        if (aspect) url.set('aspect', aspect);
        for (const [key, value] of Object.entries(options)) {
          if (value !== undefined) url.set(key, String(value));
        }
        return jsonResult({
          revision: comp.rev,
          coverage,
          reviewPath: `/?${url}`,
          candidates:
            includeExcerpts && allowsMediaContext()
              ? candidates.map((candidate) => ({
                  ...candidate,
                  excerpt: transcript.words
                    .filter(
                      ({ index }) =>
                        index >= candidate.range.fromIndex && index <= candidate.range.toIndex,
                    )
                    .map(({ text }) => text)
                    .join(' ')
                    .slice(0, 1600),
                }))
              : candidates,
        });
      }),
  );

  server.registerTool(
    'timeline_suggest_reframe',
    {
      title: 'Suggest a crop for the target aspect',
      description:
        'Sample the selected source range with optional local YuNet face detection and return fit, x, y and confidence. Set aspect to 16:9 for landscape. Default 9:16. The tool returns no images. Apply its recommendation using make_short or set_framing after review.',
      inputSchema: { timeline: timelineInput, ...FramingWindow },
    },
    async ({ timeline = MAIN_TIMELINE, ...window }) =>
      answeringTimelineErrors(async () => {
        const comp = await readComposition(timeline);
        return jsonResult({
          revision: comp.rev,
          ...(await suggestFraming(comp, await confinedMediaMap(comp), window)),
        });
      }),
  );

  server.registerTool(
    'timeline_transcript',
    {
      title: 'Transcribe the speech',
      description:
        'With media context explicitly enabled by the operator, transcribe locally with whisper.cpp and return transcript text to the agent. Without clipId it returns the timeline as sentences, one page of about 40 KB at a time. Pass nextFromSec as fromSec for the next page. Use timeline_candidates when sharing text is unnecessary. ' +
        "With clipId it returns that clip's words (view 'words'), each with its index and timeline time, plus phrases said twice in a row (retakes); view 'sentences' gives that clip's sentences instead. " +
        "transcriptIds (by source; with more than one source each sentence names its mediaId) and transcriptId identify the transcript: send one back with an edit by index so it is refused, not misplaced, if the source was transcribed again. A word's `index` is stable for its source file. Optional feature: if whisper.cpp or a model isn't set up, the error says how. The first call per source file takes a while; later calls reuse the stored transcript.",
      inputSchema: {
        timeline: timelineInput,
        clipId: z
          .string()
          .optional()
          .describe("Media clip to transcribe. Leave out for the whole timeline's sentences."),
        view: z
          .enum(['words', 'sentences'])
          .optional()
          .describe('words (default with a clipId) or sentences (default without one).'),
        fromSec: z
          .number()
          .nonnegative()
          .optional()
          .describe("Sentences starting at or after this timeline time (a page's nextFromSec)."),
        toSec: z
          .number()
          .positive()
          .optional()
          .describe('Sentences starting before this timeline time.'),
        language: WhisperLanguageSchema.optional(),
      },
    },
    async ({ timeline = MAIN_TIMELINE, clipId, view, fromSec, toSec, language }) =>
      answeringTimelineErrors(async () => {
        if (!allowsMediaContext()) {
          return jsonResult({
            error:
              'Transcript sharing is off. Use timeline_candidates or the local browser editor.',
          });
        }
        const comp = await readComposition(timeline);
        const media = await confinedMediaMap(comp);
        if ((view ?? (clipId ? 'words' : 'sentences')) === 'words') {
          if (!clipId) {
            return jsonResult({
              error: "The words view needs a clipId. Leave view out for the timeline's sentences.",
            });
          }
          const transcript = await transcribeClip(comp, clipId, media, { language });
          return jsonResult({
            ...transcript,
            reviewWarnings: repeatedTranscriptPhrases(transcript.words),
          });
        }
        const outline = await timelineOutline(comp, media, { clipId, fromSec, toSec, language });
        // Compact, as the page size is counted: a long recording's outline is
        // what has to fit in one result.
        return { content: [{ type: 'text' as const, text: JSON.stringify(outline) }] };
      }),
  );

  server.registerTool(
    'timeline_undo',
    {
      title: 'Undo',
      description: 'Undo the most recent edit of a timeline (default main).',
      inputSchema: { timeline: timelineInput },
    },
    async ({ timeline = MAIN_TIMELINE }) =>
      answeringTimelineErrors(async () => {
        const { undone, blocked, label } = await undoLastDocOp(timeline);
        if (undone) return jsonResult({ undone, label });
        return jsonResult({
          undone,
          message: blocked ? historyBlockedMessage('undo') : 'Nothing to undo.',
        });
      }),
  );

  server.registerTool(
    'timeline_redo',
    {
      title: 'Redo',
      description: 'Redo the most recently undone edit of a timeline (default main).',
      inputSchema: { timeline: timelineInput },
    },
    async ({ timeline = MAIN_TIMELINE }) =>
      answeringTimelineErrors(async () => {
        const { redone, blocked, label } = await redoDocOp(timeline);
        if (redone) return jsonResult({ redone, label });
        return jsonResult({
          redone,
          message: blocked ? historyBlockedMessage('redo') : 'Nothing to redo.',
        });
      }),
  );

  server.registerTool(
    'timeline_social_profiles',
    {
      title: 'Video delivery profiles',
      description:
        'Read the delivery catalog or inspect draft warnings. Use standard-landscape for 16:9 videos of any duration and youtube-shorts only for Shorts.',
      inputSchema: { timeline: timelineInput, profile: SocialProfileSchema.optional() },
    },
    async ({ timeline = MAIN_TIMELINE, profile }) =>
      answeringTimelineErrors(async () => {
        if (!profile) return jsonResult(SOCIAL_CATALOG);
        const comp = await readComposition(timeline);
        const media = await confinedMediaMap(comp);
        const rates = comp.tracks.flatMap((track) =>
          track.clips.flatMap((clip) =>
            clip.kind === 'media' ? media.get(clip.mediaId)?.fps || [] : [],
          ),
        );
        return jsonResult({ revision: comp.rev, ...socialPreflight(comp, profile, rates) });
      }),
  );
  server.registerTool(
    'timeline_transcript_suggestion',
    {
      title: 'Recheck selected speech',
      description:
        'Recognize a bounded window without replacing the stored transcript. Requires media context.',
      inputSchema: {
        timeline: timelineInput,
        clipId: z.string(),
        startSec: z.number().nonnegative(),
        endSec: z.number().positive(),
        language: WhisperLanguageSchema.optional(),
      },
    },
    async ({ timeline = MAIN_TIMELINE, clipId, startSec, endSec, language }) => {
      if (!allowsMediaContext())
        return jsonResult({
          error: 'Transcript sharing is off. Review the cue in the local browser editor.',
        });
      const comp = await readComposition(timeline);
      return jsonResult(
        await transcriptSuggestion(
          comp,
          await confinedMediaMap(comp),
          clipId,
          startSec,
          endSec,
          language,
        ),
      );
    },
  );
  server.registerTool(
    'timeline_export',
    {
      title: 'Export the timeline',
      description:
        'Export a timeline (default main; pass `timeline` for a short) to a file in the workspace and return its path. format mp4 (default) renders the video, normalized to the loudness set with set_loudness (the result reports the measured loudness). ' +
        'Use profile for destination verification and subtitles (burn, srt or both) to choose MP4 subtitle delivery. Use cover for the saved frame as a JPEG, or srt for subtitles alone. ' +
        'Use fcpxml for Final Cut Pro and Resolve, xmeml for Premiere Pro, or otio for OpenTimelineIO. xmeml and otio include timed SRT sidecars. ' +
        'Both reference the source media by absolute path, refuse what the editor file cannot hold with the fix to make, and return notes on what is carried only in part.',
      inputSchema: {
        timeline: timelineInput,
        expectedRevision: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe('Revision approved for export.'),
        format: z
          .enum(['mp4', 'fcpxml', 'xmeml', 'otio', 'cover', 'srt'])
          .optional()
          .describe(`Default mp4. ${InterchangeFormatSchema.description}`),
        output: z
          .string()
          .optional()
          .describe('Output file inside the workspace (relative paths resolve against it).'),
        profile: SocialProfileSchema.optional().describe(
          'Destination from timeline_social_profiles. Defaults to the saved timeline profile.',
        ),
        subtitles: SubtitleModeSchema.optional().describe(
          'MP4 subtitle delivery. Default burn; srt writes only a sidecar, both also burns captions.',
        ),
      },
    },
    async ({
      timeline = MAIN_TIMELINE,
      expectedRevision,
      format = 'mp4',
      output,
      profile,
      subtitles,
    }) => {
      try {
        const comp = await readComposition(timeline);
        if (expectedRevision !== undefined && expectedRevision !== comp.rev) {
          return jsonResult({
            error: `Expected revision ${expectedRevision}, found ${comp.rev}. Review the updated timeline.`,
          });
        }
        if (format === 'cover') {
          const target = output ? resolveInWorkspace(output) : newOutputPath('cover', 'jpg');
          return jsonResult(await renderCover(comp, await confinedMediaMap(comp), target));
        }
        if (format === 'srt') {
          const target = output ? resolveInWorkspace(output) : newOutputPath('captions', 'srt');
          const result = await exportSrt(comp, target);
          return jsonResult({ ...result, exported: target, format });
        }
        if (format !== 'mp4') {
          const target = output
            ? resolveInWorkspace(output)
            : newOutputPath('timeline-export', interchangeExtension(format));
          const result = await exportInterchange(comp, await confinedMediaRefs(comp), {
            format,
            output: target,
            confine: resolveInWorkspace,
          });
          return jsonResult({
            exported: target,
            revision: comp.rev,
            format,
            files: result.files.map((f) => f.path),
            durationSec: result.durationSec,
            notes: result.notes,
          });
        }
        const media = await confinedMediaMap(comp);
        const target = output
          ? resolveInWorkspace(output)
          : newOutputPath('timeline-export', 'mp4');
        const result = await renderTimeline(comp, media, target, timeline, {
          profile,
          subtitles,
          confine: true,
        });
        return jsonResult({
          exported: result.output,
          revision: comp.rev,
          durationSec: result.durationSec,
          manifest: result.manifest,
          ...(result.srt ? { srt: result.srt } : {}),
          ...(result.social
            ? { social: result.social, cover: result.cover, coverSec: result.coverSec }
            : {}),
          ...(result.loudness ? { loudness: result.loudness } : {}),
        });
      } catch (err) {
        if (
          err instanceof CompileError ||
          err instanceof RenderVerificationError ||
          err instanceof InterchangeError ||
          err instanceof WorkspaceBoundaryError ||
          err instanceof NoTimelineError
        ) {
          return jsonResult({ error: err.message });
        }
        throw err;
      }
    },
  );

  server.registerTool(
    'production',
    {
      title: 'Produce and review standard videos and Shorts',
      description:
        'Create briefs, import sources, discover candidates, review speech, assemble mixed-source drafts, inspect shot crops, compare aligned cameras, render bounded playback, track approvals, export approved revisions, and compare reported metrics. For standard 16:9 videos use brief.profile standard-landscape, aspect 16:9 and selection {unit: clip} to retain the entire selected clip, or select seconds or words. Use preview_assembly before assemble to check timing without creating a draft. For product launches label each range with launchBeat (hook, demo, difference, close). Set variant ad30 to make a 30-second cut. Use range.callout for a normalized source rectangle and pushIn for smooth cover zoom. Reviewer approvals are recorded in the browser or CLI.',
      inputSchema: { request: ProductionRequest },
    },
    async ({ request }) => {
      try {
        const result = await runProduction(request, {
          allowMediaContext: allowsMediaContext(),
          interactive: false,
        });
        if (request.action === 'camera_compare' && 'cameras' in result) {
          const cameras = result.cameras.map(({ before, after, ...camera }) => ({
            ...camera,
            changed: before !== after,
          }));
          return {
            content: [
              ...jsonResult({ revision: result.revision, clipId: result.clipId, cameras }).content,
              ...result.cameras.flatMap(({ camera, before, after }) => [
                ...(before
                  ? [
                      { type: 'text' as const, text: `${camera} camera before grade` },
                      {
                        type: 'image' as const,
                        data: before.split(',')[1] ?? '',
                        mimeType: 'image/jpeg',
                      },
                    ]
                  : []),
                ...(after && after !== before
                  ? [
                      { type: 'text' as const, text: `${camera} camera after grade` },
                      {
                        type: 'image' as const,
                        data: after.split(',')[1] ?? '',
                        mimeType: 'image/jpeg',
                      },
                    ]
                  : []),
              ]),
            ],
          };
        }
        return jsonResult(result);
      } catch (error) {
        return jsonResult({ error: error instanceof Error ? error.message : String(error) });
      }
    },
  );
  server.registerTool(
    'doctor',
    {
      title: 'Check the setup',
      inputSchema: DoctorInput.shape,
      description:
        'Check that this computer has what the editor needs: Node, ffprobe, FFmpeg with libx264, AAC and its text and stabilization filters, a writable workspace and a caption font, plus the optional local whisper.cpp and model for transcription. Each problem comes with its fix, and howToSet says where the MAKEMYCLIP_* settings it names are changed. Pass expectedWorkspace from Copy path to check the browser folder before editing. Stop on mismatch.',
    },
    async (input) => jsonResult(await doctor(input)),
  );

  return server;
}

/**
 * Run the MCP server over stdio (how Claude Desktop and other local MCP clients
 * launch it). Nothing is written to stdout except the MCP protocol — stdout is
 * the transport channel.
 */
export async function runMcpServer(): Promise<void> {
  await ensureWorkspace();
  const server = buildMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
