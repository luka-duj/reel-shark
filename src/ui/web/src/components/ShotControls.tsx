import { useState } from 'react';
import {
  type CropKey,
  type CropMotion,
  cropAt,
  MAX_INTERIOR_KEYS,
} from '../../../../timeline/motion.js';
import { productionRequest } from '../lib/production.js';
import type { Verb } from '../lib/verbs.js';
import type { CameraGrade, MediaClip, Shot } from '../types.js';

const purposes = ['speaker', 'proof', 'reaction', 'context', 'bridge', 'close'] as const;
const neutral = { brightness: 0, contrast: 1, saturation: 1, warmth: 0, tint: 0 };
const gradeFields = [
  ['brightness', -0.2, 0.2],
  ['contrast', 0.7, 1.3],
  ['saturation', 0, 1.5],
  ['warmth', -0.2, 0.2],
  ['tint', -0.2, 0.2],
] as const;
type Comparison = { camera: string; atSec: number; before: string; after: string };

function Numeric({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        required
        type="number"
        step="any"
        value={Number.isFinite(value) ? value : ''}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}

function CropKeyframes({
  motion,
  clip,
  playhead,
  onSeek,
  onChange,
}: {
  motion: CropMotion;
  clip: MediaClip;
  playhead: number;
  onSeek: (sec: number) => void;
  onChange: (motion: CropMotion) => void;
}) {
  const keys = motion.keyframes ?? [];
  const sourceSec = Number((clip.sourceInSec + playhead - clip.startSec).toFixed(6));
  const inClip = (time: number) => time >= clip.sourceInSec && time < clip.sourceOutSec;
  const canPlace =
    inClip(sourceSec) &&
    sourceSec - motion.sourceStart > 1e-6 &&
    motion.sourceEnd - sourceSec > 1e-6 &&
    keys.every((key) => Math.abs(key.sourceSec - sourceSec) > 1e-6);
  const changeKeys = (keyframes: CropKey[]) =>
    onChange({
      ...motion,
      keyframes: keyframes.length ? keyframes.sort((a, b) => a.sourceSec - b.sourceSec) : undefined,
    });
  return (
    <>
      <small>
        Move between the start and end crops to add a keyframe. Save the shot to preview changes.
        Times follow the source when you trim or split.
      </small>
      <button
        type="button"
        disabled={!canPlace || keys.length >= MAX_INTERIOR_KEYS}
        onClick={() => {
          const point = cropAt(motion, sourceSec);
          changeKeys([...keys, { sourceSec, ...point }]);
        }}
      >
        Add keyframe at playhead ({keys.length}/{MAX_INTERIOR_KEYS})
      </button>
      {keys.map((point, index) => {
        const update = (patch: Partial<CropKey>) =>
          changeKeys(keys.map((key, i) => (i === index ? { ...key, ...patch } : key)));
        return (
          <fieldset key={point.sourceSec}>
            <legend>
              Keyframe {index + 1} · {point.sourceSec.toFixed(3)}s
            </legend>
            {(['scale', 'x', 'y'] as const).map((key) => (
              <Numeric
                key={key}
                label={key === 'scale' ? 'Zoom' : key === 'x' ? 'Left–right' : 'Up–down'}
                value={point[key]}
                min={key === 'scale' ? 1 : 0}
                max={key === 'scale' ? 4 : 1}
                onChange={(value) => update({ [key]: value })}
              />
            ))}
            <button
              type="button"
              disabled={!inClip(point.sourceSec)}
              onClick={() => onSeek(clip.startSec + point.sourceSec - clip.sourceInSec)}
            >
              {inClip(point.sourceSec) ? 'Go to keyframe' : 'Outside trim'}
            </button>
            <button type="button" disabled={!canPlace} onClick={() => update({ sourceSec })}>
              Move to playhead
            </button>
            <button type="button" onClick={() => changeKeys(keys.filter((_, i) => i !== index))}>
              Remove keyframe
            </button>
          </fieldset>
        );
      })}
    </>
  );
}

export function ShotControls({
  timeline,
  rev,
  clip,
  playhead,
  grades,
  busy,
  onApply,
  onSeek,
}: {
  timeline: string;
  rev: number;
  clip: MediaClip;
  playhead: number;
  grades?: Record<string, CameraGrade>;
  busy: boolean;
  onApply: (verbs: Verb[]) => Promise<number | null>;
  onSeek: (sec: number) => void;
}) {
  const [shot, setShot] = useState<Shot>(clip.shot ?? {});
  const [camera, setCamera] = useState<'active' | 'primary'>('active');
  const cameraId =
    camera === 'primary' ? clip.mediaId : (clip.pictureSource?.mediaId ?? clip.mediaId);
  const [grade, setGrade] = useState<CameraGrade>(grades?.[cameraId] ?? neutral);
  const [comparison, setComparison] = useState<{ revision: number; cameras: Comparison[] }>();
  const [message, setMessage] = useState('');
  const [comparing, setComparing] = useState(false);
  const updateShot = (patch: Partial<Shot>) => setShot((previous) => ({ ...previous, ...patch }));
  const base = {
    scale: Math.max(1, clip.transform?.scale ?? 1),
    x: clip.transform?.x ?? 0.5,
    y: clip.transform?.y ?? 0.5,
  };
  const motion = shot.motion;
  const target = shot.callout;
  const viewport = shot.viewport;
  const end = clip.startSec + clip.sourceOutSec - clip.sourceInSec;
  return (
    <details className="ci-section">
      <summary>Shot purpose, motion and color</summary>
      <form
        className="social-controls"
        onSubmit={(event) => {
          event.preventDefault();
          void onApply([
            {
              verb: 'set_shot',
              clipId: clip.id,
              shot: { ...shot, note: shot.note?.trim() || undefined },
            },
          ]);
        }}
      >
        <label>
          Purpose
          <select
            value={shot.purpose ?? ''}
            onChange={(event) =>
              updateShot({ purpose: (event.target.value || undefined) as Shot['purpose'] })
            }
          >
            <option value="">Choose a purpose</option>
            {purposes.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          What should the viewer see?
          <input
            value={shot.note ?? ''}
            maxLength={240}
            onChange={(event) => updateShot({ note: event.target.value })}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!viewport}
            onChange={(event) =>
              updateShot({
                viewport: event.target.checked ? { width: 1, height: 0.45 } : undefined,
              })
            }
          />{' '}
          Inset picture
        </label>
        {viewport && (
          <>
            <Numeric
              label="Window width (%)"
              value={viewport.width * 100}
              min={10}
              max={100}
              onChange={(value) => updateShot({ viewport: { ...viewport, width: value / 100 } })}
            />
            <Numeric
              label="Window height (%)"
              value={viewport.height * 100}
              min={10}
              max={100}
              onChange={(value) => updateShot({ viewport: { ...viewport, height: value / 100 } })}
            />
          </>
        )}
        <label>
          <input
            type="checkbox"
            checked={!!motion}
            onChange={(event) =>
              updateShot({
                motion: event.target.checked
                  ? {
                      sourceStart: clip.sourceInSec,
                      sourceEnd: clip.sourceOutSec,
                      from: base,
                      to: { ...base, scale: Math.min(4, base.scale + 0.15) },
                      ease: 'smooth',
                    }
                  : undefined,
              })
            }
          />{' '}
          Animate the crop
        </label>
        {motion && (
          <>
            <Numeric
              label="Motion starts (primary source seconds)"
              value={motion.sourceStart}
              min={0}
              onChange={(sourceStart) => updateShot({ motion: { ...motion, sourceStart } })}
            />
            <Numeric
              label="Motion ends (primary source seconds)"
              value={motion.sourceEnd}
              min={motion.sourceStart + 0.001}
              onChange={(sourceEnd) => updateShot({ motion: { ...motion, sourceEnd } })}
            />
            {(['from', 'to'] as const).map((edge) => (
              <fieldset key={edge}>
                <legend>{edge === 'from' ? 'Start crop' : 'End crop'}</legend>
                {(['scale', 'x', 'y'] as const).map((key) => (
                  <Numeric
                    key={key}
                    label={key === 'scale' ? 'Zoom' : key === 'x' ? 'Left–right' : 'Up–down'}
                    value={motion[edge][key]}
                    min={key === 'scale' ? 1 : 0}
                    max={key === 'scale' ? 4 : 1}
                    onChange={(value) =>
                      updateShot({
                        motion: { ...motion, [edge]: { ...motion[edge], [key]: value } },
                      })
                    }
                  />
                ))}
              </fieldset>
            ))}
            <CropKeyframes
              motion={motion}
              clip={clip}
              playhead={playhead}
              onSeek={onSeek}
              onChange={(next) => updateShot({ motion: next })}
            />
            <label>
              Easing
              <select
                value={motion.ease}
                onChange={(event) =>
                  updateShot({
                    motion: {
                      ...motion,
                      ease: event.target.value === 'linear' ? 'linear' : 'smooth',
                    },
                  })
                }
              >
                <option value="smooth">Smooth</option>
                <option value="linear">Linear</option>
              </select>
            </label>
          </>
        )}
        <label>
          <input
            type="checkbox"
            checked={!!target}
            onChange={(event) =>
              updateShot({
                callout: event.target.checked
                  ? {
                      x: 0.35,
                      y: 0.4,
                      width: 0.3,
                      height: 0.2,
                      color: '#29d3ff',
                      cursor: true,
                      sourceStart: clip.sourceInSec,
                      sourceEnd: clip.sourceOutSec,
                    }
                  : undefined,
              })
            }
          />{' '}
          Highlight a product control
        </label>
        {target && (
          <>
            <small>
              Position the box on the source image before cropping. Use the top left as the origin.
            </small>
            {(['x', 'y', 'width', 'height'] as const).map((key) => (
              <Numeric
                key={key}
                label={`Source ${key} (%)`}
                min={key === 'x' || key === 'y' ? 0 : 1}
                max={100}
                value={target[key] * 100}
                onChange={(value) => updateShot({ callout: { ...target, [key]: value / 100 } })}
              />
            ))}
            <Numeric
              label="Highlight starts (source seconds)"
              value={target.sourceStart}
              min={0}
              onChange={(sourceStart) => updateShot({ callout: { ...target, sourceStart } })}
            />
            <Numeric
              label="Highlight ends (source seconds)"
              value={target.sourceEnd}
              min={target.sourceStart + 0.001}
              onChange={(sourceEnd) => updateShot({ callout: { ...target, sourceEnd } })}
            />
            <label>
              Highlight color{' '}
              <input
                type="color"
                value={target.color}
                onChange={(e) => updateShot({ callout: { ...target, color: e.target.value } })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={target.cursor}
                onChange={(e) => updateShot({ callout: { ...target, cursor: e.target.checked } })}
              />{' '}
              Show double-click pointer
            </label>
            <button
              type="button"
              onClick={() => {
                const x = target.x + target.width / 2;
                const y = target.y + target.height / 2;
                updateShot({
                  motion: {
                    sourceStart: target.sourceStart,
                    sourceEnd: target.sourceEnd,
                    from: { scale: 1, x, y },
                    to: { scale: 1.2, x, y },
                    ease: 'smooth',
                  },
                });
              }}
            >
              Set smooth zoom to highlight
            </button>
          </>
        )}
        <label>
          Picture fade color{' '}
          <input
            type="color"
            value={shot.dipColor ?? '#000000'}
            onChange={(e) => updateShot({ dipColor: e.target.value })}
          />
        </label>
        <Numeric
          label="Picture fade in (seconds)"
          value={shot.dipInSec ?? 0}
          min={0}
          max={2}
          onChange={(dipInSec) => updateShot({ dipInSec })}
        />
        <Numeric
          label="Picture fade out (seconds)"
          value={shot.dipOutSec ?? 0}
          min={0}
          max={2}
          onChange={(dipOutSec) => updateShot({ dipOutSec })}
        />
        <button disabled={busy} type="submit">
          Save shot
        </button>
      </form>
      <form
        className="social-controls"
        onSubmit={(event) => {
          event.preventDefault();
          void onApply([{ verb: 'set_camera_grade', clipId: clip.id, camera, grade }]);
        }}
      >
        {clip.pictureSource && (
          <label>
            Camera grade
            <select
              value={camera}
              onChange={(event) => {
                const next = event.target.value === 'primary' ? 'primary' : 'active';
                setCamera(next);
                setGrade(
                  grades?.[
                    next === 'primary'
                      ? clip.mediaId
                      : (clip.pictureSource?.mediaId ?? clip.mediaId)
                  ] ?? neutral,
                );
              }}
            >
              <option value="active">Alternate camera</option>
              <option value="primary">Primary camera</option>
            </select>
          </label>
        )}
        {gradeFields.map(([key, min, max]) => (
          <Numeric
            key={key}
            label={key[0]?.toUpperCase() + key.slice(1)}
            value={grade[key]}
            min={min}
            max={max}
            onChange={(value) => setGrade({ ...grade, [key]: value })}
          />
        ))}
        <button disabled={busy} type="submit">
          Save grade for this camera
        </button>
        <button
          disabled={busy || !grades?.[cameraId]}
          type="button"
          onClick={() => {
            setGrade(neutral);
            void onApply([{ verb: 'set_camera_grade', clipId: clip.id, camera, grade: null }]);
          }}
        >
          Clear grade
        </button>
      </form>
      {clip.pictureSource && (
        <button
          type="button"
          disabled={busy || comparing}
          onClick={() => {
            const atSec =
              playhead >= clip.startSec && playhead < end ? playhead : (clip.startSec + end) / 2;
            if (atSec !== playhead) onSeek(atSec);
            setComparing(true);
            setMessage('');
            void productionRequest<{ revision: number; cameras: Comparison[] }>({
              action: 'camera_compare',
              timeline,
              expectedRevision: rev,
              clipId: clip.id,
              atSec,
            })
              .then(setComparison)
              .catch((error: Error) => setMessage(error.message))
              .finally(() => setComparing(false));
          }}
        >
          {comparing ? 'Comparing cameras…' : 'Compare synchronized cameras'}
        </button>
      )}
      {message && <p role="status">{message}</p>}
      {comparison?.revision === rev && (
        <div className="camera-comparison">
          {comparison.cameras.map((item) => (
            <div key={item.camera}>
              <strong>
                {item.camera} · {item.atSec.toFixed(2)}s
              </strong>
              <figure>
                <img src={item.before} alt={`${item.camera} camera before grade`} />
                <figcaption>Before grade</figcaption>
              </figure>
              <figure>
                <img src={item.after} alt={`${item.camera} camera after grade`} />
                <figcaption>After grade</figcaption>
              </figure>
            </div>
          ))}
        </div>
      )}
    </details>
  );
}
