import { describe, expect, it } from 'vitest';
import { checkMp4Timing } from '../src/timeline/run-plan.js';
import { detectSpeakerOverlap } from '../src/timeline/source-index.js';

describe('frame-accurate render verification', () => {
  const expected = { fps: 30, frames: 180, audioSamples: 288000 };
  const fixture = {
    streams: [
      {
        codec_type: 'video',
        codec_name: 'h264',
        avg_frame_rate: '30/1',
        start_time: '0.000000',
        duration: '6.000000',
        nb_frames: '180',
        nb_read_frames: '180',
      },
      { codec_type: 'audio', codec_name: 'aac', start_time: '0.000000', duration: '6.010000' },
    ],
    format: { duration: 6.01 },
  };

  it('allows one AAC packet but verifies the decoded frame count', () => {
    expect(checkMp4Timing(fixture, expected, 'final MP4', true).frames).toBe(180);
    const changed = structuredClone(fixture);
    const video = changed.streams[0];
    if (!video) throw new Error('Missing video stream');
    video.nb_read_frames = '178';
    expect(() => checkMp4Timing(changed, expected, 'final MP4', true)).toThrow(/178 frames/);
  });

  it('identifies the fold and stream when cuts accrue audio drift', () => {
    const drifted = structuredClone(fixture);
    const audio = drifted.streams[1];
    if (!audio) throw new Error('Missing audio stream');
    audio.duration = '6.080000';
    drifted.format.duration = 6.08;
    expect(() => checkMp4Timing(drifted, expected, 'fold:cut:3')).toThrow(
      /fold:cut:3.*audio ends at 6.080s/,
    );
  });
});

it('distinguishes overlapping speakers from a repeated segment of the same speaker', () => {
  const rttm = [
    'SPEAKER one 1 1.0 4.0 <NA> <NA> A <NA> <NA>',
    'SPEAKER one 1 2.0 1.0 <NA> <NA> A <NA> <NA>',
    'SPEAKER one 1 4.0 3.0 <NA> <NA> B <NA> <NA>',
  ].join('\n');
  expect(detectSpeakerOverlap(rttm)).toEqual([{ start: 4, end: 5 }]);
});
