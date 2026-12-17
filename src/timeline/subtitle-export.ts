import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname } from 'node:path';
import { speedFactor, videoLayers } from './compile.js';
import { type Composition, clipDuration, clipEndSec, textWindow } from './composition.js';

export function isCaptionTrack(id: string) {
  return id === 'captions' || id.startsWith('captions-');
}

export function withoutCaptions(comp: Composition): Composition {
  return {
    ...comp,
    tracks: comp.tracks.map((track) => ({
      ...track,
      clips: track.clips.filter(
        (clip) => clip.kind !== 'text' || (!clip.speechAnchor && !isCaptionTrack(track.id)),
      ),
    })),
  };
}

export function subtitleCues(comp: Composition) {
  const { picture, overlays } = videoLayers(comp);
  if (!picture) return [];
  const captions = overlays.flatMap((track) =>
    track.clips.flatMap((clip) =>
      clip.kind === 'text' && (clip.speechAnchor || isCaptionTrack(track.id)) ? [clip] : [],
    ),
  );
  const pictures = [...picture.clips].sort((a, b) => a.startSec - b.startSec);
  const cues: { start: number; end: number; text: string }[] = [];
  let outputFrames = 0;
  let cumulativeFrames = 0;
  let unblendedFrames = 0;
  for (const [index, clip] of pictures.entries()) {
    const speed = speedFactor(clip.effects);
    cumulativeFrames += (clipDuration(clip) / speed) * comp.fps;
    const frames = Math.max(1, Math.round(cumulativeFrames) - unblendedFrames);
    unblendedFrames += frames;
    const prev = pictures[index - 1];
    const transition = picture.transitions.find((item) => item.afterClipId === prev?.id);
    if (transition) outputFrames -= Math.max(1, Math.round(transition.durationSec * comp.fps));
    for (const caption of captions) {
      const bounds = textWindow(caption, clip);
      if (!bounds) continue;
      const start = Math.max(
        0,
        Math.ceil(((bounds.start - clip.startSec) / speed) * comp.fps - 1e-6),
      );
      const end = Math.min(
        frames,
        Math.ceil(
          ((Math.min(bounds.end, clipEndSec(clip)) - clip.startSec) / speed) * comp.fps - 1e-6,
        ),
      );
      if (end > start)
        cues.push({ start: outputFrames + start, end: outputFrames + end, text: caption.text });
    }
    outputFrames += frames;
  }
  const merged: typeof cues = [];
  for (const cue of cues.sort((a, b) => a.start - b.start)) {
    const prev = merged.at(-1);
    if (prev?.text === cue.text && prev.end >= cue.start) prev.end = Math.max(prev.end, cue.end);
    else merged.push(cue);
  }
  return merged;
}

export async function exportSrt(comp: Composition, output: string, translated?: readonly string[]) {
  if (extname(output).toLowerCase() !== '.srt')
    throw new Error('Subtitle export needs a .srt filename.');
  const time = (frames: number) => {
    const ms = Math.round((frames * 1000) / comp.fps);
    const pad = (n: number, size = 2) => String(n).padStart(size, '0');
    return (
      [
        pad(Math.floor(ms / 3600000)),
        pad(Math.floor(ms / 60000) % 60),
        pad(Math.floor(ms / 1000) % 60),
      ].join(':') +
      ',' +
      pad(ms % 1000, 3)
    );
  };
  const cues = subtitleCues(comp);
  if (!cues.length) throw new Error('Add reviewed speech captions before exporting an SRT.');
  if (translated && translated.length !== cues.length)
    throw new Error('Supply reviewed text for every cue on this revision.');
  const srt =
    cues
      .map((cue, i) =>
        [
          i + 1,
          time(cue.start) + ' --> ' + time(cue.end),
          (translated?.[i] ?? cue.text).trim().replace(/\r?\n\s*\r?\n/g, '\n'),
        ].join('\n'),
      )
      .join('\n\n') + '\n';
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, srt, { encoding: 'utf8', flag: 'wx' });
  return { output, cues: cues.length, revision: comp.rev };
}
