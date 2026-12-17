import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { atomicWriteFile } from '../session/store.js';
import { createRevisionedStore } from '../storage/revisioned-store.js';
import { resolveInWorkspace } from '../workspace.js';
import type { MediaId } from './schema.js';
import { parseSpeakerTurns } from './source-index.js';
import type { Transcript } from './transcript.js';

const Id = z.string().regex(/^[a-f0-9]{12}$/);
const WordPatch = z.object({
  index: z.number().int().nonnegative(),
  text: z.string().trim().min(1).max(128),
});
const NamePatch = z.object({
  speaker: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(120),
});
const SpeakerTurn = z.object({
  speaker: z.string(),
  start: z.number().nonnegative(),
  end: z.number().positive(),
});
const ReviewSchema = z.object({
  rev: z.number().int().nonnegative(),
  words: z.array(WordPatch),
  names: z.array(NamePatch),
  turns: z.array(SpeakerTurn),
});
type Review = z.infer<typeof ReviewSchema>;

export const SourceReviewRequest = {
  clipId: z.string().min(1),
  rawTranscriptId: Id,
  expectedReviewRevision: z.number().int().nonnegative(),
  words: z.array(WordPatch).max(1000).optional(),
  names: z.array(NamePatch).max(200).optional(),
  rttm: z.string().min(1).optional(),
};

function reviewStore(mediaId: MediaId, rawId: string) {
  const path = resolveInWorkspace(
    join('transcripts', 'review', mediaId, `${Id.parse(rawId)}.json`),
  );
  const base: Review = { rev: 0, words: [], names: [], turns: [] };
  const read = async () => {
    try {
      return ReviewSchema.parse(JSON.parse(await readFile(path, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return base;
      throw error;
    }
  };
  return {
    read,
    ...createRevisionedStore({
      read,
      write: async (doc: Review) => {
        await mkdir(dirname(path), { recursive: true });
        await atomicWriteFile(path, `${JSON.stringify(doc)}\n`);
      },
      getRev: (doc: Review) => doc.rev,
      withRev: (doc: Review, rev) => ({ ...doc, rev }),
    }),
  };
}

export async function reviewedSource(raw: Transcript, rawId: string) {
  const review = await readSourceReview(raw.mediaId, rawId);
  if (!review.rev) return { transcript: raw, review };
  const edits = new Map(review.words.map(({ index, text }) => [index, text]));
  const aliases = new Map(review.names.map(({ speaker, label }) => [speaker, label]));
  const active: typeof review.turns = [];
  let turnIndex = 0;
  const words = raw.words.map((word, index) => {
    const midpoint = (word.startSec + word.endSec) / 2;
    for (let i = active.length - 1; i >= 0; i--)
      if (active[i]!.end <= midpoint) active.splice(i, 1);
    while (review.turns[turnIndex] && review.turns[turnIndex]!.start <= midpoint) {
      const turn = review.turns[turnIndex++]!;
      if (turn.end > midpoint) active.push(turn);
    }
    const speakers = [...new Set(active.map(({ speaker }) => aliases.get(speaker) ?? speaker))];
    return {
      ...word,
      text: edits.get(index) ?? word.text,
      ...(speakers.length === 1 ? { speaker: speakers[0] } : {}),
    };
  });
  return { transcript: { ...raw, words }, review };
}

export async function readSourceReview(mediaId: MediaId, rawId: string) {
  const store = reviewStore(mediaId, rawId);
  return await store.read();
}

const stores = new Map<string, ReturnType<typeof reviewStore>>();
function storeFor(mediaId: MediaId, rawId: string) {
  const key = resolveInWorkspace(join('transcripts', 'review', mediaId, rawId));
  let store = stores.get(key);
  if (!store) {
    store = reviewStore(mediaId, rawId);
    stores.set(key, store);
  }
  return store;
}

export async function saveSourceReview(
  raw: Transcript,
  rawId: string,
  request: z.infer<z.ZodObject<typeof SourceReviewRequest>>,
) {
  if (request.rawTranscriptId !== rawId)
    throw new Error(
      'Recognition changed. Read the current source transcript before applying a correction.',
    );
  if (request.words?.some(({ index }) => index >= raw.words.length))
    throw new Error('A corrected word index is outside the transcript.');
  if (!request.words?.length && !request.names?.length && !request.rttm)
    throw new Error('Supply reviewed words, speaker labels, or an RTTM file.');
  const store = storeFor(raw.mediaId, rawId);
  const state = await store.read();
  const words = new Map(state.words.map((patch) => [patch.index, patch]));
  const names = new Map(state.names.map((patch) => [patch.speaker, patch]));
  for (const patch of request.words ?? []) {
    if (patch.text === raw.words[patch.index]?.text) words.delete(patch.index);
    else words.set(patch.index, patch);
  }
  for (const patch of request.names ?? []) names.set(patch.speaker, patch);
  let turns = state.turns;
  if (request.rttm) {
    const path = resolveInWorkspace(request.rttm);
    if ((await stat(path)).size > 2_000_000)
      throw new Error('Choose an RTTM file smaller than 2 MB.');
    turns = parseSpeakerTurns(await readFile(path, 'utf8')).sort((a, b) => a.start - b.start);
    if (!turns.length) throw new Error('The RTTM file has no speaker turns.');
  }
  return store.writeIfUnchanged(
    { rev: state.rev, words: [...words.values()], names: [...names.values()], turns },
    request.expectedReviewRevision,
  );
}
