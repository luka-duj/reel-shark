import type { OutlineSentence } from '../timeline/transcript.js';

const stop = new Set([
  'and',
  'the',
  'but',
  'you',
  'your',
  'this',
  'there',
  'that',
  'what',
  'have',
  'with',
  'they',
  'from',
  'into',
  'about',
  'para',
  'por',
  'las',
  'los',
  'que',
  'una',
  'esto',
  'esa',
  'ese',
  'esas',
  'esos',
  'este',
  'está',
  'como',
  'cómo',
  'con',
  'del',
  'también',
]);

function synopsis(sentences: OutlineSentence[]) {
  const counts = new Map<string, number>();
  for (const sentence of sentences) {
    const tokens = sentence.text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
    for (const word of new Set(tokens))
      if (!stop.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'))
    .slice(0, 8)
    .map(([term]) => term);
}

/** Place suggested chapter boundaries at speech gaps or topic resets. A regular
 * listening window remains available when the lexical evidence is sparse. */
export function suggestChapters(sentences: OutlineSentence[], includeTerms: boolean) {
  const chunks: { items: OutlineSentence[]; boundary: string }[] = [];
  let chunk: OutlineSentence[] = [];
  let boundary = 'start';
  for (const [index, sentence] of sentences.entries()) {
    const first = chunk[0];
    const previous = chunk.at(-1);
    if (first && previous && sentence.startSec - first.startSec >= 28) {
      const gap = sentence.startSec - previous.endSec;
      const here = synopsis(chunk.slice(-4));
      const next = new Set(synopsis(sentences.slice(index, index + 4)));
      const lexical = here.length >= 4 && next.size >= 4 && !here.some((word) => next.has(word));
      if (gap >= 2.2 || lexical || sentence.startSec - first.startSec >= 100) {
        chunks.push({ items: chunk, boundary });
        chunk = [];
        boundary = gap >= 2.2 ? 'speech-gap' : lexical ? 'topic-reset' : 'listening-window';
      }
    }
    chunk.push(sentence);
  }
  if (chunk.length) chunks.push({ items: chunk, boundary });
  return chunks.flatMap(({ items, boundary }) => {
    const first = items[0];
    const last = items.at(-1);
    if (!first || !last) return [];
    return [
      {
        startSec: first.startSec,
        endSec: last.endSec,
        fromIndex: first.fromIndex,
        toIndex: last.toIndex,
        boundary,
        ...(includeTerms ? { terms: synopsis(items) } : {}),
      },
    ];
  });
}
