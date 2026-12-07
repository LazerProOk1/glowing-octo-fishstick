import { Container, Text, TextStyle } from 'pixi.js';
import { provinceName } from '../game/names';
import type { World } from '../sim/world/types';
import type { Camera } from './camera';
import { CHAR_PX, LABEL_H, OFFSET_PX, exploredFade, fullLabelZoom } from './labelLayer';
import { labelScreenPx, placeLabel, rotatedBox, tribeInk, type LabelPlace } from './tribeLabelGeom';

/** One met tribe's name on the map. */
export type TribeLabel = { name: string; provinces: readonly number[]; colour: number };

const FONT = 'Ysabeau Office';
/** Text is rasterised at this size and scaled; screen size stays within [MIN_PX, MAX_PX]. */
const BASE_PX = 48;
const MIN_PX = 12;
const MAX_PX = 44;
const LETTER_SPACING = 0.28;
const INK_ALPHA = 0.78;
/** Cross-fades with explored province names: gone where they show fully (labelLayer fullLabelZoom). */
const FADE_FULL = 1;
/** Tries when the name overlaps own-province labels: shifts across the axis (× height), then smaller. */
const SHIFTS = [0, 0.9, -0.9, 1.8, -1.8];
const SHRINK = [1, 0.8, 0.65];

type Entry = { key: string; text: Text; style: TextStyle; place: LabelPlace; widthPerPx: number };

/**
 * Tribe names: one large letter-spaced name per met tribe on its territory, turned along its
 * principal axis, world-anchored, fading out as province names fade in. Text objects are rebuilt
 * only when a tribe's name, colour or provinces change; the camera only moves/scales them.
 */
export class TribeLabelLayer {
  readonly container = new Container();
  private readonly entries = new Map<string, Entry>();
  private world: World | null = null;
  private own: readonly number[] = [];
  private readonly ownNames = new Map<number, number>();
  private fullZoom = 1;
  private view: { cam: Camera; width: number; height: number } | null = null;
  private last: readonly TribeLabel[] = [];
  private destroyed = false;

  constructor() {
    this.container.eventMode = 'none';
    if (typeof document !== 'undefined' && 'fonts' in document) {
      // Widths measured with the fallback font are off: rebuild once the font is in.
      void document.fonts.load(`600 ${BASE_PX}px "${FONT}"`).then(() => {
        if (this.destroyed) return;
        const last = this.last;
        this.set([]);
        this.set(last);
      }).catch((error: unknown) => console.error('Failed to load the tribe label font', error));
    }
  }

  setWorld(world: World | null): void {
    this.world = world;
    this.ownNames.clear();
    this.fullZoom = world ? fullLabelZoom(world.w * world.h, world.provinces.length) : 1;
    this.set([]);
  }

  setOwnProvinces(ids: Iterable<number>): void {
    this.own = [...ids];
    this.refresh();
  }

  /** Met tribes to label (unmet tribes are simply not passed). */
  set(labels: readonly TribeLabel[]): void {
    this.last = labels;
    const world = this.world;
    const keep = new Set<string>();
    if (world) {
      for (const l of labels) {
        const key = `${l.name}|${l.colour}|${l.provinces.join(',')}`;
        keep.add(key);
        if (this.entries.has(key)) continue;
        const pts = [];
        for (const id of l.provinces) {
          const p = world.provinces[id];
          if (p?.isLand) pts.push({ x: p.center.x + 0.5, y: p.center.y + 0.5, w: p.cellCount });
        }
        const place = placeLabel(pts);
        if (!place) continue;
        const style = new TextStyle({
          fontFamily: [FONT, 'Segoe UI', 'Arial', 'sans-serif'],
          fontSize: BASE_PX,
          fontWeight: '600',
          letterSpacing: BASE_PX * LETTER_SPACING,
          // Colours baked into the style: sprite tint renders black in headless Chrome.
          fill: tribeInk(l.colour),
          stroke: { color: 0xe8dfc8, alpha: 0.8, width: 7, join: 'round' },
        });
        const text = new Text({ text: l.name.toUpperCase(), style });
        text.anchor.set(0.5);
        text.position.set(place.x, place.y);
        text.rotation = place.angle;
        const widthPerPx = text.width / BASE_PX;
        this.container.addChild(text);
        this.entries.set(key, { key, text, style, place, widthPerPx });
      }
    }
    for (const [key, e] of this.entries) {
      if (keep.has(key)) continue;
      e.text.destroy();
      e.style.destroy();
      this.entries.delete(key);
    }
    this.refresh();
  }

  /** Aligns with the camera; call on every camera change. */
  sync(cam: Camera, width: number, height: number): void {
    this.view = { cam, width, height };
    this.container.scale.set(cam.zoom);
    this.container.position.set(width / 2 - cam.x * cam.zoom, height / 2 - cam.y * cam.zoom);
    this.refresh();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.set([]);
    this.container.destroy({ children: true });
    this.world = null;
  }

  /** Screen boxes of the own-province names (always shown by LabelLayer), flat [x0, y0, x1, y1]. */
  private ownBoxes(cam: Camera, width: number, height: number): number[] {
    const world = this.world;
    const boxes: number[] = [];
    if (!world) return boxes;
    for (const id of this.own) {
      const p = world.provinces[id];
      if (!p) continue;
      let len = this.ownNames.get(id);
      if (len === undefined) {
        len = provinceName(world.params.seed, id).length;
        this.ownNames.set(id, len);
      }
      const sx = (p.center.x + 0.5 - cam.x) * cam.zoom + width / 2;
      const top = (p.center.y + 0.5 - cam.y) * cam.zoom + height / 2 + OFFSET_PX;
      const half = (len * CHAR_PX) / 2;
      boxes.push(sx - half, top, sx + half, top + LABEL_H);
    }
    return boxes;
  }

  private refresh(): void {
    const view = this.view;
    if (!view || this.entries.size === 0) return;
    const { cam, width, height } = view;
    const alpha = 1 - exploredFade(cam.zoom, FADE_FULL * this.fullZoom);
    this.container.visible = alpha > 0;
    if (alpha <= 0) return;
    const boxes = this.ownBoxes(cam, width, height);
    const hits = (b: readonly number[]): boolean => {
      for (let i = 0; i < boxes.length; i += 4) {
        if (b[0]! < boxes[i + 2]! && b[2]! > boxes[i]! && b[1]! < boxes[i + 3]! && b[3]! > boxes[i + 1]!) return true;
      }
      return false;
    };
    // Larger territories first; each placed name blocks the later ones too.
    const order = [...this.entries.values()].sort((a, b) => b.place.length - a.place.length);
    for (const e of order) {
      const { place, text } = e;
      const px0 = labelScreenPx(place, e.widthPerPx, cam.zoom, MIN_PX, MAX_PX);
      const sx0 = (place.x - cam.x) * cam.zoom + width / 2;
      const sy0 = (place.y - cam.y) * cam.zoom + height / 2;
      text.visible = false;
      if (sx0 < -width || sx0 > 2 * width || sy0 < -height || sy0 > 2 * height) continue;
      const nx = -Math.sin(place.angle), ny = Math.cos(place.angle);
      search: for (const k of SHRINK) {
        const px = px0 * k;
        if (px < MIN_PX * 0.8) break;
        for (const s of SHIFTS) {
          const sx = sx0 + nx * s * px, sy = sy0 + ny * s * px;
          const box = rotatedBox(sx, sy, e.widthPerPx * px, px * 1.15, place.angle);
          if (hits(box)) continue;
          boxes.push(...box);
          const scale = px / BASE_PX / cam.zoom;
          text.scale.set(scale);
          text.position.set(place.x + (nx * s * px) / cam.zoom, place.y + (ny * s * px) / cam.zoom);
          text.alpha = INK_ALPHA * alpha;
          text.visible = true;
          break search;
        }
      }
    }
  }
}
