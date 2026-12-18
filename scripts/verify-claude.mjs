// Run the real Claude Code CLI with a scripted loopback Messages endpoint.
// No provider account, customer footage or saved host settings are needed.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { execa } from 'execa';

const root = resolve('.test-workspace');
await mkdir(root, { recursive: true });
const cwd = await mkdtemp(join(root, 'claude-'));
const workspace = join(cwd, 'media');
await mkdir(workspace);
const binary = process.env.CLAUDE_CLI || 'claude';
const source = join(workspace, 'source.mp4');
await execa(process.env.MAKEMYCLIP_FFMPEG_PATH || 'ffmpeg', [
  '-hide_banner',
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=640x360:rate=30:duration=2',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:duration=2',
  '-c:v',
  'libx264',
  '-c:a',
  'aac',
  source,
]);
/** @type {Array<[string, Record<string, unknown>]>} */
const sequence = [
  ['doctor', {}],
  ['timeline_edit', { verbs: [{ verb: 'add_media', path: 'source.mp4', id: 'fixture' }] }],
  ['timeline_show', {}],
  ['timeline_export', { output: 'checked.mp4' }],
];
const toolName = (name) => `mcp__reel_shark__${name}`;
const allowed = sequence.map(([name]) => toolName(name));
let calls = 0;
let failure;
let verified = false;

function reply(res, block, stream) {
  const stop = block.type === 'tool_use' ? 'tool_use' : 'end_turn';
  const message = {
    id: `msg_fixture_${calls}`,
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-4-6',
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 1 },
  };
  if (!stream) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ...message, content: [block], stop_reason: stop }));
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const send = (type, fields = {}) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`);
  send('message_start', { message });
  const tool = block.type === 'tool_use';
  send('content_block_start', {
    index: 0,
    content_block: tool ? { ...block, input: {} } : { type: 'text', text: '' },
  });
  send('content_block_delta', {
    index: 0,
    delta: tool
      ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) }
      : { type: 'text_delta', text: block.text },
  });
  send('content_block_stop', { index: 0 });
  send('message_delta', {
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: 8 },
  });
  send('message_stop');
  res.end();
}

const gateway = createServer(async (req, res) => {
  try {
    if (!req.url.startsWith('/v1/messages')) return res.writeHead(404).end();
    let raw = '';
    req.setEncoding('utf8');
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    if (req.url.includes('count_tokens')) return res.end('{"input_tokens":10}');
    const names = body.tools?.map((t) => t.name) ?? [];
    if (!raw.includes('REELSHARK_OFFLINE_CHECK'))
      return reply(res, { type: 'text', text: 'Local fixture' }, body.stream);
    if (!calls) {
      assert.ok(
        raw.includes('A complete edit does not require a shortlist'),
        'ReelShark skill was not expanded',
      );
      for (const name of allowed) assert.ok(names.includes(name), `Missing tool ${name}`);
    } else {
      const result = body.messages
        .flatMap((m) => m.content)
        .find((b) => b.tool_use_id === `toolu_check_${calls}`);
      assert.ok(result && !result.is_error, `Claude Code did not complete ${allowed[calls - 1]}`);
      const text = typeof result.content === 'string' ? result.content : result.content[0].text;
      const data = JSON.parse(text);
      assert.ok(!data.error, `MCP failed: ${data.error}`);
      if (calls === 3) {
        assert.ok(Number.isInteger(data.rev));
        sequence[3][1].expectedRevision = data.rev;
      }
      if (calls === 4) {
        assert.ok(data.exported.endsWith('checked.mp4'));
        verified = true;
        return reply(res, { type: 'text', text: 'Offline ReelShark check passed' }, body.stream);
      }
    }
    const [name, input] = sequence[calls++];
    reply(
      res,
      { type: 'tool_use', id: `toolu_check_${calls}`, name: toolName(name), input },
      body.stream,
    );
  } catch (error) {
    failure ??= error;
    res
      .writeHead(400, { 'Content-Type': 'application/json' })
      .end(
        '{"type":"error","error":{"type":"invalid_request_error","message":"Offline contract mismatch"}}',
      );
  }
});
await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
try {
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(path|systemroot|windir|comspec|pathext|temp|tmp|tmpdir|localappdata|userprofile|home|shell|programfiles|programfiles\(x86\)|appdata|lang|MAKEMYCLIP_FFMPEG_PATH)$/i.test(
          key,
        ),
      ),
    ),
    CLAUDE_CONFIG_DIR: join(cwd, 'config'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${gateway.address().port}`,
    ANTHROPIC_AUTH_TOKEN: 'loopback-fixture',
    ENABLE_TOOL_SEARCH: 'false',
  };
  const cli = (args) => execa(binary, args, { cwd, env, extendEnv: false, timeout: 120000 });
  await cli(['plugin', 'marketplace', 'add', resolve('.')]);
  await cli(['plugin', 'install', 'reel-shark@reel-shark']);
  const config = {
    mcpServers: {
      reel_shark: {
        command: process.execPath,
        args: [resolve('dist/cli.js'), 'mcp'],
        env: { VIDEO_EDITOR_WORKSPACE: workspace, VIDEO_EDITOR_MCP_MEDIA_CONTEXT: '0' },
      },
    },
  };
  const run = await cli([
    '-p',
    '/reel-shark:reel-shark REELSHARK_OFFLINE_CHECK',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--mcp-config',
    JSON.stringify(config),
    '--tools',
    '',
    '--allowedTools',
    allowed.join(','),
    '--permission-mode',
    'dontAsk',
    '--output-format',
    'json',
  ]).catch((e) => {
    throw failure ?? e;
  });
  assert.ok(verified, `No verified export: ${run.stdout.slice(0, 200)}`);
  const report = JSON.parse(await readFile(join(workspace, 'checked.mp4.json'), 'utf8'));
  assert.equal(report.verification.frames, 60);
  console.log({ verified, calls: allowed, frames: report.verification.frames });
} finally {
  gateway.close();
  gateway.closeAllConnections();
}
