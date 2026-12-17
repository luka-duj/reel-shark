import { launchBeats } from './schema.js';

type Selection = {
  launchBeat?: (typeof launchBeats)[number];
  sourceInSec: number;
  sourceOutSec: number;
};

// Allocate whole 30 fps frames. Short sections give their unused time back to
// the others. Never stretch a source or silently drop a selected shot.
function allocate<T extends { capacity: number; weight: number }>(items: T[], total: number) {
  const allocations = items.map((item) => ({ ...item, frames: 0 }));
  for (let frame = 0; frame < total; frame++) {
    let pick: (typeof allocations)[number] | undefined;
    for (const item of allocations) {
      if (item.frames >= item.capacity) continue;
      if (!pick || item.weight / (item.frames + 1) > pick.weight / (pick.frames + 1)) pick = item;
    }
    if (!pick) throw new Error('Select at least 30 seconds of usable footage for an ad.');
    pick.frames++;
  }
  return allocations;
}

const seconds = { hook: 4, demo: 14, difference: 7, close: 5 };
const fps = 30;

export function adCut(ranges: Selection[]) {
  const groups = launchBeats.map((beat) => {
    const shots = ranges
      .filter((range) => range.launchBeat === beat)
      .map((range) => ({
        range,
        weight: 1,
        capacity: Math.floor((range.sourceOutSec - range.sourceInSec) * fps + 0.00001),
      }));
    return {
      shots,
      weight: seconds[beat],
      capacity: shots.reduce((sum, shot) => sum + shot.capacity, 0),
    };
  });
  const ordered = groups.flatMap((group) => group.shots);
  if (
    groups.some((group) => !group.shots.length) ||
    ordered.length !== ranges.length ||
    ordered.some(({ range }, i) => range !== ranges[i])
  ) {
    throw new Error('A 30-second ad needs hook, demo, difference and close ranges in that order.');
  }
  return allocate(groups, 30 * fps).flatMap((group) =>
    allocate(group.shots, group.frames).map(({ range, frames }) => {
      if (!frames) throw new Error('Every ad shot must contain at least one full frame.');
      const length = frames / fps;
      const start = range.launchBeat === 'close' ? range.sourceOutSec - length : range.sourceInSec;
      return {
        sourceInSec: Number(start.toFixed(6)),
        sourceOutSec: Number((start + length).toFixed(6)),
      };
    }),
  );
}
