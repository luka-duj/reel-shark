import { createHash } from 'node:crypto';
import { z } from 'zod';
import { endsSentence } from './captions.js';
import type { MediaInfo } from './compile.js';
import { type Composition, findClip } from './composition.js';
import type { MediaId } from './schema.js';
import type { ShortRange } from './shorts.js';
import { indexSourceEvidence, readSpeakerOverlap } from './source-index.js';
import { type ClipTranscript, outlineSentences } from './transcript.js';

export const EditorialGoal = z.enum([
  'general',
  'education',
  'product',
  'story',
  'questions',
  'education-story',
]);

export const candidateOptions = {
  minSec: z.number().min(2).max(180).default(12),
  maxSec: z.number().min(2).max(180).default(60),
  limit: z.number().int().min(1).max(20).default(5),
  scenes: z.boolean().default(false),
  query: z.string().trim().min(2).max(200).optional(),
  ranking: z.enum(['editorial', 'baseline']).default('editorial'),
  goal: EditorialGoal.default('general'),
};

export const CandidateOptionsSchema = z
  .object(candidateOptions)
  .refine(({ minSec, maxSec }) => minSec <= maxSec, {
    message: 'Minimum duration must be at most the maximum duration.',
  });

export interface ShortCandidate {
  id: string;
  startSec: number;
  endSec: number;
  score: number;
  reasons: string[];
  reasonCodes: string[];
  range: ShortRange;
}

interface CandidateEvidence {
  quiet?: { start: number; end: number }[];
  sceneCuts?: number[];
  overlaps?: { start: number; end: number }[];
}

function lowerBound(length: number, before: (index: number) => boolean): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (before(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}

function activityWithin(
  quiet: NonNullable<CandidateEvidence['quiet']>,
  start: number,
  end: number,
) {
  let seconds = 0;
  for (
    let i = lowerBound(quiet.length, (index) => (quiet[index]?.end ?? Infinity) < start);
    i < quiet.length;
    i++
  ) {
    const span = quiet[i];
    if (!span || span.start > end) break;
    seconds += Math.max(0, Math.min(end, span.end) - Math.max(start, span.start));
  }
  return Math.max(0, 1 - seconds / (end - start));
}

function nearCut(cuts: readonly number[], time: number): boolean {
  const index = lowerBound(cuts.length, (i) => (cuts[i] ?? Infinity) < time - 0.45);
  return (cuts[index] ?? Infinity) <= time + 0.45;
}

const QUERY_STOP_WORDS = new Set([
  'about',
  'and',
  'for',
  'the',
  'with',
  'una',
  'con',
  'los',
  'las',
  'para',
  'sobre',
  'del',
  'que',
  'como',
  'pero',
  'por',
  'una',
  'esto',
  'eso',
  'hay',
  'son',
  'muy',
  'this',
  'that',
  'you',
  'your',
  'they',
  'have',
  'are',
  'from',
  'then',
]);

function searchTerms(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{Mark}/gu, '')
      .match(/[\p{Letter}\p{Number}]{2,}/gu) ?? []
  );
}

// Adapted from Chopify's overlap_ratio (MIT). Compare against the shorter
// interval so a nested cut does not crowd the review list with duplicates.
function overlapRatio(a: ShortCandidate, b: ShortCandidate): number {
  const overlap = Math.max(0, Math.min(a.endSec, b.endSec) - Math.max(a.startSec, b.startSec));
  return overlap / Math.min(a.endSec - a.startSec, b.endSec - b.startSec);
}

function topicWords(input: string): Set<string> {
  return new Set(
    searchTerms(input).filter((term) => term.length >= 3 && !QUERY_STOP_WORDS.has(term)),
  );
}

function topicSimilarity(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / (a.size + b.size - shared || 1);
}

function conversationRisk(text: string, wordCount: number): number {
  // ASR speaker markers and repeated fragments are weak evidence. They are
  // surfaced separately from measured overlap supplied by an analyzer.
  const turns = [...text.matchAll(/(?:^|\s)[-–—]\s+/gu)].length;
  const terms = searchTerms(text);
  let repeated = 0;
  for (let i = 3; i < terms.length; i++) {
    if (terms[i] === terms[i - 2] && terms[i - 1] === terms[i - 3]) repeated++;
  }
  return Math.min(1, turns / 4 + repeated / Math.max(4, wordCount / 8));
}

const goalSignals: Record<Exclude<z.infer<typeof EditorialGoal>, 'general'>, RegExp> = {
  education: /\b(?:how to|step|because|tip|learn|primero|pasos?|porque|consejo|cómo)\b/iu,
  product:
    /\b(?:demo|feature|click|button|result|watch|bot[oó]n|funci[oó]n|resultado|haz clic|mira)\b/iu,
  story:
    /\b(?:at first|one day|happened|realized|finally|un d[ií]a|al principio|ocurri[oó]|por fin)\b/iu,
  questions: /[?¿]/u,
  'education-story':
    /\b(?:how to|because|tip|step|learn|primero|porque|consejo|at first|one day|happened|realized|finally|un d[ií]a|al principio|ocurri[oó]|por fin)\b/iu,
};

export function rankShortCandidates(
  transcript: ClipTranscript,
  options: Partial<z.input<typeof CandidateOptionsSchema>> = {},
  evidence: CandidateEvidence = {},
): ShortCandidate[] {
  const { minSec, maxSec, limit, query, ranking, goal } = CandidateOptionsSchema.parse(options);
  const { clipId, transcriptId, words } = transcript;
  const sentences = outlineSentences(words.map((word) => ({ ...word, clipId })));
  const terms = new Set(
    query ? searchTerms(query).filter((term) => !QUERY_STOP_WORDS.has(term)) : [],
  );
  if (query && terms.size === 0) return [];
  const sentenceMatches = terms.size
    ? sentences.map((sentence) => searchTerms(sentence.text).filter((term) => terms.has(term)))
    : [];
  const preferred = Math.max(minSec, Math.min(30, maxSec));
  const ranked: Array<{ candidate: ShortCandidate; topic: Set<string> }> = [];

  // Evaluate natural starts and endings, keeping the best end for each start.
  for (const [index, first] of sentences.entries()) {
    let best: ShortCandidate | undefined;
    let bestTopic = new Set<string>();
    const matched = new Set<string>();
    let speakingSec = 0;
    let previousEnd = first.startSec;
    let windowText = '';
    for (let cursor = index; cursor < sentences.length; cursor++) {
      const last = sentences[cursor];
      if (!last || last.endSec - first.startSec > maxSec || last.startSec - previousEnd > 3) break;
      const duration = last.endSec - first.startSec;
      speakingSec += Math.max(0, last.endSec - Math.max(previousEnd, last.startSec));
      previousEnd = last.endSec;
      windowText += ` ${last.text}`;
      for (const term of sentenceMatches[cursor] ?? []) matched.add(term);
      if (duration < minSec) continue;
      if (terms.size && matched.size === 0) continue;

      const endsCleanly = endsSentence(last.text);
      const density = Math.min(1, speakingSec / duration);
      const activity = evidence.quiet
        ? activityWithin(evidence.quiet, first.startSec, last.endSec)
        : undefined;
      const contextDependent =
        /^(?:[-–—]\s*)?(and|but|so|then|also|y|pero|entonces|también|así que|eso|esto|en este caso)\b/iu.test(
          first.text.trim(),
        );
      const cleanScene =
        evidence.sceneCuts &&
        (nearCut(evidence.sceneCuts, first.startSec) || nearCut(evidence.sceneCuts, last.endSec));
      const durationMatch = 1 - Math.min(1, Math.abs(duration - preferred) / preferred);
      const originalScore =
        (0.4 * (activity ?? density) +
          0.25 * durationMatch +
          0.22 * Number(endsCleanly) +
          0.13 * Number(!contextDependent) +
          (cleanScene ? 0.06 : 0)) /
        (evidence.sceneCuts?.length ? 1.06 : 1);
      const relevance = terms.size ? matched.size / terms.size : null;
      const topic = ranking === 'editorial' ? topicWords(windowText) : new Set<string>();
      const overlap = evidence.overlaps?.length
        ? 1 - activityWithin(evidence.overlaps, first.startSec, last.endSec)
        : 0;
      const risk =
        ranking === 'editorial'
          ? conversationRisk(windowText, last.toIndex - first.fromIndex + 1)
          : 0;
      const independent = !contextDependent && topicWords(first.text).size >= 3;
      const speechFit = Math.max(0, 1 - Math.abs((activity ?? density) - 0.83) / 0.83);
      const editorial =
        ranking === 'baseline'
          ? originalScore
          : Math.max(
              0,
              0.24 * speechFit +
                0.12 * durationMatch +
                0.25 * Number(endsCleanly) +
                0.26 * Number(independent) +
                0.1 * Math.min(1, topic.size / 12) +
                (cleanScene ? 0.03 : 0) -
                0.3 * overlap -
                0.18 * risk,
            );
      const goalMatch =
        goal !== 'general' && ranking === 'editorial' && goalSignals[goal].test(windowText);
      const score = Math.min(
        100,
        Math.round(
          100 * (relevance === null ? editorial : 0.6 * relevance + 0.4 * editorial) +
            (goalMatch ? 7 : 0),
        ),
      );
      if (best && best.score >= score) continue;
      const range = { clipId, fromIndex: first.fromIndex, toIndex: last.toIndex, transcriptId };
      best = {
        id: createHash('sha256').update(JSON.stringify(range)).digest('hex').slice(0, 16),
        startSec: first.startSec,
        endSec: last.endSec,
        score,
        reasons: [
          endsCleanly ? 'Sentence ending' : 'Pause or transcript boundary',
          activity === undefined
            ? `${Math.round(density * 100)}% transcript coverage`
            : `${Math.round(activity * 100)}% measured audio activity`,
          ...(contextDependent ? ['Opening may need earlier context'] : []),
          ...(cleanScene ? ['Boundary near a scene cut'] : []),
          ...(terms.size ? [`Matched ${matched.size} of ${terms.size} search terms`] : []),
          ...(independent && ranking === 'editorial' ? ['Opening names its subject'] : []),
          ...(risk > 0.35 ? ['Review rapid turns or repetition'] : []),
          ...(overlap > 0.1 ? ['Measured speech overlap'] : []),
          ...(goalMatch ? [`Language matches the ${goal} brief`] : []),
        ],
        reasonCodes: [
          endsCleanly ? 'sentence-ending' : 'fragment-ending',
          ...(independent ? ['self-contained-opening'] : ['check-opening-context']),
          ...(risk > 0.35 ? ['turn-or-repetition-risk'] : []),
          ...(overlap > 0.1 ? ['speech-overlap'] : []),
          ...(cleanScene ? ['scene-boundary'] : []),
          ...(terms.size ? ['topic-match'] : []),
          ...(goalMatch ? ['brief-language-signal'] : []),
        ],
        range,
      };
      bestTopic = topic;
    }
    if (best) ranked.push({ candidate: best, topic: bestTopic });
  }

  const selected: typeof ranked = [];
  while (selected.length < limit) {
    let pick: (typeof ranked)[number] | undefined;
    let best = -Infinity;
    for (const entry of ranked) {
      if (selected.some(({ candidate }) => overlapRatio(entry.candidate, candidate) > 0.55))
        continue;
      const similarity = selected.reduce(
        (worst, prior) => Math.max(worst, topicSimilarity(entry.topic, prior.topic)),
        0,
      );
      const adjusted = entry.candidate.score - (ranking === 'editorial' ? 22 * similarity : 0);
      if (adjusted > best) {
        pick = entry;
        best = adjusted;
      }
    }
    if (!pick) break;
    selected.push(pick);
  }
  return selected.map(({ candidate }) => candidate);
}

/** Use the transcript to find possible ranges and actual media to rank their pacing. */
export async function discoverClipCandidates(
  comp: Composition,
  media: Map<MediaId, MediaInfo>,
  transcript: ClipTranscript,
  options: Partial<z.input<typeof CandidateOptionsSchema>> = {},
) {
  const checked = CandidateOptionsSchema.parse(options);
  const clip = findClip(comp, transcript.clipId)?.clip;
  const source = clip?.kind === 'media' ? media.get(clip.mediaId) : undefined;
  if (!clip || clip.kind !== 'media' || !source || transcript.words.length === 0) {
    return { candidates: rankShortCandidates(transcript, checked), coverage: null };
  }
  const sourceDurationSec = Math.max(clip.sourceOutSec, source.durationSec ?? 0);
  const indexed = await indexSourceEvidence(
    source.path,
    sourceDurationSec,
    source.hasAudio,
    checked.scenes,
  );
  const offset = clip.startSec - clip.sourceInSec;
  const quiet =
    indexed.audioThroughSec >= clip.sourceOutSec
      ? indexed.quiet.map(({ start, end }) => ({ start: start + offset, end: end + offset }))
      : undefined;
  const sceneCuts =
    indexed.scenesThroughSec >= clip.sourceOutSec
      ? indexed.sceneCuts.map((time) => time + offset)
      : undefined;
  const overlap = await readSpeakerOverlap(clip.mediaId);
  const overlaps = overlap?.map(({ start, end }) => ({ start: start + offset, end: end + offset }));
  return {
    candidates: rankShortCandidates(transcript, checked, { quiet, sceneCuts, overlaps }),
    coverage: {
      sourceDurationSec,
      speechThroughSec: sourceDurationSec,
      audioThroughSec: indexed.audioThroughSec,
      scenesThroughSec: indexed.scenesThroughSec,
      failed: indexed.failed,
      overlap: overlap ? ('local-diarization' as const) : ('not-indexed' as const),
    },
  };
}
