import { useRef, useState } from 'react';
import { type NoteReview, type ReviewNote, reviewQueue } from '../lib/review-notes.js';

export function ReviewNotes({
  notes,
  reviews,
  revision,
  duration,
  playhead,
  busy,
  onSeek,
  onSave,
}: {
  notes: ReviewNote[];
  reviews?: NoteReview[];
  revision: number;
  duration: number;
  playhead: number;
  busy: boolean;
  onSeek: (time: number) => void;
  onSave: (request: object, after?: () => void) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const [visited, setVisited] = useState(new Set<string>());
  const list = useRef<HTMLUListElement>(null);
  const { entries, open, current, next } = reviewQueue(
    notes,
    revision,
    duration,
    playhead,
    selected,
  );
  const missed = open.filter((note) => !visited.has(note.id)).length;
  const latest = reviews?.at(-1);
  function visit(item: (typeof entries)[number]) {
    setSelected(item.id);
    setVisited((previous) => new Set(previous).add(item.id));
    onSeek(item.target);
    list.current?.children[entries.indexOf(item)]?.scrollIntoView({ block: 'nearest' });
  }
  if (!entries.length) return null;
  return (
    <section aria-label="Review notes">
      <div className="social-controls">
        <button type="button" disabled={!next || busy} onClick={() => next && visit(next)}>
          Next unresolved
        </button>
        <span role="status">
          {open.length} open · {missed} unvisited this pass
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            onSave({ action: 'finish_note_review', visitedIds: [...visited] }, () => {
              setVisited(new Set());
              setSelected(undefined);
            })
          }
        >
          Finish note review
        </button>
      </div>
      {latest && (
        <p>
          Last pass on revision {latest.revision} · {latest.missed} of {latest.open} open notes
          missed
        </p>
      )}
      <ul className="social-findings" ref={list}>
        {entries.map((item) => (
          <li key={item.id} aria-current={current?.id === item.id}>
            <button type="button" onClick={() => visit(item)}>
              {item.atSec.toFixed(2)}s
            </button>{' '}
            {current?.id === item.id && <strong>Current · </strong>}
            {item.text} {item.stale && <strong>Stale · revision {item.revision} </strong>}
            {item.beyondEnd && <strong>Past current end · jumps to end </strong>}
            {!item.open && <span>Resolved </span>}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onSave(
                  { action: item.open ? 'resolve_comment' : 'reopen_comment', id: item.id },
                  () => {
                    if (!item.open) {
                      setVisited((previous) => {
                        const updated = new Set(previous);
                        updated.delete(item.id);
                        return updated;
                      });
                    }
                  },
                )
              }
            >
              {item.open ? 'Resolve' : 'Reopen'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
