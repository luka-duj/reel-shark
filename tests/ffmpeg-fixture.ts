import { vi } from 'vitest';

// Keep argument handling and real subprocess I/O on every platform.
// Windows cannot execute a Node shebang directly.
export function useNodeFfmpeg() {
  vi.doMock('execa', async (importOriginal) => {
    const actual = await importOriginal<typeof import('execa')>();
    return {
      ...actual,
      execa: (file: string, args: string[], options: import('execa').Options) =>
        file === process.env.MAKEMYCLIP_FFMPEG_PATH && file.endsWith('.cjs')
          ? actual.execa(process.execPath, [file, ...args], options)
          : actual.execa(file, args, options),
    };
  });
}
