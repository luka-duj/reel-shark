import { readFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { z } from 'zod';
import { getWorkspace, resolveInWorkspace } from '../workspace.js';
import { videoLayers } from './compile.js';
import { type Composition, clipEndSec } from './composition.js';
import { graphicPng } from './graphic-assets.js';
import { type BrandKitRequestSchema, type Graphic, GraphicsSchema } from './graphic-schema.js';
import { type CompositionOp, colorClip } from './ops.js';
import { AccentSchema } from './shot.js';
import { socialGuide } from './social-profiles.js';

const KIT_PREFIX = 'brand-kit-';
const END_ID = `${KIT_PREFIX}end`;
const BrandKitSchema = z.object({
  version: z.literal(1),
  logo: z.string().min(1),
  mark: z.string().min(1),
  accent: AccentSchema.optional(),
  ink: AccentSchema.optional(),
  endCard: z.string().min(1).optional(),
  ground: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .default('#ffffff'),
});

export function validateGraphics(graphics: Graphic[]) {
  const checked = GraphicsSchema.parse(graphics);
  for (const graphic of checked)
    if (graphic.path) graphic.path = relative(getWorkspace(), graphicPng(graphic.path));
  return checked;
}

export async function planBrandKit(
  comp: Composition,
  request: z.infer<typeof BrandKitRequestSchema>,
): Promise<CompositionOp[]> {
  const path = resolveInWorkspace(request.path);
  if ((await stat(path)).size > 64_000) throw new Error('Brand kit JSON exceeds 64 KB.');
  const kit = BrandKitSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  const asset = (file: string) => {
    if (isAbsolute(file)) throw new Error('Brand kit assets must be relative to the kit.');
    return graphicPng(resolve(dirname(path), file));
  };
  const logo = asset(kit.logo);
  const mark = asset(kit.mark);
  const endCard = request.endCard && kit.endCard ? asset(kit.endCard) : null;
  const { picture } = videoLayers(comp);
  if (!picture) throw new Error('Add a picture clip before applying a brand kit.');
  const existingEnd = picture.clips.find((clip) => clip.id === END_ID);
  if (
    existingEnd &&
    picture.clips.some(
      (clip) => clip.id !== END_ID && clipEndSec(clip) > existingEnd.startSec + 0.0001,
    )
  ) {
    throw new Error(
      'Move the existing brand end card to the end of the picture before replacing it.',
    );
  }
  const duration = Math.max(
    0,
    ...picture.clips.filter((clip) => clip.id !== END_ID).map(clipEndSec),
  );
  if (duration < 0.5) throw new Error('The picture must be at least half a second long.');
  const intro = Math.min(2.6, duration);
  const { left, right, top } = socialGuide(comp.width, comp.height);
  const logoHeight = 0.058;
  const common = {
    x: left,
    color: kit.ink ?? '#151218',
    background: kit.ground,
    role: 'content' as const,
  };
  const delay = request.entrance === 'slide' ? Math.min(0.16, intro / 4) : 0;
  const graphics: Graphic[] = [
    {
      ...common,
      id: `${KIT_PREFIX}logo`,
      startSec: 0,
      durationSec: intro,
      y: top,
      width: 0.36,
      height: logoHeight,
      entrance: request.entrance,
      path: logo,
    },
    {
      ...common,
      id: `${KIT_PREFIX}title`,
      startSec: delay,
      durationSec: intro - delay,
      y: top + logoHeight + 0.013,
      width: 1 - left - right,
      height: 0.112,
      entrance: request.entrance,
      text: request.title,
    },
  ];
  if (duration - intro > 0.05)
    graphics.push({
      ...common,
      id: `${KIT_PREFIX}mark`,
      startSec: intro,
      durationSec: duration - intro,
      y: top,
      width: 0.095,
      height: 0.054,
      entrance: 'fade',
      path: mark,
    });
  const ops: CompositionOp[] = [];
  if (request.transitionSec) {
    const cuts = picture.clips
      .filter((c) => c.id !== END_ID)
      .sort((a, b) => a.startSec - b.startSec);
    const meets = (i: number) => {
      const before = cuts[i];
      const after = cuts[i + 1];
      return (
        before?.kind === 'media' &&
        after?.kind === 'media' &&
        Math.abs(clipEndSec(before) - after.startSec) < 0.001 &&
        !picture.transitions.some((t) => t.afterClipId === before.id)
      );
    };
    for (const [i, clip] of cuts.entries()) {
      if (clip.kind !== 'media' || (!meets(i - 1) && !meets(i))) continue;
      ops.push({
        op: 'setShot',
        clipId: clip.id,
        shot: {
          ...clip.shot,
          dipColor: kit.accent ?? kit.ground,
          ...(meets(i - 1) && { dipInSec: request.transitionSec }),
          ...(meets(i) && { dipOutSec: request.transitionSec }),
        },
      });
    }
  }
  if (existingEnd) ops.push({ op: 'removeClip', clipId: END_ID });
  if (endCard) {
    ops.push({
      op: 'addClip',
      trackId: picture.id,
      clip: colorClip({ id: END_ID, startSec: duration, durationSec: 1.2, color: kit.ground }),
    });
    graphics.push({
      ...common,
      id: `${KIT_PREFIX}outro`,
      startSec: duration,
      durationSec: 1.2,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      entrance: 'none',
      role: 'background',
      path: endCard,
    });
  }
  ops.push({
    op: 'setGraphics',
    graphics: validateGraphics([
      ...(comp.graphics ?? []).filter((item) => !item.id.startsWith(KIT_PREFIX)),
      ...graphics,
    ]),
  });
  return ops;
}
