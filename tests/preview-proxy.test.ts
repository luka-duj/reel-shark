import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { probe } from '../src/ffmpeg/probe.js';
import { emptyComposition } from '../src/timeline/composition.js';
import { textClip, videoTrack } from '../src/timeline/ops.js';
import { previewCanvas } from '../src/timeline/preview-proxy.js';
import { renderReviewWindow } from '../src/timeline/shot-review.js';

it('scales caption size and margins without changing the original or upscaling', () => {
  const doc = emptyComposition({ width: 1080, height: 1920, fps: 30 });
  const track = videoTrack({ id: 'titles' });
  track.clips.push(textClip({ id: 'a', startSec: 2, durationSec: 3, text: 'Hello' }));
  doc.tracks.push(track);
  const before = structuredClone(doc);
  const preview = previewCanvas(doc, true);
  expect(preview.doc).toMatchObject({ width: 540, height: 960, fps: 30 });
  expect(preview.doc.tracks[0]?.clips[0]).toMatchObject({
    startSec: 2,
    durationSec: 3,
    style: { fontSize: 24, margin: { x: 20, y: 20 } },
  });
  expect(doc).toEqual(before);
  expect(previewCanvas(doc).doc).toBe(doc);
  expect(previewCanvas(preview.doc, true).doc).toBe(preview.doc);
});

it.skipIf(!process.env.CI)(
  'renders and caches proxy and full windows separately at the same clock',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'review-window-'));
    vi.stubEnv('VIDEO_EDITOR_WORKSPACE', dir);
    try {
      const doc = emptyComposition({ width: 1920, height: 1080, fps: 24 });
      const track = videoTrack({ id: 'titles' });
      track.clips.push(textClip({ id: 'a', startSec: 0, durationSec: 1, text: 'Playback' }));
      doc.tracks.push(track);
      const render = (proxy: boolean) => renderReviewWindow(doc, 0, 1, new Map(), proxy);
      const low = await render(true);
      const full = await render(false);
      expect(low.output).not.toBe(full.output);
      expect(low).toMatchObject({ proxy: true, cached: false });
      expect(full).toMatchObject({ proxy: false, cached: false });
      expect(await render(true)).toMatchObject({ cached: true, output: low.output });
      expect(await render(false)).toMatchObject({ cached: true, output: full.output });
      for (const [item, width, height] of [
        [low, 960, 540],
        [full, 1920, 1080],
      ] as const) {
        const info = await probe(join(dir, item.output));
        expect(info.video).toMatchObject({ width, height, fps: 24 });
        expect(Math.abs(info.durationSec - 1)).toBeLessThanOrEqual(1 / 24);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  },
  60000,
);
