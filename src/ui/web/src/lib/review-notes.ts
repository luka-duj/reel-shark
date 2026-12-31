export type ReviewNote = {
  id: string;
  atSec: number;
  revision: number;
  text: string;
  open: boolean;
};

export type NoteReview = { revision: number; date: string; open: number; missed: number };

export function reviewQueue(
  notes: ReviewNote[],
  revision: number,
  duration: number,
  playhead: number,
  selectedId?: string,
) {
  // Keep insertion order for notes at the same timestamp.
  const entries = notes
    .map((note) => ({
      ...note,
      stale: note.revision !== revision,
      beyondEnd: note.atSec > duration,
      target: Math.min(note.atSec, duration),
    }))
    .sort((a, b) => a.atSec - b.atSec);
  const current = entries.findIndex(
    (item) => item.id === selectedId && Math.abs(item.target - playhead) < 1e-7,
  );
  const next = entries.find((item, i) =>
    current < 0 ? item.open && item.target >= playhead : item.open && i > current,
  );
  const open = entries.filter((item) => item.open);
  return { entries, next: next ?? open[0], open, current: entries[current] };
}
