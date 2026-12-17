import { z } from 'zod';

const fraction = z.number().min(0).max(1);
export const GraphicSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    startSec: z.number().nonnegative(),
    durationSec: z.number().positive(),
    x: fraction,
    y: fraction,
    width: fraction.positive(),
    height: fraction.positive(),
    entrance: z.enum(['none', 'fade', 'rise', 'slide']).default('none'),
    role: z.enum(['content', 'background']).default('content'),
    path: z.string().min(1).optional(),
    text: z.string().min(1).max(250).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .default('#151218'),
    background: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .default('#ffffff'),
  })
  .refine(
    (item) =>
      Boolean(item.path) !== Boolean(item.text) &&
      item.x + item.width <= 1.000001 &&
      item.y + item.height <= 1.000001,
    'Use one PNG or text and keep its bounds inside the frame.',
  );
export type Graphic = z.infer<typeof GraphicSchema>;
export const GraphicsSchema = z
  .array(GraphicSchema)
  .max(50)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
    'Graphic IDs must be unique.',
  );

export const BrandKitRequestSchema = z.object({
  path: z.string().min(1),
  title: z.string().min(1).max(100),
  endCard: z.boolean().default(true),
  entrance: z.enum(['none', 'fade', 'rise', 'slide']).default('rise'),
  transitionSec: z.number().min(0).max(2).optional(),
});
