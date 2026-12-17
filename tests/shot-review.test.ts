import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { runFfmpeg } from '../src/ffmpeg/run.js';
import { planBrandKit } from '../src/timeline/brand-kit.js';
import { buildFrameAtPlan, compileTimeline, type MediaInfo } from '../src/timeline/compile.js';
import { emptyComposition, type MediaClip } from '../src/timeline/composition.js';
import { mutateComposition } from '../src/timeline/document-store.js';
import {
  applyOp,
  applyOps,
  invertOp,
  mediaClip,
  textClip,
  videoTrack,
} from '../src/timeline/ops.js';
import { runPlan } from '../src/timeline/run-plan.js';
import type { MediaId } from '../src/timeline/schema.js';
import { estimateCrop, shotViewport } from '../src/timeline/shot.js';
import { compareCameras, renderReviewWindow } from '../src/timeline/shot-review.js';
import { subtitleCues } from '../src/timeline/subtitle-export.js';
import { buildUiApp } from '../src/ui/server.js';

it('explains enlargement at the active viewport and handles rotated media', () => {
  const source = { codec: 'h264', fps: 30, width: 1280, height: 720 };
  const frame = { fit: 'cover' as const, scale: 1, x: 0.5, y: 0.5 };
  expect(estimateCrop(source, { width: 1080, height: 1920 }, frame)).toMatchObject({
    crop: { width: 405, height: 720 },
    display: { width: 1080, height: 1920 },
    scaleX: 8 / 3,
  });
  const inset = shotViewport(1080, 1920, { width: 1, height: 667 / 1920 });
  expect(estimateCrop(source, inset, frame)).toMatchObject({
    crop: { width: 1168, height: 720 },
    display: { width: 1080, height: 666 },
  });
  expect(
    estimateCrop({ ...source, rotationDeg: -90 }, { width: 1080, height: 1920 }, frame).scaleY,
  ).toBe(1.5);
});

it.skipIf(!process.env.CI)(
  'plays a bounded widescreen ending through the browser API and serves seek ranges',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'editor-ending-review-'));
    vi.stubEnv('VIDEO_EDITOR_WORKSPACE', dir);
    try {
      const doc = await mutateComposition(
        [
          { op: 'setCanvas', width: 640, height: 360, fps: 24 },
          { op: 'addTrack', track: videoTrack({ id: 'frames' }) },
          {
            op: 'addClip',
            trackId: 'frames',
            clip: {
              kind: 'color',
              id: 'close',
              color: 'navy',
              effects: [],
              startSec: 0,
              durationSec: 20,
            },
          },
          { op: 'addTrack', track: videoTrack({ id: 'captions' }) },
          {
            op: 'addClip',
            trackId: 'captions',
            clip: textClip({
              id: 'summary',
              text: 'Save the result.',
              startSec: 17,
              durationSec: 2,
            }),
          },
        ],
        { timeline: 'walkthrough', create: true, expectedBaseRev: 0 },
      );
      const app = buildUiApp();
      const headers = { host: 'localhost', 'Content-Type': 'application/json' };
      const post = (expectedRevision: number) =>
        app.request('/api/production', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'review_preview',
            timeline: 'walkthrough',
            expectedRevision,
            fromSec: 17,
            toSec: 20,
          }),
        });
      expect((await post(doc.rev + 1)).status).toBe(422);
      const result = await post(doc.rev);
      expect(result.status).toBe(200);
      const preview = (await result.json()) as {
        playback: string;
        fromSec: number;
        toSec: number;
        bytes: number;
      };
      expect(preview.toSec - preview.fromSec).toBeLessThan(3.5);
      const seek = await app.request(preview.playback, {
        headers: { host: 'localhost', Range: 'bytes=0-127' },
      });
      expect(seek.status).toBe(206);
      expect(seek.headers.get('Content-Range')).toBe(`bytes 0-127/${preview.bytes}`);
      expect((await seek.arrayBuffer()).byteLength).toBe(128);
      expect((await app.request('/api/review-playback/unrelated.mp4', { headers })).status).toBe(
        404,
      );
    } finally {
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);

it('keeps the original source motion and moves only the outer dips through a split and undo', () => {
  const mediaId = 'm_111111111111' as MediaId;
  const comp = emptyComposition();
  const clip = mediaClip({
    id: 'a',
    mediaId,
    startSec: 0,
    sourceInSec: 1,
    sourceOutSec: 5,
    shot: {
      dipInSec: 0.1,
      dipOutSec: 0.2,
      motion: {
        sourceStart: 1,
        sourceEnd: 5,
        from: { scale: 1, x: 0.5, y: 0.5 },
        to: { scale: 1.6, x: 0.6, y: 0.5 },
        ease: 'linear',
      },
    },
  });
  comp.tracks = [{ ...videoTrack({ id: 'picture' }), clips: [clip] }];
  const op = { op: 'splitClip', clipId: 'a', newClipId: 'b', atSec: 2 } as const;
  const split = applyOp(comp, op);
  const [first, second] = (split.tracks[0]?.clips ?? []) as MediaClip[];
  expect(first?.shot).toMatchObject({ dipInSec: 0.1, motion: clip.shot?.motion });
  expect(first?.shot?.dipOutSec).toBeUndefined();
  expect(second?.shot).toMatchObject({ dipOutSec: 0.2, motion: clip.shot?.motion });
  expect(second?.shot?.dipInSec).toBeUndefined();
  expect(applyOps(split, invertOp(comp, op))).toEqual(comp);
});

it.skipIf(!process.env.CI)(
  'keeps captions and decoded audio across an inset angle switch, grade, push and picture-only dip',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'editor-shot-review-'));
    vi.stubEnv('VIDEO_EDITOR_WORKSPACE', dir);
    try {
      const primary = 'm_111111111111' as MediaId;
      const alternate = 'm_222222222222' as MediaId;
      const media = new Map<MediaId, MediaInfo>();
      for (const [id, input, frequency] of [
        [primary, 'testsrc2=s=360x640:r=30', 330],
        [alternate, 'testsrc2=s=640x360:r=30', 440],
      ] as const) {
        const path = join(dir, `${id}.mp4`);
        await runFfmpeg([
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          input,
          '-f',
          'lavfi',
          '-i',
          `sine=f=${frequency}:r=48000`,
          '-t',
          '4.5',
          '-c:v',
          'libx264',
          '-c:a',
          'aac',
          path,
        ]);
        media.set(id, { path, durationSec: 4.5, hasVideo: true, hasAudio: true });
      }
      const baseline = emptyComposition({ width: 360, height: 640, fps: 30 });
      baseline.tracks = [
        {
          ...videoTrack({ id: 'picture' }),
          clips: [
            mediaClip({ id: 'lead', mediaId: primary, startSec: 0, sourceOutSec: 2 }),
            mediaClip({
              id: 'room',
              mediaId: primary,
              startSec: 2,
              sourceInSec: 2,
              sourceOutSec: 4,
              pictureSource: { mediaId: alternate, offsetSec: 0.2 },
            }),
          ],
        },
        {
          ...videoTrack({ id: 'captions' }),
          clips: [
            textClip({
              text: 'Mañana.',
              startSec: 2.2,
              durationSec: 0.6,
              speechAnchor: {
                mediaId: primary,
                originClipId: 'room',
                transcriptId: 'fixture',
                fromIndex: 0,
                toIndex: 1,
                sourceInSec: 2.2,
                sourceOutSec: 2.8,
              },
            }),
          ],
        },
      ];
      const changed = structuredClone(baseline);
      const lead = changed.tracks[0]?.clips[0] as MediaClip;
      const room = changed.tracks[0]?.clips[1] as MediaClip;
      lead.shot = { purpose: 'proof', dipOutSec: 0.2 };
      room.shot = {
        purpose: 'reaction',
        callout: {
          x: 0.3,
          y: 0.35,
          width: 0.4,
          height: 0.3,
          sourceStart: 2,
          sourceEnd: 4,
          color: '#ff00ff',
          cursor: true,
        },
        dipColor: '#14283c',
        viewport: { width: 1, height: 0.4 },
        dipInSec: 0.2,
        motion: {
          sourceStart: 2,
          sourceEnd: 4,
          from: { scale: 1, x: 0.1, y: 0.5 },
          to: { scale: 1.2, x: 0.9, y: 0.5 },
          ease: 'smooth',
        },
      };
      changed.cameraGrades = {
        [alternate]: { brightness: 0.08, contrast: 1, saturation: 0.9, warmth: 0.03, tint: 0 },
      };
      const render = async (comp: typeof changed, name: string) => {
        const output = join(dir, `${name}.mp4`);
        await runPlan(compileTimeline(comp, { media, dir, output, tag: name }), true);
        return output;
      };
      const a = await render(baseline, 'baseline');
      const b = await render(changed, 'graded');
      const audio = async (file: string) =>
        (
          await runFfmpeg([
            '-v',
            'error',
            '-i',
            file,
            '-map',
            '0:a:0',
            '-c:a',
            'pcm_s16le',
            '-f',
            'hash',
            '-hash',
            'sha256',
            '-',
          ])
        ).stdout;
      expect(await audio(b)).toBe(await audio(a));
      await runFfmpeg([
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=blue:s=40x40',
        '-frames:v',
        '1',
        join(dir, 'block.png'),
      ]);
      await writeFile(
        join(dir, 'kit.json'),
        JSON.stringify({
          version: 1,
          logo: 'block.png',
          mark: 'block.png',
          ink: '#f1f2f3',
          ground: '#101112',
          accent: '#2759be',
        }),
      );
      const branded = applyOps(
        changed,
        await planBrandKit(changed, {
          path: 'kit.json',
          title: 'Example',
          entrance: 'slide',
          transitionSec: 0.12,
          endCard: false,
        }),
      );
      expect(branded.graphics?.[1]).toMatchObject({
        startSec: 0.16,
        entrance: 'slide',
        color: '#f1f2f3',
      });
      expect(branded.tracks[0]?.clips[0]).toMatchObject({
        shot: { dipOutSec: 0.12, dipColor: '#2759be' },
      });
      expect(branded.tracks[0]?.clips[1]).toMatchObject({
        shot: { dipInSec: 0.12, callout: room.shot.callout },
      });
      const brandedFile = await render(branded, 'branded');
      expect(await audio(brandedFile)).toBe(await audio(a));
      await runPlan(
        buildFrameAtPlan(
          branded,
          { media, dir, output: join(dir, 'slide.jpg'), tag: 'slide' },
          0.22,
        ),
      );
      expect(subtitleCues(changed)).toEqual(subtitleCues(baseline));
      const preview = await renderReviewWindow(changed, 1.8, 2.8, media);
      expect(preview.toSec - preview.fromSec).toBeLessThan(1.5);
      expect(preview.bytes).toBeGreaterThan(1000);
      expect(await renderReviewWindow(changed, 1.8, 2.8, media)).toMatchObject({
        output: preview.output,
        cached: true,
      });
      const altered = structuredClone(changed);
      altered.rev++;
      const newRoom = altered.tracks[0]?.clips[1] as MediaClip;
      newRoom.shot = { ...newRoom.shot, note: 'Look at the audience.' };
      expect(await renderReviewWindow(altered, 1.8, 2.8, media)).toMatchObject({
        output: preview.output,
        cached: true,
        revision: altered.rev,
      });
      newRoom.shot = { ...newRoom.shot, dipInSec: 0.1 };
      expect((await renderReviewWindow(altered, 1.8, 2.8, media)).output).not.toBe(preview.output);
      const brightness = async (file: string, time?: number) => {
        const { stderr } = await runFfmpeg([
          '-v',
          'info',
          ...(time === undefined ? [] : ['-ss', String(time)]),
          '-i',
          file,
          '-frames:v',
          '1',
          '-vf',
          'crop=90:60,signalstats,metadata=print:key=lavfi.signalstats.YAVG',
          '-f',
          'null',
          '-',
        ]);
        return Number(/lavfi\.signalstats\.YAVG=([\d.]+)/.exec(stderr)?.[1]);
      };
      expect(await brightness(b, 2.03)).toBeLessThan((await brightness(b, 2.32)) * 0.7);
      expect(
        Math.abs(
          (await brightness(b, 2.1)) -
            (await brightness(join(dir, preview.output), 2.1 - preview.fromSec)),
        ),
      ).toBeLessThan(10);
      const comparison = await compareCameras(changed, room, 2.4, media);
      expect(comparison.cameras[1]?.atSec).toBeCloseTo(2.6);
      expect(comparison.cameras[1]?.before).not.toEqual(comparison.cameras[1]?.after);
      const snap = join(dir, 'snap.jpg');
      await runPlan(buildFrameAtPlan(changed, { media, dir, output: snap, tag: 'still' }, 2.15));
      expect((await readFile(snap)).length).toBeGreaterThan(500);
      expect(Math.abs((await brightness(b, 2.15)) - (await brightness(snap)))).toBeLessThan(15);
    } finally {
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
