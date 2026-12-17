import { expect, it } from 'vitest';
import { launchReview } from '../src/production/launch-review.js';

it('keeps ordinary cuts free of launch advice and catches partial labels', () => {
  expect(launchReview([{ atSec: 0 }], 5)).toBeUndefined();
  expect(() => launchReview([{ atSec: 0 }, { beat: 'demo', atSec: 2 }], 5)).toThrow('range 1');
});

it('groups adjacent shots and accepts pacing boundaries', () => {
  for (const [duration, close] of [
    [60, 50],
    [95, 80],
  ] as const) {
    const review = launchReview(
      [
        { beat: 'hook', atSec: 0 },
        { beat: 'demo', atSec: 8 },
        { beat: 'demo', atSec: 20 },
        { beat: 'difference', atSec: 40 },
        { beat: 'close', atSec: close },
      ],
      duration,
    );
    expect(review?.notes).toEqual([]);
    expect(review?.sections[1]).toEqual({ beat: 'demo', fromSec: 8, toSec: 40 });
  }
});

it('locates pacing, missing beat and sequence problems without reordering', () => {
  const review = launchReview(
    [
      { beat: 'hook', atSec: 0 },
      { beat: 'close', atSec: 9 },
      { beat: 'demo', atSec: 12 },
    ],
    100,
  );
  expect(review?.notes).toMatchObject([
    { atSec: 0, message: expect.stringContaining('60–95') },
    { atSec: 0, message: expect.stringContaining('difference') },
    { atSec: 0, message: expect.stringContaining('eight') },
    { atSec: 9, message: expect.stringContaining('10–15') },
    { atSec: 12, message: expect.stringContaining('order') },
  ]);
});
