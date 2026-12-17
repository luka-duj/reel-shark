import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';
import { execa } from 'execa';
import { z } from 'zod';
import {
  buildLoudnormApplyArgs,
  buildLoudnormMeasureArgs,
  parseLoudnormJson,
} from '../ffmpeg/args/loudnorm.js';
import { buildPreviewFrameArgs } from '../ffmpeg/args/preview.js';
import { probe } from '../ffmpeg/probe.js';
import { filterGraphFileOption, requireDrawtext, resolveFfmpeg, runFfmpeg } from '../ffmpeg/run.js';
import { findSystemBinary, isExecutable } from '../system-binary.js';
import { getWorkspace, resolveInWorkspace } from '../workspace.js';
import {
  buildFrameAtPlan,
  compileTimeline,
  type FfmpegPlan,
  type MediaInfo,
  type RenderTiming,
} from './compile.js';
import type { Composition } from './composition.js';
import { readComposition } from './document-store.js';
import { graphicPng } from './graphic-assets.js';
import { buildMediaMap } from './media-registry.js';
import type { MediaId } from './schema.js';
import { socialPreflight } from './social-check.js';
import type { SocialProfileId, SubtitleMode } from './social-profiles.js';
import { exportSrt, withoutCaptions } from './subtitle-export.js';

export interface LoudnessResult {
  targetLufs: number;
  /** Integrated loudness before normalizing; null when silent or too short to measure. */
  inputLufs: number | null;
  /** Integrated loudness after, as loudnorm reports it; null when skipped. */
  outputLufs: number | null;
  /** True peak after, dBTP; null when skipped. */
  truePeakDb: number | null;
  /** `dynamic` when loudnorm couldn't apply one gain (see ffmpeg/args/loudnorm.ts);
   *  `skipped` when the audio was silent, near-silent or too short to measure. */
  mode: 'linear' | 'dynamic' | 'skipped';
}

export interface RunPlanResult {
  output: string;
  steps: number;
  durationMs: number;
  loudness?: LoudnessResult;
  timingChecks?: { step: string; frames: number; audioEndSec: number; containerSec: number }[];
}

const RenderProbe = z.object({
  streams: z.array(
    z.object({
      codec_type: z.string(),
      codec_name: z.string(),
      width: z.number().optional(),
      height: z.number().optional(),
      avg_frame_rate: z.string().optional(),
      start_time: z.string().optional(),
      duration: z.string().optional(),
      nb_frames: z.string().optional(),
      nb_read_frames: z.string().optional(),
      sample_rate: z.string().optional(),
      pix_fmt: z.string().optional(),
      sample_aspect_ratio: z.string().optional(),
      color_transfer: z.string().optional(),
      field_order: z.string().optional(),
    }),
  ),
  format: z.object({ duration: z.coerce.number().positive() }),
});

function ffprobeBinary(): string {
  const companion = join(
    dirname(resolveFfmpeg().path),
    process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
  );
  return isExecutable(companion) ? companion : findSystemBinary('ffprobe');
}

async function probeMp4(path: string, decode = false) {
  const { stdout } = await execa(
    ffprobeBinary(),
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      ...(decode ? ['-count_frames'] : []),
      '-show_entries',
      'stream=codec_type,codec_name,width,height,avg_frame_rate,start_time,duration,nb_frames,nb_read_frames,sample_rate,pix_fmt,sample_aspect_ratio,color_transfer,field_order:format=duration',
      '-of',
      'json',
      path,
    ],
    { timeout: decode ? 30 * 60_000 : 30_000 },
  );
  return RenderProbe.parse(JSON.parse(stdout));
}

export class RenderVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RenderVerificationError';
  }
}

/** Validate individual streams before trusting aggregate container duration. */
export function checkMp4Timing(
  probe: z.infer<typeof RenderProbe>,
  expected: RenderTiming,
  step: string,
  decoded = false,
) {
  const video = probe.streams.find((s) => s.codec_type === 'video');
  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  const [numerator, denominator] = (video?.avg_frame_rate ?? '').split('/').map(Number);
  const fps = (numerator ?? 0) / (denominator || 1);
  const frames = Number(decoded ? video?.nb_read_frames : video?.nb_frames);
  const videoEnd = Number(video?.start_time) + Number(video?.duration);
  const audioEndSec = Number(audio?.start_time) + Number(audio?.duration);
  const pictureSec = expected.frames / expected.fps;
  const audioSec = expected.audioSamples / 48000;
  // AAC can round the final packet to one 1024-sample frame. Video may not
  // gain or lose a frame, and the allowance never grows with the cut count.
  const packet = 1024 / 48000 + 0.001;
  const problems: string[] = [];
  if (
    frames !== expected.frames ||
    !Number.isFinite(fps) ||
    Math.abs(fps - expected.fps) > 0.02 ||
    !Number.isFinite(videoEnd) ||
    Math.abs(videoEnd - pictureSec) > 0.001 ||
    Math.abs(Number(video?.start_time)) > 0.001
  ) {
    problems.push(
      `picture ${frames} frames at ${fps} fps, ending at ${videoEnd.toFixed(3)}s (expected ${expected.frames} frames at ${expected.fps} fps, ending at ${pictureSec.toFixed(3)}s)`,
    );
  }
  if (
    !Number.isFinite(audioEndSec) ||
    Math.abs(audioEndSec - audioSec) > packet ||
    Math.abs(Number(audio?.start_time)) > packet
  ) {
    problems.push(
      `audio ends at ${audioEndSec.toFixed(3)}s (expected ${audioSec.toFixed(3)}s within one AAC packet)`,
    );
  }
  if (Math.abs(probe.format.duration - Math.max(pictureSec, audioSec)) > packet) {
    problems.push(`container duration ${probe.format.duration.toFixed(3)}s`);
  }
  if (problems.length) {
    throw new RenderVerificationError(
      `Export verification failed at ${step}: ${problems.join('; ')}.`,
    );
  }
  return { step, frames, audioEndSec, containerSec: probe.format.duration, fps };
}

async function verifyMp4(path: string, comp: Composition, plan: FfmpegPlan) {
  const expected = plan.steps.at(-1)?.timing;
  if (!expected)
    throw new RenderVerificationError('Export verification has no planned frame count.');
  const probe = await probeMp4(path, true);
  const video = probe.streams.find((s) => s.codec_type === 'video');
  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  if (
    video?.codec_name !== 'h264' ||
    audio?.codec_name !== 'aac' ||
    video.width !== comp.width ||
    video.height !== comp.height
  ) {
    throw new RenderVerificationError(
      `Final export expected H.264/AAC at ${comp.width}×${comp.height}. Got ${video?.codec_name}/${audio?.codec_name}, ${video?.width}×${video?.height}.`,
    );
  }
  const timing = checkMp4Timing(probe, expected, 'final MP4', true);
  return { ...probe, ...timing, expected };
}

/** Freeze the revision, render to a sibling staging directory and publish only verified files. */
export async function renderTimeline(
  comp: Composition,
  media: Map<MediaId, MediaInfo>,
  output: string,
  timeline: string,
  options: {
    profile?: SocialProfileId;
    subtitles?: SubtitleMode;
    confine?: boolean;
    reviewAssets?: ReadonlyMap<string, readonly [number, number]>;
    verifyHandoff?: () => Promise<void>;
  } = {},
) {
  if (extname(output).toLowerCase() !== '.mp4')
    throw new Error('MP4 export needs a .mp4 output path.');
  await mkdir(dirname(output), { recursive: true });
  const stage = await mkdtemp(join(dirname(output), '.video-editor-render-'));
  const manifest = `${output}.json`;
  try {
    const stagedVideo = join(stage, 'export.mp4');
    const stagedManifest = join(stage, 'export.mp4.json');
    const profile = options.profile ?? comp.socialProfile;
    const mode = options.subtitles ?? 'burn';
    const renderComp = profile ? { ...comp, socialProfile: profile } : comp;
    const sources = [
      ...new Set([
        ...comp.tracks.flatMap((track) =>
          track.clips.flatMap((clip) =>
            clip.kind !== 'media'
              ? []
              : clip.pictureSource
                ? [clip.mediaId, clip.pictureSource.mediaId]
                : [clip.mediaId],
          ),
        ),
        ...(comp.music ? [comp.music.mediaId] : []),
        ...(comp.soundCues ?? []).map(({ mediaId }) => mediaId),
      ]),
    ];
    if (profile) {
      media = new Map(media);
      for (const id of sources) {
        const info = media.get(id);
        if (!info || info.hasVideo === false) continue;
        const { video } = await probe(info.path);
        if (video) media.set(id, { ...info, fps: video.fps, transfer: video.transfer });
      }
    }
    const plan = compileTimeline(mode === 'srt' ? withoutCaptions(renderComp) : renderComp, {
      media,
      dir: stage,
      output: stagedVideo,
    });
    const rates = sources.flatMap((id) => media.get(id)?.fps || []);
    const preflight = profile
      ? socialPreflight(
          comp,
          profile,
          rates,
          (plan.steps.at(-1)?.timing?.frames ?? comp.fps * plan.durationSec) / comp.fps,
        )
      : undefined;
    if (preflight?.blockers.length)
      throw new RenderVerificationError(preflight.blockers.map((item) => item.message).join(' '));
    const stagedSrt = join(stage, 'subtitles.srt');
    const srt = mode === 'burn' ? undefined : output.slice(0, -4) + '.srt';
    // Targets inside the configured workspace may have existing symlink prefixes.
    // Check sidecars through the same confinement policy as the caller.
    if (srt && options.confine) resolveInWorkspace(srt);
    if (srt) await exportSrt(comp, stagedSrt);
    const graphics = [
      ...new Set(
        (comp.graphics ?? []).flatMap((item) => (item.path ? [graphicPng(item.path)] : [])),
      ),
    ];
    const describeSources = () =>
      Promise.all(
        sources.map(async (id) => {
          const source = media.get(id);
          if (!source) throw new Error(`Missing source ${id}.`);
          const info = await stat(source.path);
          return {
            id,
            path: relative(getWorkspace(), source.path),
            bytes: info.size,
            modifiedMs: info.mtimeMs,
          };
        }),
      );
    const describeGraphics = () =>
      Promise.all(
        graphics.map(async (path) => {
          const info = await stat(path);
          return {
            path: relative(getWorkspace(), path),
            bytes: info.size,
            modifiedMs: info.mtimeMs,
          };
        }),
      );
    const before = await describeSources();
    const graphicBefore = await describeGraphics();
    if (options.reviewAssets) {
      const inputs = new Map(
        [...before, ...graphicBefore].map(({ path, bytes, modifiedMs }) => [
          path,
          [bytes, modifiedMs],
        ]),
      );
      if (
        inputs.size !== options.reviewAssets.size ||
        [...inputs].some(([path, [bytes, modifiedMs]]) => {
          const approved = options.reviewAssets?.get(path);
          return !approved || approved[0] !== bytes || approved[1] !== modifiedMs;
        })
      )
        throw new RenderVerificationError(
          'A render asset changed since approval. Review the current inputs.',
        );
    }
    const result = await runPlan(plan, true);
    const verification = await verifyMp4(stagedVideo, comp, plan);
    let deliveryAudio: { integratedLufs: number | null; truePeakDb: number | null } | undefined;
    if (profile) {
      const video = verification.streams.find((s) => s.codec_type === 'video');
      const audio = verification.streams.find((s) => s.codec_type === 'audio');
      if (
        video?.pix_fmt !== 'yuv420p' ||
        video.sample_aspect_ratio !== '1:1' ||
        video.color_transfer !== 'bt709' ||
        video.field_order !== 'progressive' ||
        audio?.sample_rate !== '48000'
      ) {
        throw new RenderVerificationError(
          'Social export requires square-pixel progressive BT.709 video and 48 kHz audio.',
        );
      }
      const { stderr } = await runFfmpeg(
        buildLoudnormMeasureArgs({
          input: stagedVideo,
          targetLufs: comp.loudness?.targetLufs ?? -14,
        }),
      );
      const measured = parseLoudnormJson(stderr);
      deliveryAudio = {
        integratedLufs: measured && measured.inputI > NEAR_SILENT_LUFS ? measured.inputI : null,
        truePeakDb: measured && Number.isFinite(measured.inputTp) ? measured.inputTp : null,
      };
    }
    if (JSON.stringify(await describeSources()) !== JSON.stringify(before)) {
      throw new Error('A source changed during rendering. Review the timeline before retrying.');
    }
    if (JSON.stringify(graphicBefore) !== JSON.stringify(await describeGraphics())) {
      throw new RenderVerificationError(
        'A graphic changed during rendering. Review the timeline before retrying.',
      );
    }
    const stagedCover = join(stage, 'cover.jpg');
    const coverSec =
      comp.coverSec == null ? null : Math.floor(comp.coverSec * comp.fps + 1e-6) / comp.fps;
    if (preflight && coverSec != null && coverSec * comp.fps >= verification.frames) {
      throw new RenderVerificationError(
        'The cover is past the rendered picture. Save a frame in the current cut.',
      );
    }
    const cover =
      preflight?.cover === 'jpeg' && coverSec != null
        ? output.slice(0, -4) + '-cover.jpg'
        : undefined;
    if (cover && options.confine) resolveInWorkspace(cover);
    if (cover && coverSec != null) {
      await runFfmpeg(
        buildPreviewFrameArgs({ input: stagedVideo, output: stagedCover, atSec: coverSec }),
      );
      await stat(stagedCover);
    }
    const ffmpegVersion = (await runFfmpeg(['-version'])).stdout.split(/\r?\n/, 1)[0];
    await writeFile(
      stagedManifest,
      `${JSON.stringify(
        {
          version: 1,
          timeline,
          revision: comp.rev,
          expectedDurationSec: plan.durationSec,
          sources: before,
          ...(graphicBefore.length ? { graphics: graphicBefore } : {}),
          ...(preflight
            ? {
                social: {
                  ...preflight,
                  subtitleMode: mode,
                  coverSec,
                  requestedCoverSec: comp.coverSec ?? null,
                },
              }
            : {}),
          durationMs: result.durationMs,
          verification,
          ...(deliveryAudio ? { deliveryAudio } : {}),
          timingChecks: result.timingChecks,
          ffmpegVersion,
          ...(result.loudness ? { loudness: result.loudness } : {}),
        },
        null,
        2,
      )}\n`,
    );
    // Both names are created exclusively, so concurrent jobs and source files survive a collision.
    await options.verifyHandoff?.();
    const published: string[] = [];
    try {
      const files: [string, string][] = [[stagedManifest, manifest]];
      if (srt) files.push([stagedSrt, srt]);
      if (cover) files.push([stagedCover, cover]);
      files.push([stagedVideo, output]);
      for (const [from, to] of files) {
        await copyFile(from, to, constants.COPYFILE_EXCL);
        published.push(to);
      }
    } catch (error) {
      await Promise.all(published.map((path) => unlink(path)));
      throw error;
    }
    return {
      ...result,
      output,
      manifest,
      durationSec: plan.durationSec,
      revision: comp.rev,
      ...(srt ? { srt } : {}),
      ...(cover ? { cover } : {}),
      ...(preflight ? { social: preflight, coverSec } : {}),
    };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function renderCover(
  comp: Composition,
  media: Map<MediaId, MediaInfo>,
  output: string,
) {
  if (comp.coverSec == null) throw new RenderVerificationError('Set a timeline cover frame first.');
  if (!/^\.jpe?g$/i.test(extname(output)))
    throw new RenderVerificationError('Cover export needs a JPEG filename.');
  await mkdir(dirname(output), { recursive: true });
  const stage = await mkdtemp(join(dirname(output), '.video-editor-cover-'));
  try {
    const staged = join(stage, 'cover.jpg');
    await runPlan(buildFrameAtPlan(comp, { media, dir: stage, output: staged }, comp.coverSec));
    const { stdout } = await execa(
      ffprobeBinary(),
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-show_entries',
        'stream=codec_name,width,height',
        '-of',
        'json',
        staged,
      ],
      { timeout: 30_000 },
    );
    const image = (
      JSON.parse(stdout) as { streams: { width: number; height: number; codec_name: string }[] }
    ).streams[0];
    if (
      image?.width !== comp.width ||
      image.height !== comp.height ||
      image.codec_name !== 'mjpeg'
    ) {
      throw new RenderVerificationError('The cover does not match the saved timeline canvas.');
    }
    await copyFile(staged, output, constants.COPYFILE_EXCL);
    return { exported: output, atSec: comp.coverSec, revision: comp.rev };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

/** Quieter than this, an export is room tone at most: boosting it raises only noise. */
const NEAR_SILENT_LUFS = -50;

/** Longest filtergraph passed inline. Many captions make one long graph, and
 *  Windows caps a whole command line at 32 KiB (Linux one argument at 128 KiB). */
export const INLINE_GRAPH_MAX = 30_000;

/**
 * The step's args with an over-long `-filter_complex` graph moved to a file
 * read by `fileOption`, and the graph to write there; unchanged otherwise.
 */
export function spillLongGraph(
  args: string[],
  graphPath: string,
  fileOption: string,
): { args: string[]; graph: string | null } {
  const at = args.indexOf('-filter_complex');
  const graph = at === -1 ? undefined : args[at + 1];
  if (graph === undefined || graph.length <= INLINE_GRAPH_MAX) return { args, graph: null };
  const spilled = [...args];
  spilled.splice(at, 2, fileOption, graphPath);
  return { args: spilled, graph };
}

/**
 * Execute a compiled plan: write each step's text side-files, run the FFmpeg
 * steps in order, then clean up every intermediate segment and text file —
 * keeping only the final output. Cleanup runs even on failure so a botched
 * export doesn't litter the workspace.
 */
export async function runPlan(plan: FfmpegPlan, verifySteps = false): Promise<RunPlanResult> {
  const start = Date.now();
  // Only text segments carry text files; check before the first step renders.
  if (plan.steps.some((step) => step.textFiles.length > 0)) await requireDrawtext();
  const cleanup: string[] = [];
  const timingChecks: NonNullable<RunPlanResult['timingChecks']> = [];
  try {
    for (const step of plan.steps) {
      for (const textFile of step.textFiles) {
        await writeFile(textFile.path, textFile.content, 'utf-8');
        cleanup.push(textFile.path);
      }
      // Register the intermediate BEFORE running so a step that fails after the
      // muxer opens its output (ffmpeg runs with -y) doesn't leak a partial file.
      if (step.output !== plan.output) cleanup.push(step.output);
      let { args } = step;
      if (step.args.some((a) => a.length > INLINE_GRAPH_MAX)) {
        // Beside the step's output: a folder the plan already writes to.
        const graphPath = join(
          dirname(step.output),
          `.graph-${randomBytes(4).toString('hex')}.txt`,
        );
        const spilled = spillLongGraph(step.args, graphPath, await filterGraphFileOption());
        if (spilled.graph !== null) {
          await writeFile(graphPath, spilled.graph, 'utf-8');
          cleanup.push(graphPath);
          args = spilled.args;
        }
      }
      await runFfmpeg(args);
      if (verifySteps && step.timing) {
        timingChecks.push(checkMp4Timing(await probeMp4(step.output), step.timing, step.label));
      }
    }
    const loudness = plan.loudness
      ? await normalizeLoudness(
          plan.output,
          plan.loudness.targetLufs,
          cleanup,
          plan.steps.at(-1)?.timing?.audioSamples,
        )
      : undefined;
    return {
      output: plan.output,
      steps: plan.steps.length,
      durationMs: Date.now() - start,
      ...(loudness ? { loudness } : {}),
      ...(verifySteps ? { timingChecks } : {}),
    };
  } finally {
    for (const path of cleanup) {
      await unlink(path).catch(() => undefined);
    }
  }
}

/**
 * Measure the finished export, then rewrite it at the target loudness through a
 * temp file beside it (same folder and extension, so the rename stays on one
 * device and the container doesn't change). If this pass fails the export is
 * removed too, so a file at the original levels is never left looking done.
 */
async function normalizeLoudness(
  output: string,
  targetLufs: number,
  cleanup: string[],
  audioSamples?: number,
): Promise<LoudnessResult> {
  try {
    const measure = await runFfmpeg(buildLoudnormMeasureArgs({ input: output, targetLufs }));
    const measured = parseLoudnormJson(measure.stderr);
    if (!measured || measured.inputI < NEAR_SILENT_LUFS) {
      return {
        targetLufs,
        inputLufs: measured?.inputI ?? null,
        outputLufs: null,
        truePeakDb: null,
        mode: 'skipped',
      };
    }
    const temp = join(
      dirname(output),
      `.loudnorm-${randomBytes(4).toString('hex')}${extname(output)}`,
    );
    cleanup.push(temp);
    const applied = await runFfmpeg(
      buildLoudnormApplyArgs({ input: output, output: temp, targetLufs, measured, audioSamples }),
    );
    await rename(temp, output);
    const after = parseLoudnormJson(applied.stderr);
    return {
      targetLufs,
      inputLufs: measured.inputI,
      outputLufs: after?.outputI ?? null,
      truePeakDb: after?.outputTp ?? null,
      mode: after?.mode ?? measured.mode,
    };
  } catch (err) {
    await unlink(output).catch(() => undefined);
    throw err;
  }
}

/** A timeline `exportTimelines` rendered, or why it couldn't. */
export type TimelineExport =
  | {
      timeline: string;
      rev: number;
      output: string;
      durationSec: number;
      durationMs: number;
      loudness?: LoudnessResult;
    }
  | { timeline: string; error: string };

/**
 * Render each timeline to `<dir>/<id>.mp4`, one at a time. A timeline that
 * can't render is reported with its error, and the rest still render. `media`
 * resolves each document's files (default: the registry as ingested); callers
 * acting for the UI pass one that re-checks them against the workspace.
 */
export async function exportTimelines(
  timelines: readonly string[],
  dir: string,
  media: (comp: Composition) => Promise<Map<MediaId, MediaInfo>> = () => buildMediaMap(),
): Promise<TimelineExport[]> {
  await mkdir(dir, { recursive: true });
  const results: TimelineExport[] = [];
  for (const timeline of timelines) {
    try {
      const comp = await readComposition(timeline);
      const result = await renderTimeline(
        comp,
        await media(comp),
        join(dir, `${timeline}.mp4`),
        timeline,
      );
      results.push({
        timeline,
        rev: comp.rev,
        output: result.output,
        durationSec: result.durationSec,
        durationMs: result.durationMs,
        ...(result.loudness ? { loudness: result.loudness } : {}),
      });
    } catch (err) {
      results.push({ timeline, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}
