import type { World } from '../sim/world/types';
import {
  areAtWar, armyStepDays, buildAllyCheck, buildOwnSets, buildWarCheck, canArmyEnter, canEnterWith, findArmyPath,
  landStepsWithin, ownersFromState, pathTravelDays, routeHome,
} from './armyPath';
import { nextOwnerNumber } from './armyMerge';
import type { Battle } from './battles';
import type { Economy } from './economy';
import type { Tribe } from './tribes';

export { areAtWar, buildAllyCheck, buildOwnSets, buildWarCheck, canArmyEnter, canEnterWith, ownersFromState };
export { armyNumber, mergeArmies, mergeError, type MergeError } from './armyMerge';
export { stepArmyAttrition, stepReturningWarriors } from './occupation';

export const MAX_PLAYER_ARMIES = 3;
export const MIN_RECRUIT_POP = 30;
export const WOOD_PER_WARRIOR = 100;
export const OCCUPY_DAYS = 20;
export const GATHER_DAYS = 20;
export const DISBAND_RETURN_DAYS = 20;
export const RECRUIT_SIZES = [10, 20, 30] as const;

export type ArmyTask = 'defend' | 'march' | 'home';
export type RecruitSize = (typeof RECRUIT_SIZES)[number];

export interface ReturningWarriors {
  province: number;
  warriors: number;
  daysLeft: number;
}

export interface Army {
  id: number;
  /** Display number within the owner (the internal id stays global). */
  num?: number;
  /** 1 = player, >= 2 = tribe id. */
  owner: number;
  province: number;
  warriors: number;
  startWarriors: number;
  task: ArmyTask;
  target: number | null;
  path: number[];
  daysLeft: number;
  battle: number | null;
  occupyDays: number;
  /** Days remaining before a newly recruited army can move. */
  gatherDays?: number;
  /** True if the army suffered attrition away from own land. */
  attrition?: boolean;
}

export interface ArmyState {
  eco: Economy;
  tribes: readonly Tribe[];
  armies: readonly Army[];
  battles?: readonly Battle[];
  world: World;
  tick?: number;
}

export interface ArmyView {
  id: number;
  owner: number;
  province: number;
  warriors: number;
  task: ArmyTask;
  target: number | null;
  path: number[];
  /** 0..1 movement progress between `province` and `path[0]`. */
  progress: number;
  battle: number | null;
  /** 0..1 occupation progress in enemy land. */
  occupyProgress: number;
  gathering?: boolean;
  gatherDays?: number;
}

export type RecruitError = 'notOwn' | 'noPeople' | 'noWood' | 'limit' | 'control';
export type DisbandError = 'notFound' | 'inBattle' | 'notOwn';
export type MarchError = 'notFound' | 'inBattle' | 'gathering' | 'notLand' | 'notAllowed' | 'unreachable' | 'blocked';

export function nextArmyId(armies: readonly Pick<Army, 'id'>[]): number {
  let maxId = 0;
  for (const army of armies) if (army.id > maxId) maxId = army.id;
  return maxId + 1;
}

export function recruitError(state: Pick<ArmyState, 'eco' | 'armies'>, province: number, size: RecruitSize): RecruitError | null {
  const owned = state.eco.provinces.find((entry) => entry.id === province);
  if (!owned) return 'notOwn';
  if ((owned.control ?? 100) < 70) return 'control';
  if (owned.pop < MIN_RECRUIT_POP || owned.pop < size) return 'noPeople';
  if (state.eco.wood < size * WOOD_PER_WARRIOR) return 'noWood';
  if (state.armies.filter((army) => army.owner === 1).length >= MAX_PLAYER_ARMIES) return 'limit';
  return null;
}

export function recruitArmy<T extends ArmyState>(
  state: T,
  province: number,
  size: RecruitSize,
): T | RecruitError {
  const error = recruitError(state, province, size);
  if (error !== null) return error;
  const nextEco: Economy = {
    ...state.eco,
    wood: state.eco.wood - size * WOOD_PER_WARRIOR,
    provinces: state.eco.provinces.map((entry) =>
      entry.id === province ? { ...entry, pop: entry.pop - size } : entry),
  };
  const army: Army = {
    id: nextArmyId(state.armies),
    num: nextOwnerNumber(state.armies, 1),
    owner: 1,
    province,
    warriors: size,
    startWarriors: size,
    task: 'defend',
    target: null,
    path: [],
    daysLeft: 0,
    battle: null,
    occupyDays: 0,
    gatherDays: GATHER_DAYS,
  };
  return { ...state, eco: nextEco, armies: [...state.armies, army] };
}

export function disbandError(state: Pick<ArmyState, 'eco' | 'armies'>, armyId: number): DisbandError | null {
  const army = state.armies.find((entry) => entry.id === armyId && entry.owner === 1);
  if (!army) return 'notFound';
  if (army.battle !== null) return 'inBattle';
  if (!state.eco.provinces.some((entry) => entry.id === army.province)) return 'notOwn';
  return null;
}

export function disbandArmy<T extends ArmyState>(
  state: T,
  armyId: number,
): T | DisbandError {
  const error = disbandError(state, armyId);
  if (error !== null) return error;
  const army = state.armies.find((entry) => entry.id === armyId && entry.owner === 1)!;
  const returningWarriors: ReturningWarriors[] = [
    ...(state.eco.returningWarriors ?? []),
    { province: army.province, warriors: army.warriors, daysLeft: DISBAND_RETURN_DAYS },
  ];
  const nextEco: Economy = { ...state.eco, returningWarriors };
  return {
    ...state,
    eco: nextEco,
    armies: state.armies.filter((entry) => entry.id !== armyId),
  };
}

function playerRoute(state: ArmyState, army: Army, target: number): { route: number[] } | { error: MarchError } {
  const { world, eco, tribes } = state;
  if (!world.provinces[target]?.isLand) return { error: 'notLand' };
  const owners = ownersFromState(eco, tribes, world.provinces.length);
  const warCheck = buildWarCheck(tribes);
  const enter = (id: number) => canEnterWith(1, id, world, owners, warCheck);
  if (!enter(target)) return { error: 'notAllowed' };
  const route = findArmyPath(world, army.province, target, enter);
  if (route === null) {
    const overLand = findArmyPath(world, army.province, target, (id) => world.provinces[id]?.isLand === true);
    return { error: overLand === null ? 'unreachable' : 'blocked' };
  }
  return { route };
}

export function marchError(state: ArmyState, armyId: number, target: number): MarchError | null {
  const army = state.armies.find((entry) => entry.id === armyId && entry.owner === 1);
  if (!army) return 'notFound';
  if (army.battle !== null) return 'inBattle';
  if ((army.gatherDays ?? 0) > 0) return 'gathering';
  const res = playerRoute(state, army, target);
  return 'error' in res ? res.error : null;
}

export function marchArmy<T extends ArmyState>(state: T, armyId: number, target: number): T | MarchError {
  const army = state.armies.find((entry) => entry.id === armyId && entry.owner === 1);
  if (!army) return 'notFound';
  if (army.battle !== null) return 'inBattle';
  if ((army.gatherDays ?? 0) > 0) return 'gathering';
  const res = playerRoute(state, army, target);
  if ('error' in res) return res.error;
  const { route } = res;
  const next = route[0];
  const daysLeft = next === undefined
    ? 0
    : next === army.path[0] && army.daysLeft > 0
      ? army.daysLeft
      : armyStepDays(state.world, army.province, next);
  const updated: Army = {
    ...army,
    task: 'march',
    target: route.length === 0 ? null : target,
    path: route,
    daysLeft,
    occupyDays: route.length > 0 ? 0 : army.occupyDays,
  };
  return {
    ...state,
    armies: state.armies.map((entry) => (entry.id === armyId ? updated : entry)),
  };
}

export function applyTaskRoute(army: Army, route: number[], task: ArmyTask, world: World): Army {
  const next = route[0];
  const daysLeft = next === undefined
    ? 0
    : next === army.path[0] && army.daysLeft > 0
      ? army.daysLeft
      : armyStepDays(world, army.province, next);
  return {
    ...army,
    task,
    target: route.length === 0 ? null : route[route.length - 1]!,
    path: route,
    daysLeft,
    occupyDays: route.length > 0 ? 0 : army.occupyDays,
  };
}

export function setArmyTask<T extends ArmyState>(state: T, armyId: number, task: 'defend' | 'home'): T {
  const army = state.armies.find((entry) => entry.id === armyId && entry.owner === 1);
  if (!army || army.battle !== null || (army.gatherDays ?? 0) > 0) return state;
  if (task === 'defend') {
    const updated: Army = { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
    return { ...state, armies: state.armies.map((entry) => (entry.id === armyId ? updated : entry)) };
  }
  const ownSet = new Set(state.eco.provinces.map(({ id }) => id));
  const owners = ownersFromState(state.eco, state.tribes, state.world.provinces.length);
  const warCheck = buildWarCheck(state.tribes);
  const route = routeHome(army.province, army.owner, state.world, ownSet, owners, warCheck) ?? [];
  const updated = applyTaskRoute(army, route, 'home', state.world);
  return { ...state, armies: state.armies.map((entry) => (entry.id === armyId ? updated : entry)) };
}

export function pathDays(state: ArmyState, armyId: number, target: number): number | null {
  const army = state.armies.find((entry) => entry.id === armyId && entry.owner === 1);
  if (!army || !state.world.provinces[target]?.isLand) return null;
  if (army.province === target) return 0;
  const res = playerRoute(state, army, target);
  if ('error' in res) return null;
  const { route } = res;
  if (route.length === 0) return 0;
  if (route[0] === army.path[0] && army.daysLeft > 0) {
    return army.daysLeft + pathTravelDays(state.world, route[0]!, route.slice(1));
  }
  return pathTravelDays(state.world, army.province, route);
}

export function armyViews(state: Pick<ArmyState, 'armies' | 'world'>): ArmyView[] {
  return state.armies.map((army) => {
    let progress = 0;
    if (army.battle === null && army.path.length > 0 && army.daysLeft > 0) {
      const step = armyStepDays(state.world, army.province, army.path[0]!);
      if (step > 0 && Number.isFinite(step)) {
        progress = Math.max(0, Math.min(1, (step - army.daysLeft) / step));
      }
    }
    return {
      id: army.id,
      owner: army.owner,
      province: army.province,
      warriors: army.warriors,
      task: army.task,
      target: army.target,
      path: army.path,
      progress,
      battle: army.battle,
      occupyProgress: Math.min(1, army.occupyDays / OCCUPY_DAYS),
      gathering: (army.gatherDays ?? 0) > 0,
      gatherDays: army.gatherDays ?? 0,
    };
  });
}

/** Reconcile armies and battles when diplomacy or ownership changes (e.g. peace signed). */
export function reconcileArmies(
  armies: readonly Army[],
  battles: readonly Battle[],
  world: World,
  owners: Int16Array,
  ownSets: ReadonlyMap<number, ReadonlySet<number>>,
  warCheck: (a: number, b: number) => boolean,
  allyCheck?: (a: number, b: number) => boolean,
): { armies: Army[]; battles: Battle[] } {
  const cancelledBattles = new Set<number>();
  const keptBattles: Battle[] = [];
  for (const battle of battles) {
    if (!warCheck(battle.attacker.owner, battle.defender.owner)) {
      cancelledBattles.add(battle.id);
    } else {
      keptBattles.push(battle);
    }
  }

  const nextArmies: Army[] = [];
  for (const raw of armies) {
    const own = ownSets.get(raw.owner);
    if (!own || own.size === 0) continue;
    let army = raw;
    if (army.battle !== null && cancelledBattles.has(army.battle)) {
      army = { ...army, battle: null };
    }
    const provOwner = owners[army.province] ?? 0;
    const standingInPeace = provOwner !== 0 && provOwner !== army.owner && !warCheck(army.owner, provOwner)
      && !(allyCheck?.(army.owner, provOwner) ?? false);
    if (standingInPeace) {
      army = { ...army, occupyDays: 0 };
      if (army.task !== 'home' || army.path.length === 0) {
        const route = routeHome(army.province, army.owner, world, own, owners, warCheck, allyCheck);
        if (route && route.length > 0) {
          army = applyTaskRoute(army, route, 'home', world);
        } else {
          const fallback = [...own].sort((a, b) => a - b)[0]!;
          army = { ...army, province: fallback, task: 'defend', target: null, path: [], daysLeft: 0 };
        }
      }
    } else if (army.battle === null && army.path.length > 0) {
      const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck, allyCheck);
      if (army.path.some((step) => !enter(step))) {
        if (army.task === 'home') {
          const route = routeHome(army.province, army.owner, world, own, owners, warCheck, allyCheck) ?? [];
          army = applyTaskRoute(army, route, 'home', world);
        } else if (army.target !== null && enter(army.target)) {
          const route = findArmyPath(world, army.province, army.target, enter);
          army = route ? applyTaskRoute(army, route, army.task, world) : { ...army, target: null, path: [], daysLeft: 0 };
        } else {
          army = { ...army, target: null, path: [], daysLeft: 0 };
        }
      }
    }
    nextArmies.push(army);
  }
  return { armies: nextArmies, battles: keptBattles };
}

function findInterceptTarget(
  army: Army,
  enemyByProvince: ReadonlyMap<number, number[]>,
  threateningOwners: ReadonlySet<number>,
  world: World,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
  allyCheck?: (a: number, b: number) => boolean,
): number | null {
  if (threateningOwners.size === 0) return null;
  let bestProv: number | null = null;
  let bestSteps = 4;
  const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck, allyCheck);
  landStepsWithin(world, army.province, 3, enter, (id, steps) => {
    if (steps > bestSteps) return false;
    const enemies = enemyByProvince.get(id);
    if (!enemies) return;
    if (enemies.some((owner) => warCheck(army.owner, owner))) {
      if (steps < bestSteps || (steps === bestSteps && (bestProv === null || id < bestProv))) {
        bestSteps = steps;
        bestProv = id;
      }
    }
  });
  return bestProv;
}

/** Daily army tasks and movement along `path`. */
export function stepArmies(
  inputArmies: readonly Army[],
  world: World,
  owners: Int16Array,
  ownSets: ReadonlyMap<number, ReadonlySet<number>>,
  warCheck: (a: number, b: number) => boolean,
  allyCheck?: (a: number, b: number) => boolean,
): { armies: Army[]; arrivedFrom: Map<number, number> } {
  if (inputArmies.length === 0) return { armies: [], arrivedFrom: new Map() };

  const threateningByProvince = new Map<number, number[]>();
  const ownersUnderThreat = new Set<number>();
  for (const enemy of inputArmies) {
    const provOwner = owners[enemy.province] ?? 0;
    if (provOwner !== 0 && warCheck(provOwner, enemy.owner)) {
      ownersUnderThreat.add(provOwner);
      const list = threateningByProvince.get(enemy.province);
      if (list) list.push(enemy.owner);
      else threateningByProvince.set(enemy.province, [enemy.owner]);
    }
    for (const neighbor of world.provinces[enemy.province]?.neighbors ?? []) {
      const nOwner = owners[neighbor] ?? 0;
      if (nOwner !== 0 && warCheck(nOwner, enemy.owner)) {
        ownersUnderThreat.add(nOwner);
        const list = threateningByProvince.get(enemy.province);
        if (list) {
          if (!list.includes(enemy.owner)) list.push(enemy.owner);
        } else {
          threateningByProvince.set(enemy.province, [enemy.owner]);
        }
      }
    }
  }

  const arrivedFrom = new Map<number, number>();
  const armies = inputArmies.map((raw): Army => {
    let army = raw;
    if ((army.gatherDays ?? 0) > 0) {
      const nextGather = army.gatherDays! - 1;
      if (nextGather > 0) return { ...army, gatherDays: nextGather };
      army = { ...army };
      delete army.gatherDays;
      return army;
    }
    if (army.battle !== null) return army;
    const ownSet = ownSets.get(army.owner) ?? new Set<number>();
    const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck, allyCheck);

    if (army.task === 'home' && !ownSet.has(army.province) && army.path.length === 0) {
      const route = routeHome(army.province, army.owner, world, ownSet, owners, warCheck);
      if (route && route.length > 0) army = applyTaskRoute(army, route, 'home', world);
    } else if (army.task === 'defend') {
      const threat = ownersUnderThreat.has(army.owner)
        ? findInterceptTarget(army, threateningByProvince, ownersUnderThreat, world, owners, warCheck, allyCheck)
        : null;
      if (threat === null || threat === army.province) {
        if (army.target !== null || army.path.length > 0) {
          army = { ...army, target: null, path: [], daysLeft: 0 };
        }
      } else if (army.target !== threat || army.path.length === 0) {
        const route = findArmyPath(world, army.province, threat, enter);
        if (route) army = applyTaskRoute(army, route, 'defend', world);
      }
    }

    if (army.path.length === 0) return army;
    const next = army.path[0]!;
    if (!enter(next)) {
      return { ...army, target: null, path: [], daysLeft: 0 };
    }
    const daysLeft = army.daysLeft - 1;
    if (daysLeft > 0) return { ...army, daysLeft };

    arrivedFrom.set(army.id, army.province);
    const rest = army.path.slice(1);
    const nextDays = rest.length > 0 ? armyStepDays(world, next, rest[0]!) : 0;
    return {
      ...army,
      province: next,
      path: rest,
      target: rest.length === 0 ? null : army.target,
      daysLeft: nextDays,
      occupyDays: 0,
    };
  });

  return { armies, arrivedFrom };
}
