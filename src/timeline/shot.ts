import { z } from 'zod';
import type { Framing } from './compile.js';
import { cropAt, MAX_INTERIOR_KEYS } from './motion.js';
import type { MediaId, VideoStream } from './schema.js';

const position = z.number().min(0).max(1);
const crop = z.object({ scale: z.number().min(1).max(4), x: position, y: position });
export const AccentSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
export const TargetSchema = z
  .object({
    x: position,
    y: position,
    width: position.min(0.01),
    height: position.min(0.01),
    color: AccentSchema.default('#29d3ff'),
    cursor: z.boolean().default(true),
  })
  .refine(
    (t) => t.x + t.width <= 1.000001 && t.y + t.height <= 1.000001,
    'Keep the callout inside the source image.',
  );

export const ShotSchema = z.object({
  callout: TargetSchema.safeExtend({
    sourceStart: z.number().nonnegative(),
    sourceEnd: z.number().positive(),
  })
    .refine((c) => c.sourceEnd > c.sourceStart, 'Callout needs a positive source span.')
    .optional(),
  dipColor: AccentSchema.optional(),
  purpose: z.enum(['speaker', 'proof', 'reaction', 'context', 'bridge', 'close']).optional(),
  note: z.string().trim().min(1).max(240).optional(),
  viewport: z
    .object({ width: z.number().min(0.1).max(1), height: z.number().min(0.1).max(1) })
    .optional(),
  motion: z
    .object({
      sourceStart: z.number().nonnegative(),
      sourceEnd: z.number().positive(),
      from: crop,
      to: crop,
      keyframes: z
        .array(crop.extend({ sourceSec: z.number().nonnegative() }))
        .max(MAX_INTERIOR_KEYS)
        .optional()
        .describe(
          'Intermediate crops in primary source seconds, strictly increasing between start and end.',
        ),
      ease: z.enum(['linear', 'smooth']).default('smooth'),
    })
    .refine(
      ({ sourceStart, sourceEnd }) => sourceEnd > sourceStart,
      'Motion needs a positive source span.',
    )
    .refine(
      ({ sourceStart, sourceEnd, keyframes }) =>
        !keyframes ||
        keyframes.every(
          ({ sourceSec }, i) =>
            sourceSec > (keyframes[i - 1]?.sourceSec ?? sourceStart) && sourceSec < sourceEnd,
        ),
      'Keep keyframe times in strictly increasing order between the motion endpoints.',
    )
    .optional(),
  dipInSec: z.number().min(0).max(2).optional(),
  dipOutSec: z.number().min(0).max(2).optional(),
});

export const CameraGradeSchema = z.object({
  brightness: z.number().min(-0.2).max(0.2).default(0),
  contrast: z.number().min(0.7).max(1.3).default(1),
  saturation: z.number().min(0).max(1.5).default(1),
  warmth: z.number().min(-0.2).max(0.2).default(0),
  tint: z.number().min(-0.2).max(0.2).default(0),
});
export type CameraGrade = z.infer<typeof CameraGradeSchema>;
export type Shot = z.infer<typeof ShotSchema>;

export function shotEdges(
  shot: Shot | undefined,
  keepIn: boolean,
  keepOut: boolean,
): Shot | undefined {
  if (!shot) return undefined;
  const { dipInSec, dipOutSec, ...rest } = shot;
  return {
    ...rest,
    ...(keepIn && dipInSec !== undefined ? { dipInSec } : {}),
    ...(keepOut && dipOutSec !== undefined ? { dipOutSec } : {}),
  };
}

export function shotViewport(width: number, height: number, viewport?: Shot['viewport']) {
  const side = (size: number, fraction: number) =>
    fraction === 1 ? size : Math.max(2, 2 * Math.floor((size * fraction) / 2));
  return { width: side(width, viewport?.width ?? 1), height: side(height, viewport?.height ?? 1) };
}

export function framingAtSource(
  frame: Framing,
  motion: Shot['motion'],
  sourceSec: number,
): Framing {
  if (!motion) return frame;
  return { fit: 'cover', ...cropAt(motion, sourceSec) };
}

export function estimateCrop(
  source: VideoStream,
  target: { width: number; height: number },
  frame: Framing,
) {
  const sideways = Math.abs((source.rotationDeg ?? 0) % 180) === 90;
  const width = sideways ? source.height : source.width;
  const height = sideways ? source.width : source.height;
  const factor =
    (frame.fit === 'cover' ? Math.max : Math.min)(target.width / width, target.height / height) *
    frame.scale;
  const displayed = {
    width: Math.min(target.width, width * factor),
    height: Math.min(target.height, height * factor),
  };
  const crop = { width: displayed.width / factor, height: displayed.height / factor };
  const rounded = ({ width: w, height: h }: typeof crop) => ({
    width: Math.round(w),
    height: Math.round(h),
  });
  return {
    source: { width, height },
    crop: rounded(crop),
    display: rounded(displayed),
    scaleX: displayed.width / crop.width,
    scaleY: displayed.height / crop.height,
  };
}

export function cameraGradeFilters(grade?: CameraGrade): string[] {
  if (!grade) return [];
  const { brightness, contrast, saturation, warmth, tint } = grade;
  const base = brightness !== 0 || contrast !== 1 || saturation !== 1;
  return [
    ...(base ? [`eq=brightness=${brightness}:contrast=${contrast}:saturation=${saturation}`] : []),
    ...(warmth || tint
      ? [
          `colorbalance=rm=${warmth}:bm=${-warmth}:gm=${tint}:rh=${warmth}:bh=${-warmth}:gh=${tint}:pl=1`,
        ]
      : []),
  ];
}

export function activeCamera(clip: { mediaId: MediaId; pictureSource?: { mediaId: MediaId } }) {
  return clip.pictureSource?.mediaId ?? clip.mediaId;
}
