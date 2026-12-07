import type { Way } from '../content/biomes/types';
import type { World } from '../sim/world/types';
import type { Economy } from './economy';
import type { Season } from './seasons';

export const WAY_SEASON_PERCENT: Readonly<Record<Way, Readonly<Record<Season, number>>>> = {
  fields: { winter: 0, spring: 30, summer: 70, autumn: 400 },
  herds: { winter: 80, spring: 100, summer: 100, autumn: 100 },
  forage: { winter: 40, spring: 100, summer: 130, autumn: 90 },
  fish: { winter: 60, spring: 130, summer: 110, autumn: 120 },
};

export function allowedWays(world: World, id: number): Way[] {
  const province = world.provinces[id];
  if (!province?.isLand) return [];
  const ways = [...(world.biomes.find(({ id }) => id === province.biome)?.economy?.ways ?? [])];
  if ((province.coastal || province.lakeside) && !ways.includes('fish')) ways.push('fish');
  return ways;
}

export function defaultWay(world: World, id: number): Way | null {
  const ways = allowedWays(world, id);
  return ways[0] === 'forage' && ways.includes('fish') ? 'fish' : ways[0] ?? null;
}

export type WayError = 'notOwn' | 'notAllowed' | 'same';

/** Changing a province's way halves its food output for the next six monthly updates. */
export function setWay(eco: Economy, world: World, id: number, way: Way): Economy | WayError {
  const owned = eco.provinces.find((province) => province.id === id);
  if (!owned) return 'notOwn';
  if (!allowedWays(world, id).includes(way)) return 'notAllowed';
  if (owned.way === way) return 'same';
  return {
    ...eco,
    provinces: eco.provinces.map((province) => province.id === id ? { ...province, way, retrain: 6 } : province),
  };
}
