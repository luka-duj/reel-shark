// Run after building. --long exercises a full edit beyond the Shorts limit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve('.test-workspace');
await mkdir(root, { recursive: true });
const workspace = await mkdtemp(join(root, 'landscape-'));
const env = { ...process.env, VIDEO_EDITOR_WORKSPACE: workspace };
delete env.VIDEO_EDITOR_MCP_MEDIA_CONTEXT;
const duration = process.argv.includes('--long') ? 185 : 5;
const entry = resolve('dist/cli.js');
const profile = 'standard-landscape';
const timeline = 'full-video';
const source = join(workspace, 'lecture.mp4');
execFileSync(
  env.MAKEMYCLIP_FFMPEG_PATH || 'ffmpeg',
  [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'smptebars=size=640x360:rate=30',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-t',
    String(duration),
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    source,
  ],
  { env },
);
const cli = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [entry, 'timeline', ...args], { env, encoding: 'utf8' }),
  );
cli('new');
const { clipId } = cli('add-media', source);
const client = new Client({ name: 'landscape-smoke', version: '1' });
await client.connect(
  new StdioClientTransport({ command: process.execPath, args: [entry, 'mcp'], env }),
);
async function call(name, args = {}) {
  const reply = await client.callTool({ name, arguments: args }, undefined, { timeout: 600000 });
  const result = JSON.parse(reply.content[0].text);
  assert.ok(!result.error, result.error);
  return result;
}
try {
  const catalog = await call('timeline_social_profiles');
  assert.equal(catalog.profiles[profile].master.width, 1920);
  const main = await call('timeline_show');
  const request = {
    timeline,
    aspect: '16:9',
    ranges: [{ timeline: 'main', clipId, expectedRevision: main.rev, selection: { unit: 'clip' } }],
  };
  const preview = await call('production', { request: { ...request, action: 'preview_assembly' } });
  assert.equal(preview.durationSec, duration);
  const draft = await call('production', { request: { ...request, action: 'assemble' } });
  assert.deepEqual(draft.pieces, preview.pieces);
  await call('timeline_edit', {
    timeline,
    expectedRevision: draft.revision,
    verbs: [
      { verb: 'set_cover', atSec: 1 },
      {
        verb: 'set_shot',
        clipId: 'shot-1',
        shot: {
          purpose: 'proof',
          callout: { x: 0.2, y: 0.2, width: 0.25, height: 0.1, sourceStart: 0.1, sourceEnd: 2 },
        },
      },
    ],
  });
  const { rev } = await call('timeline_show', { timeline });
  const preflight = await call('timeline_social_profiles', { timeline, profile });
  assert.deepEqual(preflight.blockers, []);
  const result = await call('timeline_export', {
    timeline,
    expectedRevision: rev,
    output: 'lecture-final.mp4',
  });
  assert.equal(result.social.profile, profile);
  assert.ok((await stat(result.cover)).size > 0);
  const { verification } = JSON.parse(await readFile(result.manifest, 'utf8'));
  const video = verification.streams.find((s) => s.codec_type === 'video');
  assert.deepEqual(
    [video.width, video.height, verification.frames, verification.fps],
    [1920, 1080, duration * 30, 30],
  );
  assert.ok(Math.abs(verification.audioEndSec - duration) < 0.05);
  assert.equal((await call('timeline_show')).rev, main.rev);
  console.log({ workspace, profile, duration, frames: verification.frames, cover: result.cover });
} finally {
  await client.close();
}
