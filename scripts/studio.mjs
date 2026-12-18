import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
if (
  !existsSync(join(root, 'dist', 'web', 'index.html')) ||
  !existsSync(join(root, 'dist', 'cli.js'))
) {
  console.error(
    'ReelShark needs a build. Ask your assistant to run pnpm install --frozen-lockfile and pnpm build in the ReelShark folder.',
  );
  process.exit(1);
}
if (!process.env.VIDEO_EDITOR_WORKSPACE && !process.env.MAKEMYCLIP_WORKSPACE) {
  process.env.VIDEO_EDITOR_WORKSPACE = join(root, '.media');
}
process.argv.splice(2, 0, 'ui');
await import('../dist/cli.js');
