import { Assets, Container, Sprite, type Texture } from 'pixi.js';
import type { World } from '../sim/world/types';
import { TOWN_URLS } from './assets';
import { MAX_ZOOM } from './camera';

type Tier = 1 | 2 | 3;
type Town = { province: number; pop: number };
type TownTextures = Map<Tier, Texture>;
const TIERS = [1, 2, 3] as const;
const BASE_HEIGHT = { 1: 36, 2: 44, 3: 54 };
const MIN_ZOOM = 0.6;
const LOG_ZOOM_RANGE = Math.log(MAX_ZOOM / MIN_ZOOM);

export function townTier(pop: number): Tier {
  return pop < 150 ? 1 : pop < 400 ? 2 : 3;
}

export function townScreenHeight(tier: Tier, zoom: number): number {
  if (!(zoom >= MIN_ZOOM)) return 0;
  const progress = Math.log(Math.min(zoom, MAX_ZOOM) / MIN_ZOOM) / LOG_ZOOM_RANGE;
  return BASE_HEIGHT[tier] * (0.75 + 0.5 * progress);
}

// Pixi caches textures by URL. Share them across layers and serialize reloading after unload.
let users = 0;
let loading: Promise<TownTextures> | null = null;
let unloading = Promise.resolve();

async function loadTextures(): Promise<TownTextures> {
  const textures: TownTextures = new Map();
  await Promise.all(TIERS.map(async (tier) => {
    // The production bundle can inline the SVG as a data URL with no file extension.
    await Assets.load<Texture>({ src: TOWN_URLS[tier], parser: 'svg', data: { resolution: 2 } })
      .then((texture) => { if (texture) textures.set(tier, texture); })
      .catch((error: unknown) => console.error(`Failed to load town sprite ${tier}`, error));
  }));
  return textures;
}

export class TownLayer {
  readonly container = new Container();
  private readonly sprites = new Map<number, { sprite: Sprite; tier: Tier }>();
  private world: World | null = null;
  private towns: readonly Town[] = [];
  private textures: TownTextures | null = null;
  private zoom = 1;
  private destroyed = false;

  constructor() {
    users++;
    this.container.eventMode = 'none';
    loading ??= unloading.then(loadTextures);
    void loading.then((textures) => {
      if (this.destroyed) return;
      this.textures = textures;
      this.reconcile();
    }).catch((error: unknown) => console.error('Failed to initialize town layer', error));
  }

  setTowns(world: World | null, towns: readonly Town[]): void {
    if (this.destroyed) return;
    this.world = world;
    this.towns = world ? towns : [];
    this.reconcile();
  }

  update(zoom: number): void {
    if (this.destroyed || zoom === this.zoom) return;
    this.zoom = zoom;
    this.resizeSprites();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.container.destroy({ children: true });
    this.sprites.clear();
    this.world = this.textures = null;
    this.towns = [];
    const pending = loading;
    if (--users !== 0 || !pending) return;
    void pending.then((textures) => {
      if (users !== 0 || loading !== pending) return;
      loading = null;
      if (textures.size === 0) return;
      unloading = Assets.unload([...textures.keys()].map((tier) => TOWN_URLS[tier]))
        .catch((error: unknown) => console.error('Failed to unload town sprites', error));
    }).catch((error: unknown) => console.error('Failed to release town sprite assets', error));
  }

  private reconcile(): void {
    const { world, textures } = this;
    if (!textures) return;
    const keep = new Set<number>();
    for (const { province, pop } of this.towns) {
      const center = world?.provinces[province]?.center;
      const tier = townTier(pop);
      const texture = textures.get(tier);
      if (!center || !texture) continue;
      let entry = this.sprites.get(province);
      if (!entry) {
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5, 0.9);
        this.container.addChild(sprite);
        entry = { sprite, tier };
        this.sprites.set(province, entry);
      } else if (entry.tier !== tier) {
        entry.sprite.texture = texture;
        entry.tier = tier;
      }
      entry.sprite.position.set(center.x + 0.5, center.y + 0.5);
      keep.add(province);
    }
    for (const [province, { sprite }] of this.sprites) {
      if (keep.has(province)) continue;
      sprite.destroy();
      this.sprites.delete(province);
    }
    this.resizeSprites();
  }

  private resizeSprites(): void {
    this.container.visible = this.zoom >= MIN_ZOOM;
    if (!this.container.visible) return;
    for (const { sprite, tier } of this.sprites.values()) {
      sprite.scale.set(townScreenHeight(tier, this.zoom) / (this.zoom * sprite.texture.height));
    }
  }
}
