import { glyphWidthsFor, textWidthEm } from './captions.js';
import { type Composition, compositionDuration } from './composition.js';
import {
  isStandardLandscape,
  SOCIAL_CATALOG,
  type SocialProfileId,
  socialGuide,
} from './social-profiles.js';

export type SocialFinding = { code: string; message: string; atSec?: number; id?: string };

export function socialPreflight(
  comp: Composition,
  profile: SocialProfileId,
  sourceRates: number[] = [],
  renderedDuration?: number,
) {
  const config = SOCIAL_CATALOG.profiles[profile];
  const blockers: SocialFinding[] = [];
  const warnings: SocialFinding[] = [];
  const duration = renderedDuration ?? compositionDuration(comp);
  if (profile === 'standard-landscape' && !isStandardLandscape(comp.width, comp.height)) {
    blockers.push({
      code: 'landscape-aspect',
      message:
        'Standard 16:9 requires a widescreen canvas. Apply the format and review framing before export.',
    });
  }
  if ('maxDuration' in config && duration > config.maxDuration + 1e-6) {
    blockers.push({
      code: 'duration-limit',
      message: config.label + ' allows up to ' + config.maxDuration + ' seconds for this format.',
    });
  }
  if ('minDuration' in config && duration < config.minDuration - 1e-6) {
    blockers.push({
      code: 'min-duration',
      message: config.label + ' desktop uploads need at least ' + config.minDuration + ' seconds.',
    });
  }
  if (profile === 'youtube-shorts' && comp.width > comp.height) {
    blockers.push({
      code: 'shorts-aspect',
      message: 'YouTube Shorts require a square or vertical video.',
    });
  }
  if (profile === 'youtube-shorts' && duration > 60) {
    warnings.push({
      code: 'content-id',
      message:
        'A Short over one minute with an active Content ID claim is blocked by YouTube. Check music rights and claims.',
    });
  }
  if (
    profile !== 'standard-landscape' &&
    !config.ratios.some((label) => {
      const [w = 1, h = 1] = label.split(':').map(Number);
      return Math.abs(w / h - comp.width / comp.height) < 0.002;
    })
  )
    warnings.push({
      code: 'aspect-recommendation',
      message: config.label + ' recommends ' + config.ratios.join(' or ') + '.',
    });
  const changed = [...new Set(sourceRates)].filter(
    (rate) => rate > 0 && Math.abs(rate - comp.fps) > 0.005,
  );
  if (changed.length)
    warnings.push({
      code: 'cadence',
      message:
        'Output is ' +
        comp.fps +
        ' fps. Source cadence differs (' +
        changed.join(', ') +
        ' fps). Review motion and sync.',
    });
  const bounds = socialGuide(comp.width, comp.height);
  function check(id: string, atSec: number, x: number, y: number, w: number, h: number) {
    if (
      x < bounds.left * comp.width - 1 ||
      x + w > (1 - bounds.right) * comp.width + 1 ||
      y < bounds.top * comp.height - 1 ||
      y + h > (1 - bounds.bottom) * comp.height + 1
    ) {
      warnings.push({
        code: 'safe-area-estimate',
        id,
        atSec,
        message: id + ' crosses the estimated title safe area.',
      });
    }
  }
  for (const graphic of comp.graphics ?? []) {
    if (graphic.role === 'background') continue;
    check(
      graphic.id,
      graphic.startSec,
      graphic.x * comp.width,
      graphic.y * comp.height,
      graphic.width * comp.width,
      graphic.height * comp.height,
    );
  }
  for (const track of comp.tracks.filter((track) => !track.muted)) {
    for (const cue of track.clips) {
      if (cue.kind !== 'text') continue;
      const { fontSize, margin = { x: 40, y: 40 }, anchor, background } = cue.style;
      const lines = cue.text.split('\n');
      const padding = background ? 12 : 0;
      const widths = glyphWidthsFor(cue.text);
      const w = Math.max(...lines.map((line) => textWidthEm(line, widths) * fontSize));
      const h = fontSize * lines.length;
      const x = anchor.endsWith('left')
        ? margin.x
        : anchor.endsWith('right')
          ? comp.width - w - margin.x
          : (comp.width - w) / 2;
      const y = anchor.startsWith('top')
        ? margin.y
        : anchor.startsWith('bottom')
          ? comp.height - h - margin.y
          : (comp.height - h) / 2;
      check(cue.id, cue.startSec, x - padding, y - padding, w + padding * 2, h + padding * 2);
    }
  }
  if (comp.coverSec == null)
    warnings.push({
      code: 'cover-unset',
      message: 'Set and review a cover frame before delivery.',
    });
  warnings.push({ code: 'destination-review', message: config.review });
  return {
    profile,
    catalogRevision: SOCIAL_CATALOG.revision,
    cover: config.cover,
    coverAspect: config.coverAspect,
    bounds,
    blockers,
    warnings,
  };
}
