import { z } from 'zod';
import { type Clip, type Composition, clipEndSec, findClip, makeClipId } from './composition.js';
import { ArrangementSchema, type CompositionOp, CompositionOpError } from './ops.js';

export const GroupEditSchema = z.discriminatedUnion('verb', [
  z.object({ verb: z.literal('group_clips'), clipIds: z.array(z.string()).min(2) }),
  z.object({ verb: z.literal('ungroup'), clipId: z.string() }),
  z.object({
    verb: z.literal('move_group'),
    clipId: z.string(),
    startSec: z.number().nonnegative(),
  }),
  z.object({ verb: z.literal('ripple_lock'), trackId: z.string(), locked: z.boolean() }),
  z.object({
    verb: z.literal('ripple_delete'),
    clipId: z.string(),
    revision: z.number().int().nonnegative(),
  }),
]);

type GroupEdit = z.infer<typeof GroupEditSchema>;
type Window = { startSec: number; endSec: number };
const EPS = 1e-7;

function windows(clips: Clip[]) {
  const result: Window[] = [];
  for (const clip of [...clips].sort((a, b) => a.startSec - b.startSec)) {
    const last = result.at(-1);
    const endSec = clipEndSec(clip);
    if (last && clip.startSec <= last.endSec + EPS) last.endSec = Math.max(last.endSec, endSec);
    else result.push({ startSec: clip.startSec, endSec });
  }
  return result;
}

function members(comp: Composition, clipId: string) {
  const clip = findClip(comp, clipId)?.clip;
  if (!clip) throw new CompositionOpError('Select an existing clip.');
  if (!clip.groupId) return [clip];
  return comp.tracks.flatMap((track) =>
    track.clips.filter((item) => item.groupId === clip.groupId),
  );
}

/** Boundaries must move together or disappear together. Never silently retarget a fade. */
function checkTransitions(comp: Composition, deltas: Map<string, number | null>) {
  for (const track of comp.tracks) {
    const ordered = [...track.clips].sort((a, b) => a.startSec - b.startSec);
    for (const { afterClipId } of track.transitions) {
      const index = ordered.findIndex((item) => item.id === afterClipId);
      const next = ordered[index + 1];
      if (index < 0 || !next || deltas.get(afterClipId) !== deltas.get(next.id))
        throw new CompositionOpError('Remove the transition or include both sides of it.');
    }
  }
}

export function planRipple(comp: Composition, clipId: string) {
  const selected = members(comp, clipId);
  const ids = new Set(selected.map((item) => item.id));
  const intervals = windows(selected);
  const changes: { id: string; lane: string; from: number; end: number; to: number | null }[] = [];
  const deltas = new Map<string, number | null>();
  const draft = structuredClone(comp);
  const locks = draft.tracks.filter((t) => t.rippleLocked).map((t) => t.id);

  // Use the union of source intervals. A linked audio/video pair removes its duration once.
  function shift(id: string, lane: string, from: number, end: number, removable: boolean) {
    let delta = 0;
    for (const cut of intervals) {
      if (end <= cut.startSec + EPS) break;
      if (from >= cut.endSec - EPS) {
        delta += cut.endSec - cut.startSec;
        continue;
      }
      if (!removable || from < cut.startSec - EPS || end > cut.endSec + EPS)
        throw new CompositionOpError(
          `Cut overlaps ${id} on ${lane}. Split at the cut edges, group it or lock the track.`,
        );
      changes.push({ id, lane, from, end, to: null });
      return null;
    }
    if (delta) changes.push({ id, lane, from, end, to: Math.max(0, from - delta) });
    return delta;
  }

  const groups = new Map<string, number | null>();
  for (const track of draft.tracks) {
    track.clips = track.clips.filter((clip) => {
      if (track.rippleLocked && ids.has(clip.id))
        throw new CompositionOpError('Unlock all selected tracks first.');
      if (!track.rippleLocked && clip.effects.some((effect) => effect.type === 'speed'))
        throw new CompositionOpError('Remove speed changes before ripple editing.');
      const delta = track.rippleLocked
        ? 0
        : shift(
            clip.id,
            track.id,
            clip.startSec,
            clipEndSec(clip),
            ids.has(clip.id) || clip.kind === 'text',
          );
      if (clip.groupId) {
        if (groups.has(clip.groupId) && groups.get(clip.groupId) !== delta)
          throw new CompositionOpError(
            'The cut would separate a different group. Ungroup it first.',
          );
        groups.set(clip.groupId, delta);
      }
      deltas.set(clip.id, delta);
      if (delta === null) return false;
      clip.startSec = Math.max(0, clip.startSec - delta);
      return true;
    });
    track.transitions = track.transitions.filter((item) => deltas.get(item.afterClipId) !== null);
  }
  checkTransitions(comp, deltas);
  function follow<T extends { id: string; startSec: number; durationSec: number }>(
    items: T[],
    lane: string,
  ) {
    return items.filter((item) => {
      const delta = shift(item.id, lane, item.startSec, item.startSec + item.durationSec, true);
      if (delta === null) return false;
      item.startSec = Math.max(0, item.startSec - delta);
      return true;
    });
  }
  if (draft.graphics) draft.graphics = follow(draft.graphics, 'Graphics');
  if (draft.soundCues) draft.soundCues = follow(draft.soundCues, 'Sound');
  if (draft.coverSec != null) {
    const at = draft.coverSec;
    const inCut = intervals.some((cut) => at >= cut.startSec && at < cut.endSec);
    const delta = intervals.reduce(
      (sum, cut) => sum + (at >= cut.endSec ? cut.endSec - cut.startSec : 0),
      0,
    );
    if (inCut || delta) {
      draft.coverSec = inCut ? null : Math.max(0, at - delta);
      changes.push({ id: 'Cover', lane: 'Cover', from: at, end: at, to: draft.coverSec });
    }
  }
  return {
    draft,
    preview: { revision: comp.rev, intervals, changes, locks, musicFixed: Boolean(comp.music) },
  };
}

export function groupOperation(comp: Composition, edit: GroupEdit): CompositionOp {
  if (edit.verb === 'ripple_delete') {
    if (edit.revision !== comp.rev)
      throw new CompositionOpError('Timeline changed. Preview the cut again.');
    return {
      op: 'setArrangement',
      arrangement: ArrangementSchema.parse(planRipple(comp, edit.clipId).draft),
    };
  }
  const draft = structuredClone(comp);
  if (edit.verb === 'ripple_lock') {
    const track = draft.tracks.find((item) => item.id === edit.trackId);
    if (!track) throw new CompositionOpError('Unknown track.');
    if (edit.locked) track.rippleLocked = true;
    else delete track.rippleLocked;
  } else if (edit.verb === 'group_clips') {
    const ids = new Set(edit.clipIds);
    if (ids.size < 2) throw new CompositionOpError('Choose at least two different clips.');
    const groupId = makeClipId();
    for (const id of ids) {
      const item = findClip(draft, id);
      if (!item || item.clip.groupId || item.track.rippleLocked)
        throw new CompositionOpError('Choose ungrouped clips on unlocked tracks.');
      item.clip.groupId = groupId;
    }
  } else {
    const selected = members(draft, edit.clipId);
    if (!selected[0]?.groupId) throw new CompositionOpError('Choose a group first.');
    if (edit.verb === 'ungroup') {
      for (const clip of selected) delete clip.groupId;
    } else {
      const delta = edit.startSec - Math.min(...selected.map((item) => item.startSec));
      const deltas = new Map(selected.map((item) => [item.id, delta]));
      checkTransitions(comp, deltas);
      for (const track of draft.tracks) {
        if (!track.clips.some((item) => deltas.has(item.id))) continue;
        if (track.rippleLocked) throw new CompositionOpError('Unlock the group tracks first.');
        for (const item of track.clips)
          if (deltas.has(item.id)) item.startSec = Math.max(0, item.startSec + delta);
        const ordered = [...track.clips].sort((a, b) => a.startSec - b.startSec);
        for (const [i, clip] of ordered.entries()) {
          const previous = ordered[i - 1];
          if (previous && clipEndSec(previous) > clip.startSec + EPS)
            throw new CompositionOpError(`Move would overlap clips on ${track.id}.`);
        }
      }
    }
  }
  return { op: 'setArrangement', arrangement: ArrangementSchema.parse(draft) };
}
