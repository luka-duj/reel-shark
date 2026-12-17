import { planCaptions } from '../timeline/captions.js';
import { clipEndSec, emptyComposition, findClip, type MediaClip } from '../timeline/composition.js';
import { mutateComposition, readComposition } from '../timeline/document-store.js';
import { applyOps, type CompositionOp, mediaClip, videoTrack } from '../timeline/ops.js';
import { canvasFor } from '../timeline/reframe.js';
import { MAIN_TIMELINE, type MediaId } from '../timeline/schema.js';
import { activeCamera, type Shot, shotEdges } from '../timeline/shot.js';
import {
  clipWords,
  NoTranscriptError,
  storedTranscriptForClip,
  type Transcript,
} from '../timeline/transcript.js';
import { clipConfinedMedia } from '../ui/timeline-tools.js';
import { adCut } from './ad-cut.js';
import { launchReview } from './launch-review.js';
import type { ProductionRequest } from './schema.js';

type Assembly = Extract<ProductionRequest, { action: 'assemble' | 'preview_assembly' }>;
const round = (time: number) => Math.round(time * 1e6) / 1e6;

export async function assembleDraft(request: Assembly) {
  if (
    request.timeline === MAIN_TIMELINE ||
    request.ranges.some(({ timeline }) => timeline === request.timeline)
  ) {
    throw new Error('Choose a fresh named draft for the selected ranges.');
  }
  const { aspect, fit, blurredFill } = request;
  const canvas = canvasFor(emptyComposition(), aspect);
  const base = emptyComposition();
  const timelineOps: CompositionOp[] = [
    { op: 'setCanvas', ...canvas, fit, fps: 30 },
    { op: 'setBlurredFill', enabled: blurredFill },
    { op: 'setLoudness', targetLufs: -14 },
    { op: 'addTrack', track: videoTrack({ id: 'picture' }) },
  ];
  const transcripts = new Map<string, Transcript>();
  if (aspect === '16:9')
    timelineOps.push({ op: 'setSocialProfile', profile: 'standard-landscape' });
  const grades = new Set<MediaId>();
  const pieces: {
    timeline: string;
    clipId: string;
    mediaId: MediaId;
    sourceInSec: number;
    sourceOutSec: number;
    atSec: number;
    beat?: Assembly['ranges'][number]['launchBeat'];
  }[] = [];
  const sources = new Map<string, Awaited<ReturnType<typeof readComposition>>>();
  const resolved: {
    range: Assembly['ranges'][number];
    clip: MediaClip;
    details: Awaited<ReturnType<typeof readComposition>>;
    transcript?: Transcript;
    sourceInSec: number;
    sourceOutSec: number;
    launchBeat?: Assembly['ranges'][number]['launchBeat'];
  }[] = [];
  for (const [index, range] of request.ranges.entries()) {
    let details = sources.get(range.timeline);
    if (!details) {
      details = await readComposition(range.timeline);
      sources.set(range.timeline, details);
    }
    if (details.rev !== range.expectedRevision)
      throw new Error(`The source "${range.timeline}" changed. Review these selections again.`);
    const clip = findClip(details, range.clipId)?.clip;
    if (clip?.kind !== 'media') throw new Error(`Choose a media clip for range ${index + 1}.`);
    const media = await clipConfinedMedia(details, range.clipId);
    let transcript: Transcript | undefined;
    try {
      transcript = (
        await storedTranscriptForClip(
          details,
          range.clipId,
          media,
          range.selection.unit === 'words' ? range.selection.transcriptId : undefined,
        )
      ).transcript;
    } catch (error) {
      if (!(error instanceof NoTranscriptError) || range.selection.unit === 'words') throw error;
    }
    let { from, to } =
      range.selection.unit === 'clip'
        ? { from: clip.startSec, to: clipEndSec(clip) }
        : range.selection;
    if (range.selection.unit === 'words' && transcript) {
      const words = clipWords(transcript, clip);
      const first = words.find(({ index }) => index === from);
      const last = words.find(({ index }) => index === to);
      if (!first || !last || from > to)
        throw new Error('The transcript range is outside the chosen source clip.');
      from = first.startSec;
      to = last.endSec;
    }
    if (from < clip.startSec - 0.001 || to > clipEndSec(clip) + 0.001 || to - from < 0.08) {
      throw new Error(
        `Range ${index + 1} must be inside its source clip and last at least 0.08 seconds.`,
      );
    }
    const sourceInSec = round(Math.max(clip.sourceInSec, clip.sourceInSec + from - clip.startSec));
    const sourceOutSec = round(Math.min(clip.sourceOutSec, clip.sourceInSec + to - clip.startSec));
    resolved.push({
      range,
      clip,
      details,
      transcript,
      sourceInSec,
      sourceOutSec,
      launchBeat: range.launchBeat,
    });
  }
  const ad = request.variant === 'ad30' ? adCut(resolved) : undefined;
  let atSec = 0;
  for (const [index, selection] of resolved.entries()) {
    const { range, clip, details, transcript } = selection;
    const { sourceInSec, sourceOutSec } = ad?.[index] ?? selection;
    const treatment: Shot =
      shotEdges(
        clip.shot,
        Math.abs(sourceInSec - clip.sourceInSec) < 0.001,
        Math.abs(sourceOutSec - clip.sourceOutSec) < 0.001,
      ) ?? {};
    if (range.callout)
      treatment.callout = { ...range.callout, sourceStart: sourceInSec, sourceEnd: sourceOutSec };
    if (range.pushIn) {
      const target = range.callout;
      const x = target ? target.x + target.width / 2 : (range.frame?.x ?? 0.5);
      const y = target ? target.y + target.height / 2 : (range.frame?.y ?? 0.5);
      treatment.motion = {
        sourceStart: sourceInSec,
        sourceEnd: sourceOutSec,
        ease: 'smooth',
        from: { scale: 1, x, y },
        to: { scale: range.pushIn, x, y },
      };
    }
    const shot = mediaClip({
      id: `shot-${index + 1}`,
      mediaId: clip.mediaId,
      sourceInSec,
      sourceOutSec,
      startSec: round(atSec),
      transform: range.frame,
      pictureSource: clip.pictureSource,
      shot: Object.keys(treatment).length ? treatment : undefined,
    });
    for (const mediaId of new Set([clip.mediaId, activeCamera(clip)])) {
      const grade = details.cameraGrades?.[mediaId];
      if (grade && !grades.has(mediaId)) {
        grades.add(mediaId);
        timelineOps.push({ op: 'setCameraGrade', mediaId, grade });
      }
    }
    timelineOps.push({ op: 'addClip', trackId: 'picture', clip: shot });
    pieces.push({
      timeline: range.timeline,
      clipId: clip.id,
      mediaId: clip.mediaId,
      sourceInSec,
      sourceOutSec,
      atSec: shot.startSec,
      ...(range.launchBeat && { beat: range.launchBeat }),
    });
    if (transcript) transcripts.set(shot.id, transcript);
    atSec += sourceOutSec - sourceInSec;
    if (ad) atSec = Math.round(atSec * 30) / 30;
  }
  const built = applyOps(base, timelineOps);
  if (request.captions && transcripts.size) {
    const { ops } = await planCaptions(built, {}, async (id) => {
      const transcript = transcripts.get(id);
      if (!transcript) throw new NoTranscriptError('This shot has no stored transcript.');
      return { clip: findClip(built, id)?.clip as MediaClip, transcript };
    });
    timelineOps.push(...ops);
  }
  for (const [timeline, doc] of sources) {
    if ((await readComposition(timeline)).rev !== doc.rev)
      throw new Error('A source timeline changed during assembly. Review its ranges.');
  }
  const warnings = pieces.flatMap((current, index) =>
    pieces
      .slice(0, index)
      .some(
        (prior) =>
          prior.mediaId === current.mediaId &&
          Math.min(prior.sourceOutSec, current.sourceOutSec) -
            Math.max(prior.sourceInSec, current.sourceInSec) >
            0.2,
      )
      ? [{ code: 'reused-source', atSec: current.atSec }]
      : [],
  );
  if (request.captions && transcripts.size < pieces.length)
    warnings.push({ code: 'missing-source-transcript', atSec: 0 });
  const durationSec = round(atSec);
  const launch = launchReview(pieces, durationSec, request.variant);
  const report = {
    timeline: request.timeline,
    canvas,
    pieces,
    warnings,
    durationSec,
    ...(ad && {
      variant: 'ad30',
      review: 'Check the trimmed speech and visible actions before export.',
    }),
    ...(launch && { launch }),
  };
  if (request.action === 'preview_assembly') return { ...report, preview: true };
  const result = await mutateComposition(timelineOps, {
    timeline: request.timeline,
    create: true,
    expectedBaseRev: 0,
  });
  return { ...report, revision: result.rev };
}
