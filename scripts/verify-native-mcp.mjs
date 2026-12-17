import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const exercise = process.argv[2] === '--exercise';
const existingThread = exercise ? undefined : process.argv[2];
const processArgs = existingThread ? ['app-server', 'proxy'] : ['app-server', '--stdio'];
let fixture;
if (exercise) {
  const root = resolve('.test-workspace');
  await mkdir(root, { recursive: true });
  fixture = await mkdtemp(join(root, 'native-'));
  processArgs.push(
    '-c',
    `mcp_servers.reel_shark.env.VIDEO_EDITOR_WORKSPACE=${JSON.stringify(fixture)}`,
  );
}
const host = spawn('codex', processArgs, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
const pending = new Map();
const lines = createInterface({ input: host.stdout });
let counter = 0;

function disconnect(reason) {
  for (const { reject, timer } of pending.values()) {
    clearTimeout(timer);
    reject(reason);
  }
  pending.clear();
}

host.on('error', disconnect);
host.stdin.on('error', disconnect);
host.on('exit', (code) => disconnect(new Error(`Codex app server exited with code ${code}.`)));
lines.on('line', (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const entry = pending.get(message.id);
  if (!entry || message.method) return;
  pending.delete(message.id);
  clearTimeout(entry.timer);
  if (message.error) entry.reject(new Error(message.error.message));
  else entry.resolve(message.result);
});

function request(method, params = {}) {
  const id = ++counter;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timed out waiting for ${method}.`));
    }, 40_000);
    pending.set(id, { resolve, reject, timer });
    host.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
  });
}

try {
  await request('initialize', {
    clientInfo: { name: 'reel_shark_verifier', title: 'ReelShark verifier', version: '1.0.0' },
    capabilities: { experimentalApi: true },
  });
  host.stdin.write('{"method":"initialized"}\n');
  if (existingThread) await request('config/mcpServer/reload');
  const threadId =
    existingThread ??
    (await request('thread/start', { cwd: process.cwd(), ephemeral: true })).thread.id;
  const serverName = 'reel_shark';
  const status = await request('mcpServerStatus/list', {
    threadId,
    serverName,
    detail: 'toolsAndAuthOnly',
  });
  const server = status.data.find((entry) => entry.name === serverName);
  assert.ok(server, 'Codex did not discover the registered reel_shark server.');
  assert.ok(
    server.tools.doctor &&
      server.tools.timeline_edit &&
      server.tools.timeline_export &&
      server.tools.production,
  );

  async function call(tool, args = {}) {
    const result = await request('mcpServer/tool/call', {
      threadId,
      server: serverName,
      tool,
      arguments: args,
    });
    assert.notEqual(result.isError, true, JSON.stringify(result));
    const text = result.content.find((part) => part.type === 'text');
    assert.ok(text, `No response text from ${tool}.`);
    return JSON.parse(text.text);
  }

  const doctor = await call('doctor');
  assert.equal(doctor.ok, true, JSON.stringify(doctor.checks));
  const timeline = await call('timeline_show');
  assert.equal(timeline.timeline, 'main');
  const privateTranscript = await call('timeline_transcript', { clipId: 'native-verification' });
  assert.match(privateTranscript.error, /sharing is off/);
  const production = await call('production', { request: { action: 'list' } });
  assert.ok(Array.isArray(production.projects));
  const calls = ['doctor', 'timeline_show', 'timeline_transcript', 'production'];
  let exported;
  if (fixture) {
    const source = join(fixture, 'native source.mp4');
    execFileSync(process.env.MAKEMYCLIP_FFMPEG_PATH || 'ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=30',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=4',
      '-shortest',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-c:a',
      'aac',
      source,
    ]);
    const hash = async () =>
      createHash('sha256')
        .update(await readFile(source))
        .digest('hex');
    const original = await hash();
    assert.deepEqual(timeline.tracks, []);
    const cut = await call('timeline_edit', {
      expectedRevision: timeline.rev,
      verbs: [
        { verb: 'add_media', path: source, sourceInSec: 0.5, sourceOutSec: 3.5 },
        { verb: 'reframe', aspect: '9:16' },
        {
          verb: 'add_text',
          text: 'Native MCP export',
          track: 'captions',
          startSec: 0.3,
          durationSec: 2,
        },
      ],
    });
    assert.equal(cut.document.exportable, true, JSON.stringify(cut));
    assert.equal((await call('timeline_undo')).undone, true);
    assert.equal((await call('timeline_redo')).redone, true);
    const verified = await call('timeline_show');
    const output = await call('timeline_export', {
      expectedRevision: verified.rev,
      output: 'native-export.mp4',
    });
    assert.ok(output.manifest, JSON.stringify(output));
    const manifest = JSON.parse(await readFile(output.manifest, 'utf8'));
    assert.equal(manifest.revision, verified.rev);
    assert.equal(manifest.verification.fps, 30);
    const video = manifest.verification.streams.find((stream) => stream.codec_type === 'video');
    assert.deepEqual([video.width, video.height, video.codec_name], [1080, 1920, 'h264']);
    assert.equal(await hash(), original);
    calls.push('timeline_edit', 'timeline_undo', 'timeline_redo', 'timeline_export');
    exported = output.exported;
  }
  console.log(
    JSON.stringify(
      {
        passed: true,
        server: serverName,
        tools: Object.keys(server.tools).sort(),
        calls,
        exported,
        transport: 'Codex App Server MCP',
      },
      null,
      2,
    ),
  );
} finally {
  lines.close();
  host.stdin.end();
  host.kill();
}
