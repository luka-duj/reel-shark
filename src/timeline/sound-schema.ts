import { z } from 'zod';
import { MediaIdSchema } from './schema.js';

export const DialoguePresetSchema = z.enum(['gentle', 'noisy-room']);

export const SoundCueTimingSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  startSec: z.number().nonnegative(),
  sourceInSec: z.number().nonnegative().default(0),
  durationSec: z.number().min(0.05).max(60),
  gain: z.number().min(0).max(2).default(0.25),
});

export const SoundCueSchema = SoundCueTimingSchema.extend({ mediaId: MediaIdSchema });
export const SoundCuesSchema = z
  .array(SoundCueSchema)
  .max(32)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
    'Sound cue IDs must be unique.',
  );
