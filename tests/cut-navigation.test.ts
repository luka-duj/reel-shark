import { expect, it } from 'vitest';
import { adjacentCuts } from '../src/ui/web/src/lib/composition.js';
import type { Track } from '../src/ui/web/src/types.js';

function track(kind: Track['kind'], ...windows: [number, number][]): Track {
  return {
    id: kind,
    kind,
    transitions: [],
    clips: windows.map(([startSec, duration], i) => ({
      id: kind + i,
      kind: 'media',
      mediaId: 'source',
      startSec,
      sourceInSec: 3,
      sourceOutSec: 3 + duration,
    })),
  };
}

it('visits trimmed edges across overlapping tracks and gaps in either direction', () => {
  const tracks = [track('video', [6, 2], [1, 2]), track('audio', [2, 2])];
  expect(adjacentCuts(tracks, 1)).toEqual({ previous: 0, next: 2 });
  expect(adjacentCuts(tracks, 3)).toEqual({ previous: 2, next: 4 });
  expect(adjacentCuts(tracks, 5)).toEqual({ previous: 4, next: 6 });
  expect(adjacentCuts(tracks, 9)).toEqual({ previous: 8, next: null });
});

it('skips coincident edges and stops at either end', () => {
  const tracks = [track('video', [0, 0.3], [0.3, 1])];
  expect(adjacentCuts(tracks, 0.1 + 0.2)).toEqual({ previous: 0, next: 1.3 });
  expect(adjacentCuts(tracks, 0).previous).toBeNull();
  expect(adjacentCuts(tracks, 1.3).next).toBeNull();
  expect(adjacentCuts([track('video')], 1)).toEqual({ previous: null, next: null });
});
