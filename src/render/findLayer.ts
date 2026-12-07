import { Container, SmoothGraphics, Sprite, Texture } from 'pixi.js';
import type { FindId } from '../game/finds';
import { FIND_URLS } from './assets';
import { rasterGlyph } from './scoutLayer';

export interface FindMarker {
  province: number;
  x: number;
  y: number;
  find: FindId;
}

const INK = 0x1f1d1a;
const PARCHMENT = 0xefe6d2;
const RADIUS = 8;
const GLYPH_SIZE = 11;
/** Screen px the marker sits up and to the right of the province centre. */
const OFFSET_PX = 12;

class Marker {
  readonly container = new Container();
  private glyph: Sprite | null = null;

  constructor(private readonly find: FindId) {
    const disc = new SmoothGraphics();
    disc.circle(0, 0, RADIUS).fill({ color: INK, alpha: 0.9 });
    disc.circle(0, 0, RADIUS - 0.5).stroke({ color: PARCHMENT, width: 1 });
    this.container.addChild(disc);
  }

  kind(): FindId {
    return this.find;
  }

  setGlyph(texture: Texture): void {
    this.glyph?.destroy();
    const glyph = new Sprite(texture);
    glyph.anchor.set(0.5);
    glyph.width = glyph.height = GLYPH_SIZE;
    this.container.addChild(glyph);
    this.glyph = glyph;
  }
}

/** Constant-screen-size markers for the finds the player knows, drawn beside the province centre. */
export class FindLayer {
  readonly container = new Container();
  private readonly markers = new Map<number, Marker>();
  private readonly textures = new Map<FindId, Texture | null>();
  private zoom = 1;
  private destroyed = false;

  constructor() {
    this.container.eventMode = 'none';
  }

  setFinds(list: readonly FindMarker[]): void {
    const keep = new Set<number>();
    for (const { province, x, y, find } of list) {
      keep.add(province);
      let marker = this.markers.get(province);
      if (marker?.kind() !== find) {
        marker?.container.destroy({ children: true });
        marker = new Marker(find);
        this.markers.set(province, marker);
        this.container.addChild(marker.container);
        this.loadGlyph(find);
        const texture = this.textures.get(find);
        if (texture) marker.setGlyph(texture);
      }
      marker.container.position.set(x, y);
      marker.container.scale.set(1 / this.zoom);
      marker.container.pivot.set(-OFFSET_PX, OFFSET_PX);
    }
    for (const [province, marker] of this.markers) {
      if (keep.has(province)) continue;
      marker.container.destroy({ children: true });
      this.markers.delete(province);
    }
  }

  update(zoom: number): void {
    if (this.zoom === zoom) return;
    this.zoom = zoom;
    for (const { container } of this.markers.values()) container.scale.set(1 / zoom);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.container.destroy({ children: true });
    for (const texture of this.textures.values()) texture?.destroy(true);
    this.textures.clear();
  }

  private loadGlyph(find: FindId): void {
    if (this.textures.has(find)) return;
    this.textures.set(find, null);
    void rasterGlyph(FIND_URLS[find], GLYPH_SIZE * 3, PARCHMENT).then((texture) => {
      if (this.destroyed) {
        texture.destroy(true);
        return;
      }
      this.textures.set(find, texture);
      for (const marker of this.markers.values()) if (marker.kind() === find) marker.setGlyph(texture);
    }).catch((error: unknown) => console.error(`Failed to load ${find} glyph`, error));
  }
}
