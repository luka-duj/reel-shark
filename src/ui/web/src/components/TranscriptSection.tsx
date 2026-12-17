import { useCallback, useEffect, useRef, useState } from 'react';
import { productionRequest } from '../lib/production.js';
import { isTimelineId, MAIN_TIMELINE, withTimeline } from '../lib/timelines.js';
import type { Verb } from '../lib/verbs.js';
import type { MediaClip } from '../types.js';
import { Slider } from './FramingSection.js';

/** Mirrors ClipTranscript in src/timeline/transcript.ts. */
interface ClipWord {
  index: number;
  text: string;
  startSec: number;
  endSec: number;
  speaker?: string;
}

interface ClipTranscript {
  words: ClipWord[];
  retakes: { fromIndex: number; toIndex: number; text: string }[];
  reviewWarnings?: { startSec: number; endSec: number; code: 'repeated-phrase' }[];
  transcriptId: string;
  rawTranscriptId?: string;
  reviewRevision?: number;
  revision: number;
  coverage: { sourceDurationSec: number; speechThroughSec: number; audioThroughSec: number } | null;
  candidates: {
    id: string;
    startSec: number;
    endSec: number;
    score: number;
    reasons: string[];
    range: { fromIndex: number; toIndex: number };
  }[];
}

/**
 * Edit a media clip by its words: transcribe on request (the local whisper.cpp
 * is optional, so its setup message shows here when it's missing), click a word
 * to move the playhead, shift-click to select a range, then cut it or make a
 * short of it. Phrases said twice in a row are marked and can all be cut at
 * once. Every cut is one undoable edit through the verb layer.
 */
export function TranscriptSection({
  timeline,
  clip,
  busy,
  nextShortId,
  nextVideoId,
  wideDefault,
  onFullVideo,
  onApply,
  onMakeShort,
  onSeek,
}: {
  /** The timeline the clip is on, which a short is cut from. */
  timeline: string;
  clip: MediaClip;
  busy: boolean;
  /** A name no timeline uses yet, offered for a new short. */
  nextShortId: string;
  nextVideoId: string;
  wideDefault: boolean;
  onFullVideo: (clipId: string) => Promise<void>;
  onApply: (verbs: Verb[]) => Promise<number | null>;
  /** Make a short on timeline `id` and open it; resolves false when that failed. */
  onMakeShort: (id: string, verb: Verb, open?: boolean) => Promise<boolean>;
  onSeek: (sec: number) => void;
}) {
  const [transcript, setTranscript] = useState<ClipTranscript | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [anchor, setAnchor] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  // null until the name is edited, so the offered name follows the timelines.
  const [shortName, setShortName] = useState<string | null>(null);
  const [shortX, setShortX] = useState(0.5);
  const [shortY, setShortY] = useState(0.5);
  const [format, setFormat] = useState<'16:9' | '9:16'>();
  const queryParams = new URLSearchParams(location.search);
  const linkedAspect =
    (queryParams.get('timeline') ?? MAIN_TIMELINE) === timeline &&
    queryParams.get('review') === clip.id
      ? queryParams.get('aspect')
      : null;
  const aspect =
    format ??
    (linkedAspect === '16:9' || linkedAspect === '9:16'
      ? linkedAspect
      : wideDefault
        ? '16:9'
        : '9:16');
  const wide = aspect === '16:9';
  const draftId = wide ? nextVideoId : nextShortId;
  const [fitOverride, setShortFit] = useState<'cover' | 'contain'>();
  const shortFit = fitOverride ?? (wide ? 'contain' : 'cover');
  const [suggesting, setSuggesting] = useState(false);
  const [framingNote, setFramingNote] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [audition, setAudition] = useState<{ id: string; from: number; to: number } | null>(null);
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [adjusted, setAdjusted] = useState<Record<string, { fromIndex: number; toIndex: number }>>(
    {},
  );
  // Set once the transcript has been asked for; `latest` numbers requests so a
  // response for an older clip window is dropped instead of shown.
  const wanted = useRef(false);
  const latest = useRef(0);

  const load = useCallback(
    async (term = '') => {
      wanted.current = true;
      const request = ++latest.current;
      setLoading(true);
      setError(null);
      try {
        const path = `/api/timeline/transcript/${encodeURIComponent(clip.id)}`;
        const source = new URLSearchParams(location.search);
        const settings = new URLSearchParams();
        if (source.get('review') === clip.id) {
          for (const key of [
            'language',
            'minSec',
            'maxSec',
            'limit',
            'scenes',
            'ranking',
            'goal',
          ]) {
            const value = source.get(key);
            if (value) settings.set(key, value);
          }
        }
        if (term) settings.set('query', term);
        const res = await fetch(withTimeline(`${path}?${settings}`, timeline));
        const json = (await res.json()) as ClipTranscript & { error?: string };
        if (request !== latest.current) return;
        if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
        setTranscript(json);
        setSearch(term);
      } catch (err) {
        if (request === latest.current) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (request === latest.current) setLoading(false);
      }
    },
    [clip.id, timeline],
  );

  // A cut or trim changes the clip's window: reload a transcript that was asked
  // for, even one still loading (its response is then dropped as outdated). The
  // old words' times and indices no longer match, so they go until it's back.
  const windowKey = `${clip.startSec}:${clip.sourceInSec}:${clip.sourceOutSec}`;
  useEffect(() => {
    const source = new URLSearchParams(location.search);
    if (windowKey && (wanted.current || source.get('review') === clip.id)) {
      setTranscript(null);
      setAnchor(null);
      setFocus(null);
      setAudition(null);
      setAdjusted({});
      setDecisions({});
      const term = source.get('review') === clip.id ? (source.get('query') ?? '') : '';
      setQuery(term);
      void load(term);
    }
  }, [clip.id, windowKey, load]);

  const from = anchor !== null && focus !== null ? Math.min(anchor, focus) : null;
  const to = anchor !== null && focus !== null ? Math.max(anchor, focus) : null;
  const words = transcript?.words ?? [];
  const retakes = transcript?.retakes ?? [];
  const selectedCount =
    from === null || to === null ? 0 : words.filter((w) => w.index >= from && w.index <= to).length;
  const inRetake = (index: number): boolean =>
    retakes.some((r) => index >= r.fromIndex && index <= r.toIndex);
  const name = shortName ?? draftId;

  const suggestCrop = async (): Promise<void> => {
    const first = words.find((word) => word.index === from);
    const last = words.find((word) => word.index === to);
    if (!first || !last) return;
    setSuggesting(true);
    setFramingNote(null);
    try {
      const response = await fetch(withTimeline('/api/timeline/framing-suggestion', timeline), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clipId: clip.id,
          startSec: first.startSec,
          endSec: last.endSec,
          aspect,
        }),
      });
      const suggestion = (await response.json()) as {
        fit: 'cover' | 'contain';
        x: number;
        y?: number;
        reason: string;
        error?: string;
      };
      if (!response.ok) throw new Error(suggestion.error ?? `HTTP ${response.status}`);
      setShortFit(suggestion.fit);
      setShortX(suggestion.x);
      setShortY(suggestion.y ?? 0.5);
      setFramingNote(suggestion.reason);
    } catch (error) {
      setFramingNote(error instanceof Error ? error.message : String(error));
    } finally {
      setSuggesting(false);
    }
  };

  const makeShort = async (): Promise<void> => {
    if (from === null || to === null || !transcript) return;
    const id = name.trim();
    if (!isTimelineId(id)) {
      setNameError('Name it with lowercase letters, digits and dashes, like best-1.');
      return;
    }
    if (id === MAIN_TIMELINE || id === timeline) {
      setNameError(`Choose a different timeline name from ${id}.`);
      return;
    }
    const made = await onMakeShort(id, {
      verb: 'make_short',
      aspect,
      y: shortY,
      ranges: [
        { clipId: clip.id, fromIndex: from, toIndex: to, transcriptId: transcript.transcriptId },
      ],
      source: timeline,
      sourceRevision: transcript.revision,
      fit: shortFit,
      x: shortX,
    });
    if (made) {
      setAnchor(null);
      setFocus(null);
      setShortName(null);
    }
  };

  const keep = async (id: string, range: { fromIndex: number; toIndex: number }) => {
    if (!transcript) return;
    const made = await onMakeShort(
      draftId,
      {
        verb: 'make_short',
        aspect,
        y: shortY,
        source: timeline,
        sourceRevision: transcript.revision,
        ranges: [{ clipId: clip.id, ...range, transcriptId: transcript.transcriptId }],
        fit: shortFit,
        x: shortX,
      },
      false,
    );
    if (made) setDecisions((old) => ({ ...old, [id]: draftId }));
  };

  const auditionRange = (id: string, range: { fromIndex: number; toIndex: number }) => {
    const first = words.find((word) => word.index === range.fromIndex);
    const last = words.find((word) => word.index === range.toIndex);
    if (first && last) setAudition({ id, from: first.startSec, to: last.endSec });
  };

  return (
    <div className="ci-section">
      <div className="ci-section-title">New draft</div>
      <label className="ci-slider">
        <span className="cap-row-label">Format</span>
        <select
          className="form-input"
          disabled={busy || suggesting}
          value={aspect}
          onChange={(e) => {
            setFormat(e.target.value === '16:9' ? '16:9' : '9:16');
            setShortFit(undefined);
            setShortX(0.5);
            setShortY(0.5);
            setFramingNote(null);
          }}
        >
          <option value="9:16">Short · 9:16</option>
          <option value="16:9">Standard · 16:9</option>
        </select>
      </label>
      {wide && (
        <>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy || loading}
            onClick={() => void onFullVideo(clip.id)}
          >
            Use full clip in 16:9
          </button>
          <p className="form-hint">
            Creates {nextVideoId} from the selected source span with captions from any stored
            transcript. Other tracks and clip effects stay here.
          </p>
        </>
      )}
      <div className="ci-section-title">Transcript</div>
      {error ? <div className="form-error">{error}</div> : null}
      {transcript === null ? (
        <>
          <p className="form-hint">
            Transcribe this clip to cut it by its words. The first time takes a while.
          </p>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy || loading}
            onClick={() => void load()}
          >
            {loading ? 'Transcribing…' : 'Show transcript'}
          </button>
        </>
      ) : words.length === 0 ? (
        <p className="form-hint">No speech found in this clip.</p>
      ) : (
        <>
          <form
            className="ci-transcript-actions"
            onSubmit={(event) => {
              event.preventDefault();
              void load(query.trim());
            }}
          >
            <input
              aria-label="Find highlight by topic"
              className="form-input"
              value={query}
              maxLength={200}
              placeholder="Find a topic"
              onChange={(event) => setQuery(event.target.value)}
            />
            <button
              type="submit"
              className="btn-secondary"
              disabled={suggesting || loading || query.trim().length === 1}
            >
              Search
            </button>
            {search ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={suggesting || loading}
                onClick={() => {
                  setQuery('');
                  void load();
                }}
              >
                Clear search
              </button>
            ) : null}
          </form>
          {search && !transcript.candidates.length ? (
            <p className="form-hint" role="status">
              No matching highlights.
            </p>
          ) : null}
          {transcript.candidates?.length ? (
            <section aria-label="Highlight review queue" className="ci-short-candidates">
              <span className="ci-section-title">Highlights · {aspect}</span>
              {transcript.coverage ? (
                <p className="form-hint">
                  Speech indexed through {(transcript.coverage.speechThroughSec / 60).toFixed(1)}{' '}
                  min. Audio checked through {(transcript.coverage.audioThroughSec / 60).toFixed(1)}{' '}
                  min.
                </p>
              ) : null}
              {transcript.candidates.map((candidate) => {
                const range = adjusted[candidate.id] ?? candidate.range;
                const first = words.findIndex((word) => word.index === range.fromIndex);
                const last = words.findIndex((word) => word.index === range.toIndex);
                const decision = decisions[candidate.id];
                return (
                  <div key={candidate.id} className="ci-review-card">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={suggesting}
                      aria-pressed={
                        from === candidate.range.fromIndex && to === candidate.range.toIndex
                      }
                      title={candidate.reasons.join(' · ')}
                      onClick={() => {
                        setAnchor(candidate.range.fromIndex);
                        setFocus(candidate.range.toIndex);
                        onSeek(candidate.startSec);
                      }}
                    >
                      {(words[first]?.startSec ?? candidate.startSec).toFixed(1)}–
                      {(words[last]?.endSec ?? candidate.endSec).toFixed(1)}s · {candidate.score}
                      /100
                    </button>
                    <p className="form-hint">{candidate.reasons.join(' · ')}</p>
                    {decision ? (
                      <p role="status">
                        {decision === 'rejected' ? 'Rejected' : `Draft saved as ${decision}`}
                      </p>
                    ) : (
                      <div className="ci-transcript-actions">
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => auditionRange(candidate.id, range)}
                        >
                          Play with context
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={first < 1}
                          onClick={() => {
                            let start = first - 1;
                            while (
                              start > 0 &&
                              first - start < 14 &&
                              !/[.!?…]$/u.test(words[start - 1]?.text ?? '')
                            )
                              start--;
                            setAdjusted((old) => ({
                              ...old,
                              [candidate.id]: {
                                ...range,
                                fromIndex: words[start]?.index ?? range.fromIndex,
                              },
                            }));
                            setAudition(null);
                          }}
                        >
                          Extend opening
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={last <= first + 1}
                          onClick={() => {
                            setAdjusted((old) => ({
                              ...old,
                              [candidate.id]: {
                                ...range,
                                toIndex: words[last - 1]?.index ?? range.toIndex,
                              },
                            }));
                            setAudition(null);
                          }}
                        >
                          Tighten ending
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={busy}
                          onClick={() => void keep(candidate.id, range)}
                        >
                          Keep as draft
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => {
                            setDecisions((old) => ({ ...old, [candidate.id]: 'rejected' }));
                            setAudition(null);
                          }}
                        >
                          Reject
                        </button>
                      </div>
                    )}
                    {audition?.id === candidate.id ? (
                      // This local preview plays source footage with the transcript alongside it.
                      // biome-ignore lint/a11y/useMediaCaption: the existing transcript is available immediately below
                      <video
                        controls
                        playsInline
                        autoPlay
                        className="ci-audition"
                        src={withTimeline(
                          `/api/timeline/audition/${encodeURIComponent(clip.id)}?from=${audition.from}&to=${audition.to}&rev=${transcript.revision}`,
                          timeline,
                        )}
                      />
                    ) : null}
                  </div>
                );
              })}
            </section>
          ) : null}
          {transcript.reviewWarnings?.map((warning) => (
            <p key={warning.startSec}>
              <button type="button" onClick={() => onSeek(warning.startSec)}>
                Check repeated phrase at {warning.startSec.toFixed(2)}s
              </button>
            </p>
          ))}
          <div className="ci-transcript">
            {words.map((w) => {
              const selected = from !== null && to !== null && w.index >= from && w.index <= to;
              const cls = `ci-word${selected ? ' is-selected' : inRetake(w.index) ? ' is-retake' : ''}`;
              return (
                <button
                  type="button"
                  key={w.index}
                  className={cls}
                  disabled={suggesting}
                  title={`${w.startSec.toFixed(2)}s${w.speaker ? ` · ${w.speaker}` : ''}`}
                  onClick={(e) => {
                    if (e.shiftKey && anchor !== null) {
                      setFocus(w.index);
                    } else {
                      setAnchor(w.index);
                      setFocus(w.index);
                    }
                    onSeek(w.startSec);
                  }}
                >
                  {w.text}
                </button>
              );
            })}
          </div>
          {from !== null &&
            from === to &&
            transcript.rawTranscriptId &&
            transcript.reviewRevision !== undefined && (
              <SourceWordReview
                key={`${from}-${transcript.reviewRevision}`}
                word={words.find(({ index }) => index === from)}
                save={async (text) => {
                  await productionRequest({
                    action: 'source_review',
                    timeline,
                    clipId: clip.id,
                    rawTranscriptId: transcript.rawTranscriptId,
                    expectedReviewRevision: transcript.reviewRevision,
                    words: [{ index: from, text }],
                  });
                  setAdjusted({});
                  setDecisions({});
                  await load(search);
                }}
              />
            )}
          {retakes.length > 0 ? (
            <p className="ci-retake-note">
              {retakes.length === 1 ? '1 repeated take' : `${retakes.length} repeated takes`} found:
              “{retakes[0]?.text}”
            </p>
          ) : null}
          <div className="ci-transcript-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={busy || loading || suggesting || from === null || to === null}
              onClick={async () => {
                if (from === null || to === null) return;
                const applied = await onApply([
                  {
                    verb: 'cut_words',
                    clipId: clip.id,
                    fromIndex: from,
                    toIndex: to,
                    transcriptId: transcript.transcriptId,
                  },
                ]);
                if (applied !== null) {
                  setAnchor(null);
                  setFocus(null);
                }
              }}
            >
              {selectedCount > 0
                ? `Cut ${selectedCount} selected word${selectedCount === 1 ? '' : 's'}`
                : 'Cut selected words'}
            </button>
            {retakes.length > 0 ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy || loading || suggesting}
                onClick={() =>
                  void onApply([
                    {
                      verb: 'remove_retakes',
                      clipId: clip.id,
                      transcriptId: transcript.transcriptId,
                    },
                  ])
                }
              >
                Remove repeated takes
              </button>
            ) : null}
          </div>
          {selectedCount > 0 ? (
            <div className="ci-short">
              <label className="ci-slider">
                <span className="cap-row-label">Draft</span>
                <input
                  className="form-input ci-short-name"
                  value={name}
                  aria-label="Name of the new draft"
                  spellCheck={false}
                  onChange={(e) => {
                    setShortName(e.target.value);
                    setNameError(null);
                  }}
                />
              </label>
              <label className="ci-slider">
                <span className="cap-row-label">Framing</span>
                <select
                  className="form-input"
                  disabled={suggesting}
                  value={shortFit}
                  onChange={(event) => {
                    setShortFit(event.target.value === 'contain' ? 'contain' : 'cover');
                    setFramingNote(null);
                  }}
                >
                  <option value="cover">Fill {aspect}</option>
                  <option value="contain">Keep full picture</option>
                </select>
              </label>
              {shortFit === 'cover' && !suggesting ? (
                <>
                  <Slider
                    label="Left–right"
                    value={shortX}
                    min={0}
                    max={1}
                    step={0.01}
                    onChange={setShortX}
                    percent
                  />
                  <Slider
                    label="Top–bottom"
                    value={shortY}
                    min={0}
                    max={1}
                    step={0.01}
                    onChange={setShortY}
                    percent
                  />
                </>
              ) : null}
              <button
                type="button"
                className="btn-secondary"
                disabled={busy || loading || suggesting}
                onClick={() => void suggestCrop()}
              >
                {suggesting ? 'Checking framing…' : 'Suggest framing'}
              </button>
              {framingNote ? (
                <p className="form-hint" role="status">
                  {framingNote}
                </p>
              ) : null}
              {nameError ? <div className="form-error">{nameError}</div> : null}
              <button
                type="button"
                className="btn-primary"
                disabled={busy || loading || suggesting}
                onClick={() => void makeShort()}
              >
                Make {wide ? 'video' : 'short'} from {selectedCount} word
                {selectedCount === 1 ? '' : 's'}
              </button>
              <p className="form-hint">
                Opens a separate {aspect} draft with captions and a −14 LUFS target. Undo there to
                remove the edit.
              </p>
            </div>
          ) : null}
          <p className="form-hint">
            Click a word to move the playhead; shift-click to select a range. Undo restores.
          </p>
        </>
      )}
    </div>
  );
}

function SourceWordReview({
  word,
  save,
}: {
  word: ClipWord | undefined;
  save: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState(word?.text ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (!word) return null;
  return (
    <form
      className="ci-transcript-actions"
      onSubmit={(event) => {
        event.preventDefault();
        setPending(true);
        setError('');
        void save(text)
          .catch((err: Error) => setError(err.message))
          .finally(() => setPending(false));
      }}
    >
      <label>
        Correct source word{' '}
        <input required value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <button type="submit" disabled={pending || text.trim() === word.text}>
        Save correction
      </button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
