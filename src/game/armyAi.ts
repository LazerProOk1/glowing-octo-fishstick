import type { World } from '../sim/world/types';
import {
  applyTaskRoute, buildAllyCheck, buildOwnSets, buildWarCheck, canEnterWith,
  ownersFromState, WOOD_PER_WARRIOR, type Army,
} from './armies';
import { findArmyPath, findArmyPathByPriority, landStepsWithin } from './armyPath';
import { foodProjection, type Economy } from './economy';
import { manpower, localAvailable } from './manpower';
import { orderMuster, cancelMuster, projectMusters } from './recruitment';
import { combatPower, combatReady } from './militia';
import { demobilise } from './militaryReturn';
import type { Tribe } from './tribes';

export const WAR_WARRIOR_PERCENT = 20;
export const PEACE_WARRIOR_PERCENT = 8;
const AI_MIN_RECRUIT = 5;
const ENEMY_ARMY_SEARCH_STEPS = 6;
const DEFEND_RADIUS_STEPS = 3;

export interface StepArmyAiInput {
  eco: Economy;
  tribes: readonly Tribe[];
  armies: readonly Army[];
  world: World;
  tick?: number;
}

export interface StepArmyAiResult {
  tribes: Tribe[];
  armies: Army[];
}

function isAtWar(tribe: Tribe): boolean {
  return tribe.relation === 'war' || (tribe.wars?.length ?? 0) > 0;
}

function localEnemyStrength(
  army: Army,
  armies: readonly Army[],
  world: World,
  warCheck: (a: number, b: number) => boolean,
): { friendly: number; enemy: number } {
  const nearby = new Set<number>([army.province, ...(world.provinces[army.province]?.neighbors ?? [])]);
  let friendly = 0;
  let enemy = 0;
  for (const other of armies) {
    if (!nearby.has(other.province) || !combatReady(other)) continue;
    if (other.owner === army.owner) friendly += combatPower(other);
    else if (warCheck(army.owner, other.owner)) enemy += combatPower(other);
  }
  return { friendly, enemy };
}

function findWeakestEnemyWithin(
  army: Army,
  enemyByProvince: ReadonlyMap<number, { owner: number; warriors: number }[]>,
  world: World,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
  allyCheck: (a: number, b: number) => boolean,
  ownSet: ReadonlySet<number>,
): number | null {
  let best: { province: number; warriors: number; steps: number; inOwn: boolean } | null = null;
  const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck, allyCheck);
  landStepsWithin(world, army.province, ENEMY_ARMY_SEARCH_STEPS, enter, (id, steps) => {
    const list = enemyByProvince.get(id);
    if (!list) return;
    let totalEnemy = 0;
    let hasWarEnemy = false;
    for (const entry of list) {
      if (warCheck(army.owner, entry.owner)) {
        totalEnemy += entry.warriors;
        hasWarEnemy = true;
      }
    }
    const inOwn = ownSet.has(id);
    const maxEngage = inOwn ? army.warriors * 2 : Math.floor(army.warriors * 12 / 10);
    if (!hasWarEnemy || totalEnemy >= maxEngage) return;
    if (
      !best
      || (inOwn && !best.inOwn)
      || (inOwn === best.inOwn && (
        totalEnemy < best.warriors
        || (totalEnemy === best.warriors && (steps < best.steps || (steps === best.steps && id < best.province)))
      ))
    ) {
      best = { province: id, warriors: totalEnemy, steps, inOwn };
    }
  });
  return best ? (best as { province: number }).province : null;
}

/** Per-owner search state shared by all of one owner's armies within one `stepArmyAi` call. */
interface OwnerTargets {
  /** `canEnterWith` for this owner, memoised per province (0 unknown, 1 yes, 2 no). */
  enter: (id: number) => boolean;
  goals: ((id: number) => boolean)[];
  /** Goals some province satisfies at all; absent ones can never be reached. */
  exists: boolean[];
  /** Exhausted component index per province (+1; 0 = unknown) and the goals each component lacks. */
  component: Int32Array | null;
  missing: boolean[][];
  /** Result per start province: it depends only on the owner and the start within one call. */
  routes: Map<number, number[] | null>;
}

function ownedProvinces(owners: Int16Array): number[] {
  const owned: number[] = [];
  for (let id = 0; id < owners.length; id++) if (owners[id] !== 0) owned.push(id);
  return owned;
}

function ownerTargets(
  owner: number,
  owned: readonly number[],
  world: World,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
  allyCheck: (a: number, b: number) => boolean,
  defendedByOwner: ReadonlyMap<number, ReadonlySet<number>>,
  playerArmyWithin3: ReadonlySet<number>,
): OwnerTargets {
  const isEnemyProv = (id: number): boolean => {
    const provOwner = owners[id] ?? 0;
    return provOwner !== 0 && warCheck(owner, provOwner);
  };
  const isDefended = (id: number): boolean => defendedByOwner.get(owners[id] ?? 0)?.has(id) === true;
  const goals = [
    (id: number) => owners[id] === 1 && !playerArmyWithin3.has(id),
    (id: number) => isEnemyProv(id) && !isDefended(id),
    isEnemyProv,
  ];
  // Every goal needs an owned province, so scanning the owned ones tells whether a goal exists at all.
  const exists = [false, false, false];
  for (const id of owned) {
    for (let g = 0; g < goals.length; g++) if (!exists[g] && goals[g]!(id)) exists[g] = true;
  }
  // Goal 0 applies only to owners at war with the player.
  if (!warCheck(owner, 1)) exists[0] = false;
  const known = new Uint8Array(world.provinces.length);
  const enter = (id: number): boolean => {
    const state = known[id];
    if (state === 1) return true;
    if (state === 2) return false;
    const ok = canEnterWith(owner, id, world, owners, warCheck, allyCheck);
    if (state === 0) known[id] = ok ? 1 : 2;
    return ok;
  };
  return { enter, goals, exists, component: null, missing: [], routes: new Map() };
}

function findEnemyProvinceTarget(
  army: Army,
  world: World,
  targets: OwnerTargets,
): number[] | null {
  const cached = targets.routes.get(army.province);
  if (cached !== undefined) return cached && [...cached];
  const route = searchEnemyProvince(army, world, targets);
  targets.routes.set(army.province, route && [...route]);
  return route;
}

function searchEnemyProvince(army: Army, world: World, targets: OwnerTargets): number[] | null {
  // Priority: undefended player provinces (AI at war with the player), undefended enemy provinces, any enemy province.
  const known = targets.component?.[army.province] ?? 0;
  const ids: number[] = [];
  for (let g = 0; g < targets.goals.length; g++) {
    if (targets.exists[g] && !(known > 0 && targets.missing[known - 1]![g])) ids.push(g);
  }
  if (ids.length === 0) return null;
  const popped: number[] = [];
  const found = findArmyPathByPriority(world, army.province, ids.map((g) => targets.goals[g]!), targets.enter, popped);
  if (found === null || found.goal > 0) {
    // The search exhausted the reachable component: goals better than the one found are absent there.
    const missing = targets.goals.map((_, g) => !ids.includes(g) || ids.indexOf(g) < (found?.goal ?? ids.length));
    targets.component ??= new Int32Array(world.provinces.length);
    targets.missing.push(missing);
    for (const id of popped) targets.component[id] = targets.missing.length;
  }
  return found ? found.path : null;
}

/** Monthly (and immediate war-declaration) AI army recruitment, target selection, retreat and peacetime demobilisation. */
export function stepArmyAi(input: StepArmyAiInput): StepArmyAiResult {
  const { eco, world } = input;
  if (input.tribes.length === 0 || input.tribes.every((t) => t.eco.provinces.length === 0)) {
    return { tribes: input.tribes as Tribe[], armies: input.armies as Army[] };
  }

  let armies = input.armies.map((army) => ({ ...army }));
  const tribes = input.tribes.map((tribe) => ({
    ...tribe,
    eco: { ...tribe.eco, provinces: tribe.eco.provinces.map((p) => ({ ...p })) },
  }));

  const owners = ownersFromState(eco, tribes, world.provinces.length);
  const ownSets = buildOwnSets(eco, tribes);
  const warCheck = buildWarCheck(tribes);
  const allyCheck = buildAllyCheck(tribes);
  // Both owners reserve the same levy places and pay the same cost.
  for (const tribe of tribes) {
    const atWar = isAtWar(tribe);
    const own = ownSets.get(tribe.id)!;
    const invaded = armies.some(a => combatReady(a) && warCheck(tribe.id, a.owner) && own.has(a.province));
    const threatened = !atWar && tribe.attitude <= -40 && armies.some(a => a.owner === 1 && combatReady(a)
      && (world.provinces[a.province]?.neighbors ?? []).some(id => own.has(id)));
    if (!atWar && !threatened) {
      for (const order of tribe.eco.musterOrders ?? []) tribe.eco = cancelMuster(tribe.eco, order.id);
      const desired = Math.floor(manpower(tribe.eco, armies, tribe.id).population * PEACE_WARRIOR_PERCENT / 100);
      let ready = armies.filter(a => a.owner === tribe.id && a.kind !== 'militia').reduce((n, a) => n + a.warriors, 0);
      for (const a of armies) {
        if (a.owner !== tribe.id || a.kind === 'militia' || a.battle !== null) continue;
        if (!own.has(a.province)) {
          const route = findArmyPath(world, a.province, id => own.has(id), id => canEnterWith(a.owner, id, world, owners, warCheck, allyCheck));
          if (route) Object.assign(a, applyTaskRoute(a, route, 'home', world));
        } else if (ready > desired) {
          tribe.eco = demobilise(tribe.eco, a);
          ready -= a.warriors;
          a.warriors = 0;
        }
      }
      continue;
    }
    const m = manpower(tribe.eco, armies, tribe.id);
    const targetPercent = invaded ? 25 : atWar ? WAR_WARRIOR_PERCENT : PEACE_WARRIOR_PERCENT;
    let remaining = Math.min(m.available, Math.max(0, Math.floor(m.population * targetPercent / 100) - m.committed));
    const field = armies.filter(a => a.owner === tribe.id).reduce((sum, a) => sum + a.warriors, 0);
    for (const p of tribe.eco.provinces.slice().sort((a, b) => b.pop - a.pop || a.id - b.id)) {
      let size = Math.min(remaining, localAvailable(p), Math.floor(tribe.eco.wood / WOOD_PER_WARRIOR));
      while (size >= AI_MIN_RECRUIT) {
        const result = orderMuster(tribe.eco, { armies, tribes }, tribe.id, p.id, size);
        if (typeof result === 'string') break;
        const projected = projectMusters(result, field);
        const outlook = foodProjection(projected.eco, world, input.tick ?? 0, 12, projected.warriors);
        if (outlook.every(stock => stock > 0)) {
          tribe.eco = result;
          remaining -= size;
          break;
        }
        size = Math.floor(size / 2);
      }
    }
  }

  armies = armies.filter(a => a.warriors > 0);
  if (!tribes.some(isAtWar)) return { tribes, armies };

  // Build spatial lookup for Phase 2 targeting (3-step defended radius around armies).
  const armyByProvince = new Map<number, { owner: number; warriors: number }[]>();
  const defendedByOwner = new Map<number, Set<number>>();
  const warringOwners = new Set<number>();
  const playerArmyWithin3 = new Set<number>();
  for (const tribe of tribes) {
    if (!isAtWar(tribe)) continue;
    warringOwners.add(tribe.id);
    if (tribe.relation === 'war') warringOwners.add(1);
    for (const enemyId of tribe.wars ?? []) warringOwners.add(enemyId);
    // Allies at war with the player also count as warring.
    for (const allyId of tribe.allies ?? []) {
      if (allyId === 1 && tribe.relation === 'war') warringOwners.add(tribe.id);
    }
  }
  for (const army of armies) {
    if (!combatReady(army)) continue;
    const list = armyByProvince.get(army.province);
    const entry = { owner: army.owner, warriors: Math.floor(combatPower(army) / 100) };
    if (list) list.push(entry);
    else armyByProvince.set(army.province, [entry]);
    if (warringOwners.has(army.owner)) {
      let def = defendedByOwner.get(army.owner);
      if (!def) { def = new Set<number>(); defendedByOwner.set(army.owner, def); }
      landStepsWithin(
        world, army.province, DEFEND_RADIUS_STEPS,
        (id) => world.provinces[id]?.isLand === true,
        (id) => { def!.add(id); },
      );
    }
    // Track provinces within 3 steps of player armies for undefended target logic.
    if (army.owner === 1) {
      landStepsWithin(
        world, army.province, 3,
        (id) => world.provinces[id]?.isLand === true,
        (id) => { playerArmyWithin3.add(id); },
      );
    }
  }

  // Phase 2: Issue movement orders to ready AI armies at war.
  const defendingAssigned = new Set<number>();
  const targetsByOwner = new Map<number, OwnerTargets>();
  let owned: number[] | null = null;
  for (let i = 0; i < armies.length; i++) {
    const army = armies[i]!;
    if (army.owner < 2 || army.kind === 'militia' || army.battle !== null || (army.gatherDays ?? 0) > 0) continue;
    const tribe = tribes.find((t) => t.id === army.owner);
    if (!tribe || !isAtWar(tribe)) continue;

    const ownSet = ownSets.get(army.owner) ?? new Set<number>();
    const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck, allyCheck);
    const { friendly, enemy } = localEnemyStrength(army, armies, world, warCheck);
    if (enemy >= 2 * friendly && !ownSet.has(army.province)) {
      const route = findArmyPath(world, army.province, (id) => ownSet.has(id), enter);
      if (route) {
        armies[i] = applyTaskRoute(army, route, 'home', world);
        continue;
      }
    }

    // If already occupying an undefended enemy province, hold position until capture.
    const provOwner = owners[army.province] ?? 0;
    if (provOwner !== 0 && warCheck(army.owner, provOwner) && army.path.length === 0 && army.occupyDays > 0) {
      continue;
    }

    // Defend own land first if invaded or threatened, keeping up to 1 army guarding when holding 2.
    const enemyTarget = findWeakestEnemyWithin(army, armyByProvince, world, owners, warCheck, allyCheck, ownSet);
    const readyCount = armies.filter(a => a.owner === army.owner && a.kind !== 'militia' && a.battle === null && combatReady(a)).length;
    if (readyCount >= 2 && ownSet.has(army.province) && !defendingAssigned.has(army.owner)
      && (enemyTarget === null || !ownSet.has(enemyTarget))) {
      defendingAssigned.add(army.owner);
      armies[i] = { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
      continue;
    }
    if (enemyTarget !== null && (ownSet.has(enemyTarget) || !defendingAssigned.has(army.owner))) {
      if (ownSet.has(enemyTarget)) defendingAssigned.add(army.owner);
      if (enemyTarget === army.province) continue;
      const route = findArmyPath(world, army.province, enemyTarget, enter);
      if (route) {
        armies[i] = applyTaskRoute(army, route, ownSet.has(enemyTarget) ? 'defend' : 'march', world);
        continue;
      }
    }

    const hasOwnThreat = armies.some(other => combatReady(other) && warCheck(army.owner, other.owner) && ownSet.has(other.province));
    if (hasOwnThreat && readyCount >= 2 && !defendingAssigned.has(army.owner)) {
      defendingAssigned.add(army.owner);
      armies[i] = { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
      continue;
    }

    let targets = targetsByOwner.get(army.owner);
    if (!targets) {
      owned ??= ownedProvinces(owners);
      targets = ownerTargets(army.owner, owned, world, owners, warCheck, allyCheck, defendedByOwner, playerArmyWithin3);
      targetsByOwner.set(army.owner, targets);
    }
    const provRoute = findEnemyProvinceTarget(army, world, targets);
    if (provRoute && provRoute.length > 0) {
      armies[i] = applyTaskRoute(army, provRoute, 'march', world);
    } else if (provRoute && provRoute.length === 0) {
      armies[i] = { ...army, task: 'march', target: null, path: [], daysLeft: 0 };
    } else {
      armies[i] = { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
    }
  }

  return { tribes, armies };
}
