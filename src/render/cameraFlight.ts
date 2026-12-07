import type { World } from '../sim/world/types';
import { MAX_ZOOM, type Camera } from './camera';

const ease = (t: number): number => t * t * (3 - 2 * t);

/** Camera between a and b at progress t (0..1): ease-in-out, zoom geometric; no overshoot. */
export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  const e = ease(Math.min(1, Math.max(0, t)));
  return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, zoom: a.zoom * (b.zoom / a.zoom) ** e };
}

/** One camera flight; MapView steps it per frame and cancels it on user input. */
export class CameraFlight {
  private from: Camera | null = null;
  private to: Camera | null = null;
  private elapsed = 0;
  private ms = 1;

  start(from: Camera, to: Camera, ms: number): void {
    this.from = from;
    this.to = to;
    this.elapsed = 0;
    this.ms = Math.max(ms, 1);
  }

  cancel(): void {
    this.from = null;
    this.to = null;
  }

  /** Next camera, or null when idle. The last step returns exactly the target. */
  step(dtMs: number): Camera | null {
    if (!this.from || !this.to) return null;
    this.elapsed += Math.max(0, dtMs);
    const t = this.elapsed / this.ms;
    const cam = t >= 1 ? { ...this.to } : lerpCamera(this.from, this.to, t);
    if (t >= 1) this.cancel();
    return cam;
  }
}

/** Screen margin (CSS px) a revealed point must keep from the free area's edges. */
const REVEAL_MARGIN = 80;

/**
 * Camera that brings `cell` into view at the same zoom, or null when it is already on screen right of
 * `coverLeft` px (a panel on the left) and below `coverTop` px. The point lands in the middle of the free area.
 */
export function revealCamera(
  cam: Camera, cell: { x: number; y: number }, view: { width: number; height: number }, coverLeft = 0, coverTop = 0,
): Camera | null {
  const sx = (cell.x - cam.x) * cam.zoom + view.width / 2;
  const sy = (cell.y - cam.y) * cam.zoom + view.height / 2;
  const margin = Math.min(REVEAL_MARGIN, (view.width - coverLeft) / 4, (view.height - coverTop) / 4);
  const inside = sx >= coverLeft + margin && sx <= view.width - margin && sy >= coverTop + margin && sy <= view.height - margin;
  if (inside) return null;
  return { x: cell.x - coverLeft / 2 / cam.zoom, y: cell.y - coverTop / 2 / cam.zoom, zoom: cam.zoom };
}

/** Share of the free screen area the fitted provinces fill; zoom cap so one small province is not blown up. */
const FIT_SHARE = 0.6;
const FIT_MAX_ZOOM = MAX_ZOOM / 2;

/**
 * Camera fitting the provinces (centre ± the radius of a disc of the same area) into the screen area right
 * of `coverLeft` px; null when none of the ids is a province. The caller clamps it to the map.
 */
export function fitProvinces(
  world: Pick<World, 'provinces'>, ids: readonly number[], view: { width: number; height: number }, coverLeft = 0,
): Camera | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const id of ids) {
    const p = world.provinces[id];
    if (!p) continue;
    const r = Math.sqrt(p.cellCount / Math.PI);
    x0 = Math.min(x0, p.center.x + 0.5 - r);
    x1 = Math.max(x1, p.center.x + 0.5 + r);
    y0 = Math.min(y0, p.center.y + 0.5 - r);
    y1 = Math.max(y1, p.center.y + 0.5 + r);
  }
  if (!(x1 > x0 && y1 > y0)) return null;
  const freeW = Math.max(1, view.width - coverLeft);
  const zoom = Math.min(FIT_MAX_ZOOM, (freeW * FIT_SHARE) / (x1 - x0), (view.height * FIT_SHARE) / (y1 - y0));
  return { x: (x0 + x1) / 2 - coverLeft / 2 / zoom, y: (y0 + y1) / 2, zoom };
}
