import { expect, it } from 'vitest';
import { adCut } from '../src/production/ad-cut.js';
import { launchBeats, ProductionRequest } from '../src/production/schema.js';
import { ShotSchema } from '../src/timeline/shot.js';

const ranges = launchBeats.map((launchBeat, i) => ({
  launchBeat,
  sourceInSec: i * 40,
  sourceOutSec: i * 40 + 35,
}));

it('builds a 900-frame ad from the same four ranges and retains the end of the offer', () => {
  expect(adCut(ranges)).toEqual([
    { sourceInSec: 0, sourceOutSec: 4 },
    { sourceInSec: 40, sourceOutSec: 54 },
    { sourceInSec: 80, sourceOutSec: 87 },
    { sourceInSec: 150, sourceOutSec: 155 },
  ]);
});

it('redistributes short sections and keeps every selected shot inside the supplied bounds', () => {
  const [hook, demo] = ranges;
  if (!hook || !demo) throw new Error('Missing fixture');
  const sources = [
    { ...hook, sourceOutSec: 1.04 },
    { ...demo, sourceOutSec: 40.16 },
    { ...demo, sourceInSec: 43.1 },
    ...ranges.slice(2),
  ];
  const cut = adCut(sources);
  expect(cut).toHaveLength(5);
  let frames = 0;
  for (const [i, shot] of cut.entries()) {
    const source = sources[i];
    if (!source) throw new Error('Unexpected extra shot');
    expect(shot.sourceInSec).toBeGreaterThanOrEqual(source.sourceInSec);
    expect(shot.sourceOutSec).toBeLessThanOrEqual(source.sourceOutSec);
    const length = (shot.sourceOutSec - shot.sourceInSec) * 30;
    expect(length).toBeCloseTo(Math.round(length), 4);
    expect(length).toBeGreaterThan(0);
    frames += Math.round(length);
  }
  expect(frames).toBe(900);
});

it('rejects short footage, missing or unordered beats and invalid callout geometry', () => {
  expect(() => adCut(ranges.map((r) => ({ ...r, sourceInSec: 0, sourceOutSec: 7 })))).toThrow(
    '30 seconds',
  );
  expect(() => adCut(ranges.slice(1))).toThrow('order');
  expect(() => adCut([...ranges].reverse())).toThrow('order');
  const box = { x: 0.9, y: 0.5, width: 0.2, height: 0.3 };
  expect(ShotSchema.safeParse({ callout: { ...box, sourceStart: 0, sourceEnd: 1 } }).success).toBe(
    false,
  );
  expect(
    ShotSchema.safeParse({ callout: { ...box, x: 0, sourceStart: 1, sourceEnd: 1 } }).success,
  ).toBe(false);
  expect(ShotSchema.safeParse({ dipColor: 'red,scale=2:2' }).success).toBe(false);
  expect(
    ProductionRequest.safeParse({
      action: 'preview_assembly',
      timeline: 'ad',
      aspect: '16:9',
      variant: 'ad30',
      ranges: [
        {
          timeline: 'source',
          expectedRevision: 1,
          clipId: 'picture',
          selection: { unit: 'seconds', from: 0, to: 10 },
          callout: box,
        },
      ],
    }).success,
  ).toBe(false);
});
