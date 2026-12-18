import { useEffect, useState } from 'react';
import { productionRequest } from '../lib/production.js';

type Rights = 'pending' | 'cleared' | 'restricted';
type Project = {
  id: string;
  rev: number;
  title: string;
  brief: { profile: string };
  direction?: { timeline: string; revision: number; reviewer: string };
  sources: { timeline: string; clipId: string; title: string; rights: Rights }[];
  drafts: {
    timeline: string;
    title: string;
    decision: 'review' | 'keep' | 'pass';
    rights: Rights;
    handoff?: { profile: string };
    approval?: { revision: number; reviewer: string };
    notes: { id: string; revision: number; atSec: number; text: string; open: boolean }[];
  }[];
};
type Finding = { message: string; code: string; atSec?: number };
type Size = { width: number; height: number };
type ShotCheck = {
  clipId: string;
  atSec: number;
  purpose?: string;
  geometry: {
    view: string;
    source: Size;
    crop: Size;
    display: Size;
    scaleX: number;
    scaleY: number;
  }[];
};
type ReviewPlayback = {
  timeline: string;
  revision: number;
  fromSec: number;
  toSec: number;
  playback: string;
};
const dimensions = ({ width, height }: Size) => `${width} × ${height}`;
type Preview = {
  timeline: string;
  clipId: string;
  reviewPath?: string;
  error?: string;
  candidates?: unknown[];
};

export function ProductionPanel({
  timeline,
  rev,
  duration,
  clipId,
  playhead,
  profile,
  onSeek,
}: {
  timeline: string;
  rev: number;
  duration: number;
  clipId?: string;
  playhead: number;
  profile: string;
  onSeek: (time: number) => void;
}) {
  const [available, setAvailable] = useState<string[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [id, setId] = useState('');
  const [title, setTitle] = useState('');
  const [viewer, setViewer] = useState('');
  const [outcome, setOutcome] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [note, setNote] = useState('');
  const [delivery, setDelivery] = useState('');
  const [subtitles, setSubtitles] = useState('both');
  const [rights, setRights] = useState<Rights>('pending');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [check, setCheck] = useState<{
    timeline: string;
    rev: number;
    blockers: string[];
    findings: Finding[];
    shots: ShotCheck[];
  } | null>(null);
  const [playback, setPlayback] = useState<ReviewPlayback | null>(null);
  const quality = check?.timeline === timeline && check.rev === rev ? check : null;
  const draft = project?.drafts.find((item) => item.timeline === timeline);
  useEffect(() => {
    void productionRequest<{ projects: string[] }>({ action: 'list' })
      .then((result) => setAvailable(result.projects))
      .catch(() => undefined);
  }, []);
  function run(action: () => Promise<void>) {
    setStatus('');
    setBusy(true);
    void action()
      .catch((error: Error) => setStatus(error.message))
      .finally(() => setBusy(false));
  }
  async function mutate(request: object) {
    if (!project) return;
    setProject(
      await productionRequest<Project>({
        project: project.id,
        expectedProjectRevision: project.rev,
        ...request,
      }),
    );
  }
  function audition(fromSec: number, toSec: number) {
    run(async () =>
      setPlayback({
        timeline,
        ...(await productionRequest<Omit<ReviewPlayback, 'timeline'>>({
          action: 'review_preview',
          timeline,
          expectedRevision: rev,
          fromSec,
          toSec,
        })),
      }),
    );
  }
  return (
    <details className="social-tools">
      <summary>Production project</summary>
      <div className="social-controls">
        <label>
          Open project
          <select
            value={project?.id ?? ''}
            disabled={busy}
            onChange={(event) => {
              const chosen = event.target.value;
              setPreviews([]);
              if (!chosen) {
                setProject(null);
                return;
              }
              run(async () =>
                setProject(await productionRequest<Project>({ action: 'show', project: chosen })),
              );
            }}
          >
            <option value="">Choose a project</option>
            {available.map((entry) => (
              <option key={entry}>{entry}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            run(async () =>
              setCheck({
                timeline,
                rev,
                ...(await productionRequest<{
                  blockers: string[];
                  findings: Finding[];
                  shots: ShotCheck[];
                }>({
                  action: 'quality',
                  timeline,
                  expectedRevision: rev,
                  profile: profile || undefined,
                })),
              }),
            )
          }
        >
          Check current draft
        </button>
        <button
          type="button"
          disabled={busy || duration === 0}
          onClick={() => audition(Math.max(0, playhead - 3), Math.min(duration, playhead + 3))}
        >
          Play around cut
        </button>
        <button
          type="button"
          disabled={busy || duration === 0}
          onClick={() => audition(Math.max(0, duration - 10), duration)}
        >
          Play ending
        </button>
      </div>
      {playback?.revision === rev && playback.timeline === timeline && (
        <div className="draft-playback">
          {/* biome-ignore lint/a11y/useMediaCaption: Playback already has the timeline's reviewed captions burned in. */}
          <video
            key={playback.playback}
            src={playback.playback}
            controls
            playsInline
            aria-label="Draft review playback"
          />
          <p className="form-hint">
            {playback.fromSec.toFixed(2)}–{playback.toSec.toFixed(2)}s · Draft mix before final
            loudness normalization
          </p>
        </div>
      )}
      {quality && (
        <ul className="social-findings">
          {quality.blockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
          {[
            ...new Map(
              quality.findings.map((item) => [`${item.code}-${item.atSec}-${item.message}`, item]),
            ).entries(),
          ].map(([key, item]) => (
            <li key={key}>
              {item.atSec === undefined ? (
                item.message
              ) : (
                <button type="button" onClick={() => onSeek(item.atSec ?? 0)}>
                  {item.atSec.toFixed(2)}s · {item.message}
                </button>
              )}
            </li>
          ))}
          {!quality.blockers.length && !quality.findings.length && (
            <li>No issues in the automated draft checks.</li>
          )}
        </ul>
      )}
      {quality?.shots.length ? (
        <details className="shot-checks">
          <summary>Source, crop and display by shot</summary>
          <table>
            <thead>
              <tr>
                <th>Shot</th>
                <th>View</th>
                <th>Source</th>
                <th>Crop</th>
                <th>Display</th>
                <th>Scale X / Y</th>
              </tr>
            </thead>
            <tbody>
              {quality.shots.flatMap((shot) =>
                shot.geometry.map((row) => (
                  <tr key={`${shot.clipId}-${row.view}`}>
                    <td>
                      <button type="button" onClick={() => onSeek(shot.atSec)}>
                        {shot.atSec.toFixed(2)}s · {shot.purpose ?? shot.clipId}
                      </button>
                    </td>
                    <td>{row.view}</td>
                    <td>{dimensions(row.source)}</td>
                    <td>{dimensions(row.crop)}</td>
                    <td>{dimensions(row.display)}</td>
                    <td>
                      {row.scaleX.toFixed(2)}× / {row.scaleY.toFixed(2)}×
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </details>
      ) : null}
      {!project ? (
        <form
          className="social-controls"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              const newProject = await productionRequest<Project>({
                action: 'create',
                project: id,
                title,
                brief: {
                  viewer,
                  outcome,
                  goal: 'education-story',
                  profile: profile || 'shared-vertical',
                },
              });
              setProject(newProject);
              setAvailable((entries) => [...new Set([...entries, newProject.id])].sort());
            });
          }}
        >
          <label>
            Project ID{' '}
            <input
              required
              pattern="[a-z0-9][a-z0-9\-]{0,47}"
              value={id}
              onChange={(event) => setId(event.target.value)}
            />
          </label>
          <label>
            Project title{' '}
            <input required value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Viewer{' '}
            <input required value={viewer} onChange={(event) => setViewer(event.target.value)} />
          </label>
          <label>
            What should they take away?{' '}
            <input required value={outcome} onChange={(event) => setOutcome(event.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Create project
          </button>
          <small>
            Delivery profile: {profile || 'shared-vertical'}. Choose a destination in Video
            finishing before creating the project.
          </small>
        </form>
      ) : (
        <>
          <div className="social-controls">
            <label>
              Rights{' '}
              <select value={rights} onChange={(event) => setRights(event.target.value as Rights)}>
                <option value="pending">Pending</option>
                <option value="cleared">Cleared by reviewer</option>
                <option value="restricted">Restricted</option>
              </select>
            </label>
            <button
              type="button"
              disabled={busy || !clipId}
              onClick={() =>
                run(() =>
                  mutate({
                    action: 'add_sources',
                    sources: [{ timeline, clipId, title: timeline, rights }],
                  }),
                )
              }
            >
              Add selected source
            </button>
            <button
              type="button"
              disabled={busy || !project.sources.length}
              onClick={() =>
                run(async () => {
                  const result = await productionRequest<{ results: Preview[] }>({
                    action: 'discover',
                    project: project.id,
                  });
                  setPreviews(result.results);
                })
              }
            >
              Find candidates
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(() =>
                  mutate({
                    action: 'track_draft',
                    timeline,
                    expectedRevision: rev,
                    title: draft?.title ?? timeline,
                    handoff: profile ? { ...draft?.handoff, profile } : draft?.handoff,
                    decision: 'review',
                    rights,
                  }),
                )
              }
            >
              Track current draft
            </button>
            {draft && draft.decision !== 'keep' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(() =>
                    mutate({
                      action: 'track_draft',
                      timeline,
                      expectedRevision: rev,
                      title: draft.title,
                      handoff: profile ? { ...draft.handoff, profile } : draft.handoff,
                      decision: 'keep',
                      rights,
                    }),
                  )
                }
              >
                Keep draft
              </button>
            )}
          </div>
          {previews.length > 0 && (
            <ul className="social-findings">
              {previews.map((result) => (
                <li key={`${result.timeline}/${result.clipId}`}>
                  {result.reviewPath ? (
                    <a href={result.reviewPath}>
                      {result.timeline} · {result.candidates?.length ?? 0} candidates
                    </a>
                  ) : (
                    <span>
                      {result.timeline} · {result.error}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {project.direction && (
            <p>
              Direction approved on {project.direction.timeline} revision{' '}
              {project.direction.revision} by {project.direction.reviewer}.
            </p>
          )}
          {draft && (
            <>
              <p>Draft delivery: {draft.handoff?.profile ?? project.brief.profile}</p>
              <div className="social-controls">
                <label>
                  Reviewer{' '}
                  <input value={reviewer} onChange={(event) => setReviewer(event.target.value)} />
                </label>
                <button
                  type="button"
                  disabled={busy || !reviewer.trim()}
                  onClick={() =>
                    run(() =>
                      mutate({
                        action: 'approve_direction',
                        timeline,
                        expectedRevision: rev,
                        reviewer,
                      }),
                    )
                  }
                >
                  Approve sample direction
                </button>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !reviewer.trim() ||
                    draft.decision !== 'keep' ||
                    draft.rights !== 'cleared'
                  }
                  onClick={() =>
                    run(() =>
                      mutate({
                        action: 'approve',
                        timeline,
                        expectedRevision: rev,
                        reviewer,
                      }),
                    )
                  }
                >
                  Approve revision for delivery
                </button>
                {draft.approval && (
                  <span>
                    {draft.approval.revision === rev ? 'Approved' : 'Edited since approval'} ·
                    Revision {draft.approval.revision}
                  </span>
                )}
              </div>
              <form
                className="social-controls"
                onSubmit={(event) => {
                  event.preventDefault();
                  run(async () => {
                    await mutate({
                      action: 'comment',
                      timeline,
                      expectedRevision: rev,
                      atSec: playhead,
                      text: note,
                      reviewer: reviewer || undefined,
                    });
                    setNote('');
                  });
                }}
              >
                <label>
                  Note at {playhead.toFixed(2)}s{' '}
                  <input required value={note} onChange={(event) => setNote(event.target.value)} />
                </label>
                <button type="submit" disabled={busy}>
                  Add review note
                </button>
              </form>
              <ul className="social-findings">
                {draft.notes.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => onSeek(item.atSec)}>
                      {item.atSec.toFixed(2)}s
                    </button>{' '}
                    {item.text}
                    {item.revision !== rev && ` (revision ${item.revision})`}{' '}
                    {item.open && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          run(() =>
                            mutate({
                              action: 'resolve_comment',
                              timeline,
                              id: item.id,
                            }),
                          )
                        }
                      >
                        Resolve
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {draft.approval?.revision === rev && (
                <form
                  className="social-controls"
                  onSubmit={(event) => {
                    event.preventDefault();
                    run(async () => {
                      const result = await productionRequest<{
                        output: string;
                        historyError?: string;
                      }>({
                        action: 'export',
                        project: project.id,
                        timeline,
                        expectedRevision: rev,
                        output: delivery,
                        subtitles,
                      });
                      setStatus(
                        result.historyError
                          ? `Saved ${result.output}. History: ${result.historyError}`
                          : `Saved ${result.output}`,
                      );
                    });
                  }}
                >
                  <label>
                    Output MP4{' '}
                    <input
                      required
                      value={delivery}
                      onChange={(event) => setDelivery(event.target.value)}
                      placeholder="exports/example.mp4"
                    />
                  </label>
                  <label>
                    Subtitles
                    <select value={subtitles} onChange={(e) => setSubtitles(e.target.value)}>
                      <option value="both">Burn in + SRT</option>
                      <option value="burn">MP4 only (burn captions if present)</option>
                      <option value="srt">SRT sidecar only</option>
                    </select>
                  </label>
                  <button type="submit" disabled={busy}>
                    Export approved draft
                  </button>
                </form>
              )}
            </>
          )}
        </>
      )}
      {status && <p role="status">{status}</p>}
    </details>
  );
}
