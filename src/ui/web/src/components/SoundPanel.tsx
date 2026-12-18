import { useState } from 'react';
import type { Verb } from '../lib/verbs.js';
import type { Composition, DialoguePreset, SoundCue } from '../types.js';

type Props = {
  comp: Composition;
  playhead: number;
  busy: boolean;
  onApply: (verbs: Verb[]) => void;
  onSeek: (time: number) => void;
};

function SoundRow({
  cue,
  onSave,
  onSeek,
  onRemove,
  busy,
}: {
  cue: SoundCue;
  onSave: (cue: SoundCue) => void;
  onSeek: (time: number) => void;
  onRemove: () => void;
  busy: boolean;
}) {
  const [values, setValues] = useState(cue);
  const fields = [
    ['startSec', 'Timeline start', 0, undefined],
    ['sourceInSec', 'Audio in-point', 0, undefined],
    ['durationSec', 'Duration', 0.05, 60],
    ['gain', 'Gain', 0, 2],
  ] as const;
  return (
    <form
      className="social-controls"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(values);
      }}
    >
      <button type="button" onClick={() => onSeek(cue.startSec)}>
        {cue.id}
      </button>
      {fields.map(([name, label, min, max]) => (
        <label key={name}>
          {label}
          <input
            type="number"
            step="0.01"
            value={values[name]}
            min={min}
            max={max}
            required
            onChange={(event) => setValues({ ...values, [name]: event.target.valueAsNumber })}
          />
        </label>
      ))}
      <button type="submit" disabled={busy}>
        Save cue
      </button>
      <button type="button" disabled={busy} onClick={onRemove}>
        Remove
      </button>
    </form>
  );
}

export function SoundPanel({ comp, playhead, busy, onApply, onSeek }: Props) {
  const [musicPath, setMusicPath] = useState('');
  const [effectPath, setEffectPath] = useState('');
  const [effectName, setEffectName] = useState('');
  const [effectDuration, setEffectDuration] = useState(1);
  const [musicGain, setMusicGain] = useState(comp.music?.gain ?? 0.2);
  const [duck, setDuck] = useState(comp.music?.duck ?? true);
  return (
    <details>
      <summary>Sound and background</summary>
      <div className="social-controls">
        <label>
          Dialogue
          <select
            value={comp.dialoguePreset ?? ''}
            disabled={busy}
            onChange={(event) =>
              onApply([
                {
                  verb: 'set_dialogue',
                  preset: event.target.value ? (event.target.value as DialoguePreset) : null,
                },
              ])
            }
          >
            <option value="">Original</option>
            <option value="gentle">Gentle cleanup</option>
            <option value="noisy-room">Noisy room</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={comp.blurredFill ?? false}
            disabled={busy}
            onChange={(event) =>
              onApply([{ verb: 'set_background_fill', enabled: event.target.checked }])
            }
          />
          Blur the background when the full picture is visible
        </label>
      </div>
      <form
        className="social-controls"
        onSubmit={(event) => {
          event.preventDefault();
          onApply([
            {
              verb: 'set_music',
              path: musicPath || undefined,
              gain: musicGain,
              duck,
              mode: 'mix',
            },
          ]);
        }}
      >
        <label>
          Music file{' '}
          <input
            value={musicPath}
            onChange={(event) => setMusicPath(event.target.value)}
            placeholder="audio/music.wav"
          />
        </label>
        <label>
          Gain{' '}
          <input
            type="number"
            min="0"
            max="2"
            step="0.01"
            required
            value={musicGain}
            onChange={(event) => setMusicGain(event.target.valueAsNumber)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={duck}
            onChange={(event) => setDuck(event.target.checked)}
          />{' '}
          Duck under dialogue
        </label>
        <button type="submit" disabled={busy || (!musicPath && !comp.music)}>
          Save music
        </button>
        {comp.music && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onApply([{ verb: 'set_music', remove: true }])}
          >
            Remove music
          </button>
        )}
      </form>
      {(comp.soundCues ?? []).map((cue) => (
        <SoundRow
          key={`${cue.id}-${comp.rev}`}
          cue={cue}
          busy={busy}
          onSeek={onSeek}
          onSave={(updated) => onApply([{ verb: 'put_sound_cue', ...updated }])}
          onRemove={() => onApply([{ verb: 'remove_sound_cue', id: cue.id }])}
        />
      ))}
      <form
        className="social-controls"
        onSubmit={(event) => {
          event.preventDefault();
          onApply([
            {
              verb: 'put_sound_cue',
              id: effectName,
              path: effectPath,
              startSec: playhead,
              sourceInSec: 0,
              durationSec: effectDuration,
              gain: 0.25,
            },
          ]);
        }}
      >
        <label>
          Cue ID{' '}
          <input
            required
            pattern="[A-Za-z0-9_\-]+"
            value={effectName}
            onChange={(event) => setEffectName(event.target.value)}
          />
        </label>
        <label>
          Sound file{' '}
          <input
            required
            value={effectPath}
            onChange={(event) => setEffectPath(event.target.value)}
            placeholder="audio/cue.wav"
          />
        </label>
        <label>
          Duration{' '}
          <input
            type="number"
            min="0.05"
            max="60"
            step="0.01"
            required
            value={effectDuration}
            onChange={(event) => setEffectDuration(event.target.valueAsNumber)}
          />
        </label>
        <button type="submit" disabled={busy}>
          Add sound at playhead
        </button>
      </form>
    </details>
  );
}
