import { useEffect, useRef, useState } from 'react';
import { withTimeline } from '../lib/timelines.js';
import type { SafeGuide } from '../types.js';

interface Exportable {
  exportable: boolean;
  blockers: string[];
}

type FrameState =
  | { kind: 'loading' }
  | { kind: 'ok'; url: string }
  | { kind: 'error'; message: string };

/**
 * The monitor: the COMPOSITED frame at the playhead, rendered server-side through
 * the real export compiler (GET /api/timeline/frame) so the preview can't diverge
 * from the export. The playhead is debounced so scrubbing doesn't fire an FFmpeg
 * render per pixel, and a banner surfaces whether the document can render at all.
 */
export function Viewer({
  proxy,
  onProxy,
  empty,
  timeline,
  atSec,
  rev,
  width,
  height,
  profile,
  cover,
}: {
  proxy: boolean;
  onProxy: (enabled: boolean) => void;
  empty: boolean;
  timeline: string;
  atSec: number;
  rev: number;
  width: number;
  height: number;
  profile: string;
  cover: boolean;
}) {
  const [debouncedAt, setDebouncedAt] = useState(atSec);
  const [status, setStatus] = useState<Exportable | null>(null);
  const [frame, setFrame] = useState<FrameState>({ kind: 'loading' });
  const liveUrl = useRef<string | null>(null);
  const [destination, setDestination] = useState<{ bounds: SafeGuide; coverAspect: number } | null>(
    null,
  );
  const guide = destination?.bounds;
  const aspect = width / height;
  const coverAspect = destination?.coverAspect ?? aspect;
  const cropInsetX = `${Math.max(0, (1 - coverAspect / aspect) * 50)}%`;
  const cropInsetY = `${Math.max(0, (1 - aspect / coverAspect) * 50)}%`;
  useEffect(() => {
    let active = true;
    setDestination(null);
    if (profile)
      void fetch(
        withTimeline(
          `/api/timeline/social-check?profile=${encodeURIComponent(profile)}&rev=${rev}`,
          timeline,
        ),
      )
        .then(async (res) => (res.ok ? await res.json() : null))
        .then((result) => {
          if (active) setDestination(result);
        })
        .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [timeline, rev, profile]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedAt(atSec), 140);
    return () => clearTimeout(t);
  }, [atSec]);

  // Re-check exportability whenever the document changes (rev cache-busts).
  useEffect(() => {
    let alive = true;
    fetch(withTimeline(`/api/timeline/exportable?rev=${rev}`, timeline))
      .then((r) => r.json() as Promise<Exportable>)
      .then((s) => {
        if (alive) setStatus(s);
      })
      .catch(() => {
        if (alive) setStatus(null);
      });
    return () => {
      alive = false;
    };
  }, [timeline, rev]);

  // Fetch the composited frame as a blob (not via <img src>) so a superseded
  // scrub is ABORTED instead of left rendering, and a transient 503 reads as a
  // clean message rather than a broken image. The previous frame stays on screen
  // until the next one decodes — no blank flash while FFmpeg works.
  const reduced = proxy && Math.max(width, height) > 960;
  const src = withTimeline(
    `/api/timeline/frame?at=${debouncedAt}&rev=${rev}&proxy=${reduced ? 1 : 0}`,
    timeline,
  );
  useEffect(() => {
    if (empty) return;
    const controller = new AbortController();
    fetch(src, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          setFrame({ kind: 'error', message: body?.error ?? 'Could not render this frame.' });
          return;
        }
        const url = URL.createObjectURL(await res.blob());
        if (controller.signal.aborted) {
          URL.revokeObjectURL(url);
          return;
        }
        if (liveUrl.current) URL.revokeObjectURL(liveUrl.current);
        liveUrl.current = url;
        setFrame({ kind: 'ok', url });
      })
      .catch((err: unknown) => {
        // A superseded scrub aborts in flight — ignore it; the next one wins.
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setFrame({ kind: 'error', message: 'Could not reach the renderer.' });
      });
    return () => controller.abort();
  }, [src, empty]);

  // Release the last blob URL on unmount.
  useEffect(
    () => () => {
      if (liveUrl.current) URL.revokeObjectURL(liveUrl.current);
    },
    [],
  );

  const notRenderable = status !== null && !status.exportable;

  return (
    <div className="viewer">
      <div className="viewer-stage">
        {empty ? (
          <div className="director-slate">
            <div className="director-portrait" aria-hidden="true" />
            <div>
              <p>
                Powered by <strong>Bro Shark</strong>
              </p>
              <h2>Your friendly director.</h2>
              <span>Ruthless with the rough cut.</span>
            </div>
          </div>
        ) : notRenderable ? (
          <div className="viewer-msg">Not renderable yet — see the reason below.</div>
        ) : frame.kind === 'error' ? (
          <div className="viewer-msg">{frame.message}</div>
        ) : frame.kind === 'ok' ? (
          <div
            className="viewer-image-wrap"
            style={{
              width: `min(100%, ${(100 * width) / height}cqh)`,
              aspectRatio: `${width}/${height}`,
            }}
          >
            <img
              className="viewer-frame"
              src={frame.url}
              alt={`Composited frame at ${debouncedAt.toFixed(2)} seconds`}
            />
            {guide && !cover && (
              <div
                className="viewer-safe-guide"
                aria-hidden="true"
                style={{
                  left: `${guide.left * 100}%`,
                  right: `${guide.right * 100}%`,
                  top: `${guide.top * 100}%`,
                  bottom: `${guide.bottom * 100}%`,
                }}
              />
            )}
            {cover && (
              <div
                className="viewer-safe-guide viewer-cover-guide"
                aria-hidden="true"
                style={{
                  left: cropInsetX,
                  right: cropInsetX,
                  top: cropInsetY,
                  bottom: cropInsetY,
                }}
              />
            )}
          </div>
        ) : (
          <div className="viewer-msg">Rendering…</div>
        )}
      </div>
      <div className="viewer-bar">
        <span className="viewer-time">▶ {atSec.toFixed(2)}s</span>
        {Math.max(width, height) > 960 && (
          <label
            className="viewer-time"
            title="Reduce the monitor and review playback to a 960 px long edge. Export stays full size."
          >
            <input
              type="checkbox"
              checked={proxy}
              onChange={(event) => onProxy(event.target.checked)}
            />
            Proxy preview
          </label>
        )}
        {(guide || cover) && (
          <span className="viewer-time">
            {cover ? 'Cover crop estimate' : 'Phone safe area estimate'}
          </span>
        )}
        {empty ? (
          <span className="viewer-time">Waiting for the first clip</span>
        ) : notRenderable && status ? (
          <span className="viewer-blocker" title={status.blockers[0]}>
            ⚠ {status.blockers[0]}
          </span>
        ) : (
          <span className="viewer-ok">Renderable</span>
        )}
      </div>
    </div>
  );
}
