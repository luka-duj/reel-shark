import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { buildSilenceDetectArgs } from '../ffmpeg/args/silence-detect.js';
import { runFfmpeg } from '../ffmpeg/run.js';
import { atomicWriteFile } from '../session/store.js';
import { parseSilences } from '../tools/silence-remove.js';
import { resolveInWorkspace } from '../workspace.js';
import type { MediaId } from './schema.js';

const inFlight = new Map<string, Promise<unknown>>();

export async function sourceFingerprint(path: string, extra = ''): Promise<string> {
  const file = await stat(path);
  return createHash('sha256')
    .update(JSON.stringify([path, file.size, file.mtimeMs, extra]))
    .digest('hex')
    .slice(0, 24);
}

/** Successful chunks are written independently. An interrupted or failed chunk
 * leaves previous coverage reusable and is retried on the next request. */
export async function cachedSourceChunk<T>(
  kind: 'speech' | 'activity' | 'scenes',
  fingerprint: string,
  index: number,
  schema: z.ZodType<T>,
  compute: () => Promise<T>,
): Promise<T> {
  const path = resolveInWorkspace(join('analysis', kind, `${fingerprint}-${index}.json`));
  const pending = inFlight.get(path);
  if (pending) return schema.parse(await pending);
  const run = (async () => {
    try {
      return schema.parse(JSON.parse(await readFile(path, 'utf8')));
    } catch (error) {
      if (
        !(error instanceof SyntaxError) &&
        !(error instanceof z.ZodError) &&
        (error as NodeJS.ErrnoException).code !== 'ENOENT'
      )
        throw error;
    }
    const result = await compute();
    await atomicWriteFile(path, JSON.stringify(result));
    return result;
  })();
  inFlight.set(path, run);
  try {
    return await run;
  } finally {
    inFlight.delete(path);
  }
}

const WINDOW_SEC = 300;
const SpanSchema = z.object({ start: z.number(), end: z.number() });
const SpansSchema = z.array(SpanSchema);
const CutsSchema = z.array(z.number());

/** RTTM is a common offline diarization exchange format. Count simultaneous
 * distinct speakers, not overlapping chunks attributed to the same person. */
export function parseSpeakerTurns(rttm: string) {
  const turns: { start: number; end: number; speaker: string }[] = [];
  let recording: string | undefined;
  for (const line of rttm.split(/\r?\n/u)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const [kind, file, , start, length, , , speaker] = line.trim().split(/\s+/u);
    if (kind !== 'SPEAKER') continue;
    const time = Number(start);
    const duration = Number(length);
    if (
      !file ||
      !speaker ||
      !Number.isFinite(time) ||
      time < 0 ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      (recording && file !== recording)
    ) {
      throw new Error(
        'The overlap sidecar must contain valid RTTM speaker intervals for one recording.',
      );
    }
    recording ??= file;
    turns.push({ start: time, end: time + duration, speaker });
  }
  return turns;
}

export function detectSpeakerOverlap(rttm: string): z.infer<typeof SpansSchema> {
  const marks = parseSpeakerTurns(rttm).flatMap(({ start, end, speaker }) => [
    { time: start, speaker, delta: 1 },
    { time: end, speaker, delta: -1 },
  ]);
  marks.sort((a, b) => a.time - b.time);
  const active = new Map<string, number>();
  const overlaps: z.infer<typeof SpansSchema> = [];
  let last = 0;
  for (const mark of marks) {
    if (active.size > 1 && mark.time > last) {
      const previous = overlaps.at(-1);
      if (previous?.end === last) previous.end = mark.time;
      else overlaps.push({ start: last, end: mark.time });
    }
    const count = (active.get(mark.speaker) ?? 0) + mark.delta;
    if (count) active.set(mark.speaker, count);
    else active.delete(mark.speaker);
    last = mark.time;
  }
  return overlaps;
}

export async function readSpeakerOverlap(mediaId: MediaId) {
  const path = resolveInWorkspace(join('analysis', 'overlap', `${mediaId}.rttm`));
  try {
    return detectSpeakerOverlap(await readFile(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function indexSourceEvidence(
  path: string,
  durationSec: number,
  hasAudio: boolean,
  withScenes: boolean,
) {
  const identity = await sourceFingerprint(path, 'editor-evidence-v1');
  const quiet: z.infer<typeof SpansSchema> = [];
  const sceneCuts: number[] = [];
  let audioThroughSec = 0;
  let scenesThroughSec = 0;
  const failed: ('activity' | 'scenes')[] = [];
  for (let start = 0; start < durationSec; start += WINDOW_SEC) {
    const duration = Math.min(WINDOW_SEC, durationSec - start);
    const index = start / WINDOW_SEC;
    if (hasAudio && !failed.includes('activity')) {
      try {
        const spans = await cachedSourceChunk(
          'activity',
          identity,
          index,
          SpansSchema,
          async () => {
            const result = await runFfmpeg(
              buildSilenceDetectArgs({
                input: path,
                startSec: start,
                durationSec: duration,
                noiseDb: -38,
                minSilenceSec: 0.3,
              }),
            );
            return parseSilences(result.stderr).map((hit) => ({
              start: start + hit.start,
              end: start + Math.min(duration, hit.end),
            }));
          },
        );
        quiet.push(...spans);
        audioThroughSec = start + duration;
      } catch {
        failed.push('activity');
      }
    }
    if (withScenes && !failed.includes('scenes')) {
      try {
        const cuts = await cachedSourceChunk('scenes', identity, index, CutsSchema, async () => {
          const result = await runFfmpeg([
            '-hide_banner',
            '-nostats',
            '-ss',
            String(start),
            '-t',
            String(duration),
            '-threads',
            '2',
            '-i',
            path,
            '-an',
            '-vf',
            'fps=4,scale=256:-2,scdet=threshold=10',
            '-f',
            'null',
            '-',
          ]);
          return [...result.stderr.matchAll(/lavfi\.scd\.time:\s*([\d.]+)/g)].map(
            (match) => start + Number(match[1]),
          );
        });
        sceneCuts.push(...cuts);
        scenesThroughSec = start + duration;
      } catch {
        failed.push('scenes');
      }
    }
  }
  return { quiet, sceneCuts, audioThroughSec, scenesThroughSec, failed };
}
