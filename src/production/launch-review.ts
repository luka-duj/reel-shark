import { launchBeats } from './schema.js';

type Shot = { beat?: (typeof launchBeats)[number]; atSec: number };

// Use resolved timeline boundaries so word selections and second ranges agree.
export function launchReview(
  shots: Shot[],
  durationSec: number,
  variant: 'full' | 'ad30' = 'full',
) {
  if (!shots.some((shot) => shot.beat)) return;
  const sections: { beat: NonNullable<Shot['beat']>; fromSec: number; toSec: number }[] = [];
  for (const [index, shot] of shots.entries()) {
    if (!shot.beat)
      throw new Error(`Set launchBeat on range ${index + 1} or omit it from all ranges.`);
    const toSec = shots[index + 1]?.atSec ?? durationSec;
    const previous = sections.at(-1);
    if (previous?.beat === shot.beat) previous.toSec = toSec;
    else sections.push({ beat: shot.beat, fromSec: shot.atSec, toSec });
  }
  const notes: { atSec: number; message: string }[] = [];
  if (variant === 'full' && (durationSec < 60 || durationSec > 95))
    notes.push({ atSec: 0, message: 'Aim for 60–95 seconds for a full launch video.' });
  for (const beat of launchBeats) {
    if (!sections.some((section) => section.beat === beat))
      notes.push({ atSec: 0, message: `Missing ${beat} section.` });
  }
  for (const [i, section] of sections.entries()) {
    const { beat, fromSec: atSec, toSec } = section;
    const prior = sections[i - 1];
    if (prior && launchBeats.indexOf(beat) < launchBeats.indexOf(prior.beat))
      notes.push({
        atSec,
        message: 'Check the order. Aim for hook, demo, difference, then close.',
      });
    if (beat === 'hook' && toSec > 8)
      notes.push({ atSec, message: 'Show the product by the eight-second mark.' });
    const length = Math.round((toSec - atSec) * 1e6) / 1e6;
    if (variant === 'full' && beat === 'close' && (length < 10 || length > 15))
      notes.push({ atSec, message: 'Allow 10–15 seconds for the offer and next step.' });
  }
  return { sections, notes };
}
