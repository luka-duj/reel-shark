import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it, vi } from 'vitest';
import { runFfmpeg } from '../../src/ffmpeg/run.js';
import { buildMcpServer } from '../../src/mcp/server.js';
import { mutateComposition, readComposition } from '../../src/timeline/document-store.js';
import { textClip, videoTrack } from '../../src/timeline/ops.js';
import { startUiServer } from '../../src/ui/server.js';

it.skipIf(process.env.CI !== 'true')(
  'edits and exports both social mixes and a matching cover',
  async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'video-editor-social-'));
    vi.stubEnv('VIDEO_EDITOR_WORKSPACE', workspace);
    const source = join(workspace, 'portrait.mp4');
    const bed = join(workspace, 'bed.wav');
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'social-test', version: '1' });
    const server = buildMcpServer();
    try {
      await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=180x320:rate=30000/1001:duration=5',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=220:sample_rate=48000:duration=5',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-shortest',
        source,
      ]);
      await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=880:sample_rate=48000:duration=5',
        bed,
      ]);
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      async function call(name: string, args: Record<string, unknown>) {
        const result = await client.callTool({ name, arguments: args });
        const blocks = result.content as { type: string; text?: string }[];
        const response = JSON.parse(blocks.find((b) => b.type === 'text')?.text ?? '{}');
        expect(response.error).toBeUndefined();
        return response;
      }
      await call('timeline_edit', {
        verbs: [
          { verb: 'add_media', id: 'speaker', path: source, sourceInSec: 0.17, sourceOutSec: 4.11 },
          {
            verb: 'set_panels',
            clipId: 'speaker',
            panels: {
              topShare: 0.6,
              top: { scale: 1.2, x: 0.15 },
              bottom: { scale: 1.4, x: 0.8 },
              bottomHoldSec: 0.65,
            },
          },
          { verb: 'set_cover', atSec: 0.8 },
          {
            verb: 'set_music',
            path: bed,
            gain: 0.3,
            duck: true,
            mode: 'mix',
            automation: [
              { atSec: 0, gain: 0.3 },
              { atSec: 2, gain: 0.6 },
            ],
          },
        ],
      });
      const stored = await readComposition();
      const original = stored.tracks[0]?.clips[0];
      if (original?.kind !== 'media') throw new Error('Missing fixture media');
      await mutateComposition([
        { op: 'addTrack', track: videoTrack({ id: 'captions' }) },
        {
          op: 'addClip',
          trackId: 'captions',
          clip: textClip({
            id: 'subtitle',
            text: 'Hoy probamos',
            startSec: 1.33,
            durationSec: 1,
            speechAnchor: {
              mediaId: original.mediaId,
              originClipId: original.id,
              transcriptId: 'fixture',
              fromIndex: 2,
              toIndex: 3,
              sourceInSec: 1.5,
              sourceOutSec: 2.5,
            },
          }),
        },
      ]);
      const edit = await call('timeline_edit', {
        verbs: [
          { verb: 'edit_text', clipId: 'subtitle', text: 'Hoy construimos' },
          { verb: 'trim', clipId: 'speaker', sourceInSec: 0.4 },
          { verb: 'split', clipId: 'speaker', atSec: 1.5 },
        ],
      });
      const ui = await startUiServer({ openBrowser: false });
      try {
        const preview = await fetch(
          `${ui.url}/api/timeline/audition/speaker?from=.2&to=1.2&rev=${edit.document.rev}`,
        );
        expect(preview.status).toBe(200);
        expect(new Uint8Array(await preview.arrayBuffer()).byteLength).toBeGreaterThan(500);
        expect(
          (await fetch(`${ui.url}/api/timeline/audition/speaker?from=.2&to=1.2&rev=0`)).status,
        ).toBe(409);
      } finally {
        await ui.stop();
      }
      const cover = await call('timeline_export', {
        format: 'cover',
        expectedRevision: edit.document.rev,
        output: 'cover.jpg',
      });
      expect(cover.atSec).toBe(0.8);
      expect((await readFile(cover.exported)).subarray(0, 3)).toEqual(
        Buffer.from([0xff, 0xd8, 0xff]),
      );
      const mixed = await call('timeline_export', {
        expectedRevision: edit.document.rev,
        output: 'mixed.mp4',
      });
      const variant = await call('timeline_edit', {
        expectedRevision: edit.document.rev,
        verbs: [{ verb: 'set_music', mode: 'music-only' }],
      });
      const music = await call('timeline_export', {
        expectedRevision: variant.document.rev,
        output: 'music.mp4',
      });
      const saved = await readComposition();
      expect(saved.tracks[1]?.clips[0]).toMatchObject({
        text: 'Hoy construimos',
        speechAnchor: { fromIndex: 2, toIndex: 3 },
      });
      expect(saved.music).toMatchObject({ gain: 0.3, mode: 'music-only' });
      expect(mixed.durationSec).toBeCloseTo(music.durationSec, 3);
      async function voiceBand(path: string) {
        const { stderr } = await runFfmpeg([
          '-i',
          path,
          '-vn',
          '-af',
          'bandpass=f=220:width_type=h:width=16,volumedetect',
          '-f',
          'null',
          '-',
        ]);
        return Number(stderr.match(/mean_volume:\s*(-?[\d.]+)/)?.[1]);
      }
      expect((await voiceBand(mixed.exported)) - (await voiceBand(music.exported))).toBeGreaterThan(
        18,
      );
    } finally {
      await client.close();
      await server.close();
      vi.unstubAllEnvs();
      await rm(workspace, { recursive: true, force: true });
    }
  },
  120_000,
);

it.skipIf(process.env.CI !== 'true')(
  'auditions five ranges and keeps three editable drafts',
  async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'video-editor-queue-'));
    const source = join(workspace, 'examples.mp4');
    const model = join(workspace, 'fixture-model.bin');
    vi.stubEnv('VIDEO_EDITOR_WORKSPACE', workspace);
    vi.stubEnv('VIDEO_EDITOR_MCP_MEDIA_CONTEXT', '0');
    vi.stubEnv('MAKEMYCLIP_WHISPER_MODEL', model);
    const [transport, receiver] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'queue-test', version: '1' });
    const server = buildMcpServer();
    try {
      await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=128x224:rate=30:duration=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=220:sample_rate=48000:duration=25',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-shortest',
        source,
      ]);
      await writeFile(model, 'local fixture');
      await server.connect(receiver);
      await client.connect(transport);
      const ingested = await client.callTool({
        name: 'timeline_edit',
        arguments: { verbs: [{ verb: 'add_media', path: source, id: 'examples' }] },
      });
      expect(ingested.isError).toBeFalsy();
      const clip = (await readComposition()).tracks[0]?.clips[0];
      if (clip?.kind !== 'media') throw new Error('Missing fixture media');
      const [file, modelFile] = await Promise.all([stat(source), stat(model)]);
      const words = [
        'Teams plan launches carefully.',
        'Designers test accessible interfaces.',
        'Operators document failures clearly.',
        'Builders reduce repeated maintenance.',
        'Reviewers compare plain alternatives.',
        'Managers discuss meaningful outcomes.',
      ].flatMap((sentence, i) =>
        sentence.split(' ').map((text, j) => ({
          text,
          startSec: i * 4 + j * 0.8,
          endSec: i * 4 + j * 0.8 + 0.6,
        })),
      );
      await mkdir(join(workspace, 'transcripts'));
      await writeFile(
        join(workspace, 'transcripts', `${clip.mediaId}.json`),
        JSON.stringify({
          version: 1,
          mediaId: clip.mediaId,
          language: 'en',
          source: 'whisper-cpp',
          model: 'fixture-model.bin',
          modelKey: `${model}:${modelFile.size}:${modelFile.mtimeMs}`,
          requestedLanguage: 'en',
          sourceSize: file.size,
          sourceMtimeMs: file.mtimeMs,
          words,
        }),
      );
      const ui = await startUiServer({ openBrowser: false });
      try {
        const request = await client.callTool({
          name: 'timeline_candidates',
          arguments: {
            clipId: 'examples',
            language: 'en',
            minSec: 2,
            maxSec: 5,
            limit: 5,
            includeExcerpts: true,
          },
        });
        const blocks = request.content as { type: string; text?: string }[];
        const result = JSON.parse(blocks.find((b) => b.type === 'text')?.text ?? '{}');
        expect(result.candidates).toHaveLength(5);
        expect(result.reviewPath).toContain('review=examples');
        expect(result.coverage.speechThroughSec).toBeGreaterThan(24);
        expect(
          result.candidates.every(
            (candidate: { excerpt?: string }) => candidate.excerpt === undefined,
          ),
        ).toBe(true);
        let extended = false;
        for (const [i, candidate] of result.candidates.entries()) {
          const extend = !extended && i < 3 && candidate.range.fromIndex > 0;
          const previous = words[candidate.range.fromIndex - 1];
          if (extend && !previous) throw new Error('Missing preceding word');
          const from = extend && previous ? previous.startSec : candidate.startSec;
          const preview = await fetch(
            `${ui.url}/api/timeline/audition/examples?rev=${result.revision}&from=${from}&to=${candidate.endSec}`,
          );
          expect(preview.status).toBe(200);
          expect((await preview.arrayBuffer()).byteLength).toBeGreaterThan(500);
          if (i >= 3) continue;
          const name = `draft-${i}`;
          const range = extend
            ? { ...candidate.range, fromIndex: candidate.range.fromIndex - 1 }
            : candidate.range;
          extended ||= extend;
          const edit = await fetch(`${ui.url}/api/timeline/verbs?timeline=${name}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              verbs: [
                {
                  verb: 'make_short',
                  sourceRevision: result.revision,
                  ranges: [range],
                  captions: false,
                },
              ],
            }),
          });
          expect(edit.status).toBe(200);
          expect((await readComposition(name)).tracks[0]?.clips).toHaveLength(1);
        }
        expect(extended).toBe(true);
      } finally {
        await ui.stop();
      }
    } finally {
      await client.close();
      await server.close();
      vi.unstubAllEnvs();
      await rm(workspace, { recursive: true, force: true });
    }
  },
  120_000,
);
