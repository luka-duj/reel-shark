import { useState } from 'react';
import { clipEndSec, clipLabel } from '../lib/composition.js';
import { withTimeline } from '../lib/timelines.js';
import type { Verb } from '../lib/verbs.js';
import type { Clip, Track } from '../types.js';

type Preview = {
  revision: number;
  locks: string[];
  musicFixed: boolean;
  intervals: { startSec: number; endSec: number }[];
  changes: { lane: string; id: string; from: number; end: number; to: number | null }[];
};

export function GroupControls({
  tracks,
  timeline,
  rev,
  clip,
  mediaNames,
  busy,
  onApply,
}: {
  tracks: Track[];
  timeline: string;
  rev: number;
  clip: Clip;
  mediaNames: ReadonlyMap<string, string>;
  busy: boolean;
  onApply: (verbs: Verb[]) => Promise<number | null>;
}) {
  const members = clip.groupId
    ? tracks.flatMap((track) => track.clips.filter((item) => item.groupId === clip.groupId))
    : [clip];
  const [selected, setSelected] = useState([clip.id]);
  const [start, setStart] = useState(String(Math.min(...members.map((item) => item.startSec))));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const disabled = busy || loading;
  async function inspect() {
    setLoading(true);
    setPreview(null);
    setError('');
    try {
      const url = withTimeline(
        `/api/timeline/ripple-preview?clipId=${encodeURIComponent(clip.id)}`,
        timeline,
      );
      const response = await fetch(url, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Preview unavailable.');
      if (result.revision !== rev)
        throw new Error('The timeline changed. Refresh before reviewing.');
      setPreview(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }
  return (
    <details className="ci-section" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="ci-section-title">
        Group and ripple{clip.groupId ? ` · ${members.length} linked` : ''}
      </summary>
      {open && (
        <>
          <p>
            Group clips to move or ripple delete together. Other edits affect only the selected
            clip.
          </p>
          <div style={{ maxHeight: 210, overflow: 'auto' }}>
            {tracks.map((track) => (
              <div key={track.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={!!track.rippleLocked}
                    disabled={disabled}
                    onChange={(event) =>
                      onApply([
                        { verb: 'ripple_lock', trackId: track.id, locked: event.target.checked },
                      ])
                    }
                  />
                  Lock {track.id} for group and ripple edits
                </label>
                {track.clips.map((item) => {
                  if (clip.groupId && item.groupId !== clip.groupId) return null;
                  return (
                    <label key={item.id} style={{ display: 'block' }}>
                      <input
                        type="checkbox"
                        checked={clip.groupId ? true : selected.includes(item.id)}
                        disabled={
                          disabled || !!item.groupId || item.id === clip.id || track.rippleLocked
                        }
                        onChange={(event) =>
                          setSelected(
                            event.target.checked
                              ? [...selected, item.id]
                              : selected.filter((id) => id !== item.id),
                          )
                        }
                      />
                      {item.startSec.toFixed(2)}–{clipEndSec(item).toFixed(2)}s ·{' '}
                      {clipLabel(item, mediaNames)}
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
          {clip.groupId ? (
            <>
              <label className="form-field">
                Group start (s)
                <input
                  type="number"
                  min="0"
                  step="any"
                  className="form-input"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <button
                className="btn-secondary"
                type="button"
                disabled={disabled || !start || Number(start) < 0}
                onClick={() =>
                  onApply([{ verb: 'move_group', clipId: clip.id, startSec: Number(start) }])
                }
              >
                Move group
              </button>
              <button
                className="btn-secondary"
                type="button"
                disabled={disabled}
                onClick={() => onApply([{ verb: 'ungroup', clipId: clip.id }])}
              >
                Ungroup
              </button>
            </>
          ) : (
            <button
              className="btn-secondary"
              type="button"
              disabled={disabled || selected.length < 2}
              onClick={() => onApply([{ verb: 'group_clips', clipIds: selected }])}
            >
              Group clips
            </button>
          )}
          <p>
            Close the selected {clip.groupId ? 'group’s intervals' : 'clip’s interval'} across
            unlocked tracks. Captions, graphics and sound cues inside the cut are removed.
          </p>
          <button
            className="btn-secondary"
            type="button"
            disabled={disabled || selected.length > 1}
            onClick={inspect}
          >
            Preview ripple delete
          </button>
          {error && <p role="alert">{error}</p>}
          {preview && (
            <>
              <p>
                Remove{' '}
                {preview.intervals
                  .map((item) => `${item.startSec.toFixed(3)}–${item.endSec.toFixed(3)}s`)
                  .join(', ')}
              </p>
              {preview.locks.length > 0 && <p>Fixed tracks · {preview.locks.join(', ')}</p>}
              {preview.musicFixed && <p>The music bed stays in place.</p>}
              <ul style={{ maxHeight: 180, overflow: 'auto' }}>
                {preview.changes.map((item) => (
                  <li key={`${item.lane}:${item.id}`}>
                    {item.lane} · {item.id} · {item.from.toFixed(3)}–{item.end.toFixed(3)}s →{' '}
                    {item.to === null ? 'remove' : `${item.to.toFixed(3)}s`}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn-primary"
                disabled={disabled || selected.length > 1}
                onClick={() =>
                  onApply([{ verb: 'ripple_delete', clipId: clip.id, revision: preview.revision }])
                }
              >
                Apply ripple delete
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={disabled}
                onClick={() => setPreview(null)}
              >
                Cancel
              </button>
            </>
          )}
        </>
      )}
    </details>
  );
}
