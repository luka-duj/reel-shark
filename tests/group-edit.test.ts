import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { CompositionSchema, findClip } from '../src/timeline/composition.js';
import {
  applyVerbs,
  readComposition,
  redoDocOp,
  resetComposition,
  undoLastDocOp,
} from '../src/timeline/document-store.js';
import { groupOperation, planRipple } from '../src/timeline/group-edit.js';
import { applyOp } from '../src/timeline/ops.js';
import { makeVerbContext } from '../src/ui/timeline-tools.js';

const mediaId = 'm_aaaaaaaaaaaa';
const clip = (id: string, startSec: number, duration: number) => ({
  id,
  startSec,
  kind: 'media',
  mediaId,
  sourceOutSec: duration,
});
const text = (id: string, startSec: number, content: string) => ({
  id,
  startSec,
  kind: 'text',
  text: content,
  durationSec: 0.5,
});
const timeline = () =>
  CompositionSchema.parse({
    version: 1,
    tracks: [
      {
        id: 'video',
        kind: 'video',
        clips: [
          clip('a', 0, 2),
          clip('b', 2, 2),
          clip('c', 5, 1),
          clip('d', 6, 2),
          clip('e', 8, 2),
        ],
        transitions: [{ afterClipId: 'd', durationSec: 0.2 }],
      },
      { id: 'audio', kind: 'audio', clips: [clip('voice', 2, 2), clip('sound', 7, 1)] },
      { id: 'fixed', kind: 'audio', rippleLocked: true, clips: [clip('bed', 0, 10)] },
      {
        id: 'titles',
        kind: 'video',
        clips: [text('intro', 2, 'Start'), text('en', 7, 'Goodbye'), text('es', 7, 'Adiós')],
      },
    ],
    coverSec: 8,
    graphics: [
      { id: 'badge', startSec: 7, durationSec: 1, x: 0, y: 0, width: 1, height: 1, text: 'badge' },
    ],
    soundCues: [{ id: 'fx', mediaId, startSec: 6, durationSec: 0.5 }],
  });

it('previews disjoint grouped intervals and restores all tracks, overlays and IDs on undo/redo', async () => {
  const old = process.env.VIDEO_EDITOR_WORKSPACE;
  process.env.VIDEO_EDITOR_WORKSPACE = await mkdtemp(join(tmpdir(), 'group-edit-'));
  try {
    const ctx = makeVerbContext();
    const base = await resetComposition(timeline());
    const { doc: before } = await applyVerbs(
      [{ verb: 'group_clips', clipIds: ['b', 'voice', 'c'] }],
      ctx,
      'main',
      base.rev,
    );
    const { preview } = planRipple(before, 'b');
    expect(preview.intervals).toEqual([
      { startSec: 2, endSec: 4 },
      { startSec: 5, endSec: 6 },
    ]);
    expect(preview.locks).toEqual(['fixed']);
    expect(await readComposition()).toEqual(before);
    const edit = { verb: 'ripple_delete' as const, clipId: 'b', revision: preview.revision };
    await expect(applyVerbs([edit, { verb: 'remove', clipId: 'a' }], ctx)).rejects.toThrow(
      /on its own/,
    );
    const { doc, ops } = await applyVerbs([edit], ctx, 'main', preview.revision);
    expect(ops).toHaveLength(1);
    expect(doc.rev).toBe(before.rev + 1);
    expect(doc.tracks.map((track) => track.clips.map((item) => [item.id, item.startSec]))).toEqual([
      [
        ['a', 0],
        ['d', 3],
        ['e', 5],
      ],
      [['sound', 4]],
      [['bed', 0]],
      [
        ['en', 4],
        ['es', 4],
      ],
    ]);
    expect(doc.tracks[0]?.transitions).toEqual(before.tracks[0]?.transitions);
    expect(doc.tracks[2]).toEqual(before.tracks[2]);
    expect(doc.graphics?.[0]?.startSec).toBe(4);
    expect(doc.soundCues?.[0]?.startSec).toBe(3);
    expect(doc.coverSec).toBe(5);
    await expect(applyVerbs([edit], ctx)).rejects.toThrow(/changed/);
    const undo = await undoLastDocOp();
    expect(undo.doc).toEqual({ ...before, rev: doc.rev + 1 });
    const redo = await redoDocOp();
    expect(redo.doc).toEqual({ ...doc, rev: doc.rev + 2 });
  } finally {
    if (old === undefined) delete process.env.VIDEO_EDITOR_WORKSPACE;
    else process.env.VIDEO_EDITOR_WORKSPACE = old;
  }
});

it('moves linked clips together without colliding and supports lock and ungroup', () => {
  const base = timeline();
  const grouped = applyOp(
    base,
    groupOperation(base, { verb: 'group_clips', clipIds: ['b', 'voice'] }),
  );
  const move = { verb: 'move_group' as const, clipId: 'voice', startSec: 3 };
  expect(() => groupOperation(grouped, { ...move, startSec: 1 })).toThrow(/overlap/);
  const moved = applyOp(grouped, groupOperation(grouped, move));
  expect(findClip(moved, 'b')?.clip.startSec).toBe(3);
  expect(findClip(moved, 'voice')?.clip.startSec).toBe(3);
  const locked = applyOp(
    moved,
    groupOperation(moved, { verb: 'ripple_lock', trackId: 'video', locked: true }),
  );
  expect(() => groupOperation(locked, move)).toThrow(/Unlock/);
  const free = applyOp(grouped, groupOperation(grouped, { verb: 'ungroup', clipId: 'voice' }));
  expect(free).toEqual(base);
});

it('rejects unselected audio, partial overlays, retiming, locked members and transition splits', () => {
  const base = timeline();
  expect(() => planRipple(base, 'b')).toThrow(/voice/);
  expect(() => planRipple(base, 'bed')).toThrow();
  expect(() => planRipple(base, 'e')).toThrow(/transition/);
  const intro = findClip(base, 'intro');
  if (!intro) throw new Error('Missing intro');
  intro.clip.startSec = 1.75;
  expect(() => planRipple(base, 'a')).toThrow(/intro/);
  intro.clip.effects = [{ type: 'speed', factor: 2 }];
  expect(() => planRipple(base, 'a')).toThrow(/speed/);
});
