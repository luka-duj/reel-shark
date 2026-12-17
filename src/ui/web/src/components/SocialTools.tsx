import { useEffect, useState } from 'react';
import { withTimeline } from '../lib/timelines.js';
import type { Verb } from '../lib/verbs.js';
import type { Composition, Graphic, TextClip } from '../types.js';
import { SoundPanel } from './SoundPanel.js';

type SubtitleMode = 'burn' | 'srt' | 'both';
type Finding = { code: string; message: string; atSec?: number; id?: string };
type Catalog = { profiles: Record<string, { label: string }>; checkedOn: string };
type Check = { warnings: Finding[]; blockers: Finding[] };

async function json<T>(url: string, body?: object): Promise<T> {
  const res = await fetch(
    url,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const result = await res.json();
  if (!res.ok) throw new Error(result.error ?? 'Request failed');
  return result as T;
}

export function SocialTools({
  timeline,
  comp,
  busy,
  onApply,
  onSeek,
  playhead,
  profile,
  onProfile,
  onCoverPreview,
  onExport,
}: {
  timeline: string;
  comp: Composition;
  busy: boolean;
  playhead: number;
  profile: string;
  onApply: (verbs: Verb[]) => Promise<number | null>;
  onSeek: (sec: number) => void;
  onProfile: (profile: string) => void;
  onCoverPreview: () => void;
  onExport: (profile: string, subtitles: SubtitleMode) => Promise<void>;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [mode, setMode] = useState<SubtitleMode>('burn');
  const [feed, setFeed] = useState(false);
  const [path, setPath] = useState('');
  const [title, setTitle] = useState('');
  const [pngPath, setPngPath] = useState('');
  const [callout, setCallout] = useState('');
  const [outro, setOutro] = useState(true);
  const [entrance, setEntrance] = useState<Graphic['entrance']>('rise');
  const [transitionSec, setTransitionSec] = useState(0);
  const [status, setStatus] = useState('');
  const url = (s: string) => withTimeline('/api/timeline/' + s, timeline);
  useEffect(() => {
    void json<Catalog>('/api/social-profiles')
      .then(setCatalog)
      .catch((err) => setStatus(String(err)));
  }, []);
  useEffect(() => {
    let active = true;
    setCheck(null);
    if (profile)
      void json<Check>(
        withTimeline(
          '/api/timeline/social-check?profile=' + encodeURIComponent(profile) + '&rev=' + comp.rev,
          timeline,
        ),
      )
        .then((report) => {
          if (active) setCheck(report);
        })
        .catch((err) => {
          if (active) setStatus(String(err));
        });
    return () => {
      active = false;
    };
  }, [profile, timeline, comp.rev]);
  function apply(verbs: Verb[]) {
    setStatus('');
    void onApply(verbs);
  }
  async function sidecar(format: 'srt' | 'cover') {
    setStatus('');
    try {
      const result = await json<{ output: string }>(url('export'), {
        format,
        expectedRevision: comp.rev,
      });
      setStatus(result.output);
    } catch (err) {
      setStatus(String(err));
    }
  }
  return (
    <details className="social-tools">
      <summary>Video finishing</summary>
      <div className="social-controls">
        <label>
          Destination{' '}
          <select value={profile} onChange={(e) => onProfile(e.target.value)}>
            <option value="">Timeline settings</option>
            {Object.entries(catalog?.profiles ?? {}).map(([id, item]) => (
              <option key={id} value={id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        {profile === 'linkedin-feed' && (
          <label>
            <input type="checkbox" checked={feed} onChange={(e) => setFeed(e.target.checked)} /> 4:5
            feed cut
          </label>
        )}
        {profile === 'standard-landscape' && (
          <small>
            1920 × 1080 · 30 fps · −14 LUFS. Apply before styling captions. Review cropping on
            portrait sources.
          </small>
        )}
        <button
          type="button"
          disabled={!profile || busy}
          onClick={() =>
            apply([
              {
                verb: 'apply_social_profile',
                profile,
                feedCrop: profile === 'linkedin-feed' && feed,
              },
            ])
          }
        >
          Apply format
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => apply([{ verb: 'set_cover', atSec: playhead }])}
        >
          Save cover
        </button>
        <button type="button" disabled={comp.coverSec == null} onClick={onCoverPreview}>
          Preview cover crop
        </button>
        <label>
          Subtitles{' '}
          <select value={mode} onChange={(e) => setMode(e.target.value as SubtitleMode)}>
            <option value="burn">Burn in</option>
            <option value="srt">SRT sidecar</option>
            <option value="both">Burn in + SRT</option>
          </select>
        </label>
        <button
          type="button"
          disabled={busy || Boolean(check?.blockers.length)}
          onClick={() => void onExport(profile, mode)}
        >
          Export reviewed revision
        </button>
        <button type="button" disabled={busy} onClick={() => void sidecar('srt')}>
          SRT only
        </button>
        <button
          type="button"
          disabled={busy || comp.coverSec == null}
          onClick={() => void sidecar('cover')}
        >
          Cover JPEG
        </button>
      </div>
      {status && <p role="status">{status}</p>}
      {check && (
        <ul className="social-findings">
          {[...check.blockers, ...check.warnings].map((item) => (
            <li key={item.code + (item.id ?? '')}>
              {item.atSec === undefined ? (
                item.message
              ) : (
                <button type="button" onClick={() => onSeek(item.atSec!)}>
                  {item.atSec.toFixed(2)}s · {item.message}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary>Graphics track</summary>
        <form
          className="social-controls"
          onSubmit={(e) => {
            e.preventDefault();
            apply([
              { verb: 'apply_brand_kit', path, title, endCard: outro, entrance, transitionSec },
            ]);
          }}
        >
          <label>
            Workspace brand kit{' '}
            <input
              required
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="brand/kit.json"
            />
          </label>
          <label>
            Opening title{' '}
            <input required value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Entrance{' '}
            <select
              value={entrance}
              onChange={(e) => setEntrance(e.target.value as Graphic['entrance'])}
            >
              <option value="rise">Rise</option>
              <option value="slide">Slide in sequence</option>
              <option value="fade">Fade</option>
              <option value="none">None</option>
            </select>
          </label>
          <label>
            <input type="checkbox" checked={outro} onChange={(e) => setOutro(e.target.checked)} />{' '}
            End card
          </label>
          <label>
            Brand color at cuts (seconds per side)
            <input
              type="number"
              min={0}
              max={2}
              step="any"
              required
              value={Number.isFinite(transitionSec) ? transitionSec : ''}
              onChange={(e) => setTransitionSec(e.target.valueAsNumber)}
            />
          </label>
          <small>
            Zero keeps existing dips. A positive duration replaces dips at adjacent media cuts.
          </small>
          <button type="submit" disabled={busy}>
            Apply brand kit
          </button>
        </form>
        {(comp.graphics ?? []).map((item) => (
          <GraphicRow
            key={item.id + '-' + comp.rev}
            item={item}
            busy={busy}
            onSeek={onSeek}
            onSave={(updated) =>
              apply([
                {
                  verb: 'set_graphics',
                  graphics: (comp.graphics ?? []).flatMap((graphic) =>
                    graphic.id === item.id ? (updated ? [updated] : []) : [graphic],
                  ),
                },
              ])
            }
          />
        ))}
        <form
          className="social-controls"
          onSubmit={(e) => {
            e.preventDefault();
            apply([
              {
                verb: 'set_graphics',
                graphics: [
                  ...(comp.graphics ?? []),
                  {
                    id: 'callout-' + Date.now(),
                    text: callout,
                    startSec: playhead,
                    durationSec: 2,
                    x: 0.1,
                    y: 0.23,
                    width: 0.68,
                    height: 0.075,
                    entrance,
                  },
                ],
              },
            ]);
          }}
        >
          <label>
            Callout text{' '}
            <input required value={callout} onChange={(e) => setCallout(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Add callout at playhead
          </button>
        </form>
        <form
          className="social-controls"
          onSubmit={(e) => {
            e.preventDefault();
            apply([
              {
                verb: 'set_graphics',
                graphics: [
                  ...(comp.graphics ?? []),
                  {
                    id: 'png-' + Date.now(),
                    path: pngPath,
                    startSec: playhead,
                    durationSec: 2,
                    x: 0.1,
                    y: 0.14,
                    width: 0.25,
                    height: 0.075,
                    entrance,
                  },
                ],
              },
            ]);
          }}
        >
          <label>
            Workspace PNG{' '}
            <input required value={pngPath} onChange={(e) => setPngPath(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Add PNG at playhead
          </button>
        </form>
      </details>
      <SoundPanel comp={comp} playhead={playhead} onApply={apply} onSeek={onSeek} busy={busy} />
      <CueReview comp={comp} timeline={timeline} onApply={apply} onSeek={onSeek} busy={busy} />
    </details>
  );
}

function GraphicRow({
  item,
  busy,
  onSeek,
  onSave,
}: {
  item: Graphic;
  busy: boolean;
  onSeek: (sec: number) => void;
  onSave: (item: Graphic | null) => void;
}) {
  const [start, setStart] = useState(item.startSec);
  const [duration, setDuration] = useState(item.durationSec);
  const [text, setText] = useState(item.text ?? '');
  const [motion, setMotion] = useState(item.entrance);
  const [bounds, setBounds] = useState({
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.height,
  });
  const geometry = [
    ['x', 'Left'],
    ['y', 'Top'],
    ['width', 'Width'],
    ['height', 'Height'],
  ] as const;
  return (
    <form
      className="social-controls"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          ...item,
          ...bounds,
          startSec: start,
          durationSec: duration,
          entrance: motion,
          ...(item.text ? { text } : {}),
        });
      }}
    >
      <button type="button" onClick={() => onSeek(item.startSec)}>
        {item.id}
      </button>
      <label>
        Start{' '}
        <input
          type="number"
          step="0.01"
          min="0"
          value={start}
          onChange={(e) => setStart(e.target.valueAsNumber)}
        />
      </label>
      <label>
        Duration{' '}
        <input
          type="number"
          step="0.01"
          min="0.01"
          value={duration}
          onChange={(e) => setDuration(e.target.valueAsNumber)}
        />
      </label>
      {item.text && (
        <label>
          Text <input required value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      <label>
        Entrance{' '}
        <select value={motion} onChange={(e) => setMotion(e.target.value as Graphic['entrance'])}>
          <option value="none">None</option>
          <option value="fade">Fade</option>
          <option value="rise">Rise</option>
          <option value="slide">Slide</option>
        </select>
      </label>
      <details>
        <summary>Placement</summary>
        {geometry.map(([key, label]) => (
          <label key={key}>
            {label} %{' '}
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              value={Number.isFinite(bounds[key]) ? Math.round(bounds[key] * 1000) / 10 : ''}
              onChange={(e) => setBounds({ ...bounds, [key]: e.target.valueAsNumber / 100 })}
            />
          </label>
        ))}
      </details>
      <button type="submit" disabled={busy}>
        Save
      </button>
      <button type="button" disabled={busy} onClick={() => onSave(null)}>
        Remove graphic
      </button>
    </form>
  );
}

function CueReview({
  comp,
  timeline,
  onApply,
  onSeek,
  busy,
}: {
  comp: Composition;
  timeline: string;
  onApply: (v: Verb[]) => void;
  onSeek: (sec: number) => void;
  busy: boolean;
}) {
  const cues = comp.tracks.flatMap((track) =>
    track.clips.filter(
      (clip): clip is TextClip =>
        clip.kind === 'text' && (Boolean(clip.speechAnchor) || /^captions(?:-|$)/.test(track.id)),
    ),
  );
  const [selected, setSelected] = useState('');
  const cue = cues.find((item) => item.id === selected) ?? cues[0];
  if (!cue) return null;
  return (
    <details>
      <summary>Subtitle review</summary>
      <label>
        Cue{' '}
        <select
          value={cue.id}
          onChange={(e) => {
            setSelected(e.target.value);
            onSeek(cues.find((item) => item.id === e.target.value)?.startSec ?? 0);
          }}
        >
          {cues.map((item) => (
            <option key={item.id} value={item.id}>
              {item.startSec.toFixed(2)}s · {item.text}
              {item.confirmedCaption ? ' ✓' : ''}
            </option>
          ))}
        </select>
      </label>
      <CueEditor
        key={cue.id + '-' + comp.rev}
        comp={comp}
        timeline={timeline}
        cue={cue}
        onApply={onApply}
        busy={busy}
      />
    </details>
  );
}

function CueEditor({
  comp,
  timeline,
  cue,
  onApply,
  busy,
}: {
  comp: Composition;
  timeline: string;
  cue: TextClip;
  onApply: (v: Verb[]) => void;
  busy: boolean;
}) {
  const [text, setText] = useState(cue.text);
  const [start, setStart] = useState(cue.startSec);
  const [duration, setDuration] = useState(cue.durationSec);
  const [play, setPlay] = useState(false);
  const [suggestion, setSuggestion] = useState('');
  const [error, setError] = useState('');
  const [waiting, setWaiting] = useState(false);
  const clip = comp.tracks
    .flatMap((track) => track.clips)
    .find(
      (item) =>
        item.kind === 'media' &&
        (!cue.speechAnchor || item.mediaId === cue.speechAnchor.mediaId) &&
        item.startSec <= cue.startSec + 0.001 &&
        item.startSec + item.sourceOutSec - item.sourceInSec > cue.startSec,
    );
  const end =
    clip?.kind === 'media'
      ? Math.min(
          cue.startSec + cue.durationSec,
          clip.startSec + clip.sourceOutSec - clip.sourceInSec,
        )
      : 0;
  const audition = clip
    ? withTimeline(
        '/api/timeline/audition/' +
          encodeURIComponent(clip.id) +
          '?from=' +
          cue.startSec +
          '&to=' +
          end +
          '&rev=' +
          comp.rev +
          '&exact=1',
        timeline,
      )
    : '';
  async function recheck() {
    if (!clip) return;
    setWaiting(true);
    setError('');
    setSuggestion('');
    try {
      const result = await json<{ text: string; revision: number }>(
        withTimeline('/api/timeline/speech-review', timeline),
        { clipId: clip.id, startSec: cue.startSec, endSec: end, expectedRevision: comp.rev },
      );
      if (result.revision === comp.rev) setSuggestion(result.text);
    } catch (err) {
      setError(String(err));
    } finally {
      setWaiting(false);
    }
  }
  return (
    <>
      <form
        className="social-controls"
        onSubmit={(e) => {
          e.preventDefault();
          onApply([
            {
              verb: 'correct_caption',
              clipId: cue.id,
              text,
              startSec: start,
              durationSec: duration,
            },
          ]);
        }}
      >
        <label>
          Words <textarea required value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <label>
          Start{' '}
          <input
            type="number"
            step="0.01"
            min="0"
            value={start}
            onChange={(e) => setStart(e.target.valueAsNumber)}
          />
        </label>
        <label>
          Duration{' '}
          <input
            type="number"
            step="0.01"
            min="0.01"
            value={duration}
            onChange={(e) => setDuration(e.target.valueAsNumber)}
          />
        </label>
        <button type="submit" disabled={busy}>
          Confirm cue
        </button>
        <button type="button" disabled={!clip} onClick={() => setPlay(!play)}>
          {play ? 'Close playback' : 'Play source cue'}
        </button>
        <button type="button" disabled={!clip || waiting} onClick={() => void recheck()}>
          {waiting ? 'Recognizing…' : 'Recheck speech'}
        </button>
      </form>
      {play && (
        // The text field above displays the cue that is being auditioned.
        // biome-ignore lint/a11y/useMediaCaption: this is playback for reviewing that caption
        <video className="social-audition" src={audition} controls autoPlay />
      )}
      {suggestion && (
        <p>
          Suggested words: {suggestion}{' '}
          <button type="button" onClick={() => setText(suggestion)}>
            Copy to cue
          </button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
