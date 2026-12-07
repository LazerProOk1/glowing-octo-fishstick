import type { World } from '../sim/world/types';
import { slotCount } from './buildings';
import { defaultWay, pushEvents, type Economy, type ProvinceEco } from './economy';
import { findPath, travelDays } from './scouts';
import { isVisible } from './visibility';

export const SETTLER_POP = 15, SETTLER_FOOD = 6000, SETTLER_WOOD = 3000, SETTLER_AUTHORITY = 1000;

export interface Settlers {
  home: number;
  province: number;
  next: number | null;
  progress: number;
  path: number[];
  target: number;
}

export type SettleError = 'notOwn' | 'noPeople' | 'noFood' | 'noWood' | 'noAuthority' | 'busy'
  | 'notLand' | 'owned' | 'unknown' | 'barren' | 'notAdjacent' | 'unreachable' | 'unrest';

/** Checks the target independently of the departure province and its route. */
export function settleTargetError(eco: Economy, world: World, vis: Uint8Array, target: number): SettleError | null {
  const province = world.provinces[target];
  if (!province?.isLand) return 'notLand';
  if (eco.provinces.some(({ id }) => id === target)) return 'owned';
  if (!isVisible(vis, target)) return 'unknown';
  const biome = world.biomes.find(({ id }) => id === province.biome);
  if ((biome?.economy?.capacity ?? 0) <= 0) return 'barren';
  if (!eco.provinces.some(({ id }) => province.neighbors.includes(id))) return 'notAdjacent';
  return null;
}

export function canSendSettlers(eco: Economy, group: Settlers | null, home: number): SettleError | null {
  const owned = eco.provinces.find(({ id }) => id === home);
  if (!owned) return 'notOwn';
  if (eco.unrest) return 'unrest';
  if (owned.pop - SETTLER_POP < 20) return 'noPeople';
  if (eco.food < SETTLER_FOOD) return 'noFood';
  if (eco.wood < SETTLER_WOOD) return 'noWood';
  if (eco.authority < SETTLER_AUTHORITY) return 'noAuthority';
  if (group !== null) return 'busy';
  return null;
}

export function sendSettlers(
  eco: Economy, world: World, vis: Uint8Array, group: Settlers | null, home: number, target: number, tick: number,
): { eco: Economy; group: Settlers } | SettleError {
  // Departure has no event; only arrival uses its day's tick.
  void tick;
  const error = canSendSettlers(eco, group, home) ?? settleTargetError(eco, world, vis, target);
  if (error !== null) return error;
  const route = findPath(world, home, target);
  if (route === null) return 'unreachable';
  const [next, ...path] = route;
  return {
    eco: {
      ...eco,
      food: eco.food - SETTLER_FOOD,
      wood: eco.wood - SETTLER_WOOD,
      authority: eco.authority - SETTLER_AUTHORITY,
      provinces: eco.provinces.map((province) => province.id === home
        ? { ...province, pop: province.pop - SETTLER_POP } : province),
    },
    group: { home, province: home, next: next ?? null, progress: 0, path, target },
  };
}

export function stepSettlers(
  eco: Economy, world: World, vis: Uint8Array, group: Settlers | null, tick: number,
): { eco: Economy; group: Settlers | null } {
  if (group === null || group.next === null) return { eco, group };
  const { next, path, home, target } = group;
  const progress = group.progress + 1;
  if (progress < settlerDays(world, next)) return { eco, group: { ...group, progress } };
  if (next !== target) {
    return { eco, group: { ...group, province: next, next: path[0] ?? null, progress: 0, path: path.slice(1) } };
  }
  if (settleTargetError(eco, world, vis, target) !== null) {
    const provinces = eco.provinces.map((province) => province.id === home
      ? { ...province, pop: province.pop + SETTLER_POP } : province);
    return { eco: pushEvents({ ...eco, provinces }, [{ kind: 'settleFailed', province: target, tick }]), group: null };
  }

  const village: ProvinceEco = {
    id: target, pop: SETTLER_POP, carry: 0, settling: 6, way: defaultWay(world, target),
    slots: Array.from({ length: slotCount(world.provinces[target]!.cellCount) }, () => null),
  };
  const founded = { ...eco, provinces: [...eco.provinces, village] };
  return { eco: pushEvents(founded, [{ kind: 'settled', province: target, tick }]), group: null };
}

export function settlerDays(world: World, province: number): number {
  return 2 * travelDays(world, province);
}

export function settlersDaysLeft(world: World, group: Settlers): number {
  if (group.next === null) return 0;
  return group.path.reduce((days, step) => days + settlerDays(world, step), settlerDays(world, group.next) - group.progress);
}
