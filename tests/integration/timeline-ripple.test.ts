import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildPreviewFrameArgs } from '../../src/ffmpeg/args/preview.js';
import { runFfmpeg } from '../../src/ffmpeg/run.js';
import { buildFrameAtPlan, compileTimeline } from '../../src/timeline/compile.js';
import { CompositionSchema } from '../../src/timeline/composition.js';
import { groupOperation } from '../../src/timeline/group-edit.js';
import { applyOp } from '../../src/timeline/ops.js';
import { runPlan } from '../../src/timeline/run-plan.js';

it.skipIf(process.env.CI !== 'true')(
  'closes a picture gap and preserves bilingual captions, overlapping cues and transition timing',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ripple-preview-'));
    const path = join(dir, 'tone.wav');
    const mediaId = 'm_aaaaaaaaaaaa';
    await runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=500:duration=3:sample_rate=48000', path]);
    const media = new Map([[mediaId, { path, hasAudio: true, hasVideo: false, durationSec: 3 }]]);
    const source = CompositionSchema.parse({
      version: 1,
      width: 320,
      height: 180,
      fps: 30,
      tracks: [
        {
          id: 'picture',
          kind: 'video',
          clips: [
            {
              id: 'lead',
              kind: 'color',
              color: 'red',
              startSec: 0,
              durationSec: 1,
              groupId: 'intro',
            },
            { id: 'light', kind: 'color', color: 'white', startSec: 2, durationSec: 1 },
            { id: 'dark', kind: 'color', color: 'black', startSec: 3, durationSec: 1 },
          ],
          transitions: [{ afterClipId: 'light', durationSec: 0.2 }],
        },
        {
          id: 'audio',
          kind: 'audio',
          clips: [
            {
              id: 'linked',
              kind: 'media',
              mediaId,
              sourceOutSec: 2,
              startSec: 0,
              groupId: 'intro',
            },
          ],
        },
        {
          id: 'titles',
          kind: 'video',
          clips: [
            {
              id: 'en',
              kind: 'text',
              text: 'Hello',
              startSec: 2.25,
              durationSec: 0.5,
              style: { anchor: 'top-center', fontSize: 18, color: 'black' },
            },
            {
              id: 'es',
              kind: 'text',
              text: 'Hola',
              startSec: 2.25,
              durationSec: 0.5,
              style: { anchor: 'bottom-center', fontSize: 18, color: 'black' },
            },
          ],
        },
      ],
      soundCues: [
        { id: 'one', mediaId, startSec: 2.25, durationSec: 0.5 },
        { id: 'two', mediaId, startSec: 2.5, durationSec: 0.5 },
      ],
    });
    const doc = applyOp(
      source,
      groupOperation(source, { verb: 'ripple_delete', clipId: 'lead', revision: 0 }),
    );
    const output = join(dir, 'cut.mp4');
    const plan = compileTimeline(doc, { dir, media, output });
    expect(plan.durationSec).toBeCloseTo(1.8);
    await runPlan(plan, true);
    const { stderr } = await runFfmpeg([
      '-i',
      output,
      '-af',
      'silencedetect=noise=-50dB:d=0.12',
      '-f',
      'null',
      '-',
    ]);
    expect(Math.abs(Number(/silence_end: ([\d.]+)/.exec(stderr)?.[1]) - 0.25)).toBeLessThan(1 / 30);
    expect(
      Math.abs(Number([...stderr.matchAll(/silence_start: ([\d.]+)/g)].at(-1)?.[1]) - 1),
    ).toBeLessThan(1 / 30);
    for (const atSec of [0.5, 0.9, 1.5]) {
      const preview = join(dir, `preview-${atSec}.jpg`);
      const exported = join(dir, `export-${atSec}.jpg`);
      await runPlan(buildFrameAtPlan(doc, { dir, media, output: preview }, atSec), true);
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
      expect(psnr === 'inf' || Number(psnr) > 40).toBe(true);
    }
  },
  60000,
);
