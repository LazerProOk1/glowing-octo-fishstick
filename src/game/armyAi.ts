import type { World } from '../sim/world/types';
import {
  applyTaskRoute, buildAllyCheck, buildOwnSets, buildWarCheck, canEnterWith,
  ownersFromState, WOOD_PER_WARRIOR, type Army,
} from './armies';
import { findArmyPath, findArmyPathByPriority, landStepsWithin } from './armyPath';
import { conquestPolicy } from './aiRecovery';
import { capitalOf, controlOf } from './governance';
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

interface ReadyEntry { owner: number; warriors: number; power: number }

function localEnemyStrength(
  army: Army,
  readyAt: ReadonlyMap<number, readonly ReadyEntry[]>,
  world: World,
  warCheck: (a: number, b: number) => boolean,
): { friendly: number; enemy: number } {
  const nearby = new Set<number>([army.province, ...(world.provinces[army.province]?.neighbors ?? [])]);
  let friendly = 0;
  let enemy = 0;
  for (const id of nearby) {
    for (const other of readyAt.get(id) ?? []) {
      if (other.owner === army.owner) friendly += other.power;
      else if (warCheck(army.owner, other.owner)) enemy += other.power;
    }
  }
  return { friendly, enemy };
}

/** Value of `make` computed once per owner (for facts fixed during one pass). */
function perOwner<T>(memo: Map<number, T>, owner: number, make: () => T): T {
  let value = memo.get(owner);
  if (value === undefined) memo.set(owner, value = make());
  return value;
}

/** Provinces with enemies of `owner` within the search radius (they depend only on owner and start). */
interface EnemySite { id: number; steps: number; totalEnemy: number }

function findWeakestEnemyWithin(
  army: Army,
  enemyByProvince: ReadonlyMap<number, { owner: number; warriors: number }[]>,
  world: World,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
  allyCheck: (a: number, b: number) => boolean,
  ownSet: ReadonlySet<number>,
  canAttackProvince: (id: number) => boolean,
  siteMemo: Map<number, EnemySite[]>,
): number | null {
  const key = army.owner * 65536 + army.province;
  let sites = siteMemo.get(key);
  if (!sites) {
    const found: EnemySite[] = [];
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
      if (hasWarEnemy) found.push({ id, steps, totalEnemy });
    });
    siteMemo.set(key, sites = found);
  }
  // The preference below is a strict total order, so the visiting order does not matter.
  let best: { province: number; warriors: number; steps: number; inOwn: boolean } | null = null;
  for (const { id, steps, totalEnemy } of sites) {
    const inOwn = ownSet.has(id);
    const maxEngage = inOwn ? army.warriors * 2 : Math.floor(army.warriors * 12 / 10);
    if (totalEnemy >= maxEngage || (!inOwn && !canAttackProvince(id))) continue;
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
  }
  return best ? best.province : null;
}

/** Per-owner search state shared by all of one owner's armies within one `stepArmyAi` call. */
interface OwnerTargets {
  enter: (id: number) => boolean;
  /** Memo of `enter` per province (0 unknown, 1 yes, 2 no). */
  enterKnown: Uint8Array;
  /** Goal bits per province: 1 undefended player province (owner at war with the player), 2 undefended enemy, 4 enemy. */
  goalBits: Uint8Array;
  /** Goals some province satisfies at all; absent ones can never be reached. */
  exists: boolean[];
  /** Exhausted component index per province (+1; 0 = unknown) and the goals each component lacks. */
  component: Int32Array | null;
  missing: boolean[][];
  /** Result per start province: it depends only on the owner and the start within one call. */
  routes: Map<number, number[] | null>;
}

const GOAL_MASKS = [1, 2, 4];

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
  canCapture: (id: number) => boolean,
): OwnerTargets {
  // Every goal needs an owned province: bits of unowned provinces stay 0.
  const goalBits = new Uint8Array(world.provinces.length);
  const exists = [false, false, false];
  // Goal 0 applies only to owners at war with the player.
  const playerGoal = warCheck(owner, 1);
  for (const id of owned) {
    const provOwner = owners[id] ?? 0;
    const enemy = provOwner !== 0 && warCheck(owner, provOwner) && canCapture(id);
    const bits = (enemy && playerGoal && provOwner === 1 && !playerArmyWithin3.has(id) ? 1 : 0)
      | (enemy && defendedByOwner.get(provOwner)?.has(id) !== true ? 2 : 0)
      | (enemy ? 4 : 0);
    goalBits[id] = bits;
    for (let g = 0; g < GOAL_MASKS.length; g++) if ((bits & GOAL_MASKS[g]!) !== 0) exists[g] = true;
  }
  return {
    enter: (id) => canEnterWith(owner, id, world, owners, warCheck, allyCheck),
    enterKnown: new Uint8Array(world.provinces.length),
    goalBits, exists, component: null, missing: [], routes: new Map(),
  };
}

function findTargetRoute(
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
  for (let g = 0; g < GOAL_MASKS.length; g++) {
    if (targets.exists[g] && !(known > 0 && targets.missing[known - 1]![g])) ids.push(g);
  }
  if (ids.length === 0) return null;
  const popped: number[] = [];
  const found = findArmyPathByPriority(
    world, army.province, targets.goalBits, ids.map((g) => GOAL_MASKS[g]!), targets.enter, targets.enterKnown, popped,
  );
  if (found === null || found.goal > 0) {
    // The search exhausted the reachable component: goals better than the one found are absent there.
    const missing = GOAL_MASKS.map((_, g) => !ids.includes(g) || ids.indexOf(g) < (found?.goal ?? ids.length));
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
    // Economies are replaced, never edited in place: keeping the province list keeps its cached id set.
    eco: { ...tribe.eco },
  }));

  const owners = ownersFromState(eco, tribes, world.provinces.length);
  const ownSets = buildOwnSets(eco, tribes);
  const warCheck = buildWarCheck(tribes);
  const allyCheck = buildAllyCheck(tribes);
  const homeTargets = new Map<number, OwnerTargets>();
  // The return goal is stable for the whole monthly pass. In particular a trapped group
  // must not exhaust the same inaccessible component once for every army.
  const returnHome = (army: Army, own: ReadonlySet<number>): Army | null => {
    const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck, allyCheck);
    if (army.task === 'home' && army.path.length > 0 && own.has(army.path[army.path.length - 1]!)
      && army.path.every(enter)) return army;
    if (!own.size) return null;
    let targets = homeTargets.get(army.owner);
    if (!targets) {
      const goalBits = new Uint8Array(world.provinces.length);
      for (const id of own) goalBits[id] = 4;
      targets = { enter, enterKnown: new Uint8Array(world.provinces.length), goalBits,
        exists: [false, false, true], component: null, missing: [], routes: new Map() };
      homeTargets.set(army.owner, targets);
    }
    const route = findTargetRoute(army, world, targets);
    return route ? applyTaskRoute(army, route, 'home', world) : null;
  };
  // Army objects keep their province in this phase (demobilisation edits them in place), so index them once.
  const armiesAt = new Map<number, Army[]>();
  for (const a of armies) {
    const list = armiesAt.get(a.province);
    if (list) list.push(a);
    else armiesAt.set(a.province, [a]);
  }
  // Both owners reserve the same levy places and pay the same cost.
  for (const tribe of tribes) {
    const atWar = isAtWar(tribe);
    const own = ownSets.get(tribe.id)!;
    const invaded = [...own].some(id => armiesAt.get(id)?.some(a => combatReady(a) && warCheck(tribe.id, a.owner)) === true);
    const threatened = !atWar && tribe.attitude <= -40 && armies.some(a => a.owner === 1 && combatReady(a)
      && (world.provinces[a.province]?.neighbors ?? []).some(id => own.has(id)));
    if (!atWar && !threatened) {
      for (const order of tribe.eco.musterOrders ?? []) tribe.eco = cancelMuster(tribe.eco, order.id);
      const desired = Math.floor(manpower(tribe.eco, armies, tribe.id).population * PEACE_WARRIOR_PERCENT / 100);
      let ready = armies.filter(a => a.owner === tribe.id && a.kind !== 'militia').reduce((n, a) => n + a.warriors, 0);
      const capital = capitalOf(tribe.eco);
      const unstable = new Set(tribe.eco.provinces.filter(p => p.id !== capital && controlOf(p) < 40).map(p => p.id));
      for (const a of armies) {
        if (a.owner !== tribe.id || a.kind === 'militia' || a.battle !== null) continue;
        if (!own.has(a.province)) {
          const returned = returnHome(a, own);
          if (returned) Object.assign(a, returned);
        } else if (ready > desired || unstable.has(a.province)) {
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
  const armyByProvince = new Map<number, ReadyEntry[]>();
  const defendedByOwner = new Map<number, Set<number>>();
  const warringOwners = new Set<number>();
  const playerArmyWithin3 = new Set<number>();
  const defendedFrom = new Set<number>();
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
    const power = combatPower(army);
    const entry = { owner: army.owner, warriors: Math.floor(power / 100), power };
    if (list) list.push(entry);
    else armyByProvince.set(army.province, [entry]);
    // Several armies of one owner in one province mark the same radius once.
    if (warringOwners.has(army.owner) && !defendedFrom.has(army.owner * 65536 + army.province)) {
      defendedFrom.add(army.owner * 65536 + army.province);
      let def = defendedByOwner.get(army.owner);
      if (!def) { def = new Set<number>(); defendedByOwner.set(army.owner, def); }
      landStepsWithin(
        world, army.province, DEFEND_RADIUS_STEPS,
        (id) => world.provinces[id]?.isLand === true,
        (id) => { def!.add(id); },
      );
    }
    // Track provinces within 3 steps of player armies for undefended target logic.
    if (army.owner === 1 && !defendedFrom.has(-1 - army.province)) {
      defendedFrom.add(-1 - army.province);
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
  const capturePolicies = new Map<number, ReturnType<typeof conquestPolicy>>();
  let owned: number[] | null = null;
  // Phase 2 changes only orders: owner, province, warriors and readiness of every army stay fixed.
  const readyCounts = new Map<number, number>();
  const ownThreats = new Map<number, boolean>();
  const enemyArmies = new Map<number, boolean>();
  const enemySites = new Map<number, EnemySite[]>();
  for (let i = 0; i < armies.length; i++) {
    const army = armies[i]!;
    if (army.owner < 2 || army.kind === 'militia' || army.battle !== null || (army.gatherDays ?? 0) > 0) continue;
    const tribe = tribes.find((t) => t.id === army.owner);
    if (!tribe || !isAtWar(tribe)) continue;

    const ownSet = ownSets.get(army.owner) ?? new Set<number>();
    const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck, allyCheck);
    const { friendly, enemy } = localEnemyStrength(army, armyByProvince, world, warCheck);
    if (enemy >= 2 * friendly && !ownSet.has(army.province)) {
      const returned = returnHome(army, ownSet);
      if (returned) {
        armies[i] = returned;
        continue;
      }
    }

    // If already occupying an undefended enemy province, hold position until capture.
    const provOwner = owners[army.province] ?? 0;
    if (provOwner !== 0 && warCheck(army.owner, provOwner) && army.path.length === 0 && army.occupyDays > 0) {
      continue;
    }

    // Cache one administration snapshot per owner for all target searches in this monthly step.
    let policy = capturePolicies.get(army.owner);
    if (!policy) {
      policy = conquestPolicy(tribe.eco, world);
      for (const a of armies) {
        if (a.owner === army.owner && a.occupyDays > 0 && a.path.length === 0
          && warCheck(a.owner, owners[a.province] ?? 0)) policy.commitExisting(a.province);
      }
      capturePolicies.set(army.owner, policy);
    }
    const { allows, reserve } = policy;
    const reserveTarget = (id: number): boolean => !warCheck(army.owner, owners[id] ?? 0) || reserve(id);
    // Defend own land first; an active occupation above can finish opportunistically.
    const anyEnemy = perOwner(enemyArmies, army.owner,
      () => [...armyByProvince.values()].some(list => list.some(e => warCheck(army.owner, e.owner))));
    const enemyTarget = anyEnemy ? findWeakestEnemyWithin(army, armyByProvince, world, owners, warCheck, allyCheck, ownSet,
      id => !warCheck(army.owner, owners[id] ?? 0) || allows(id), enemySites) : null;
    const readyCount = perOwner(readyCounts, army.owner,
      () => armies.filter(a => a.owner === army.owner && a.kind !== 'militia' && a.battle === null && combatReady(a)).length);
    if (readyCount >= 2 && ownSet.has(army.province) && !defendingAssigned.has(army.owner)
      && (enemyTarget === null || !ownSet.has(enemyTarget))) {
      defendingAssigned.add(army.owner);
      armies[i] = { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
      continue;
    }
    if (enemyTarget !== null && (ownSet.has(enemyTarget) || !defendingAssigned.has(army.owner))) {
      if (ownSet.has(enemyTarget)) defendingAssigned.add(army.owner);
      if (enemyTarget === army.province && reserveTarget(enemyTarget)) continue;
      const route = enemyTarget === army.province ? null : findArmyPath(world, army.province, enemyTarget, enter);
      if (route && reserveTarget(enemyTarget)) {
        armies[i] = applyTaskRoute(army, route, ownSet.has(enemyTarget) ? 'defend' : 'march', world);
        continue;
      }
    }

    const hasOwnThreat = perOwner(ownThreats, army.owner,
      () => armies.some(other => combatReady(other) && warCheck(army.owner, other.owner) && ownSet.has(other.province)));
    if (hasOwnThreat && readyCount >= 2 && !defendingAssigned.has(army.owner)) {
      defendingAssigned.add(army.owner);
      armies[i] = { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
      continue;
    }

    let provRoute: number[] | null = null;
    if (policy.canExpand) {
      let targets = targetsByOwner.get(army.owner);
      if (!targets) {
        owned ??= ownedProvinces(owners);
        targets = ownerTargets(army.owner, owned, world, owners, warCheck, allyCheck, defendedByOwner, playerArmyWithin3, allows);
        targetsByOwner.set(army.owner, targets);
      }
      provRoute = findTargetRoute(army, world, targets);
    }
    if (provRoute && provRoute.length > 0 && reserve(provRoute[provRoute.length - 1]!)) {
      armies[i] = applyTaskRoute(army, provRoute, 'march', world);
    } else if (provRoute && provRoute.length === 0 && reserve(army.province)) {
      armies[i] = { ...army, task: 'march', target: null, path: [], daysLeft: 0 };
    } else if (!ownSet.has(army.province)) {
      // No planned conquest fits the budget: bring a foreign expedition home, not to another enemy town.
      armies[i] = returnHome(army, ownSet)
        ?? { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
    } else {
      armies[i] = { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
    }
  }

  return { tribes, armies };
}
