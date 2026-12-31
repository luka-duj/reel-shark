import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProductionRequest } from '../src/production/schema.js';
import { runProduction } from '../src/production/service.js';
import { readProject } from '../src/production/store.js';
import { mutateComposition, readComposition } from '../src/timeline/document-store.js';
import { mediaClip, videoTrack } from '../src/timeline/ops.js';
import type { MediaId } from '../src/timeline/schema.js';
import { reviewQueue } from '../src/ui/web/src/lib/review-notes.js';

const project = 'review';
const timeline = 'draft';
let workspace: string;
beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'editor-notes-'));
  vi.stubEnv('VIDEO_EDITOR_WORKSPACE', workspace);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(workspace, { recursive: true, force: true });
});

function request(input: object) {
  return runProduction(ProductionRequest.parse({ project, timeline, ...input }), {
    allowMediaContext: false,
    interactive: true,
  });
}

async function register(expectedRevision: number) {
  await request({
    action: 'create',
    title: 'Review',
    brief: { viewer: 'New users', outcome: 'First edit' },
  });
  await request({
    action: 'track_draft',
    title: 'Cut',
    decision: 'keep',
    rights: 'cleared',
    expectedRevision,
    expectedProjectRevision: 1,
  });
  return async (expectedProjectRevision: number, input: object) => {
    await request({ expectedRevision, expectedProjectRevision, ...input });
    const draft = (await readProject(project)).drafts[0];
    if (!draft) throw new Error('Draft was lost.');
    return draft;
  };
}

it('cycles in timestamp order including ties, skips resolved notes and wraps at the end', () => {
  const note = { atSec: 2, revision: 1, open: true, text: 'Review' };
  const notes = [
    { ...note, id: 'end', atSec: 4 },
    { ...note, id: 'one' },
    { ...note, id: 'closed', open: false },
    { ...note, id: 'two' },
  ];
  const next = (at: number, id?: string) => reviewQueue(notes, 1, 5, at, id).next?.id;
  expect(next(2)).toBe('one');
  expect(next(2, 'one')).toBe('two');
  expect(next(2, 'two')).toBe('end');
  expect(next(4, 'end')).toBe('one');
  expect(next(3, 'one')).toBe('end');
  expect(reviewQueue([], 1, 5, 0).next).toBeUndefined();
});

it('retains stable IDs and pass counts, flags stale notes without seeking past a trim', async () => {
  const doc = await mutateComposition(
    [
      { op: 'addTrack', track: videoTrack({ id: 'picture' }) },
      {
        op: 'addClip',
        trackId: 'picture',
        clip: mediaClip({
          mediaId: 'm_111111111111' as MediaId,
          id: 'subject',
          startSec: 0,
          sourceOutSec: 6,
        }),
      },
    ],
    { timeline, create: true },
  );
  const save = await register(doc.rev);
  await save(2, { action: 'comment', atSec: 5, text: 'Ending' });
  const { notes } = await save(3, { action: 'comment', atSec: 2, text: 'Middle' });
  const id = notes[0]?.id;
  expect(id).toBeTruthy();
  await expect(save(4, { action: 'finish_note_review', visitedIds: ['other'] })).rejects.toThrow(
    'does not belong',
  );
  await save(4, { action: 'finish_note_review', visitedIds: [id] });
  await expect(save(4, { action: 'resolve_comment', id })).rejects.toThrow();
  await save(5, { action: 'track_draft', title: 'Retitled' });
  expect(await readComposition(timeline)).toEqual(doc);
  const trimmed = await mutateComposition([{ op: 'setTrim', clipId: 'subject', sourceOutSec: 3 }], {
    timeline,
    expectedBaseRev: doc.rev,
  });
  await expect(save(6, { action: 'resolve_comment', id })).rejects.toThrow('revision');
  const draft = (await readProject(project)).drafts[0];
  expect(draft?.noteReviews).toMatchObject([{ revision: doc.rev, open: 2, missed: 1 }]);
  expect(draft?.notes).toEqual(notes);
  const { entries } = reviewQueue(draft?.notes ?? [], trimmed.rev, 3, 0);
  expect(entries).toMatchObject([
    { stale: true, target: 2, beyondEnd: false },
    { stale: true, id, atSec: 5, target: 3, beyondEnd: true },
  ]);
});

it.skipIf(process.env.CI !== 'true')(
  'reopens approved feedback without changing the timeline or rerendering its cached preview',
  async () => {
    const doc = await mutateComposition(
      [
        { op: 'setCanvas', width: 320, height: 180, fps: 24 },
        { op: 'addTrack', track: videoTrack({ id: 'picture' }) },
        {
          op: 'addClip',
          trackId: 'picture',
          clip: {
            id: 'card',
            kind: 'color',
            color: 'navy',
            startSec: 0,
            durationSec: 3,
            effects: [],
          },
        },
      ],
      { timeline, create: true },
    );
    const save = await register(doc.rev);
    const preview = () =>
      request({ action: 'review_preview', expectedRevision: doc.rev, fromSec: 0, toSec: 2 });
    const first = (await preview()) as { cached: boolean; playback: string };
    expect(first.cached).toBe(false);
    const draft = await save(2, { action: 'comment', atSec: 1, text: 'Check color' });
    const id = draft.notes[0]?.id;
    const approve = { action: 'approve', reviewer: 'Editor' };
    await expect(save(3, approve)).rejects.toThrow('open comments');
    await save(3, { action: 'resolve_comment', id });
    expect((await save(4, approve)).approval?.revision).toEqual(doc.rev);
    const reopened = await save(5, { action: 'reopen_comment', id });
    expect(reopened.approval).toBeUndefined();
    expect(reopened.notes).toMatchObject([{ id, open: true }]);
    await expect(save(6, approve)).rejects.toThrow('open comments');
    await save(6, { action: 'finish_note_review', visitedIds: [id] });
    expect(await readComposition(timeline)).toEqual(doc);
    await expect(preview()).resolves.toMatchObject({ cached: true, playback: first.playback });
  },
  60_000,
);
