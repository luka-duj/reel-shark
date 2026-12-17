import { describe, expect, it } from 'vitest';
import { rankShortCandidates } from '../src/timeline/short-candidates.js';
import type { ClipTranscript } from '../src/timeline/transcript.js';

const transcript: ClipTranscript = {
  clipId: 'talk',
  mediaId: 'm_aaaaaaaaaaaa',
  language: 'en',
  text: 'First idea. Then another. A new beginning.',
  retakes: [],
  transcriptId: 'transcript-1',
  words: [
    { index: 0, text: 'First', startSec: 0, endSec: 1 },
    { index: 1, text: 'idea.', startSec: 1, endSec: 3 },
    { index: 2, text: 'Then', startSec: 3.2, endSec: 4 },
    { index: 3, text: 'another.', startSec: 4, endSec: 6 },
    { index: 4, text: 'A new beginning.', startSec: 9.5, endSec: 12.5 },
  ],
};

describe('local short suggestions', () => {
  it('uses measured audio and scene boundaries while keeping transcript text out of results', () => {
    const options = { minSec: 2, maxSec: 3, limit: 3 };
    const evidence = { quiet: [{ start: 0.3, end: 2.8 }], sceneCuts: [9.5] };
    const ranked = rankShortCandidates(transcript, options, evidence);
    expect(ranked[0]).toMatchObject({
      startSec: 9.5,
      endSec: 12.5,
      range: { fromIndex: 4, toIndex: 4 },
    });
    expect(ranked[0]?.reasons).toContain('Boundary near a scene cut');
    expect(ranked.at(-1)?.reasons).toContain('17% measured audio activity');
    expect(JSON.stringify(ranked)).not.toContain('A new beginning');
    expect(rankShortCandidates(transcript, options, evidence)).toEqual(ranked);
  });

  it('returns no ranges when speech cannot reach the requested duration without crossing a long pause', () => {
    expect(rankShortCandidates(transcript, { minSec: 7, maxSec: 15 })).toEqual([]);
  });

  it('finds matching topic ranges locally and can return no matching clips', () => {
    const options = { minSec: 2, maxSec: 3 };
    expect(rankShortCandidates(transcript, { ...options, query: 'about the beginning' })).toEqual([
      expect.objectContaining({
        startSec: 9.5,
        reasons: expect.arrayContaining(['Matched 1 of 1 search terms']),
      }),
    ]);
    expect(rankShortCandidates(transcript, { ...options, query: 'history' })).toEqual([]);
  });
});
