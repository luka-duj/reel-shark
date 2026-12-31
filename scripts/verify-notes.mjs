// Run with Playwright and FFmpeg after building the editor.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const { chromium } = createRequire(import.meta.url)('playwright');
const entry = resolve(process.argv[2] ?? 'dist', 'cli.js');
const root = resolve('.test-workspace');
await mkdir(root, { recursive: true });
const workspace = await mkdtemp(join(root, 'review-notes-'));
const env = {
  ...process.env,
  VIDEO_EDITOR_WORKSPACE: workspace,
  VIDEO_EDITOR_MCP_MEDIA_CONTEXT: '0',
};
const source = join(workspace, 'sample.mp4');
execFileSync(
  env.MAKEMYCLIP_FFMPEG_PATH || 'ffmpeg',
  [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=30:duration=6',
    '-c:v',
    'libx264',
    source,
  ],
  { env },
);
const cli = (...args) => execFileSync(process.execPath, [entry, 'timeline', ...args], { env });
cli('new', '--width', '320', '--height', '180', '--fps', '30');
cli('add-media', source);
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
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const label = (name) => page.getByLabel(name, { exact: true });
  const project = page.getByText('Production project', { exact: true });
  const rail = page.locator('.doc-tl-rail');
  const notes = page.getByRole('region', { name: 'Review notes' });
  const current = notes.locator('li[aria-current=true]');
  await page.goto(url);
  await page.locator('.viewer-frame').waitFor();
  const stage = await page.locator('.viewer-stage').boundingBox();
  const frame = await page.locator('.viewer-frame').boundingBox();
  assert.ok(stage && frame && frame.height > 0);
  assert.ok(frame.y >= stage.y && frame.y + frame.height <= stage.y + stage.height + 1);
  await project.click();
  await label('Project ID').fill('walkthrough');
  await label('Project title').fill('Walkthrough');
  await label('Viewer').fill('New users');
  await label('What should they take away?').fill('Learn to make an edit');
  await button('Create project').click();
  await button('Track current draft').click();
  const metadata = page.locator('.doc-tl-meta');
  const initial = await metadata.textContent();
  const add = async (text) => {
    await page.getByLabel(/^Note at /).fill(text);
    await button('Add review note').click();
    await notes.getByText(text, { exact: false }).first().waitFor();
  };
  await rail.press('End');
  await add('Check ending');
  await rail.press('Home');
  await add('Check opening');
  await button('Next unresolved').click();
  assert.match(await current.textContent(), /Check opening/);
  await button('Finish note review').click();
  await notes.getByText(/1 of 2 open notes missed/).waitFor();
  await button('Next unresolved').click();
  await current.getByText('Resolve', { exact: true }).click();
  await button('Reopen').waitFor();
  await button('Next unresolved').click();
  assert.match(await current.textContent(), /Check ending/);
  assert.equal(Number(await rail.inputValue()), 6);
  assert.equal(await metadata.textContent(), initial);
  await page.reload();
  await project.waitFor();
  const picker = page.getByRole('combobox', { name: 'Open project' });
  if (!(await picker.isVisible())) await project.click();
  await picker.selectOption('walkthrough');
  await notes.getByText(/1 of 2 open notes missed/).waitFor();
  await button('Reopen').click();
  await notes.getByText(/2 open · 2 unvisited/).waitFor();
  await page.locator('.doc-tl-clip-media').click();
  await label('Out (s)').fill('3');
  await button('Apply trim').click();
  await notes.getByText(/Past current end/).waitFor();
  assert.equal(await notes.getByText(/Stale · revision/).count(), 2);
  await notes.getByText('6.00s', { exact: true }).click();
  assert.equal(Number(await rail.inputValue()), 3);
  console.log('Note navigation, missed count, persistence, reopening and stale trim checks passed');
} finally {
  server.kill();
  await browser.close();
}
