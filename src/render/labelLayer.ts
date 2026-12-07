import { Container, Text, TextStyle } from 'pixi.js';
import { provinceName } from '../game/names';
import type { World } from '../sim/world/types';
import type { Camera } from './camera';

const FONT = 'Ysabeau Office';
const FONT_SIZE = 12;
/** Ink #2a261f at ~70 %: the fill is opaque (the inner half of the halo stays hidden), the Text alpha fades it. */
const INK_ALPHA = 0.7;
/** Halo #e8dfc8: 0.85 × INK_ALPHA ≈ 60 % on screen. */
const style = (own: boolean): TextStyle => new TextStyle({
  fontFamily: [FONT, 'Segoe UI', 'Arial', 'sans-serif'],
  fontSize: FONT_SIZE,
  fontWeight: own ? '700' : '600',
  letterSpacing: FONT_SIZE * 0.12,
  fill: '#2a261f',
  stroke: { color: '#e8dfc8', alpha: 0.85, width: 4, join: 'round' },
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

/**
 * Province names in constant screen size: own provinces always and in full (never culled), explored
 * land when zoomed in; an explored name fades out once its province is narrower on screen than the
 * name, and is skipped when it overlaps an already placed label (own ones are placed first).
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

  setWorld(world: World | null): void {
    this.world = world;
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
    const boxes: number[] = [];
    const overlaps = (x0: number, y0: number, x1: number, y1: number): boolean => {
      for (let i = 0; i < boxes.length; i += 4) {
        if (x0 < boxes[i + 2]! && x1 > boxes[i]! && y0 < boxes[i + 3]! && y1 > boxes[i + 1]!) return true;
      }
      return false;
    };
    let budget = CREATE_PER_FRAME;
    const consider = (id: number, own: boolean): void => {
      const p = world.provinces[id];
      if (!p?.isLand) return;
      const sx = (p.center.x + 0.5 - cam.x) * cam.zoom + width / 2;
      const sy = (p.center.y + 0.5 - cam.y) * cam.zoom + height / 2;
      if (sx < -MARGIN_PX || sx > width + MARGIN_PX || sy < -MARGIN_PX || sy > height + MARGIN_PX) return;
      const name = provinceName(world.params.seed, id).toUpperCase();
      const half = (name.length * CHAR_PX) / 2;
      // Own names always show in full; only other names fade with zoom and yield to placed labels.
      const alpha = own ? 1 : fade * exploredFade(Math.sqrt(p.cellCount) * cam.zoom, 2 * half * SPAN_PER_WIDTH);
      if (alpha <= 0) return;
      const top = sy + OFFSET_PX;
      if (!own && overlaps(sx - half, top, sx + half, top + LABEL_H)) return;
      boxes.push(sx - half, top, sx + half, top + LABEL_H);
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
        text.position.set(p.center.x + 0.5, p.center.y + 0.5);
        this.container.addChild(text);
        label = { text, own };
        this.labels.set(id, label);
      }
      label.text.scale.set(1 / cam.zoom);
      label.text.pivot.set(0, -OFFSET_PX);
      label.text.alpha = INK_ALPHA * alpha;
      shown.add(id);
    };
    for (const id of this.own) consider(id, true);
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
