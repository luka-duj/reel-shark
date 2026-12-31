/** Pure track math shared by the inspector, quality checks and export compiler. */
export const MAX_INTERIOR_KEYS = 8;
export type CropPoint = { scale: number; x: number; y: number };
export type CropKey = CropPoint & { sourceSec: number };
export type CropMotion = {
  sourceStart: number;
  sourceEnd: number;
  from: CropPoint;
  to: CropPoint;
  ease: 'smooth' | 'linear';
  keyframes?: CropKey[];
};

export function cropKeys(motion: CropMotion): CropKey[] {
  return [
    { ...motion.from, sourceSec: motion.sourceStart },
    ...(motion.keyframes ?? []),
    { ...motion.to, sourceSec: motion.sourceEnd },
  ];
}

export function cropAt(motion: CropMotion, sourceSec: number): CropPoint {
  const keys = cropKeys(motion);
  if (sourceSec <= motion.sourceStart) return motion.from;
  for (const [i, right] of keys.entries()) {
    const left = keys[i - 1];
    if (!left) continue;
    if (sourceSec > right.sourceSec) continue;
    const t = (sourceSec - left.sourceSec) / (right.sourceSec - left.sourceSec);
    const p = motion.ease === 'linear' ? t : t * t * (3 - 2 * t);
    const value = (key: keyof CropPoint) => left[key] + (right[key] - left[key]) * p;
    return { scale: value('scale'), x: value('x'), y: value('y') };
  }
  return motion.to;
}
