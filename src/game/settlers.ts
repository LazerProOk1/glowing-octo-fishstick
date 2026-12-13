import type { World } from '../sim/world/types';
import { slotCount } from './buildings';
import { defaultWay, pushEvents, type Economy, type ProvinceEco } from './economy';
import { checkGoals } from './goals';
import { findPath, travelDays } from './scouts';
import { isVisible } from './visibility';
import { economyModifiers } from './tech/economyEffects';
import { researchAdjustedCost } from './tech/effects';

export const SETTLER_POP = 15, SETTLER_FOOD = 6000, SETTLER_WOOD = 3000, SETTLER_AUTHORITY = 1000;

export function settlerCosts(eco: Economy): { food: number; wood: number; authority: number } {
  const mods = economyModifiers(eco);
  return { food: researchAdjustedCost(SETTLER_FOOD, mods.settlerFoodCost),
    wood: researchAdjustedCost(SETTLER_WOOD, mods.settlerWoodCost),
    authority: researchAdjustedCost(SETTLER_AUTHORITY, mods.settlerAuthorityCost) };
}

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
export type SettleTargetError = SettleError | 'taken';

/** Checks the target independently of the departure province and its route. */
export function settleTargetError(eco: Economy, world: World, vis: Uint8Array, target: number): SettleError | null;
export function settleTargetError(
  eco: Economy, world: World, vis: Uint8Array, target: number, owners: Int16Array | undefined,
): SettleTargetError | null;
export function settleTargetError(
  eco: Economy, world: World, vis: Uint8Array, target: number, owners?: Int16Array,
): SettleTargetError | null {
  const province = world.provinces[target];
  if (!province?.isLand) return 'notLand';
  if (eco.provinces.some(({ id }) => id === target)) return 'owned';
  if ((owners?.[target] ?? 0) !== 0) return 'taken';
  if (!isVisible(vis, target)) return 'unknown';
  const biome = world.biomes.find(({ id }) => id === province.biome);
  if ((biome?.economy?.capacity ?? 0) <= 0) return 'barren';
  if (!eco.provinces.some(({ id }) => province.neighbors.includes(id))) return 'notAdjacent';
  return null;
}

export function canSendSettlers(
  eco: Economy, groups: readonly Settlers[], home: number, costs?: ReturnType<typeof settlerCosts>,
): SettleError | null {
  const owned = eco.provinces.find(({ id }) => id === home);
  if (!owned) return 'notOwn';
  if (eco.unrest) return 'unrest';
  if (owned.pop - SETTLER_POP < 15) return 'noPeople';
  costs ??= settlerCosts(eco);
  if (eco.food < costs.food) return 'noFood';
  if (eco.wood < costs.wood) return 'noWood';
  if (eco.authority < costs.authority) return 'noAuthority';
  if (groups.some((group) => group.home === home)) return 'busy';
  return null;
}

export function sendSettlers(
  eco: Economy, world: World, vis: Uint8Array, groups: readonly Settlers[], home: number, target: number, tick: number,
): { eco: Economy; groups: Settlers[] } | SettleError;
export function sendSettlers(
  eco: Economy, world: World, vis: Uint8Array, groups: readonly Settlers[], home: number, target: number, tick: number,
  owners: Int16Array | undefined,
): { eco: Economy; groups: Settlers[] } | SettleTargetError;
export function sendSettlers(
  eco: Economy, world: World, vis: Uint8Array, groups: readonly Settlers[], home: number, target: number, tick: number,
  owners?: Int16Array,
): { eco: Economy; groups: Settlers[] } | SettleTargetError {
  // Departure has no event; only arrival uses its day's tick.
  void tick;
  const error = canSendSettlers(eco, groups, home) ?? settleTargetError(eco, world, vis, target, owners);
  if (error !== null) return error;
  const route = findPath(world, home, target);
  if (route === null) return 'unreachable';
  const [next, ...path] = route;
  const costs = settlerCosts(eco);
  const group: Settlers = { home, province: home, next: next ?? null, progress: 0, path, target };
  return {
    eco: {
      ...eco,
      food: eco.food - costs.food,
      wood: eco.wood - costs.wood,
      authority: eco.authority - costs.authority,
      provinces: eco.provinces.map((province) => province.id === home
        ? { ...province, pop: province.pop - SETTLER_POP } : province),
    },
    groups: [...groups, group],
  };
}

export function stepSettlers(
  eco: Economy, world: World, vis: Uint8Array, groups: readonly Settlers[], tick: number,
  owners?: Int16Array,
): { eco: Economy; groups: Settlers[] } {
  return moveSettlers(eco, world, vis, groups, tick, true, owners);
}

export function stepTribeSettlers(
  eco: Economy, world: World, vis: Uint8Array | (() => Uint8Array), groups: readonly Settlers[], tick: number,
  owners: Int16Array | (() => Int16Array),
): { eco: Economy; groups: Settlers[] } {
  return moveSettlers(eco, world, vis, groups, tick, false, owners);
}

function moveSettlers(
  eco: Economy, world: World, vis: Uint8Array | (() => Uint8Array), groups: readonly Settlers[], tick: number, player: boolean,
  owners?: Int16Array | (() => Int16Array),
): { eco: Economy; groups: Settlers[] } {
  if (groups.length === 0) return { eco, groups: groups as Settlers[] };
  let nextEco = eco;
  const nextGroups: Settlers[] = [];
  let visible: Uint8Array | undefined;
  let ownership: Int16Array | undefined;
  for (const group of groups) {
    if (group.next === null) {
      nextGroups.push(group);
      continue;
    }
    const { next, path, home, target } = group;
    const progress = group.progress + 1;
    if (progress < settlerDays(world, next)) {
      nextGroups.push({ ...group, progress });
      continue;
    }
    if (next !== target) {
      nextGroups.push({ ...group, province: next, next: path[0] ?? null, progress: 0, path: path.slice(1) });
      continue;
    }
    // Intermediate travel needs neither the world-sized visibility nor ownership arrays.
    visible ??= typeof vis === 'function' ? vis() : vis;
    ownership ??= typeof owners === 'function' ? owners() : owners;
    if (settleTargetError(nextEco, world, visible, target, ownership) !== null) {
      const provinces = nextEco.provinces.map((province) => province.id === home
        ? { ...province, pop: province.pop + SETTLER_POP } : province);
      nextEco = { ...nextEco, provinces };
      if (player) nextEco = pushEvents(nextEco, [{ kind: 'settleFailed', province: target, tick }]);
      continue;
    }

    const village: ProvinceEco = {
      id: target, pop: SETTLER_POP, carry: 0, control: 75, settling: 6, way: defaultWay(world, target),
      slots: Array.from({ length: slotCount(world.provinces[target]!.cellCount, SETTLER_POP) }, () => null),
    };
    nextEco = { ...nextEco, provinces: [...nextEco.provinces, village] };
    if (!player) continue;
    const founded = pushEvents(nextEco, [{ kind: 'settled', province: target, tick }]);
    const goals = checkGoals(founded, world, tick);
    nextEco = pushEvents(goals.eco, goals.events);
  }
  return { eco: nextEco, groups: nextGroups };
}

export function settlerDays(world: World, province: number): number {
  return 2 * travelDays(world, province);
}

export function settlersDaysLeft(world: World, group: Settlers): number {
  if (group.next === null) return 0;
  return group.path.reduce((days, step) => days + settlerDays(world, step), settlerDays(world, group.next) - group.progress);
}
