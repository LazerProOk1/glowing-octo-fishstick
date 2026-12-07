import { Container, Sprite, Texture } from 'pixi.js';
import type { World } from '../sim/world/types';
import { TOWN_URLS } from './assets';
import { townScreenHeight, townTier } from './townLayer';

type Tier = 1 | 2 | 3;
/** A town of a foreign tribe: province, population (sets the tier) and the tribe colour 0xRRGGBB. */
export type TribeTown = { province: number; pop: number; colour: number };

/** Ink and roof colours of the player's town sprites (assets/sprites/town-*.svg). */
const SPRITE_INK = '#2e2618';
const SPRITE_FILL = '#efe6cf';
const PARCHMENT = 0xefe6cf;
/** Share of the tribe colour kept in the outline ink (the rest goes to black). */
const INK_SHADE = 0.5;
/** Share of the tribe colour in the wall fill (the rest is parchment). */
const FILL_TINT = 0.45;
/** Raster size of one sprite in px (the SVG is 64×64; drawn up to ~70 CSS px on hi-dpi screens). */
const RASTER_PX = 128;
/** Foreign towns a bit smaller than the player's own. */
const SCALE = 0.85;

const hex = (c: number): string => `#${(c & 0xffffff).toString(16).padStart(6, '0')}`;

function mix(a: number, b: number, t: number): number {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const ca = (a >> shift) & 255;
    const cb = (b >> shift) & 255;
    out |= Math.round(ca + (cb - ca) * t) << shift;
  }
  return out;
}

/** Outline ink of a tribe's towns: the tribe colour darkened. */
export function tribeTownInk(colour: number): number {
  return mix(0, colour, INK_SHADE);
}

/** Wall fill of a tribe's towns: parchment tinted by the tribe colour. */
export function tribeTownFill(colour: number): number {
  return mix(PARCHMENT, colour, FILL_TINT);
}

/** The town SVG with its ink and fill recoloured for a tribe (colour baked in: Pixi tint drew black headless). */
export function recolourTownSvg(svg: string, colour: number): string {
  return svg
    .replaceAll(SPRITE_INK, hex(tribeTownInk(colour)))
    .replaceAll(SPRITE_FILL, hex(tribeTownFill(colour)));
}

const svgText = new Map<Tier, Promise<string>>();
const textures = new Map<string, Promise<Texture>>();

function rasterSvg(svg: string): Promise<Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = RASTER_PX;
      canvas.getContext('2d')?.drawImage(img, 0, 0, RASTER_PX, RASTER_PX);
      resolve(Texture.from(canvas));
    };
    img.onerror = () => reject(new Error('cannot rasterise a tribe town sprite'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/** Shared per (tier, colour); kept for the page's life (20 colours × 3 tiers at most). */
function tribeTownTexture(tier: Tier, colour: number): Promise<Texture> {
  const key = `${tier}:${colour}`;
  let texture = textures.get(key);
  if (!texture) {
    let text = svgText.get(tier);
    if (!text) {
      text = fetch(TOWN_URLS[tier]).then((r) => r.text());
      svgText.set(tier, text);
    }
    texture = text.then((svg) => rasterSvg(recolourTownSvg(svg, colour)));
    textures.set(key, texture);
  }
  return texture;
}

/**
 * Which towns to show at `zoom` so icons never pile up: bigger towns first, a town is hidden when its
 * icon box (screen px) would overlap one already shown. Returns a flag per input town.
 */
export function declutterTowns(towns: readonly { x: number; y: number; tier: Tier }[], zoom: number): boolean[] {
  const order = towns.map((_, i) => i).sort((a, b) => towns[b]!.tier - towns[a]!.tier || a - b);
  const shown = new Array<boolean>(towns.length).fill(false);
  const placed: number[] = [];
  for (const i of order) {
    const t = towns[i]!;
    const h = SCALE * townScreenHeight(t.tier, zoom);
    const x = t.x * zoom;
    const y = t.y * zoom;
    let free = h > 0;
    for (let k = 0; free && k < placed.length; k += 3) {
      const reach = (h + placed[k + 2]!) / 2;
      if (Math.abs(x - placed[k]!) < reach && Math.abs(y - placed[k + 1]!) < reach * 0.8) free = false;
    }
    if (!free) continue;
    shown[i] = true;
    placed.push(x, y, h);
  }
  return shown;
}

type Entry = { sprite: Sprite; tier: Tier; colour: number; loaded: boolean };

/** Town icons on explored provinces of foreign tribes, in the tribe's colours. */
export class TribeTownLayer {
  readonly container = new Container();
  private readonly sprites = new Map<number, Entry>();
  private zoom = 1;
  private destroyed = false;

  constructor() {
    this.container.eventMode = 'none';
  }

  setTowns(world: World | null, towns: readonly TribeTown[]): void {
    if (this.destroyed) return;
    const keep = new Set<number>();
    for (const { province, pop, colour } of world ? towns : []) {
      const center = world?.provinces[province]?.center;
      if (!center) continue;
      const tier = townTier(pop);
      let entry = this.sprites.get(province);
      if (!entry) {
        const sprite = new Sprite(Texture.EMPTY);
        sprite.anchor.set(0.5, 0.9);
        sprite.visible = false;
        this.container.addChild(sprite);
        entry = { sprite, tier, colour: -1, loaded: false };
        this.sprites.set(province, entry);
      }
      entry.sprite.position.set(center.x + 0.5, center.y + 0.5);
      if (entry.tier !== tier || entry.colour !== colour) this.load(entry, tier, colour);
      keep.add(province);
    }
    for (const [province, { sprite }] of this.sprites) {
      if (keep.has(province)) continue;
      sprite.destroy();
      this.sprites.delete(province);
    }
    this.declutter();
  }

  update(zoom: number): void {
    if (this.destroyed) return;
    this.zoom = zoom;
    this.container.visible = townScreenHeight(1, zoom) > 0;
    if (!this.container.visible) return;
    for (const entry of this.sprites.values()) this.resize(entry);
    this.declutter();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.container.destroy({ children: true });
    this.sprites.clear();
  }

  private load(entry: Entry, tier: Tier, colour: number): void {
    entry.tier = tier;
    entry.colour = colour;
    tribeTownTexture(tier, colour).then((texture) => {
      if (this.destroyed || entry.sprite.destroyed || entry.tier !== tier || entry.colour !== colour) return;
      entry.sprite.texture = texture;
      entry.loaded = true;
      this.resize(entry);
      this.declutter();
    }).catch((error: unknown) => console.error('Failed to load a tribe town sprite', error));
  }

  private declutter(): void {
    const entries = [...this.sprites.values()].filter((e) => e.loaded);
    const shown = declutterTowns(entries.map(({ sprite, tier }) => ({ x: sprite.x, y: sprite.y, tier })), this.zoom);
    entries.forEach((e, i) => { e.sprite.visible = shown[i] ?? false; });
  }

  private resize({ sprite, tier }: Entry): void {
    const h = sprite.texture.height;
    if (h > 1) sprite.scale.set((SCALE * townScreenHeight(tier, this.zoom)) / (this.zoom * h));
  }
}
