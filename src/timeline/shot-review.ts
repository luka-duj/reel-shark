import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import { basename, dirname, relative } from 'node:path';
import { resolveFfmpeg } from '../ffmpeg/run.js';
import { getWorkspace, newOutputPath, resolveInWorkspace } from '../workspace.js';
import {
  buildFrameAtPlan,
  type CompileContext,
  compileTimeline,
  speedFactor,
  videoLayers,
} from './compile.js';
import {
  type Composition,
  clipEndSec,
  emptyComposition,
  type MediaClip,
  textWindow,
} from './composition.js';
import { graphicPng } from './graphic-assets.js';
import { previewCanvas } from './preview-proxy.js';
import { runPlan } from './run-plan.js';
import { activeCamera } from './shot.js';

export async function compareCameras(
  comp: Composition,
  clip: MediaClip,
  atSec: number,
  media: CompileContext['media'],
) {
  const selected = clip.pictureSource;
  if (!selected || selected.mediaId === clip.mediaId)
    throw new Error('Attach an aligned second camera to compare.');
  if (atSec < clip.startSec || atSec >= clipEndSec(clip))
    throw new Error('Playhead is outside the selected shot.');
  const sourceSec = clip.sourceInSec + atSec - clip.startSec;
  const cameras = [
    { camera: 'primary', mediaId: clip.mediaId, atSec: sourceSec },
    { camera: 'alternate', mediaId: selected.mediaId, atSec: sourceSec + selected.offsetSec },
  ];
  const images = await Promise.all(
    cameras.map(async ({ camera, mediaId, atSec }) => {
      const info = media.get(mediaId);
      if (
        !info ||
        info.hasVideo === false ||
        atSec < 0 ||
        (info.durationSec !== undefined && atSec >= info.durationSec)
      )
        throw new Error(`The ${camera} camera has no picture at that time.`);
      const variants = [false, Boolean(comp.cameraGrades?.[mediaId])];
      const result = await Promise.all(
        [...new Set(variants)].map(async (graded) => {
          const snap = emptyComposition({ width: 480, height: 270, fps: comp.fps });
          snap.socialProfile = comp.socialProfile ?? 'standard-landscape';
          snap.cameraGrades = graded ? comp.cameraGrades : undefined;
          snap.tracks = [
            {
              id: 'picture',
              muted: false,
              kind: 'video',
              transitions: [],
              clips: [
                {
                  kind: 'media',
                  id: 'comparison',
                  startSec: 0,
                  mediaId,
                  sourceInSec: atSec,
                  sourceOutSec: Math.min(atSec + 1, info.durationSec ?? Infinity),
                  effects: [],
                },
              ],
            },
          ];
          const output = newOutputPath('camera-review', 'jpg');
          try {
            await runPlan(
              buildFrameAtPlan(
                snap,
                { media, dir: getWorkspace(), output, tag: basename(output) },
                0,
              ),
            );
            return `data:image/jpeg;base64,${(await readFile(output)).toString('base64')}`;
          } finally {
            await unlink(output).catch(() => undefined);
          }
        }),
      );
      return {
        camera,
        atSec,
        before: result[0],
        after: result[1] ?? result[0],
        grade: comp.cameraGrades?.[mediaId],
      };
    }),
  );
  return { revision: comp.rev, clipId: clip.id, cameras: images };
}

export const MAX_REVIEW_SECONDS = 12;

/** A bounded draft projection. Source-time motion and caption anchors retain their clocks. */
export function reviewWindow(
  comp: Composition,
  fromSec: number,
  toSec: number,
  media: CompileContext['media'],
) {
  const { picture } = videoLayers(comp);
  if (
    !picture ||
    picture.transitions.length ||
    picture.clips.some((clip) => speedFactor(clip.effects) !== 1)
  )
    throw new Error(
      'Bounded playback needs a timeline with a fixed clock. Use full timeline playback for retimed footage and overlapping transitions.',
    );
  const pictureEnd = picture.clips.reduce((last, clip) => Math.max(last, clipEndSec(clip)), 0);
  const end = Math.min(pictureEnd, Math.ceil(toSec * comp.fps) / comp.fps);
  const start = Math.floor(fromSec * comp.fps) / comp.fps;
  if (toSec <= fromSec || end <= start || toSec - fromSec > MAX_REVIEW_SECONDS)
    throw new Error(
      `Choose a playback window up to ${MAX_REVIEW_SECONDS} seconds inside the timeline.`,
    );

  // Give the dialogue mix and graphic entrances a little context before the requested beat.
  let at = Math.max(0, start - Math.ceil(0.35 * comp.fps) / comp.fps);
  const items = [...(comp.graphics ?? []), ...(comp.soundCues ?? [])];
  const head = items.filter(
    ({ startSec, durationSec }) => startSec < at && startSec + Math.min(durationSec, 0.25) > at,
  );
  if (head.length)
    at = Math.floor(Math.min(...head.map(({ startSec }) => startSec)) * comp.fps) / comp.fps;
  const sourceBounds = new Map<string, { sourceInSec: number; sourceOutSec: number }>();
  const tracks = comp.tracks.map((track) => ({
    ...track,
    clips: track.clips.flatMap((clip): typeof track.clips => {
      if (clip.kind === 'text' && clip.speechAnchor && track !== picture) {
        const windows = picture.clips.flatMap((original) => {
          const text = textWindow(clip, original);
          if (!text) return [];
          const start = Math.max(text.start, at, original.startSec);
          const endSec = Math.min(text.end, end, clipEndSec(original));
          return endSec > start ? [{ start, endSec }] : [];
        });
        if (!windows.length) return [];
        const start = Math.min(...windows.map((w) => w.start));
        const stop = Math.max(...windows.map((w) => w.endSec));
        return [{ ...clip, startSec: start - at, durationSec: stop - start }];
      }
      const head = Math.max(at, clip.startSec);
      const tail = Math.min(end, clipEndSec(clip));
      if (tail - head < 1e-6) return [];
      const startSec = head - at;
      if (clip.kind !== 'media') return [{ ...clip, startSec, durationSec: tail - head }];
      sourceBounds.set(clip.id, { sourceInSec: clip.sourceInSec, sourceOutSec: clip.sourceOutSec });
      return [
        {
          ...clip,
          startSec,
          sourceInSec: clip.sourceInSec + head - clip.startSec,
          sourceOutSec: clip.sourceInSec + tail - clip.startSec,
        },
      ];
    }),
  }));
  const graphics = (comp.graphics ?? []).flatMap((item) => {
    const endSec = item.startSec + item.durationSec;
    if (item.startSec >= end || endSec <= at) return [];
    if (item.startSec >= at) return [{ ...item, startSec: item.startSec - at }];
    return [{ ...item, startSec: 0, durationSec: endSec - at, entrance: 'none' as const }];
  });
  const soundCues = (comp.soundCues ?? []).flatMap((cue) => {
    const head = Math.max(at, cue.startSec);
    const tail = Math.min(end, cue.startSec + cue.durationSec);
    return tail > head
      ? [
          {
            ...cue,
            startSec: head - at,
            sourceInSec: cue.sourceInSec + head - cue.startSec,
            durationSec: tail - head,
          },
        ]
      : [];
  });
  let music = comp.music;
  if (music) {
    const sourceInSec = music.sourceInSec + Math.max(0, at - music.startSec);
    const available = media.get(music.mediaId)?.durationSec ?? Infinity;
    if (music.startSec >= end || sourceInSec >= available) music = null;
    else {
      const before = music.automation.findLast(({ atSec }) => atSec <= at);
      const after = music.automation.find(({ atSec }) => atSec > at);
      const gain = before
        ? after
          ? before.gain +
            ((after.gain - before.gain) * (at - before.atSec)) / (after.atSec - before.atSec)
          : before.gain
        : 1;
      const automation = [
        ...(before ? [{ atSec: 0, gain }] : []),
        ...music.automation
          .filter(({ atSec }) => atSec > at)
          .map(({ atSec, gain }) => ({ atSec: atSec - at, gain })),
      ];
      music = { ...music, sourceInSec, startSec: Math.max(0, music.startSec - at), automation };
    }
  }
  if (comp.music?.mode === 'music-only' && !music) {
    for (const track of tracks)
      for (const clip of track.clips)
        if (clip.kind === 'media') clip.effects = [...clip.effects, { type: 'volume', gain: 0 }];
  }
  const doc = {
    ...comp,
    tracks,
    loudness: null,
    music,
    graphics,
    soundCues: comp.music?.mode === 'music-only' ? [] : soundCues,
  };
  return { doc, sourceBounds, fromSec: at, toSec: end, startAt: start - at };
}

export const isReviewPlaybackName = (file: string) => /^draft-review-[a-f0-9]{32}\.mp4$/.test(file);
export function reviewPlaybackPath(file: string) {
  if (!isReviewPlaybackName(file)) throw new Error('Unknown review preview.');
  return resolveInWorkspace(`.review-previews/${file}`);
}

const pendingPreviews = new Map<string, Promise<void>>();

export async function renderReviewWindow(
  comp: Composition,
  fromSec: number,
  toSec: number,
  media: CompileContext['media'],
  proxy = false,
) {
  const { doc: full, sourceBounds, ...window } = reviewWindow(comp, fromSec, toSec, media);
  const { doc, scale } = previewCanvas(full, proxy);
  const ids = new Set(
    doc.tracks.flatMap(({ clips }) =>
      clips.flatMap((clip) => (clip.kind === 'media' ? [clip.mediaId, activeCamera(clip)] : [])),
    ),
  );
  if (doc.music) ids.add(doc.music.mediaId);
  for (const cue of doc.soundCues ?? []) ids.add(cue.mediaId);
  const paths = [
    resolveFfmpeg().path,
    ...[...ids].flatMap((id) => media.get(id)?.path ?? []),
    ...(doc.graphics ?? []).flatMap(({ path }) => (path ? graphicPng(path) : [])),
  ];
  const stamps = () =>
    Promise.all(
      paths.map(async (path) => {
        const info = await stat(path);
        return [path, info.size, info.mtimeMs];
      }),
    );
  const initialInputs = JSON.stringify(await stamps());
  const compile = (output: string, tag: string) =>
    compileTimeline(doc, {
      dir: getWorkspace(),
      media,
      output,
      tag,
      reviewSourceBounds: sourceBounds,
      previewScale: scale,
    });
  // Hash the rendered work. Notes, approvals and edits outside the window do not change it.
  const recipe = compile(resolveInWorkspace('.review-preview-recipe.mp4'), 'review-recipe');
  const key = createHash('sha256')
    .update(JSON.stringify([1, recipe, initialInputs]))
    .digest('hex')
    .slice(0, 32);
  const file = `draft-review-${key}.mp4`;
  const output = reviewPlaybackPath(file);
  const cached = await stat(output).then(
    (s) => s.isFile() && s.size > 0,
    () => false,
  );
  if (!cached) {
    let task = pendingPreviews.get(output);
    if (!task) {
      task = (async () => {
        await mkdir(dirname(output), { recursive: true });
        const stage = newOutputPath('review-render', 'mp4');
        try {
          await runPlan(compile(stage, basename(stage)));
          if (initialInputs !== JSON.stringify(await stamps()))
            throw new Error(
              'A source changed during playback rendering. Request the preview again.',
            );
          await rename(stage, output).catch(async (error: unknown) => {
            if (!(await stat(output).catch(() => undefined))?.isFile()) throw error;
          });
        } finally {
          await unlink(stage).catch(() => undefined);
        }
      })().finally(() => pendingPreviews.delete(output));
      pendingPreviews.set(output, task);
    }
    await task;
  }
  const { size } = await stat(output);
  return {
    revision: comp.rev,
    ...window,
    proxy: scale < 1,
    width: doc.width,
    height: doc.height,
    output: relative(getWorkspace(), output),
    playback: `/api/review-playback/${file}`,
    bytes: size,
    cached,
  };
}
