import { DETAIL_SLOT_NAMES, type DetailSlotName } from '../content/biomes/types';

/** Terrain detail atlas: 4x4 grid of 512px grayscale tiles (luminance detail only). */
export const ATLAS_URL: string = new URL('../../assets/terrain/atlas.png', import.meta.url).href;
export const ATLAS_GRID = 4;

export const TOWN_URLS = {
  1: new URL('../../assets/sprites/town-1.svg', import.meta.url).href,
  2: new URL('../../assets/sprites/town-2.svg', import.meta.url).href,
  3: new URL('../../assets/sprites/town-3.svg', import.meta.url).href,
} as const;

export const SCOUT_URL = new URL('../../assets/icons/scout.svg', import.meta.url).href;

export const DetailSlot = {
  GRASS: 0,
  FOREST: 1,
  SAND: 2,
  ROCK: 3,
  SNOW: 4,
  MUD: 5,
  PAPER: 6,
} as const;
export type DetailSlot = (typeof DetailSlot)[keyof typeof DetailSlot];

/** Atlas slot by the name from the biome data (BiomeDef.detail): index in DETAIL_SLOT_NAMES = slot. */
export const DETAIL_SLOT_OF = Object.fromEntries(DETAIL_SLOT_NAMES.map((n, k) => [n, k])) as Record<DetailSlotName, DetailSlot>;

export const FIND_URLS = {
  copper: new URL('../../assets/icons/find-copper.svg', import.meta.url).href,
  flint: new URL('../../assets/icons/find-flint.svg', import.meta.url).href,
  salt: new URL('../../assets/icons/find-salt.svg', import.meta.url).href,
  amber: new URL('../../assets/icons/find-amber.svg', import.meta.url).href,
  obsidian: new URL('../../assets/icons/find-obsidian.svg', import.meta.url).href,
} as const;
