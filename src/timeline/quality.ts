import { readFile, stat } from 'node:fs/promises';
import { probeVideoRotation } from '../ffmpeg/probe.js';
import { runFfmpeg } from '../ffmpeg/run.js';
import { parseSilences } from '../tools/silence-remove.js';
import { getWorkspace, resolveInWorkspace } from '../workspace.js';
import { checkExportable, clipFraming, type MediaInfo, videoLayers } from './compile.js';
import { type Composition, clipEndSec } from './composition.js';
import type { MediaId, MediaRef } from './schema.js';
import { activeCamera, estimateCrop, framingAtSource, shotViewport } from './shot.js';
import { socialPreflight } from './social-check.js';
import { isCaptionTrack, subtitleCues } from './subtitle-export.js';

type Finding = { code: string; message: string; atSec?: number; endSec?: number; id?: string };

function luminance(value: string) {
  const named: Record<string, string> = { white: 'ffffff', black: '000000', yellow: 'ffff00' };
  const color = (named[value] ?? value).replace(/^(?:#|0x)/, '');
  if (!/^[\da-f]{6}$/i.test(color)) return undefined;
  const linear = (offset: number) => {
    const x = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(0) + 0.7152 * linear(2) + 0.0722 * linear(4);
}

export function draftQuality(
  comp: Composition,
  media: Map<MediaId, MediaInfo>,
  sources: Map<MediaId, MediaRef>,
  profile = comp.socialProfile,
) {
  const findings: Finding[] = [];
  const { blockers } = checkExportable(comp, media, getWorkspace());
  const delivery = profile ? socialPreflight(comp, profile) : undefined;
  const picture = videoLayers(comp).picture;
  const shots = (picture?.muted ? [] : (picture?.clips ?? [])).flatMap((clip) => {
    if (clip.kind !== 'media') return [];
    const camera = activeCamera(clip);
    const source = sources.get(camera)?.video;
    if (!source) return [];
    const viewport = shotViewport(comp.width, comp.height, clip.shot?.viewport);
    const frame = clipFraming(comp, clip);
    const topHeight = clip.panels ? 2 * Math.round((comp.height * clip.panels.topShare) / 2) : 0;
    const geometry = clip.panels
      ? [
          {
            view: 'top',
            ...estimateCrop(source, { width: comp.width, height: topHeight }, clip.panels.top),
          },
          {
            view: 'bottom',
            ...estimateCrop(
              source,
              { width: comp.width, height: comp.height - topHeight },
              clip.panels.bottom,
            ),
          },
        ]
      : [
          {
            view: clip.shot?.motion ? 'start' : 'picture',
            ...estimateCrop(
              source,
              viewport,
              framingAtSource(frame, clip.shot?.motion, clip.sourceInSec),
            ),
          },
          ...(clip.shot?.motion
            ? [
                ...(clip.shot.motion.keyframes ?? [])
                  .filter(
                    ({ sourceSec }) =>
                      sourceSec > clip.sourceInSec && sourceSec < clip.sourceOutSec,
                  )
                  .map(({ sourceSec, scale, x, y }) => ({
                    view: `keyframe at ${sourceSec}s`,
                    ...estimateCrop(source, viewport, { fit: 'cover', scale, x, y }),
                  })),
                {
                  view: 'end',
                  ...estimateCrop(
                    source,
                    viewport,
                    framingAtSource(frame, clip.shot.motion, clip.sourceOutSec),
                  ),
                },
              ]
            : []),
        ];
    const worst = geometry.reduce((max, row) => Math.max(max, row.scaleX, row.scaleY), 0);
    if (worst > 1.65)
      findings.push({
        code: 'upscale',
        id: clip.id,
        atSec: clip.startSec,
        endSec: clipEndSec(clip),
        message: `This shot enlarges its crop up to ${worst.toFixed(2)}×. Compare the detail at phone size.`,
      });
    return [
      {
        clipId: clip.id,
        atSec: clip.startSec,
        endSec: clipEndSec(clip),
        camera,
        alternateOffsetSec: clip.pictureSource?.offsetSec,
        purpose: clip.shot?.purpose,
        viewport,
        geometry,
        graded: Boolean(comp.cameraGrades?.[camera]),
      },
    ];
  });
  for (const track of comp.tracks.filter(({ muted }) => !muted)) {
    for (const clip of track.clips) {
      if (clip.kind !== 'text' || (!clip.speechAnchor && !isCaptionTrack(track.id))) continue;
      const { fontSize, color, background } = clip.style;
      if (fontSize < Math.max(12, comp.width * 0.033))
        findings.push({
          code: 'small-caption',
          id: clip.id,
          atSec: clip.startSec,
          message: 'Review the small caption at phone size.',
        });
      if (!background) continue;
      const [base, alpha] = background.toLowerCase().split('@');
      const light = luminance(color.toLowerCase());
      const dark = base ? luminance(base) : undefined;
      if (
        alpha === undefined &&
        light !== undefined &&
        dark !== undefined &&
        (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05) < 4.5
      ) {
        findings.push({
          code: 'caption-contrast',
          id: clip.id,
          atSec: clip.startSec,
          message: 'This opaque caption box has low measured text contrast.',
        });
      }
    }
  }
  let latestEnd = 0;
  for (const cue of subtitleCues(comp)) {
    const atSec = cue.start / comp.fps;
    const endSec = cue.end / comp.fps;
    const cps = [...cue.text.replace(/\s/gu, '')].length / (endSec - atSec);
    if (cps > 20 || endSec - atSec < 0.6)
      findings.push({
        code: 'caption-pace',
        atSec,
        endSec,
        message: 'Review the reading time for this caption.',
      });
    if (cue.start < latestEnd)
      findings.push({
        code: 'caption-overlap',
        atSec,
        endSec,
        message: 'Two caption cues overlap. Check the join or transition.',
      });
    latestEnd = Math.max(latestEnd, cue.end);
  }
  return {
    revision: comp.rev,
    shots,
    blockers: [...blockers, ...(delivery?.blockers.map(({ message }) => message) ?? [])],
    findings: [...findings, ...(delivery?.warnings ?? [])],
  };
}

export async function readPictureRotations(comp: Composition, sources: Map<MediaId, MediaRef>) {
  const pictureIds = new Set(
    comp.tracks
      .filter(({ kind, muted }) => kind === 'video' && !muted)
      .flatMap(({ clips }) =>
        clips.flatMap((clip) =>
          clip.kind === 'media' ? [clip.pictureSource?.mediaId ?? clip.mediaId] : [],
        ),
      ),
  );
  await Promise.all(
    Array.from(pictureIds, async (id) => {
      const ref = sources.get(id);
      if (!ref?.video || ref.video.rotationDeg !== undefined) return;
      const rotationDeg = await probeVideoRotation(ref.path).catch(() => undefined);
      sources.set(id, { ...ref, video: { ...ref.video, rotationDeg } });
    }),
  );
  return sources;
}

export async function inspectRenderedQuality(output: string, timeline: string, revision: number) {
  const path = resolveInWorkspace(output);
  if (!path.toLowerCase().endsWith('.mp4')) throw new Error('Choose a verified editor MP4.');
  const manifest = JSON.parse(await readFile(resolveInWorkspace(`${path}.json`), 'utf8'));
  if (manifest.timeline !== timeline || manifest.revision !== revision) {
    throw new Error('The rendered MP4 belongs to a different timeline or revision.');
  }
  const duration = Number(manifest.verification?.containerSec);
  if (!(duration > 0) || duration > 1800)
    throw new Error('Quality scan needs a verified render up to 30 minutes.');
  const before = await stat(path);
  const { stderr } = await runFfmpeg([
    '-hide_banner',
    '-nostats',
    '-i',
    path,
    '-t',
    String(duration),
    '-map',
    '0:v:0',
    '-map',
    '0:a:0',
    '-vf',
    'scale=320:-2,blackdetect=d=0.25:pix_th=0.10',
    '-af',
    'silencedetect=n=-48dB:d=1,volumedetect',
    '-f',
    'null',
    '-',
  ]);
  const after = await stat(path);
  if (after.size !== before.size || after.mtimeMs !== before.mtimeMs)
    throw new Error('The MP4 changed during quality analysis.');
  const findings: Finding[] = [...stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(
    (hit) => ({
      code: 'black-picture',
      atSec: Number(hit[1]),
      endSec: Number(hit[2]),
      message: 'Check the dark picture for an unintended gap.',
    }),
  );
  for (const silence of parseSilences(stderr))
    findings.push({
      code: 'quiet-output',
      atSec: silence.start,
      endSec: Math.min(duration, silence.end),
      message: 'Check this quiet passage for missing dialogue or an intentional pause.',
    });
  const maxDb = Number(/max_volume:\s*(-?[\d.]+) dB/.exec(stderr)?.[1]);
  if (Number.isFinite(maxDb) && maxDb >= -0.1)
    findings.push({
      code: 'peak-near-full-scale',
      message: 'The decoded mix peaks near full scale.',
    });
  return {
    revision,
    timeline,
    durationSec: duration,
    findings,
    maxSampleDb: Number.isFinite(maxDb) ? maxDb : null,
  };
}
