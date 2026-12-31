import { createHash, randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { relative } from 'node:path';
import { checkExportable, videoLayers } from '../timeline/compile.js';
import {
  type Composition,
  compositionDuration,
  emptyComposition,
  findClip,
} from '../timeline/composition.js';
import { mutateComposition, NoTimelineError, readComposition } from '../timeline/document-store.js';
import { graphicPng } from '../timeline/graphic-assets.js';
import { draftQuality, inspectRenderedQuality, readPictureRotations } from '../timeline/quality.js';
import { renderTimeline } from '../timeline/run-plan.js';
import {
  CandidateOptionsSchema,
  discoverClipCandidates,
  type ShortCandidate,
} from '../timeline/short-candidates.js';
import { compareCameras, renderReviewWindow } from '../timeline/shot-review.js';
import { exportSrt, subtitleCues } from '../timeline/subtitle-export.js';
import {
  clipWords,
  outlineSentences,
  reviewSourceTranscript,
  storedTranscriptForClip,
  transcribeClip,
} from '../timeline/transcript.js';
import { lowerVerb } from '../timeline/verbs.js';
import {
  clipConfinedMedia,
  confinedMediaMap,
  confinedMediaRefs,
  makeVerbContext,
} from '../ui/timeline-tools.js';
import { getWorkspace, resolveInWorkspace } from '../workspace.js';
import { assembleDraft } from './assembly.js';
import { suggestChapters } from './chapters.js';
import { type ProductionRequest, type Project, ProjectSchema } from './schema.js';
import { createProject, listProjects, projectStore, readProject } from './store.js';

type Surface = { allowMediaContext: boolean; interactive: boolean };
const stamp = () => new Date().toISOString();
const relativePath = (path: string) => relative(getWorkspace(), path);

async function timelineAt(timeline: string, revision: number) {
  const comp = await readComposition(timeline);
  if (comp.rev !== revision)
    throw new Error(`The timeline is now at revision ${comp.rev}. Review it before continuing.`);
  return comp;
}

function mediaClip(comp: Composition, id: string) {
  const clip = findClip(comp, id)?.clip;
  if (clip?.kind !== 'media') throw new Error(`No source clip "${id}" on this timeline.`);
  return clip;
}

function requireDraft(project: Project, timeline: string) {
  const draft = project.drafts.find((item) => item.timeline === timeline);
  if (!draft) throw new Error(`Track "${timeline}" in the project first.`);
  return draft;
}

async function approvalState(project: Project, comp: Composition, timeline: string) {
  const draft = requireDraft(project, timeline);
  if (
    draft.rights !== 'cleared' ||
    draft.decision !== 'keep' ||
    draft.notes.some((item) => item.open)
  ) {
    throw new Error(
      'Mark the draft as kept, confirm usage rights and resolve open comments before approval or delivery.',
    );
  }
  const media = await confinedMediaMap(comp);
  const { exportable, blockers } = checkExportable(comp, media, getWorkspace());
  if (!exportable) throw new Error(blockers.join(' '));
  const picture = videoLayers(comp).picture;
  const pictureClips =
    picture?.clips.flatMap((item) => (item.kind === 'media' ? [item] : [])) ?? [];
  const registered = await Promise.all(
    project.sources.map(async (source) => {
      const sourceComp = await readComposition(source.timeline);
      const clip = mediaClip(sourceComp, source.clipId);
      return {
        ...source,
        mediaId: clip.mediaId,
        sourceInSec: clip.sourceInSec,
        sourceOutSec: clip.sourceOutSec,
      };
    }),
  );
  const windows = pictureClips.flatMap((clip) => [
    {
      id: clip.id,
      mediaId: clip.mediaId,
      sourceInSec: clip.sourceInSec,
      sourceOutSec: clip.sourceOutSec,
    },
    ...(clip.pictureSource
      ? [
          {
            id: `${clip.id} alternate picture`,
            mediaId: clip.pictureSource.mediaId,
            sourceInSec: clip.sourceInSec + clip.pictureSource.offsetSec,
            sourceOutSec: clip.sourceOutSec + clip.pictureSource.offsetSec,
          },
        ]
      : []),
  ]);
  for (const clip of windows) {
    const origins = registered.filter(
      (source) =>
        source.mediaId === clip.mediaId &&
        source.sourceInSec <= clip.sourceInSec + 0.001 &&
        source.sourceOutSec >= clip.sourceOutSec - 0.001,
    );
    if (
      !origins.some(({ rights }) => rights === 'cleared') ||
      origins.some(({ rights }) => rights === 'restricted')
    ) {
      throw new Error(
        `Clear the registered source range and rights for picture clip "${clip.id}".`,
      );
    }
  }
  const ids = new Set([
    ...comp.tracks.flatMap(({ clips }) =>
      clips.flatMap((item) =>
        item.kind !== 'media'
          ? []
          : item.pictureSource
            ? [item.mediaId, item.pictureSource.mediaId]
            : [item.mediaId],
      ),
    ),
    ...(comp.music ? [comp.music.mediaId] : []),
    ...(comp.soundCues ?? []).map(({ mediaId }) => mediaId),
  ]);
  const paths = [...ids].map((id) => {
    const info = media.get(id);
    if (!info) throw new Error(`Missing render asset "${id}".`);
    return info.path;
  });
  paths.push(
    ...(comp.graphics ?? []).flatMap((item) => (item.path ? [graphicPng(item.path)] : [])),
  );
  const files = await Promise.all(
    [...new Set(paths)].sort().map(async (path) => {
      const file = await stat(path);
      return [relativePath(path), file.size, file.mtimeMs] as const;
    }),
  );
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([comp, files]))
    .digest('hex');
  return { fingerprint, media, files };
}

async function discover(
  request: Extract<ProductionRequest, { action: 'discover' }>,
  project: Project,
  surface: Surface,
) {
  const sources = request.only
    ? request.only.map((key) => {
        const match = project.sources.find(
          (source) => source.timeline === key.timeline && source.clipId === key.clipId,
        );
        if (!match) throw new Error(`Register "${key.timeline}/${key.clipId}" first.`);
        return match;
      })
    : project.sources.slice(0, 25);
  const results = [];
  const options = CandidateOptionsSchema.parse({
    minSec: 20,
    maxSec: 45,
    limit: 5,
    goal: project.brief.goal,
    ...request.options,
  });
  for (const source of sources) {
    const key = { timeline: source.timeline, clipId: source.clipId };
    try {
      const comp = await readComposition(source.timeline);
      const media = await clipConfinedMedia(comp, source.clipId);
      const transcript = await transcribeClip(comp, source.clipId, media, {
        language: source.language,
      });
      const { coverage, candidates } = await discoverClipCandidates(
        comp,
        media,
        transcript,
        options,
      );
      const view = (item: ShortCandidate) =>
        surface.allowMediaContext
          ? {
              ...item,
              excerpt: transcript.words
                .filter(({ index }) => index >= item.range.fromIndex && index <= item.range.toIndex)
                .map(({ text }) => text)
                .join(' ')
                .slice(0, 1600),
            }
          : item;
      const params = new URLSearchParams({
        timeline: source.timeline,
        ...(project.brief.profile === 'standard-landscape' && { aspect: '16:9' }),
        review: source.clipId,
        language: source.language,
        ...Object.fromEntries(
          Object.entries(options)
            .filter(([, value]) => value !== undefined)
            .map(([field, value]) => [field, String(value)]),
        ),
      });
      results.push({
        ...key,
        status: 'indexed',
        revision: comp.rev,
        coverage,
        rights: source.rights,
        reviewPath: `/?${params}`,
        candidates: candidates.map(view),
      });
    } catch (error) {
      results.push({
        ...key,
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return {
    project: project.id,
    revision: project.rev,
    results,
    queuedSources: project.sources.length,
    processedSources: results.length,
  };
}

async function evidence(
  request: Extract<ProductionRequest, { action: 'evidence' }>,
  surface: Surface,
) {
  const comp = await timelineAt(request.timeline, request.expectedRevision);
  const { clip, transcript } = await storedTranscriptForClip(
    comp,
    request.clipId,
    await clipConfinedMedia(comp, request.clipId),
    request.transcriptId,
  );
  const words = clipWords(transcript, clip);
  const selected = words.filter(
    ({ index }) => index >= request.fromIndex && index <= request.toIndex,
  );
  const first = selected[0];
  const last = selected.at(-1);
  if (
    !first ||
    !last ||
    first.index !== request.fromIndex ||
    last.index !== request.toIndex ||
    last.endSec - first.startSec > 180
  ) {
    throw new Error(
      'Choose a range up to 180 seconds inside the current transcript and source clip.',
    );
  }
  const from = first.startSec;
  const to = last.endSec;
  const nearby = words.filter(({ startSec, endSec }) => endSec >= from - 12 && startSec <= to + 12);
  const sentences = outlineSentences(nearby.map((word) => ({ ...word, clipId: clip.id })));
  const exact = {
    timeline: request.timeline,
    revision: comp.rev,
    clipId: clip.id,
    transcriptId: request.transcriptId,
    fromIndex: request.fromIndex,
    toIndex: request.toIndex,
    startSec: from,
    endSec: to,
    sourceInSec: from - clip.startSec + clip.sourceInSec,
    sourceOutSec: to - clip.startSec + clip.sourceInSec,
  };
  const query = new URLSearchParams({ timeline: request.timeline, review: clip.id });
  return {
    ...exact,
    reviewPath: `/?${query}`,
    checks: [
      ...(sentences.some((s) => s.fromIndex < first.index && s.toIndex >= first.index)
        ? ['starts-inside-sentence']
        : []),
      ...(sentences.some((s) => s.fromIndex <= last.index && s.toIndex > last.index)
        ? ['ends-inside-sentence']
        : []),
    ],
    ...(surface.allowMediaContext
      ? {
          before: sentences.filter((s) => s.toIndex < first.index).slice(-3),
          excerpt: selected
            .map(({ text }) => text)
            .join(' ')
            .slice(0, 3600),
          sentences: sentences
            .filter((s) => s.toIndex >= first.index && s.fromIndex <= last.index)
            .slice(0, 30),
          after: sentences.filter((s) => s.fromIndex > last.index).slice(0, 3),
        }
      : {}),
  };
}

export async function runProduction(request: ProductionRequest, surface: Surface) {
  if (request.action === 'list') return { projects: await listProjects() };
  if (request.action === 'create') {
    if (request.brief.brandKit) resolveInWorkspace(request.brief.brandKit);
    return createProject(request.project, request.title, request.brief);
  }
  if (request.action === 'evidence') return evidence(request, surface);
  if (request.action === 'chapters') {
    const comp = await timelineAt(request.timeline, request.expectedRevision);
    const { clip, transcript } = await storedTranscriptForClip(
      comp,
      request.clipId,
      await clipConfinedMedia(comp, request.clipId),
      request.transcriptId,
    );
    const sentences = outlineSentences(
      clipWords(transcript, clip).map((word) => ({ ...word, clipId: clip.id })),
    );
    return {
      revision: comp.rev,
      clipId: clip.id,
      transcriptId: request.transcriptId,
      chapters: suggestChapters(sentences, surface.allowMediaContext),
    };
  }
  if (request.action === 'assemble' || request.action === 'preview_assembly') {
    if (request.role === 'batch') {
      if (!request.project)
        throw new Error(
          'Choose a project and approve an editable sample before assembling the batch.',
        );
      const { direction } = await readProject(request.project);
      if (!direction)
        throw new Error(
          'Ask the reviewer to approve the sample direction before assembling the batch.',
        );
      await timelineAt(direction.timeline, direction.revision);
    }
    return assembleDraft(request);
  }
  if (request.action === 'source_review') {
    const comp = await readComposition(request.timeline);
    return reviewSourceTranscript(comp, await clipConfinedMedia(comp, request.clipId), request);
  }
  if (request.action === 'camera_compare') {
    if (!surface.allowMediaContext)
      throw new Error(
        'Review camera images in the local browser while agent media sharing is off.',
      );
    const comp = await timelineAt(request.timeline, request.expectedRevision);
    const clip = findClip(comp, request.clipId)?.clip;
    if (clip?.kind !== 'media') throw new Error('Choose a media clip with two aligned cameras.');
    return compareCameras(comp, clip, request.atSec, await confinedMediaMap(comp));
  }
  if (request.action === 'review_preview') {
    const comp = await timelineAt(request.timeline, request.expectedRevision);
    return renderReviewWindow(
      comp,
      request.fromSec,
      request.toSec,
      await confinedMediaMap(comp),
      request.proxy,
    );
  }
  if (request.action === 'quality') {
    const comp = await timelineAt(request.timeline, request.expectedRevision);
    const [media, sources] = await Promise.all([
      confinedMediaMap(comp),
      confinedMediaRefs(comp).then((refs) => readPictureRotations(comp, refs)),
    ]);
    const report = draftQuality(comp, media, sources, request.profile);
    return request.output
      ? {
          ...report,
          rendered: await inspectRenderedQuality(request.output, request.timeline, comp.rev),
        }
      : report;
  }
  if (request.action === 'caption_cues' || request.action === 'translated_srt') {
    const comp = await timelineAt(request.timeline, request.expectedRevision);
    if (request.action === 'translated_srt')
      return {
        ...(await exportSrt(comp, resolveInWorkspace(request.output), request.text)),
        language: request.language,
      };
    const cues = subtitleCues(comp);
    return {
      revision: comp.rev,
      cues: cues.map(({ start, end, text }, index) => ({
        index,
        startSec: start / comp.fps,
        endSec: end / comp.fps,
        ...(surface.allowMediaContext ? { text } : {}),
      })),
    };
  }
  const project = await readProject(request.project);
  if (request.action === 'show') return project;
  if (request.action === 'discover') return discover(request, project, surface);
  if (request.action === 'compare')
    return {
      ...request,
      rows: project.observations.filter(
        (row) =>
          row.profile === request.profile &&
          row.surface === request.surface &&
          row.windowDays === request.windowDays,
      ),
    };
  if (request.action === 'export') {
    const comp = await timelineAt(request.timeline, request.expectedRevision);
    const draft = requireDraft(project, request.timeline);
    const approved = draft.approval;
    if (!approved || approved.revision !== comp.rev)
      throw new Error('This draft revision needs a reviewer approval.');
    const state = await approvalState(project, comp, request.timeline);
    if (state.fingerprint !== approved.fingerprint)
      throw new Error('A source or graphic changed after review. Reapprove the current inputs.');
    const profile = request.profile ?? draft.handoff?.profile ?? project.brief.profile;
    if (profile !== (draft.handoff?.profile ?? project.brief.profile))
      throw new Error('Update the handoff and review the new destination before exporting.');
    const result = await renderTimeline(
      comp,
      state.media,
      resolveInWorkspace(request.output),
      request.timeline,
      {
        profile,
        subtitles: request.subtitles,
        confine: true,
        reviewAssets: new Map(
          state.files.map(([path, size, modified]) => [path, [size, modified] as const]),
        ),
        verifyHandoff: async () => {
          const latest = await readProject(request.project);
          const latestDraft = requireDraft(latest, request.timeline);
          if (
            latestDraft.approval?.fingerprint !== approved.fingerprint ||
            latestDraft.approval.date !== approved.date ||
            (latestDraft.handoff?.profile ?? latest.brief.profile) !== profile
          ) {
            throw new Error(
              'Review or delivery settings changed during rendering. Check the current handoff.',
            );
          }
          await approvalState(
            latest,
            await timelineAt(request.timeline, comp.rev),
            request.timeline,
          );
        },
      },
    );
    const record = {
      timeline: request.timeline,
      revision: comp.rev,
      date: stamp(),
      profile,
      output: relativePath(result.output),
      manifest: relativePath(result.manifest),
      ...(result.srt ? { srt: relativePath(result.srt) } : {}),
      ...(result.cover ? { cover: relativePath(result.cover) } : {}),
      coverSec: result.coverSec ?? null,
      reviewer: approved.reviewer,
    };
    try {
      const { state: updated } = await projectStore(request.project).mutate((latest) => ({
        next: { ...latest, exports: [...latest.exports, record] },
        result: null,
      }));
      return { ...record, projectRevision: updated.rev };
    } catch (error) {
      return { ...record, historyError: error instanceof Error ? error.message : String(error) };
    }
  }
  if (project.rev !== request.expectedProjectRevision)
    throw new Error(
      `The project is now at revision ${project.rev}. Reload it before applying this change.`,
    );
  switch (request.action) {
    case 'update_brief':
      if (request.brief.brandKit) resolveInWorkspace(request.brief.brandKit);
      project.brief = { ...project.brief, ...request.brief };
      project.direction = undefined;
      project.drafts = project.drafts.map((draft) => ({ ...draft, approval: undefined }));
      break;
    case 'import_sources': {
      const results = [];
      for (const { path, ...source } of request.sources) {
        try {
          if (source.timeline === 'main')
            throw new Error('Use a dedicated timeline for each imported source.');
          const targetPath = resolveInWorkspace(path);
          const clipId = 'recording';
          const imported = await makeVerbContext().ingest(targetPath);
          let current: Composition | undefined;
          try {
            current = await readComposition(source.timeline);
          } catch (error) {
            if (!(error instanceof NoTimelineError)) throw error;
          }
          const existing = current && findClip(current, clipId)?.clip;
          if (current && (existing?.kind !== 'media' || existing.mediaId !== imported.mediaId)) {
            throw new Error('This timeline name belongs to another recording. Choose a new name.');
          }
          if (!current) {
            const ops = await lowerVerb(
              emptyComposition(),
              { verb: 'add_media', id: clipId, path: targetPath },
              { ...makeVerbContext(), ingest: async () => imported },
            );
            await mutateComposition(ops, {
              timeline: source.timeline,
              expectedBaseRev: 0,
              create: true,
            });
          }
          const index = project.sources.findIndex(
            (item) => item.timeline === source.timeline && item.clipId === clipId,
          );
          if (index < 0) project.sources.push({ ...source, clipId });
          else project.sources[index] = { ...source, clipId };
          results.push({ timeline: source.timeline, clipId, status: 'imported' });
        } catch (error) {
          results.push({
            timeline: source.timeline,
            status: 'failed',
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return {
        results,
        project: await projectStore(request.project).writeIfUnchanged(
          ProjectSchema.parse(project),
          request.expectedProjectRevision,
        ),
      };
    }
    case 'add_sources': {
      for (const source of request.sources) {
        mediaClip(await readComposition(source.timeline), source.clipId);
        const index = project.sources.findIndex(
          (item) => item.timeline === source.timeline && item.clipId === source.clipId,
        );
        if (index < 0) project.sources.push(source);
        else project.sources[index] = source;
      }
      break;
    }
    case 'track_draft': {
      const comp = await timelineAt(request.timeline, request.expectedRevision);
      const { timeline, title, rights, rightsNote, decision, handoff } = request;
      const index = project.drafts.findIndex((item) => item.timeline === timeline);
      const draft = {
        timeline,
        title,
        decision,
        rights,
        rightsNote,
        handoff:
          handoff ??
          project.drafts[index]?.handoff ??
          (comp.socialProfile === 'standard-landscape'
            ? { profile: comp.socialProfile }
            : undefined),
        notes: project.drafts[index]?.notes ?? [],
        noteReviews: project.drafts[index]?.noteReviews,
      };
      if (index < 0) project.drafts.push(draft);
      else project.drafts[index] = draft;
      break;
    }
    case 'comment': {
      const comp = await timelineAt(request.timeline, request.expectedRevision);
      const draft = requireDraft(project, request.timeline);
      if (request.atSec > compositionDuration(comp))
        throw new Error('Move the comment inside the timeline.');
      draft.notes.push({
        id: randomUUID(),
        revision: comp.rev,
        atSec: request.atSec,
        text: request.text,
        reviewer: request.reviewer,
        open: true,
        date: stamp(),
      });
      draft.approval = undefined;
      break;
    }
    case 'resolve_comment':
    case 'reopen_comment': {
      if (request.expectedRevision !== undefined)
        await timelineAt(request.timeline, request.expectedRevision);
      const draft = requireDraft(project, request.timeline);
      const item = draft.notes.find(({ id }) => id === request.id);
      if (!item) throw new Error('No matching comment.');
      item.open = request.action === 'reopen_comment';
      if (item.open) draft.approval = undefined;
      break;
    }
    case 'finish_note_review': {
      const comp = await timelineAt(request.timeline, request.expectedRevision);
      const draft = requireDraft(project, request.timeline);
      const ids = new Set(draft.notes.map(({ id }) => id));
      if (request.visitedIds.some((id) => !ids.has(id)))
        throw new Error('A reviewed note does not belong to this draft.');
      const visited = new Set(request.visitedIds);
      const open = draft.notes.filter((note) => note.open);
      draft.noteReviews ??= [];
      draft.noteReviews.push({
        revision: comp.rev,
        date: stamp(),
        open: open.length,
        missed: open.filter(({ id }) => !visited.has(id)).length,
      });
      break;
    }
    case 'approve': {
      if (!surface.interactive)
        throw new Error('Ask the reviewer to approve this revision in the browser or CLI.');
      const comp = await timelineAt(request.timeline, request.expectedRevision);
      const draft = requireDraft(project, request.timeline);
      const state = await approvalState(project, comp, request.timeline);
      draft.approval = {
        revision: comp.rev,
        fingerprint: state.fingerprint,
        reviewer: request.reviewer,
        date: stamp(),
      };
      break;
    }
    case 'approve_direction': {
      if (!surface.interactive)
        throw new Error('Ask the reviewer to approve the sample direction in the browser or CLI.');
      const comp = await timelineAt(request.timeline, request.expectedRevision);
      requireDraft(project, request.timeline);
      if (!videoLayers(comp).picture)
        throw new Error('Open an editable sample with a picture track.');
      project.direction = {
        timeline: request.timeline,
        revision: comp.rev,
        reviewer: request.reviewer,
        date: stamp(),
        notes: request.notes,
      };
      break;
    }
    case 'record_metrics': {
      for (const row of request.rows) {
        requireDraft(project, row.timeline);
        const index = project.observations.findIndex(
          (item) =>
            item.timeline === row.timeline &&
            item.profile === row.profile &&
            item.surface === row.surface &&
            item.windowDays === row.windowDays &&
            item.asOf === row.asOf,
        );
        if (index < 0) project.observations.push(row);
        else project.observations[index] = row;
      }
      break;
    }
  }
  return projectStore(request.project).writeIfUnchanged(
    ProjectSchema.parse(project),
    request.expectedProjectRevision,
  );
}
