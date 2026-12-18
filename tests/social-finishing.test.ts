import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { runFfmpeg } from '../src/ffmpeg/run.js';
import { planCaptions } from '../src/timeline/captions.js';
import { buildFrameAtPlan, compileTimeline } from '../src/timeline/compile.js';
import { emptyComposition, findClip } from '../src/timeline/composition.js';
import { resetComposition } from '../src/timeline/document-store.js';
import { applyOps, mediaClip, videoTrack } from '../src/timeline/ops.js';
import { planReframe } from '../src/timeline/reframe.js';
import { renderTimeline, runPlan } from '../src/timeline/run-plan.js';
import type { MediaId } from '../src/timeline/schema.js';
import { socialPreflight } from '../src/timeline/social-check.js';
import { repeatedTranscriptPhrases, type Transcript } from '../src/timeline/transcript.js';
import { lowerVerb, type VerbContext } from '../src/timeline/verbs.js';
import { buildUiApp } from '../src/ui/server.js';

const mediaId = 'm_aaaaaaaaaaaa' as MediaId;
const context = {} as VerbContext;
const clip = mediaClip({ id: 'a', mediaId, startSec: 0, sourceInSec: 0, sourceOutSec: 3 });
const transcript: Transcript = {
  version: 1,
  mediaId,
  language: 'es',
  source: 'whisper-cpp',
  model: 'fixture',
  modelKey: 'fixture',
  requestedLanguage: 'es',
  sourceSize: 1,
  sourceMtimeMs: 1,
  words: [
    { text: 'Mañana', startSec: 0.4, endSec: 0.8 },
    { text: 'si', startSec: 0.81, endSec: 1.2 },
  ],
};

it('serves the shared browser catalog and rejects a stale subtitle export', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shorts-ui-'));
  vi.stubEnv('VIDEO_EDITOR_WORKSPACE', dir);
  try {
    await resetComposition(emptyComposition(), 'pilot');
    const app = buildUiApp();
    const profiles = await app.request('/api/social-profiles', { headers: { host: 'localhost' } });
    expect(profiles.status).toBe(200);
    expect(await profiles.json()).toMatchObject({
      master: { width: 1080, height: 1920, fps: 30, loudness: -14 },
      profiles: {
        'standard-landscape': {
          master: { width: 1920, height: 1080, fps: 30 },
          ratios: ['16:9'],
          cover: 'jpeg',
        },
      },
    });
    const stale = await app.request('/api/timeline/export?timeline=pilot', {
      method: 'POST',
      headers: { host: 'localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'srt', expectedRevision: 0 }),
    });
    expect(stale.status).toBe(409);
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

it('preserves reviewed Spanish text and timing and flags regrouped cues', async () => {
  const picture = applyOps(emptyComposition(), [
    { op: 'addTrack', track: { ...videoTrack({ id: 'v0' }), clips: [clip] } },
  ]);
  const initial = applyOps(
    picture,
    (await planCaptions(picture, { maxWords: 7 }, async () => ({ clip, transcript }))).ops,
  );
  const cue = initial.tracks.find((track) => track.id === 'captions')?.clips[0];
  if (cue?.kind !== 'text') throw new Error('Expected generated caption.');
  const reviewed = applyOps(
    initial,
    await lowerVerb(
      initial,
      {
        verb: 'correct_caption',
        clipId: cue.id,
        text: 'Mañana sí.',
        startSec: 0.5,
      },
      context,
    ),
  );
  const regenerated = applyOps(
    reviewed,
    (
      await planCaptions(reviewed, { maxWords: 7 }, async () => ({
        clip,
        transcript: { ...transcript, modelKey: 'refreshed' },
      }))
    ).ops,
  );
  expect(regenerated.tracks.find((track) => track.id === 'captions')?.clips[0]).toMatchObject({
    text: 'Mañana sí.',
    confirmedCaption: true,
    startSec: 0.5,
  });
  await expect(
    planCaptions(reviewed, { maxWords: 1 }, async () => ({ clip, transcript })),
  ).rejects.toThrow(/confirmed cue/);
  expect(findClip(reviewed, cue.id)?.clip).toMatchObject({ text: 'Mañana sí.' });
});

it('applies standard 16:9 and checks long-form titles, covers, duration and orientation', async () => {
  const portrait = emptyComposition({ width: 1080, height: 1920 });
  const profile = 'standard-landscape';
  expect(socialPreflight(portrait, profile).blockers).toMatchObject([{ code: 'landscape-aspect' }]);
  const comp = applyOps(portrait, [
    ...(await lowerVerb(
      portrait,
      { verb: 'apply_social_profile', profile, feedCrop: false },
      context,
    )),
    { op: 'addTrack', track: videoTrack({ id: 'v0' }) },
    { op: 'addClip', trackId: 'v0', clip },
  ]);
  expect(comp).toMatchObject({
    width: 1920,
    height: 1080,
    fps: 30,
    socialProfile: profile,
    loudness: { targetLufs: -14 },
  });
  const captions = await planCaptions(comp, {}, async () => ({ clip, transcript }));
  const report = socialPreflight(applyOps(comp, captions.ops), profile, [30], 3600);
  expect(report).toMatchObject({
    blockers: [],
    cover: 'jpeg',
    coverAspect: 16 / 9,
    bounds: { left: 0.05, bottom: 0.08 },
  });
  expect(report.warnings.map((item) => item.code)).toEqual(['cover-unset', 'destination-review']);
  const back = applyOps(comp, planReframe(comp, { aspect: '9:16' }).ops);
  expect(back.socialProfile).toBeUndefined();
  expect(back).toMatchObject({ width: 1080, height: 1920 });
  expect(socialPreflight(emptyComposition({ width: 426, height: 240 }), profile).blockers).toEqual(
    [],
  );
});

it('keeps destination rules separate from layout, Content ID, and cadence review', () => {
  const comp = emptyComposition({ width: 1920, height: 1080, fps: 30 });
  const result = socialPreflight(comp, 'youtube-shorts', [24, 30], 70);
  expect(result.blockers.map((finding) => finding.code)).toEqual(['shorts-aspect']);
  expect(result.warnings.map((finding) => finding.code)).toEqual(
    expect.arrayContaining(['content-id', 'cadence', 'aspect-recommendation']),
  );
  expect(
    socialPreflight(emptyComposition({ width: 1080, height: 1350 }), 'linkedin-feed', [], 4)
      .blockers,
  ).toEqual([]);
  expect(
    repeatedTranscriptPhrases(
      'Soy un eco Soy un eco Soy un eco'.split(' ').map((text, i) => ({
        text,
        startSec: i,
        endSec: i + 1,
      })),
    ),
  ).toEqual([{ startSec: 0, endSec: 9, code: 'repeated-phrase' }]);
});

it.skipIf(process.env.CI !== 'true')(
  'renders rotated VFR footage, graphics and reviewed SRT through one timeline',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'shorts-2026-'));
    vi.stubEnv('VIDEO_EDITOR_WORKSPACE', dir);
    try {
      const original = join(dir, 'capture.mp4');
      const rotated = join(dir, 'rotated.mp4');
      const logo = join(dir, 'logo.png');
      await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=s=240x160:r=24:d=4',
        '-f',
        'lavfi',
        '-i',
        'sine=r=44100:d=4',
        '-vf',
        "select='not(mod(n,2))+not(mod(n,5))'",
        '-fps_mode',
        'vfr',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        original,
      ]);
      await runFfmpeg(['-display_rotation', '90', '-i', original, '-c', 'copy', rotated]);
      await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'color=c=red:s=64x32',
        '-frames:v',
        '1',
        '-threads',
        '1',
        logo,
      ]);
      const second = mediaClip({
        id: 'b',
        mediaId,
        startSec: 1.5,
        sourceInSec: 1.5,
        sourceOutSec: 3,
      });
      const comp = applyOps(emptyComposition({ width: 216, height: 384, fps: 30 }), [
        {
          op: 'addTrack',
          track: { ...videoTrack({ id: 'v0' }), clips: [{ ...clip, sourceOutSec: 1.5 }, second] },
        },
        { op: 'setSocialProfile', profile: 'shared-vertical' },
        { op: 'setCover', atSec: 0.6 },
        {
          op: 'setGraphics',
          graphics: [
            {
              id: 'logo',
              startSec: 0.5,
              durationSec: 1,
              x: 0.1,
              y: 0.15,
              width: 0.3,
              height: 0.1,
              path: logo,
              entrance: 'fade',
              role: 'content',
              background: '#ffffff',
              color: '#151218',
            },
          ],
        },
      ]);
      const reviewed = applyOps(
        comp,
        (
          await planCaptions(comp, { clipId: 'a' }, async () => ({
            clip: { ...clip, sourceOutSec: 1.5 },
            transcript,
          }))
        ).ops,
      );
      const media = new Map([[mediaId, { path: rotated, hasAudio: true }]]);
      const output = join(dir, 'short.mp4');
      const plan = compileTimeline(reviewed, { dir, media, output });
      const segments = plan.steps.filter((step) => step.label.startsWith('segment'));
      expect(segments).toHaveLength(2);
      expect(segments.map((step) => step.args.join(' ')).join('\n')).not.toContain('afade');
      const graphic = comp.graphics?.[0];
      if (!graphic) throw new Error('Missing graphic fixture');
      await expect(
        lowerVerb(
          reviewed,
          { verb: 'set_graphics', graphics: [{ ...graphic, path: 'missing.png' }] },
          context,
        ),
      ).rejects.toThrow(/missing\.png/);
      const report = await renderTimeline(reviewed, media, output, 'main', { subtitles: 'both' });
      expect(report.social?.warnings.some((finding) => finding.code === 'cadence')).toBe(true);
      if (!report.srt || !report.cover) throw new Error('Missing SRT or cover');
      expect(await readFile(report.srt, 'utf8')).toContain('Mañana si');
      const manifest = JSON.parse(await readFile(report.manifest, 'utf8'));
      expect(manifest.verification).toMatchObject({ frames: 90, audioEndSec: 3, fps: 30 });
      expect(manifest.deliveryAudio.integratedLufs).toBeTypeOf('number');
      const preview = join(dir, 'preview.jpg');
      await runPlan(buildFrameAtPlan(reviewed, { dir, media, output: preview }, 0.6));
      expect((await readFile(preview)).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
      expect((await readFile(report.cover)).subarray(0, 3)).toEqual(
        Buffer.from([0xff, 0xd8, 0xff]),
      );
    } finally {
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  },
  60_000,
);
