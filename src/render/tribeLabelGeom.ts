// Pure geometry of tribe names on the map (tribeLabelLayer.ts): where a name sits and how it turns.

/** A province centroid in cells with its weight (cell count). */
export type WeightedPoint = { x: number; y: number; w: number };

/** Name placement in world cells: centre, angle (radians, |angle| ≤ MAX_ANGLE), extents along/across. */
export type LabelPlace = { x: number; y: number; angle: number; length: number; across: number };

/** Steeper names read badly; real maps also keep them near level. */
export const MAX_ANGLE = (30 * Math.PI) / 180;
/** Below this elongation (major/minor eigenvalue ratio) the name stays level. */
const MIN_ELONGATION = 1.4;

/**
 * Weighted centroid and principal axis (PCA of the centroids) of a territory. The extents are the
 * spread of the centroids along and across the axis plus one typical province span, so a single
 * province still gets a size.
 */
export function placeLabel(points: readonly WeightedPoint[]): LabelPlace | null {
  let sw = 0, sx = 0, sy = 0;
  for (const p of points) {
    sw += p.w;
    sx += p.w * p.x;
    sy += p.w * p.y;
  }
  if (!(sw > 0)) return null;
  const cx = sx / sw, cy = sy / sw;
  let xx = 0, xy = 0, yy = 0;
  for (const p of points) {
    const dx = p.x - cx, dy = p.y - cy;
    xx += p.w * dx * dx;
    xy += p.w * dx * dy;
    yy += p.w * dy * dy;
  }
  xx /= sw;
  xy /= sw;
  yy /= sw;
  // Eigenvalues of the 2×2 covariance; the major axis angle.
  const mean = (xx + yy) / 2;
  const diff = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy);
  const major = mean + diff, minor = Math.max(mean - diff, 1e-9);
  let angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  if (angle > Math.PI / 2) angle -= Math.PI;
  if (angle < -Math.PI / 2) angle += Math.PI;
  if (major / minor < MIN_ELONGATION) angle = 0;
  angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, angle));
  const ux = Math.cos(angle), uy = Math.sin(angle);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const p of points) {
    const dx = p.x - cx, dy = p.y - cy;
    const a = dx * ux + dy * uy, b = -dx * uy + dy * ux;
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    b0 = Math.min(b0, b);
    b1 = Math.max(b1, b);
  }
  const span = Math.sqrt(sw / points.length);
  return { x: cx, y: cy, angle, length: a1 - a0 + span, across: b1 - b0 + span };
}

/** Screen px of a name: territory-sized, clamped to [min, max]. */
export function labelScreenPx(
  place: LabelPlace,
  baseWidthPerPx: number,
  zoom: number,
  min: number,
  max: number,
): number {
  // Letters fill ~80 % of the length but never taller than ~60 % of the width across.
  const byLength = (0.8 * place.length) / Math.max(baseWidthPerPx, 1e-6);
  const world = Math.min(byLength, 0.6 * place.across);
  return Math.max(min, Math.min(max, world * zoom));
}

/** Ink tinted toward a tribe colour and darkened (0xRRGGBB). */
export function tribeInk(colour: number): number {
  const ink = [0x2a, 0x26, 0x1f];
  const ch = (shift: number, i: number): number =>
    Math.round(ink[i]! * 0.45 + ((colour >> shift) & 255) * 0.5 * 0.55);
  return (ch(16, 0) << 16) | (ch(8, 1) << 8) | ch(0, 2);
}

/** Screen AABB [x0, y0, x1, y1] of a w×h box centred at (sx, sy) and turned by angle. */
export function rotatedBox(sx: number, sy: number, w: number, h: number, angle: number): [number, number, number, number] {
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const hw = (w * c + h * s) / 2, hh = (w * s + h * c) / 2;
  return [sx - hw, sy - hh, sx + hw, sy + hh];
}
