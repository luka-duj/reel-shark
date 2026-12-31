import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildPreviewFrameArgs } from '../src/ffmpeg/args/preview.js';
import { runFfmpeg } from '../src/ffmpeg/run.js';
import { buildFrameAtPlan, compileTimeline } from '../src/timeline/compile.js';
import { emptyComposition, type MediaClip } from '../src/timeline/composition.js';
import { type CropMotion, cropAt, MAX_INTERIOR_KEYS } from '../src/timeline/motion.js';
import { applyOp, applyOps, invertOp, mediaClip, videoTrack } from '../src/timeline/ops.js';
import { draftQuality } from '../src/timeline/quality.js';
import { runPlan } from '../src/timeline/run-plan.js';
import type { MediaId } from '../src/timeline/schema.js';
import { ShotSchema } from '../src/timeline/shot.js';
import { EditableVerbSchema } from '../src/timeline/verbs.js';

const mediaId = 'm_123456789abc' as MediaId;
const motion: CropMotion = {
  sourceStart: 1,
  sourceEnd: 3,
  from: { scale: 2, x: 0, y: 0 },
  keyframes: [{ sourceSec: 2, scale: 4, x: 0.25, y: 0.25 }],
  to: { scale: 2, x: 1, y: 1 },
  ease: 'smooth',
};
function timeline(width: number, height: number) {
  const comp = emptyComposition({ width, height, fps: 24 });
  const clip = mediaClip({
    mediaId,
    id: 'a',
    startSec: 0,
    sourceInSec: 1,
    sourceOutSec: 3 + 1 / 24,
  });
  comp.tracks = [{ ...videoTrack({ id: 'v' }), clips: [clip] }];
  return comp;
}
const op = { op: 'setShot', clipId: 'a', shot: { motion } } as const;

it('validates strictly ordered intermediate keys and accepts the existing two-point form', () => {
  expect(EditableVerbSchema.parse({ verb: 'set_shot', clipId: 'a', shot: op.shot })).toMatchObject({
    shot: op.shot,
  });
  const parse = (times: number[]) =>
    ShotSchema.safeParse({
      motion: { ...motion, keyframes: times.map((sourceSec) => ({ sourceSec, ...motion.from })) },
    });
  for (const invalid of [
    [1],
    [3],
    [2, 2],
    [2.5, 2],
    Array.from({ length: MAX_INTERIOR_KEYS + 1 }, (_, i) => 1.1 + i / 10),
  ]) {
    expect(parse(invalid).success).toBe(false);
  }
  const legacy = { ...motion, keyframes: undefined };
  expect(cropAt(legacy, 2)).toEqual({ scale: 2, x: 0.5, y: 0.5 });
  expect(cropAt(motion, 0)).toEqual(motion.from);
  expect(cropAt(motion, 4)).toEqual(motion.to);
  expect(cropAt(motion, 1.25).scale).toBeCloseTo(2.3125);
  expect(cropAt({ ...motion, ease: 'linear' }, 1.25).scale).toBeCloseTo(2.5);
  expect(cropAt(motion, 2.5).x).toBeCloseTo(0.625);
});

it('preserves source keys through split and undo and detects peak enlargement inside a shot', () => {
  const original = timeline(320, 180);
  const edited = applyOp(original, op);
  const split = { op: 'splitClip', clipId: 'a', atSec: 0.75, newClipId: 'b' } as const;
  const result = applyOp(edited, split);
  const clips = result.tracks[0]?.clips as MediaClip[];
  expect(clips.map((clip) => clip.shot?.motion)).toEqual([motion, motion]);
  expect(applyOps(result, invertOp(edited, split))).toEqual(edited);
  expect(applyOps(edited, invertOp(original, op))).toEqual(original);
  const ref = { path: 'video.mp4', durationSec: 4 };
  const report = draftQuality(
    edited,
    new Map([[mediaId, { ...ref, hasAudio: false, hasVideo: true }]]),
    new Map([
      [
        mediaId,
        { ...ref, video: { codec: 'h264', width: 640, height: 360, fps: 24 }, audio: null },
      ],
    ]),
  );
  expect(report.findings).toContainEqual(expect.objectContaining({ code: 'upscale' }));
});

it.skipIf(process.env.CI !== 'true')(
  'matches portrait and landscape exports at start, peak zoom and end after a source trim',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'crop-keys-'));
    const path = join(dir, 'ramp.mp4');
    // A fixed diagonal luma ramp makes the expected crop center measurable independently of preview.
    await runFfmpeg([
      '-f',
      'lavfi',
      '-i',
      "nullsrc=s=640x640:r=24:d=3.25,geq=lum='20+105*(X/W+Y/H)':cb=128:cr=128",
      '-c:v',
      'libx264',
      '-crf',
      '8',
      '-pix_fmt',
      'yuv420p',
      path,
    ]);
    const media = new Map([
      [mediaId, { path, durationSec: 3.25, hasAudio: false, hasVideo: true }],
    ]);
    for (const [width, height] of [
      [320, 180],
      [180, 320],
    ] as const) {
      const comp = applyOp(timeline(width, height), op);
      const output = join(dir, `video-${width}.mp4`);
      await runPlan(compileTimeline(comp, { dir, media, output, tag: String(width) }), true);
      for (const [atSec, expected] of [
        [0, 61],
        [1, 82],
        [2, 189],
      ] as const) {
        const preview = join(dir, `preview-${width}-${atSec}.jpg`);
        const exported = join(dir, `export-${width}-${atSec}.jpg`);
        await runPlan(buildFrameAtPlan(comp, { media, dir, output: preview }, atSec), true);
        await runFfmpeg(buildPreviewFrameArgs({ input: output, output: exported, atSec }));
        const comparison = await runFfmpeg([
          '-i',
          preview,
          '-i',
          exported,
          '-lavfi',
          'psnr',
          '-f',
          'null',
          '-',
        ]);
        const psnr = /average:([\d.]+|inf)/.exec(comparison.stderr)?.[1];
        expect(psnr === 'inf' ? Infinity : Number(psnr)).toBeGreaterThan(38);
        const measurement = await runFfmpeg([
          '-ss',
          String(atSec),
          '-i',
          output,
          '-vf',
          'crop=16:16,signalstats,metadata=print:key=lavfi.signalstats.YAVG',
          '-frames:v',
          '1',
          '-f',
          'null',
          '-',
        ]);
        const luma = Number(/YAVG=([\d.]+)/.exec(measurement.stderr)?.[1]);
        expect(
          Math.abs(luma - expected),
          `width ${width} at ${atSec}s, center luma ${luma}`,
        ).toBeLessThan(5);
      }
    }
  },
  120_000,
);
