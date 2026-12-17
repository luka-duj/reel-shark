import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execa } from 'execa';
import { z } from 'zod';
import { runFfmpeg } from '../ffmpeg/run.js';
import type { MediaInfo } from '../timeline/compile.js';
import { type Composition, findClip } from '../timeline/composition.js';
import { AspectSchema } from '../timeline/reframe.js';
import type { MediaId } from '../timeline/schema.js';
import { getWorkspace } from '../workspace.js';

const Suggestion = z.object({
  fit: z.enum(['cover', 'contain']),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1).default(0.5),
  confidence: z.number().min(0).max(1),
  reason: z.string(),
});

export type FramingSuggestion = z.infer<typeof Suggestion>;

export const FramingWindow = {
  aspect: AspectSchema.optional(),
  clipId: z.string().min(1),
  startSec: z.number().nonnegative(),
  endSec: z.number().positive(),
};

function contain(reason: string): FramingSuggestion {
  return { fit: 'contain', x: 0.5, y: 0.5, confidence: 0, reason };
}

export async function suggestFraming(
  comp: Composition,
  media: Map<MediaId, MediaInfo>,
  { clipId, startSec, endSec, aspect = '9:16' }: z.infer<z.ZodObject<typeof FramingWindow>>,
): Promise<FramingSuggestion> {
  const clip = findClip(comp, clipId)?.clip;
  const info = clip?.kind === 'media' ? media.get(clip.mediaId) : undefined;
  if (!clip || clip.kind !== 'media' || !info)
    return contain('Select a media clip to suggest a crop.');
  const start = Math.max(clip.sourceInSec, clip.sourceInSec + startSec - clip.startSec);
  const end = Math.min(clip.sourceOutSec, clip.sourceInSec + endSec - clip.startSec);
  const duration = end - start;
  if (duration < 0.5 || duration > 180)
    return contain('Use a range from 0.5 to 180 seconds inside the clip.');
  const model = process.env.VIDEO_EDITOR_YUNET_MODEL;
  if (!model || !existsSync(model))
    return contain('Set VIDEO_EDITOR_YUNET_MODEL to enable face-aware framing.');
  const python = process.env.VIDEO_EDITOR_PYTHON || 'python';
  const script = ['../scripts/yunet-reframe.py', '../../scripts/yunet-reframe.py']
    .map((path) => fileURLToPath(new URL(path, import.meta.url)))
    .find(existsSync);
  if (!script) return contain('The local YuNet helper is missing.');
  const work = await mkdtemp(join(getWorkspace(), '.framing-'));
  try {
    await runFfmpeg([
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      String(start),
      '-i',
      info.path,
      '-t',
      String(duration),
      '-an',
      '-sn',
      '-vf',
      `fps=${(12 / duration).toFixed(8)},scale=640:-2`,
      '-frames:v',
      '12',
      join(work, 'frame-%04d.png'),
    ]);
    const { stdout } = await execa(python, [script, model, work, aspect], { timeout: 60_000 });
    return Suggestion.parse(JSON.parse(stdout));
  } catch {
    return contain('Face analysis is unavailable. Check Python, OpenCV, and the YuNet model.');
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
