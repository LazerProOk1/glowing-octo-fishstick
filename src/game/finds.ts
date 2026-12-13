import { createRng } from '../sim/rng';
import type { Province, World } from '../sim/world/types';
import type { Economy } from './economy';
import { productionPercent } from './governance';
import { MAX_EVENTS, type GameEvent } from './events';
import { isVisible } from './visibility';

export type FindId = 'copper' | 'flint' | 'salt' | 'amber' | 'obsidian';
export const FIND_IDS: readonly FindId[] = ['copper', 'flint', 'salt', 'amber', 'obsidian'];

/** About one in this many provinces that allow a find gets one. */
// Was 8: on hilly maps that speckled the map with markers; a find should feel like news.
const FIND_ODDS = 14;
/** Authority (hundredths) per month from every owned known find; prestige finds add as much again. */
export const FIND_AUTHORITY = 50;
const PRESTIGE: ReadonlySet<FindId> = new Set(['copper', 'amber', 'obsidian']);
/** Flint raises its province's wood and stone production by this many percent. */
export const FLINT_PERCENT = 20;
export const BASE_SPOILAGE_PERCENT = 4;
const MIN_SPOILAGE_PERCENT = 2;

const BIOME_FINDS: Readonly<Record<string, readonly FindId[]>> = {
  hills: ['copper', 'flint'],
  mountains: ['copper', 'obsidian'],
  crystal_mountains: ['copper'],
  plains: ['flint'],
  steppe: ['flint', 'salt'],
  desert: ['flint', 'salt'],
  ash_wastes: ['obsidian'],
  forest: [],
  taiga: [],
};

export function allowedFinds(province: Province): FindId[] {
  if (!province.isLand) return [];
  const byBiome = BIOME_FINDS[province.biome];
  if (byBiome === undefined) return [];
  const finds = [...byBiome];
  if (province.coastal && !finds.includes('salt')) finds.push('salt');
  if (province.coastal && (province.biome === 'forest' || province.biome === 'taiga')) finds.push('amber');
  return finds;
}

const cache = new WeakMap<World, ReadonlyMap<number, FindId>>();

export function findsOf(world: World): ReadonlyMap<number, FindId> {
  const cached = cache.get(world);
  if (cached) return cached;
  const finds = new Map<number, FindId>();
  for (const province of world.provinces) {
    const allowed = allowedFinds(province);
    if (allowed.length === 0) continue;
    const rng = createRng(`${world.params.seed}#f#${province.id}`);
    if (rng.int(0, FIND_ODDS) !== 0) continue;
    finds.set(province.id, allowed[rng.int(0, allowed.length)]!);
  }
  cache.set(world, finds);
  return finds;
}

/** Adds every find in a known province to `knownFinds` (sorted), with a `found` event each. */
export function discoverFinds(eco: Economy, world: World, vis: Uint8Array, tick: number): Economy {
  const known = new Set(eco.knownFinds);
  const events: GameEvent[] = [];
  for (const [province, find] of findsOf(world)) {
    if (known.has(province) || !isVisible(vis, province)) continue;
    known.add(province);
    events.push({ kind: 'found', tick, province, find });
  }
  if (events.length === 0) return eco;
  const knownFinds = [...known].sort((a, b) => a - b);
  return { ...eco, knownFinds, events: [...eco.events, ...events].slice(-MAX_EVENTS) };
}

/** Known finds in owned provinces, in province order. */
export function ownedFinds(eco: Economy, world: World): { province: number; find: FindId }[] {
  const finds = findsOf(world);
  const known = new Set(eco.knownFinds);
  const owned: { province: number; find: FindId }[] = [];
  for (const { id } of eco.provinces) {
    const find = finds.get(id);
    if (find !== undefined && known.has(id)) owned.push({ province: id, find });
  }
  return owned;
}

export function findAuthority(eco: Economy, world: World): number {
  return ownedFinds(eco, world)
    .reduce((sum, { find, province }) => sum + Math.floor(FIND_AUTHORITY * (PRESTIGE.has(find) ? 2 : 1) * productionPercent(eco.provinces.find(p => p.id === province)!) / 100), 0);
}

export function spoilagePercent(eco: Economy, world: World): number {
  const salt = ownedFinds(eco, world).filter(({ find }) => find === 'salt').length;
  return Math.max(MIN_SPOILAGE_PERCENT, BASE_SPOILAGE_PERCENT - salt);
}

export function hasFlint(eco: Economy, world: World, id: number): boolean {
  return eco.knownFinds.includes(id) && findsOf(world).get(id) === 'flint';
}
