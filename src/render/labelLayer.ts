import { Container, Text, TextStyle } from 'pixi.js';
import { provinceName } from '../game/names';
import type { World } from '../sim/world/types';
import type { Camera } from './camera';

const FONT = 'Ysabeau Office';
const FONT_SIZE = 12;
/** Own names are stable, high-contrast ink; surrounding names remain visually subordinate. */
const OWN_INK_ALPHA = 0.96;
const OTHER_INK_ALPHA = 0.73;
const style = (own: boolean): TextStyle => new TextStyle({
  fontFamily: [FONT, 'Segoe UI', 'Arial', 'sans-serif'],
  fontSize: FONT_SIZE,
  fontWeight: own ? '700' : '600',
  letterSpacing: FONT_SIZE * 0.12,
  fill: '#2a261f',
  stroke: { color: '#f1ead6', alpha: own ? 0.92 : 0.82, width: own ? 3 : 2.5, join: 'round' },
});
/** Screen px from the province centre to the label top: below the town icon's foot. */
export const OFFSET_PX = 8;
/** Screen px beyond the viewport edge a label still counts as visible. */
const MARGIN_PX = 120;
/** Screen px a typical province must span before explored names fade in. */
const FULL_SPAN_PX = 90;
const FADE_START = 0.7;
/** A name shows fully once its province spans this many label widths on screen (fades in from 0.7×). */
const SPAN_PER_WIDTH = 1.1;
/** Estimated screen box of an uppercase label (px per letter incl. spacing, height): for overlap culling. */
export const CHAR_PX = 9;
export const LABEL_H = 16;
/** Text objects created per frame at most (the rest follow next frames). */
const CREATE_PER_FRAME = 48;
/** Above this many cached labels the hidden ones are dropped. */
const CACHE_LIMIT = 600;

/** Explored-name opacity factor 0..1: 0 below fadeStart × full, smooth to 1 at full. */
export function exploredFade(zoom: number, full: number): number {
  const start = full * FADE_START;
  if (!(zoom > start)) return 0;
  if (zoom >= full) return 1;
  const t = (zoom - start) / (full - start);
  return t * t * (3 - 2 * t);
}

/** Zoom (px per cell) at which a typical province spans FULL_SPAN_PX. */
export function fullLabelZoom(cells: number, provinces: number): number {
  return FULL_SPAN_PX / Math.sqrt(cells / Math.max(1, provinces));
}

type Label = { text: Text; own: boolean };

/** Province id under a world point in cells (the hover pick); null — none. */
export type ProvincePick = (x: number, y: number) => number | null;
export type LabelFit = { ax: number; ay: number; offset: number };
/** Search radius (cells) for a label point inside the province when its centre cell is not picked as it. */
const ANCHOR_RADIUS = 40;

/** The province's own interior label point (cell units): the centre if the hover pick agrees, else the nearest picked point. */
export function findAnchor(pick: ProvincePick, id: number, cx: number, cy: number): { x: number; y: number } | null {
  const x0 = cx + 0.5;
  const y0 = cy + 0.5;
  if (pick(x0, y0) === id) return { x: x0, y: y0 };
  for (let r = 1; r <= ANCHOR_RADIUS; r++) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = x0 + Math.cos(a) * r;
      const y = y0 + Math.sin(a) * r;
      if (pick(x, y) === id) return { x, y };
    }
  }
  return null;
}

/**
 * Screen offset (px) of the label top below the anchor so the whole box (centre and both ends at mid height)
 * stays on the province under the pick; shrinks the offset to 0, then null — it does not fit, drop the label.
 */
export function fitLabelOffset(
  pick: ProvincePick, id: number, ax: number, ay: number, zoom: number, halfW: number,
): number | null {
  for (const offset of [OFFSET_PX, OFFSET_PX / 2, 0]) {
    const my = ay + (offset + LABEL_H / 2) / zoom;
    const hw = halfW / zoom;
    if (pick(ax, my) === id && pick(ax - hw, my) === id && pick(ax + hw, my) === id) return offset;
  }
  return null;
}

/** Screen px kept free between two label boxes side by side, so neighbouring names never read as one word. */
export const LABEL_GAP_PX = 10;

/** Placed label boxes in screen px; a new box is refused when it comes within LABEL_GAP_PX of one. */
export class LabelBoxes {
  private readonly boxes: number[] = [];

  /** Places the box unless it collides; returns whether it was placed. */
  place(x0: number, y0: number, x1: number, y1: number): boolean {
    const b = this.boxes;
    const g = LABEL_GAP_PX;
    for (let i = 0; i < b.length; i += 4) {
      if (x0 < b[i + 2]! + g && x1 > b[i]! - g && y0 < b[i + 3]! && y1 > b[i + 1]!) return false;
    }
    b.push(x0, y0, x1, y1);
    return true;
  }
}

/** Own province ids, largest first: on a collision the smaller province's name gives way. */
export function byAreaDesc(world: Pick<World, 'provinces'>, ids: Iterable<number>): number[] {
  const area = (id: number): number => world.provinces[id]?.cellCount ?? 0;
  return [...ids].sort((a, b) => area(b) - area(a) || a - b);
}

/**
 * Province names in constant screen size: own provinces always in full, explored land only when zoomed
 * in; an explored name fades out once its province is narrower on screen than the name. No two names
 * overlap at any zoom: own names are placed first, largest province first, and every later name that
 * collides with a placed one is dropped.
 * Text objects are created lazily for on-screen eligible provinces only and cached.
 */
export class LabelLayer {
  readonly container = new Container();
  private readonly labels = new Map<number, Label>();
  private readonly styles = { own: style(true), other: style(false) };
  private world: World | null = null;
  private own = new Set<number>();
  private vis: Uint8Array | null = null;
  private fullZoom = 1;
  private view: { cam: Camera; width: number; height: number } | null = null;
  private pending = false;
  private destroyed = false;
  private pick: ProvincePick | null = null;
  private anchors = new Map<number, { x: number; y: number } | null>();
  private fits = new Map<number, { zoom: number; chars: number; offset: number | null }>();

  constructor() {
    this.container.eventMode = 'none';
    if (typeof document !== 'undefined' && 'fonts' in document) {
      void document.fonts.load(`600 ${FONT_SIZE}px "${FONT}"`).then(() => {
        if (this.destroyed) return;
        this.clear();
        this.refresh();
      }).catch((error: unknown) => console.error('Failed to load the label font', error));
    }
  }

  /** Hover pick used to keep every label on its own province; without it labels sit at the province centre. */
  setPicker(pick: ProvincePick | null): void {
    this.pick = pick;
    this.anchors.clear();
    this.fits.clear();
    this.refresh();
  }

  setWorld(world: World | null): void {
    this.world = world;
    this.anchors.clear();
    this.fits.clear();
    this.own = new Set();
    this.vis = null;
    this.fullZoom = world ? fullLabelZoom(world.w * world.h, world.provinces.length) : 1;
    this.clear();
    this.refresh();
  }

  setOwnProvinces(ids: Iterable<number>): void {
    this.own = new Set(ids);
    this.refresh();
  }

  /** Game visibility (0 unknown); null — everything known. */
  setVisibility(vis: Uint8Array | null): void {
    this.vis = vis;
    this.refresh();
  }

  /** Aligns with the camera; call on every camera change. */
  sync(cam: Camera, width: number, height: number): void {
    this.view = { cam, width, height };
    this.container.scale.set(cam.zoom);
    this.container.position.set(width / 2 - cam.x * cam.zoom, height / 2 - cam.y * cam.zoom);
    this.refresh();
  }

  /** Once per frame: creates the labels the last refresh had no budget for. */
  flush(): void {
    if (this.pending) this.refresh();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.container.destroy({ children: true });
    this.labels.clear();
    this.styles.own.destroy();
    this.styles.other.destroy();
    this.world = this.vis = null;
  }

  private anchor(id: number, c: { x: number; y: number }): { x: number; y: number } | null {
    if (!this.pick) return { x: c.x + 0.5, y: c.y + 0.5 };
    let a = this.anchors.get(id);
    if (a === undefined) {
      a = findAnchor(this.pick, id, c.x, c.y);
      this.anchors.set(id, a);
    }
    return a;
  }

  private offsetFor(id: number, a: { x: number; y: number }, zoom: number, chars: number, halfW: number): number | null {
    if (!this.pick) return OFFSET_PX;
    const hit = this.fits.get(id);
    if (hit && hit.zoom === zoom && hit.chars === chars) return hit.offset;
    const offset = fitLabelOffset(this.pick, id, a.x, a.y, zoom, halfW);
    this.fits.set(id, { zoom, chars, offset });
    return offset;
  }

  private clear(): void {
    for (const { text } of this.labels.values()) text.destroy();
    this.labels.clear();
  }

  private refresh(): void {
    this.pending = false;
    const { world, view } = this;
    if (this.destroyed || !world || !view) return;
    const { cam, width, height } = view;
    const fade = exploredFade(cam.zoom, this.fullZoom);
    const shown = new Set<number>();
    const boxes = new LabelBoxes();
    let budget = CREATE_PER_FRAME;
    const consider = (id: number, own: boolean): void => {
      const p = world.provinces[id];
      if (!p?.isLand) return;
      const a = this.anchor(id, p.center);
      if (!a) return;
      const sx = (a.x - cam.x) * cam.zoom + width / 2;
      const sy = (a.y - cam.y) * cam.zoom + height / 2;
      if (sx < -MARGIN_PX || sx > width + MARGIN_PX || sy < -MARGIN_PX || sy > height + MARGIN_PX) return;
      const name = provinceName(world.params.seed, id).toUpperCase();
      const half = (name.length * CHAR_PX) / 2;
      const offset = this.offsetFor(id, a, cam.zoom, name.length, half);
      if (offset === null) return;
      // Own names show in full; other names fade with zoom. Any name yields to already placed labels.
      const alpha = own ? 1 : fade * exploredFade(Math.sqrt(p.cellCount) * cam.zoom, 2 * half * SPAN_PER_WIDTH);
      if (alpha <= 0) return;
      const top = sy + offset;
      if (!boxes.place(sx - half, top, sx + half, top + LABEL_H)) return;
      let label = this.labels.get(id);
      if (label && label.own !== own) {
        label.text.destroy();
        this.labels.delete(id);
        label = undefined;
      }
      if (!label) {
        if (budget-- <= 0) {
          this.pending = true;
          return;
        }
        const text = new Text({
          text: name,
          style: own ? this.styles.own : this.styles.other,
        });
        text.anchor.set(0.5, 0);
        text.position.set(a.x, a.y);
        this.container.addChild(text);
        label = { text, own };
        this.labels.set(id, label);
      }
      label.text.scale.set(1 / cam.zoom);
      label.text.position.set(a.x, a.y);
      label.text.pivot.set(0, -offset);
      label.text.alpha = (own ? OWN_INK_ALPHA : OTHER_INK_ALPHA) * alpha;
      shown.add(id);
    };
    for (const id of byAreaDesc(world, this.own)) consider(id, true);
    if (fade > 0) {
      const vis = this.vis;
      for (let id = 0; id < world.provinces.length; id++) {
        if (this.own.has(id) || (vis && (vis[id] ?? 0) === 0)) continue;
        consider(id, false);
      }
    }
    for (const [id, { text }] of this.labels) text.visible = shown.has(id);
    if (this.labels.size > CACHE_LIMIT) {
      for (const [id, { text }] of this.labels) {
        if (shown.has(id)) continue;
        text.destroy();
        this.labels.delete(id);
      }
    }
  }
}
