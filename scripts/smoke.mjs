import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const speech = process.argv[2];
const root = resolve('.test-workspace');
await mkdir(root, { recursive: true });
const workspace = await mkdtemp(join(root, 'smoke-'));
const env = { ...process.env, VIDEO_EDITOR_WORKSPACE: workspace };
delete env.VIDEO_EDITOR_MCP_MEDIA_CONTEXT;
const ffmpeg = env.MAKEMYCLIP_FFMPEG_PATH || 'ffmpeg';
const entry = resolve('dist/cli.js');
const source = join(workspace, 'source fixture.mp4');
const command = (file, args) => execFileSync(file, args, { env, encoding: 'utf8' });
const cli = (...args) => JSON.parse(command(process.execPath, [entry, ...args]));
const checksum = async (path) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex');

command(ffmpeg, [
  '-hide_banner',
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=640x360:rate=30',
  ...(speech ? ['-i', resolve(speech)] : ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=5']),
  '-map',
  '0:v:0',
  '-map',
  '1:a:0',
  '-shortest',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-c:a',
  'aac',
  source,
]);
const sourceHash = await checksum(source);
cli('timeline', 'new', '--width', '1920', '--height', '1080', '--fps', '30');
const { clipId } = cli('timeline', 'add-media', source);
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [entry, 'mcp'],
  env,
});
const client = new Client({ name: 'video-editor-smoke', version: '1.0.0' });
await client.connect(transport);
const call = async (name, args = {}) => {
  const reply = await client.callTool({ name, arguments: args });
  return {
    payload: JSON.parse(reply.content.find((part) => part.type === 'text').text),
    hasFrame: reply.content.some((part) => part.type === 'image'),
  };
};
try {
  const { tools } = await client.listTools();
  assert.ok(tools.some(({ name }) => name === 'production'));
  assert.deepEqual(
    (await call('production', { request: { action: 'list' } })).payload.projects,
    [],
  );
  const blocked = await call('timeline_transcript', { clipId });
  assert.match(blocked.payload.error, /sharing is off/);
  const main = (await call('timeline_show', { atSec: 1 })).payload;
  assert.match(main.frameError, /sharing is off/);
  assert.equal((await call('timeline_show', { atSec: 1 })).hasFrame, false);

  const timeline = speech ? 'review-short' : 'main';
  if (speech) {
    const { payload } = await call('timeline_candidates', { clipId, minSec: 6, maxSec: 22 });
    const first = payload.candidates[0];
    assert.ok(first?.range.transcriptId);
    assert.equal(JSON.stringify(payload).includes('"text":'), false);
    const edit = await call('timeline_edit', {
      timeline,
      verbs: [{ verb: 'make_short', ranges: [first.range] }],
    });
    assert.ok(edit.payload.applied > 0);
  } else {
    const stale = await call('timeline_edit', {
      expectedRevision: main.rev + 1,
      verbs: [{ verb: 'trim', clipId, sourceOutSec: 4 }],
    });
    assert.ok(stale.payload.error);
    assert.equal((await call('timeline_show')).payload.rev, main.rev);
    cli('timeline', 'trim', clipId, '0', '4');
    cli('timeline', 'reframe', '9:16');
    cli('timeline', 'add-text', 'Local render test', '3', '--track', 'captions');
  }
  assert.equal(cli('timeline', 'undo', '--timeline', timeline).undone, true);
  assert.equal(cli('timeline', 'redo', '--timeline', timeline).redone, true);
  const file = join(workspace, 'review.mp4');
  cli('timeline', 'frame', '1', join(workspace, 'preview.jpg'), '--timeline', timeline);
  const { payload: current } = await call('timeline_show', { timeline });
  const { payload: exported } = await call('timeline_export', {
    timeline,
    expectedRevision: current.rev,
    output: file,
  });
  assert.ok(exported.manifest, JSON.stringify(exported));
  const manifest = JSON.parse(await readFile(exported.manifest, 'utf8'));
  assert.equal(manifest.revision, current.rev);
  assert.equal(manifest.verification.fps, 30);
  const video = manifest.verification.streams.find((stream) => stream.codec_type === 'video');
  assert.deepEqual([video.width, video.height, video.codec_name], [1080, 1920, 'h264']);
  assert.equal(await checksum(source), sourceHash);
  console.log(
    JSON.stringify({ passed: true, workspace, export: file, manifest: exported.manifest }, null, 2),
  );
} finally {
  await client.close();
}
