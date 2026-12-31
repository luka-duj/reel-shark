// Optional browser regression check. Run after building with Playwright available to Node.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve('.test-workspace');
await mkdir(root, { recursive: true });
const workspace = await mkdtemp(join(root, 'first-edit-'));
const other = await mkdtemp(join(root, 'other-'));
const entry = resolve('dist/cli.js');
const env = {
  ...process.env,
  VIDEO_EDITOR_WORKSPACE: workspace,
  VIDEO_EDITOR_MCP_MEDIA_CONTEXT: '0',
};
const source = join(workspace, 'test.mp4');
const sound = join(workspace, 'tone.wav');
execFileSync(
  env.MAKEMYCLIP_FFMPEG_PATH || 'ffmpeg',
  [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=30:duration=20',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-map',
    '0:v',
    '-c:v',
    'libx264',
    source,
    '-map',
    '1:a',
    sound,
  ],
  { env },
);
const cli = (...args) =>
  JSON.parse(
    execFileSync(process.execPath, [entry, 'timeline', ...args], { env, encoding: 'utf8' }),
  );
cli('new', '--width', '1920', '--height', '1080', '--fps', '30');
cli('add-media', source);

async function compareFolder(folder, expected) {
  const client = new Client({ name: 'first-edit-test', version: '1.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [entry, 'mcp'],
      env: { ...env, VIDEO_EDITOR_WORKSPACE: folder },
    }),
  );
  try {
    const call = async (name, args = {}) =>
      JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
    const report = await call('doctor', { expectedWorkspace: expected });
    assert.equal(
      report.checks.find((c) => c.id === 'workspace').status,
      folder === workspace ? 'ok' : 'fail',
    );
    if (folder === workspace) {
      assert.equal(report.ok, true);
      return (await call('timeline_show')).rev;
    }
  } finally {
    await client.close();
  }
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.BROWSER_EXECUTABLE,
});
const server = spawn(process.execPath, [entry, 'ui', '--no-open'], {
  env,
  stdio: ['ignore', 'pipe', 'inherit'],
});
try {
  const lines = createInterface({ input: server.stdout });
  const first = await lines[Symbol.asyncIterator]().next();
  const url = first.value?.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(url);
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(15000);
  // Capture the value without overwriting the user's clipboard.
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          window.copiedPath = value;
        },
      },
    }),
  );
  await page.goto(url);
  await page.getByRole('button', { name: 'Copy path' }).click();
  const path = await page.evaluate(() => window.copiedPath);
  assert.equal(path, workspace);
  const revision = await compareFolder(workspace, path);
  assert.ok(revision != null);
  await compareFolder(other, path);
  assert.equal(await compareFolder(workspace, path), revision);
  assert.deepEqual(await readdir(other), []);
  console.log('Workspace copy, mismatch and reconnection passed', revision);

  let uploads = 0;
  let edits = 0;
  page.on('request', (req) => {
    if (req.url().endsWith('/api/import')) uploads++;
    if (req.url().includes('/api/timeline/verbs')) edits++;
  });
  // Simulate a large drop without allocating or transferring 100 MiB.
  const largeDialog = page.waitForEvent('dialog');
  const dropping = page.locator('.import-zone').evaluate((zone) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['fixture'], 'large.mp4', { type: 'video/mp4' }));
    Object.defineProperty(transfer.files[0], 'size', { value: 100 * 1024 * 1024 });
    zone.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  });
  const prompt = await largeDialog;
  const summary = prompt.message();
  await prompt.dismiss();
  await dropping;
  assert.ok(summary.includes('104,857,600 bytes') && summary.includes('1 file?'), summary);
  assert.equal(uploads, 0);
  const input = page.locator('.import-zone input[type=file]');
  const total = (await stat(source)).size + (await stat(sound)).size;
  for (const accept of [false, true]) {
    const dialogPromise = page.waitForEvent('dialog');
    const picking = input.setInputFiles([source, sound]);
    const dialog = await dialogPromise;
    const message = dialog.message();
    if (accept) await dialog.accept();
    else await dialog.dismiss();
    await picking;
    assert.ok(
      message.includes('2 files') &&
        message.includes(`${total.toLocaleString('en-US')} bytes`) &&
        message.includes(join(workspace, 'imports')),
      message,
    );
    if (!accept) {
      assert.equal(uploads, 0);
      assert.ok(!(await readdir(workspace)).includes('imports'));
    }
  }
  await page.locator('.import-zone-recent').waitFor();
  assert.equal(uploads, 1);
  assert.equal((await readdir(join(workspace, 'imports'))).length, 2);
  console.log('Cancel, retry and byte total passed');

  const proxy = page.getByRole('checkbox', { name: 'Proxy preview' });
  await proxy.check();
  await page.waitForFunction(() => document.querySelector('.viewer-frame')?.naturalWidth === 960);
  await page.getByText('Production project', { exact: true }).click();
  const play = page.getByRole('button', { name: 'Play around cut' });
  await play.click();
  await page
    .locator('.draft-playback')
    .filter({ hasText: 'Proxy · 960 × 540' })
    .waitFor({ timeout: 60000 });
  await play.click();
  await page.locator('.draft-playback').filter({ hasText: 'Cached' }).waitFor();
  await proxy.uncheck();
  await page.waitForFunction(() => document.querySelector('.viewer-frame')?.naturalWidth === 1920);
  await page.getByText('Production project', { exact: true }).click();
  assert.equal(edits, 0);
  console.log('Proxy frame size, playback cache and full-size restoration passed');

  const clips = page.locator('.doc-tl-clip-media');
  await clips.first().waitFor();
  if (!(await page.locator('.doc-tl-clip-media.selected').count())) await clips.first().click();
  const split = page.locator('[aria-keyshortcuts="s"]');
  await split.waitFor();
  await page.keyboard.press('s');
  assert.ok(await split.isDisabled());
  await page.locator('.doc-tl-rail').press('ArrowRight');
  await page.waitForSelector('[aria-keyshortcuts="s"]:enabled');
  await page.locator('.clip-inspector input').first().focus();
  await page.keyboard.press('s');
  await page.getByRole('button', { name: '+ New op' }).click();
  await page.locator('[role=dialog]').waitFor();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('s');
  await page.keyboard.press('Escape');
  await page.locator('[role=dialog]').waitFor({ state: 'hidden' });
  await page.locator('.doc-tl-rail').focus();
  await page.keyboard.press('Shift+s');
  await page.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', repeat: true })),
  );
  assert.equal(edits, 0);
  let release;
  const gate = new Promise((resolveGate) => {
    release = resolveGate;
  });
  await page.route('**/api/timeline/verbs*', async (route) => {
    await gate;
    await route.continue();
  });
  await page.keyboard.down('s');
  await page.waitForSelector('[aria-keyshortcuts="s"]:disabled');
  await page.keyboard.down('s');
  await page.keyboard.up('s');
  await page.keyboard.press('s');
  release();
  await clips.nth(1).waitFor();
  assert.equal(await clips.count(), 2);
  assert.equal(edits, 1);
  const rail = page.locator('.doc-tl-rail');
  const metadata = page.locator('.doc-tl-meta');
  const afterSplit = await metadata.textContent();
  const scroll = page.locator('.doc-tl-scroll');
  const previous = page.getByRole('button', { name: 'Previous cut', exact: true });
  const next = page.getByRole('button', { name: 'Next cut', exact: true });
  await rail.press('Home');
  assert.ok(await previous.isDisabled());
  await next.click();
  const cut = Number(await rail.inputValue());
  assert.ok(cut > 0 && cut < 1);
  await rail.press('PageDown');
  assert.ok(await next.isDisabled());
  assert.ok(await scroll.evaluate((element) => element.scrollLeft > 0));
  await rail.press('PageUp');
  assert.equal(Number(await rail.inputValue()), cut);
  assert.equal(await scroll.evaluate((element) => element.scrollLeft), 0);
  await previous.click();
  assert.equal(Number(await rail.inputValue()), 0);
  assert.equal(await metadata.textContent(), afterSplit);
  assert.equal(edits, 1);
  console.log('Cut navigation passed without additional edits');
  console.log('Boundary, editable field, dialog, modifiers, repeat, busy and single split passed');

  await clips.nth(1).click();
  await rail.press('Home');
  await rail.press('PageDown');
  await rail.press('ArrowRight');
  const keyPosition = Number(await rail.inputValue());
  const shot = page.getByText('Shot purpose, motion and color', { exact: true });
  await shot.click();
  await page.getByLabel('Animate the crop').check();
  const addKey = page.getByRole('button', { name: /Add keyframe at playhead/ });
  await addKey.click();
  assert.ok(await addKey.isDisabled());
  const keyZoom = page.getByRole('group', { name: /Keyframe 1/ }).getByLabel('Zoom');
  await keyZoom.fill('2.25');
  const saveShot = page.getByRole('button', { name: 'Save shot' });
  await saveShot.click();
  await page.locator('.doc-tl-meta').filter({ hasNotText: afterSplit }).waitFor();
  await shot.click();
  assert.equal(await keyZoom.inputValue(), '2.25');
  await rail.press('ArrowRight');
  await page.getByRole('button', { name: 'Go to keyframe' }).click();
  assert.equal(Number(await rail.inputValue()), keyPosition);
  const afterKey = await metadata.textContent();
  await page.getByRole('button', { name: 'Remove keyframe' }).click();
  await saveShot.click();
  await page.locator('.doc-tl-meta').filter({ hasNotText: afterKey }).waitFor();
  const afterRemoval = await metadata.textContent();
  await page.getByTitle('Undo timeline edit').click();
  await page.locator('.doc-tl-meta').filter({ hasNotText: afterRemoval }).waitFor();
  await shot.click();
  assert.equal(await keyZoom.inputValue(), '2.25');
  console.log('Crop keyframe save, seek, removal and undo passed');

  await shot.click();
  const group = page.locator('summary').filter({ hasText: 'Group and ripple' });
  await group.click();
  await page.getByRole('checkbox', { name: /^0\.00–/ }).check();
  await page.getByRole('button', { name: 'Group clips', exact: true }).click();
  await group.filter({ hasText: '2 linked' }).waitFor();
  await group.click();
  const beforePreview = await metadata.textContent();
  await page.getByRole('button', { name: 'Preview ripple delete' }).click();
  const apply = page.getByRole('button', { name: 'Apply ripple delete' });
  await apply.waitFor();
  assert.equal(await metadata.textContent(), beforePreview);
  await apply.click();
  await clips.first().waitFor({ state: 'detached' });
  await page.getByTitle('Undo timeline edit').click();
  await clips.nth(1).waitFor();
  if (!(await group.isVisible())) await clips.first().click();
  await group.filter({ hasText: '2 linked' }).waitFor();
  console.log('Clip grouping, ripple preview, apply and linked undo passed');
} finally {
  server.kill();
  await browser.close();
}
