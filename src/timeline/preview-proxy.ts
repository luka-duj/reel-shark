import type { Composition } from './composition.js';

/** A transient canvas for review only. Preserve original source windows and clocks. */
export function previewCanvas(comp: Composition, proxy = false) {
  const longest = Math.max(comp.width, comp.height);
  if (!proxy || longest <= 960) return { doc: comp, scale: 1 };
  const scale = 960 / longest;
  const even = (value: number) => Math.max(2, 2 * Math.round((value * scale) / 2));
  const px = (value: number) => Math.round(value * scale);
  const doc: Composition = {
    ...comp,
    width: even(comp.width),
    height: even(comp.height),
    tracks: comp.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        if (clip.kind !== 'text') return clip;
        const { margin, fontSize } = clip.style;
        return {
          ...clip,
          style: {
            ...clip.style,
            fontSize: Math.max(1, px(fontSize)),
            margin: { x: px(margin?.x ?? 40), y: px(margin?.y ?? 40) },
          },
        };
      }),
    })),
  };
  return { doc, scale };
}
