import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it, vi } from 'vitest';
import { runFfmpeg } from '../src/ffmpeg/run.js';
import { buildMcpServer } from '../src/mcp/server.js';
import { ProductionRequest } from '../src/production/schema.js';
import { runProduction } from '../src/production/service.js';
import { readProject } from '../src/production/store.js';
import { applyVerbs, readComposition } from '../src/timeline/document-store.js';
import {
  storedTranscriptForClip,
  type Transcript,
  transcriptIdOf,
  transcriptPath,
} from '../src/timeline/transcript.js';
import { buildUiApp } from '../src/ui/server.js';
import { confinedMediaMap, makeVerbContext } from '../src/ui/timeline-tools.js';

const local = { allowMediaContext: true, interactive: true };
const agent = { allowMediaContext: false, interactive: false };
const request = (input: unknown, surface = local) =>
  runProduction(ProductionRequest.parse(input), surface);

it('keeps production approvals local and separates analytics by destination and window', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'editor-production-'));
  vi.stubEnv('VIDEO_EDITOR_WORKSPACE', dir);
  const [send, receive] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'production-test', version: '1' });
  const server = buildMcpServer();
  try {
    await server.connect(receive);
    await client.connect(send);
    const body = {
      action: 'create',
      project: 'series',
      title: 'Series',
      brief: { viewer: 'A first-time editor', outcome: 'Learn one practice' },
    };
    const result = await client.callTool({ name: 'production', arguments: { request: body } });
    expect(result.isError).toBeFalsy();
    expect(await readProject('series')).toMatchObject({ rev: 1, id: 'series' });
    const app = buildUiApp();
    const browser = await app.request('/api/production', {
      method: 'POST',
      headers: { host: 'localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'show', project: 'series' }),
    });
    expect(await browser.json()).toMatchObject({ rev: 1, id: 'series' });
    await expect(
      request(
        {
          action: 'approve_direction',
          timeline: 'sample',
          project: 'series',
          expectedRevision: 0,
          expectedProjectRevision: 1,
          reviewer: 'Editor',
        },
        agent,
      ),
    ).rejects.toThrow('reviewer');
    await expect(
      request({
        action: 'assemble',
        project: 'series',
        role: 'batch',
        timeline: 'another',
        aspect: '9:16',
        ranges: [
          {
            timeline: 'source',
            expectedRevision: 1,
            clipId: 'recording',
            selection: { unit: 'seconds', from: 0, to: 2 },
          },
        ],
      }),
    ).rejects.toThrow('sample direction');
    await request({
      action: 'track_draft',
      project: 'series',
      expectedProjectRevision: 1,
      timeline: 'main',
      expectedRevision: 0,
      title: 'First test',
    });
    await request({
      action: 'record_metrics',
      project: 'series',
      expectedProjectRevision: 2,
      rows: [
        {
          timeline: 'main',
          profile: 'youtube-shorts',
          windowDays: 7,
          asOf: '2026-12-09',
          engagedViews: 31,
        },
        {
          timeline: 'main',
          profile: 'youtube-shorts',
          windowDays: 14,
          asOf: '2026-12-09',
          views: 92,
        },
        { timeline: 'main', profile: 'tiktok', windowDays: 7, asOf: '2026-12-09', views: 92 },
      ],
    });
    await expect(
      request({ action: 'compare', project: 'series', profile: 'youtube-shorts', windowDays: 7 }),
    ).resolves.toMatchObject({ rows: [{ engagedViews: 31 }] });
  } finally {
    await client.close();
    await server.close();
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

it.skipIf(process.env.CI !== 'true')(
  'assembles mixed captures, reviews source words and renders approved sound with evidence',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'editor-finish-'));
    vi.stubEnv('VIDEO_EDITOR_WORKSPACE', dir);
    try {
      for (const [file, size, frequency] of [
        ['landscape', '240x144', 440],
        ['portrait', '144x240', 330],
      ] as const) {
        await runFfmpeg([
          '-f',
          'lavfi',
          '-i',
          `testsrc2=s=${size}:r=25:d=3`,
          '-f',
          'lavfi',
          '-i',
          `sine=f=${frequency}:r=48000:d=3`,
          '-c:v',
          'libx264',
          '-c:a',
          'aac',
          join(dir, `${file}.mp4`),
        ]);
      }
      await runFfmpeg(['-f', 'lavfi', '-i', 'sine=f=1100:r=48000:d=1', join(dir, 'cue.wav')]);
      await runFfmpeg(['-f', 'lavfi', '-i', 'sine=f=660:r=48000:d=6', join(dir, 'music.wav')]);
      await request({
        action: 'create',
        project: 'series',
        title: 'Series',
        brief: { viewer: 'A reader', outcome: 'A practical example' },
      });
      await expect(
        request({
          action: 'import_sources',
          project: 'series',
          expectedProjectRevision: 1,
          sources: ['landscape', 'portrait'].map((name) => ({
            timeline: name,
            title: name,
            path: `${name}.mp4`,
            rights: 'cleared',
          })),
        }),
      ).resolves.toMatchObject({ results: [{ status: 'imported' }, { status: 'imported' }] });
      const source = await readComposition('landscape');
      const clip = source.tracks[0]?.clips[0];
      if (clip?.kind !== 'media') throw new Error('Missing fixture media.');
      const original = await stat(join(dir, 'landscape.mp4'));
      const raw: Transcript = {
        version: 1,
        mediaId: clip.mediaId,
        language: 'es',
        source: 'whisper-cpp',
        model: 'fixture',
        modelKey: 'fixture',
        requestedLanguage: 'es',
        sourceSize: original.size,
        sourceMtimeMs: original.mtimeMs,
        words: [
          { text: 'Mañana', startSec: 0.36, endSec: 0.6 },
          { text: 'si.', startSec: 0.65, endSec: 1.04 },
        ],
      };
      const transcriptFile = transcriptPath(clip.mediaId);
      await mkdir(dirname(transcriptFile), { recursive: true });
      await writeFile(transcriptFile, JSON.stringify(raw));
      await writeFile(
        join(dir, 'speakers.rttm'),
        'SPEAKER audio 1 0 2 <NA> <NA> SPEAKER_00 <NA> <NA>\n',
      );
      const correction = {
        action: 'source_review',
        timeline: 'landscape',
        clipId: 'recording',
        rawTranscriptId: transcriptIdOf(raw),
        expectedReviewRevision: 0,
        words: [{ index: 1, text: 'sí.' }],
        names: [{ speaker: 'SPEAKER_00', label: 'Invitada' }],
        rttm: 'speakers.rttm',
      };
      await expect(request(correction)).resolves.toMatchObject({
        reviewRevision: 1,
        corrections: 1,
        speakerTurns: 1,
      });
      await expect(request(correction)).rejects.toThrow('expected rev');
      expect(JSON.parse(await readFile(transcriptFile, 'utf8')).words[1].text).toBe('si.');
      const { transcript } = await storedTranscriptForClip(
        source,
        'recording',
        await confinedMediaMap(source),
      );
      const transcriptId = transcriptIdOf(transcript);
      const evidence = {
        action: 'evidence',
        timeline: 'landscape',
        expectedRevision: 1,
        clipId: 'recording',
        transcriptId,
        fromIndex: 0,
        toIndex: 1,
      };
      await expect(request(evidence, local)).resolves.toMatchObject({
        excerpt: 'Mañana sí.',
        sentences: [{ speaker: 'Invitada' }],
      });
      expect(await request(evidence, agent)).not.toHaveProperty('excerpt');
      const chapters = {
        action: 'chapters',
        timeline: 'landscape',
        expectedRevision: 1,
        clipId: 'recording',
        transcriptId,
      };
      await expect(request(chapters, agent)).resolves.toMatchObject({
        chapters: [{ fromIndex: 0, toIndex: 1, boundary: 'start' }],
      });
      expect(await request(chapters, agent)).not.toHaveProperty('chapters.0.terms');
      const ranges = ['landscape', 'portrait'].map((timeline) => ({
        timeline,
        clipId: 'recording',
        expectedRevision: 1,
        selection: { unit: 'seconds', from: 0.1, to: 2.1 },
        frame: { fit: timeline === 'landscape' ? 'contain' : 'cover' },
      }));
      const launchCut = {
        timeline: 'launch-sample',
        aspect: '16:9',
        ranges: [
          {
            ...ranges[0],
            launchBeat: 'hook',
            selection: { unit: 'words', from: 0, to: 1, transcriptId },
          },
          { ...ranges[1], launchBeat: 'demo' },
        ],
      };
      const complete = {
        timeline: 'complete-wide',
        aspect: '16:9',
        ranges: ranges.map(({ timeline, clipId, expectedRevision }) => ({
          timeline,
          clipId,
          expectedRevision,
          selection: { unit: 'clip' },
        })),
      };
      const fullPreview = await request({ ...complete, action: 'preview_assembly' }, agent);
      expect(fullPreview).toMatchObject({
        durationSec: 6,
        pieces: [
          { atSec: 0, sourceInSec: 0, sourceOutSec: 3 },
          { atSec: 3, sourceInSec: 0, sourceOutSec: 3 },
        ],
      });
      expect(fullPreview).not.toHaveProperty('launch');
      const browser = await buildUiApp().request('/api/production', {
        method: 'POST',
        headers: { host: 'localhost', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...complete, action: 'assemble' }),
      });
      expect(browser.status).toBe(200);
      expect(await readComposition(complete.timeline)).toMatchObject({
        width: 1920,
        height: 1080,
        fit: 'contain',
        socialProfile: 'standard-landscape',
      });
      expect((await readComposition('landscape')).rev).toBe(1);
      const preview = await request({ ...launchCut, action: 'preview_assembly' }, agent);
      expect(preview).toMatchObject({
        preview: true,
        durationSec: 2.68,
        launch: {
          sections: [
            { beat: 'hook', fromSec: 0, toSec: 0.68 },
            { beat: 'demo', fromSec: 0.68, toSec: 2.68 },
          ],
        },
      });
      expect(JSON.stringify(preview)).not.toContain('Mañana');
      await expect(readComposition(launchCut.timeline)).rejects.toThrow();
      const { preview: _, ...report } = preview as Record<string, unknown>;
      await expect(request({ ...launchCut, action: 'assemble' }, agent)).resolves.toMatchObject({
        ...report,
        revision: 1,
      });
      await expect(
        request({
          action: 'assemble',
          project: 'series',
          role: 'sample',
          timeline: 'sample',
          aspect: '9:16',
          blurredFill: true,
          ranges,
        }),
      ).resolves.toMatchObject({
        canvas: { width: 1080, height: 1920 },
        pieces: [{ timeline: 'landscape' }, { timeline: 'portrait' }],
      });
      await request({
        action: 'track_draft',
        project: 'series',
        expectedProjectRevision: 2,
        timeline: 'sample',
        expectedRevision: 1,
        title: 'Mixed sources',
        decision: 'keep',
        rights: 'cleared',
      });
      await request({
        action: 'approve_direction',
        project: 'series',
        expectedProjectRevision: 3,
        timeline: 'sample',
        expectedRevision: 1,
        reviewer: 'Editor',
      });
      await expect(
        request({
          action: 'assemble',
          project: 'series',
          role: 'batch',
          timeline: 'sample-wide',
          aspect: '16:9',
          ranges,
        }),
      ).resolves.toMatchObject({ canvas: { width: 1920, height: 1080 } });
      const mix = await applyVerbs(
        [
          { verb: 'set_dialogue', preset: 'noisy-room' },
          { verb: 'set_picture_source', clipId: 'shot-2', path: 'landscape.mp4', offsetSec: 0.2 },
          { verb: 'set_music', path: 'music.wav', gain: 0.09 },
          {
            verb: 'put_sound_cue',
            id: 'beat',
            path: 'cue.wav',
            startSec: 1.5,
            sourceInSec: 0,
            durationSec: 0.45,
            gain: 0.65,
          },
          { verb: 'set_cover', atSec: 0.53 },
        ],
        makeVerbContext(),
        'sample',
        1,
      );
      await request({
        action: 'approve',
        project: 'series',
        expectedProjectRevision: 4,
        timeline: 'sample',
        expectedRevision: mix.doc.rev,
        reviewer: 'Editor',
      });
      await expect(
        request({
          action: 'export',
          project: 'series',
          timeline: 'sample',
          expectedRevision: 1,
          output: 'exports/out.mp4',
        }),
      ).rejects.toThrow('timeline is now');
      const exported = await request({
        action: 'export',
        project: 'series',
        timeline: 'sample',
        expectedRevision: mix.doc.rev,
        output: 'exports/out.mp4',
      });
      expect(exported).toMatchObject({
        timeline: 'sample',
        revision: mix.doc.rev,
        reviewer: 'Editor',
        projectRevision: 6,
      });
      expect(await readFile(join(dir, 'exports', 'out.srt'), 'utf8')).toContain('Mañana sí.');
      await request({
        action: 'translated_srt',
        timeline: 'sample',
        expectedRevision: mix.doc.rev,
        language: 'en',
        reviewed: true,
        output: 'exports/out.en.srt',
        text: ['Tomorrow, yes.'],
      });
      expect(await readFile(join(dir, 'exports', 'out.en.srt'), 'utf8')).toContain(
        'Tomorrow, yes.',
      );
      const qa = await request({
        action: 'quality',
        timeline: 'sample',
        expectedRevision: mix.doc.rev,
        output: 'exports/out.mp4',
      });
      expect(qa).toMatchObject({ blockers: [], rendered: { durationSec: 4 } });
      const tone = async (start: number, frequency = 1100) => {
        const { stderr } = await runFfmpeg([
          '-ss',
          String(start),
          '-i',
          join(dir, 'exports', 'out.mp4'),
          '-t',
          '0.15',
          '-vn',
          '-af',
          `bandpass=f=${frequency}:width_type=h:width=35,volumedetect`,
          '-f',
          'null',
          '-',
        ]);
        return Number(/mean_volume:\s*(-?[\d.]+)/.exec(stderr)?.[1]);
      };
      expect((await tone(1.63)) - (await tone(1.12))).toBeGreaterThan(10);
      expect((await tone(2.45, 330)) - (await tone(2.45, 440))).toBeGreaterThan(8);
      // The same project can deliver the full landscape version beside the vertical sample.
      const wideScope = { project: 'series', timeline: complete.timeline, expectedRevision: 1 };
      await request({
        action: 'track_draft',
        ...wideScope,
        expectedProjectRevision: 6,
        title: 'Full presentation',
        decision: 'keep',
        rights: 'cleared',
      });
      await request({
        action: 'approve',
        ...wideScope,
        expectedProjectRevision: 7,
        reviewer: 'Editor',
      });
      const wideExport = await request(
        { action: 'export', ...wideScope, output: 'exports/full.mp4' },
        agent,
      );
      expect(wideExport).toMatchObject({
        profile: 'standard-landscape',
        revision: 1,
        projectRevision: 9,
      });
      expect(await readFile(join(dir, 'exports', 'full.srt'), 'utf8')).toContain('Mañana sí.');
      expect((await readProject('series')).exports.map((item) => item.profile)).toEqual([
        'shared-vertical',
        'standard-landscape',
      ]);
    } finally {
      vi.unstubAllEnvs();
      await rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
