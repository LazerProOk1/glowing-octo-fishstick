import type { World } from '../sim/world/types';
import {
  applyTaskRoute, buildAllyCheck, buildOwnSets, buildWarCheck, canEnterWith, GATHER_DAYS, nextArmyId,
  ownersFromState, WOOD_PER_WARRIOR, type Army,
} from './armies';
import { findArmyPath, landStepsWithin } from './armyPath';
import { controlOf } from './governance';
import { totalPop, type Economy } from './economy';
import { LEVY_PERCENT } from './strength';
import type { Tribe } from './tribes';

export const WAR_WARRIOR_PERCENT = LEVY_PERCENT;
export const PEACE_WARRIOR_PERCENT = 10;
const MAX_AI_ARMIES = 2;
const AI_MIN_PROVINCE_POP = 15;
const AI_MIN_RECRUIT = 5;
const ENEMY_ARMY_SEARCH_STEPS = 6;
const DEFEND_RADIUS_STEPS = 3;

export interface StepArmyAiInput {
  eco: Economy;
  tribes: readonly Tribe[];
  armies: readonly Army[];
  world: World;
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
    if (!nearby.has(other.province)) continue;
    if (other.owner === army.owner) friendly += other.warriors;
    else if (warCheck(army.owner, other.owner)) enemy += other.warriors;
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

function findEnemyProvinceTarget(
  army: Army,
  world: World,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
  allyCheck: (a: number, b: number) => boolean,
  defendedByOwner: ReadonlyMap<number, ReadonlySet<number>>,
  playerArmyWithin3: ReadonlySet<number>,
): number[] | null {
  const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck, allyCheck);
  const isEnemyProv = (id: number): boolean => {
    const owner = owners[id] ?? 0;
    return owner !== 0 && warCheck(army.owner, owner);
  };
  const isDefended = (id: number): boolean => {
    const owner = owners[id] ?? 0;
    return defendedByOwner.get(owner)?.has(id) === true;
  };
  // For AI at war with player, prefer undefended player provinces (no player army within 3 steps).
  if (warCheck(army.owner, 1)) {
    const undefendedPlayer = findArmyPath(
      world,
      army.province,
      (id) => owners[id] === 1 && !playerArmyWithin3.has(id),
      enter,
    );
    if (undefendedPlayer) return undefendedPlayer;
  }
  const undefended = findArmyPath(
    world,
    army.province,
    (id) => isEnemyProv(id) && !isDefended(id),
    enter,
  );
  if (undefended) return undefended;
  return findArmyPath(world, army.province, isEnemyProv, enter);
}

function makeAiArmy(id: number, owner: number, province: number, warriors: number): Army {
  return {
    id, owner, province, warriors, startWarriors: warriors,
    task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0, gatherDays: GATHER_DAYS,
  };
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
  let nextId = nextArmyId(armies);

  // Phase 1: Maintain 10% standing army at peace, 25% at war (up to 2 armies).
  for (const tribe of tribes) {
    if (tribe.eco.provinces.length === 0) continue;
    const pop = totalPop(tribe.eco);
    const atWar = isAtWar(tribe);
    const desired = Math.floor(pop * (atWar ? WAR_WARRIOR_PERCENT : PEACE_WARRIOR_PERCENT) / 100);
    const tribeArmies = armies.filter((army) => army.owner === tribe.id);
    let curWarriors = tribeArmies.reduce((sum, army) => sum + army.warriors, 0);

    if (!atWar) {
      const ownSet = ownSets.get(tribe.id)!;
      for (const army of tribeArmies) {
        if (army.battle !== null) continue;
        if (!ownSet.has(army.province)) {
          if (army.task !== 'home' && (army.gatherDays ?? 0) === 0) {
            const route = findArmyPath(
              world, army.province, (id) => ownSet.has(id),
              (id) => canEnterWith(tribe.id, id, world, owners, warCheck, allyCheck),
            );
            if (route) Object.assign(army, applyTaskRoute(army, route, 'home', world));
          }
          continue;
        }
        if (curWarriors <= desired) continue;
        const excess = curWarriors - desired;
        const prov = tribe.eco.provinces.find((p) => p.id === army.province);
        if (!prov) continue;
        if (army.warriors <= excess) {
          prov.pop += army.warriors;
          curWarriors -= army.warriors;
          army.warriors = 0;
        } else {
          prov.pop += excess;
          army.warriors -= excess;
          curWarriors -= excess;
        }
      }
    }

    if (curWarriors >= desired) continue;
    const biggest = tribe.eco.provinces.filter(p => controlOf(p) >= 70).sort((a, b) => b.pop - a.pop || a.id - b.id)[0];
    if (!biggest) continue;
    const availablePop = Math.max(0, biggest.pop - AI_MIN_PROVINCE_POP);
    const availableWood = Math.floor(tribe.eco.wood / WOOD_PER_WARRIOR);
    const recruit = Math.min(desired - curWarriors, availablePop, availableWood);
    if (recruit <= 0) continue;

    const existingHome = tribeArmies.find((army) => army.battle === null && army.province === biggest.id);
    const splitCap = Math.max(1, Math.ceil(desired / MAX_AI_ARMIES));

    if (tribeArmies.length < MAX_AI_ARMIES && (!existingHome || (tribeArmies.length === 1 && (existingHome.warriors >= splitCap || recruit > splitCap - existingHome.warriors)))) {
      if (recruit < AI_MIN_RECRUIT && tribeArmies.length > 0) {
        if (existingHome) {
          biggest.pop -= recruit;
          tribe.eco.wood -= recruit * WOOD_PER_WARRIOR;
          existingHome.warriors += recruit;
          existingHome.startWarriors = Math.max(existingHome.startWarriors, existingHome.warriors);
        }
        continue;
      }
      if (existingHome && tribeArmies.length === 1 && existingHome.warriors < splitCap) {
        const topUp = Math.min(recruit, splitCap - existingHome.warriors);
        biggest.pop -= topUp;
        tribe.eco.wood -= topUp * WOOD_PER_WARRIOR;
        existingHome.warriors += topUp;
        existingHome.startWarriors = Math.max(existingHome.startWarriors, existingHome.warriors);
        const secondWanted = recruit - topUp;
        if (secondWanted >= AI_MIN_RECRUIT) {
          biggest.pop -= secondWanted;
          tribe.eco.wood -= secondWanted * WOOD_PER_WARRIOR;
          armies.push(makeAiArmy(nextId++, tribe.id, biggest.id, secondWanted));
        }
        continue;
      }
      const take = tribeArmies.length === 0 ? Math.min(recruit, splitCap) : recruit;
      if (take > 0) {
        biggest.pop -= take;
        tribe.eco.wood -= take * WOOD_PER_WARRIOR;
        armies.push(makeAiArmy(nextId++, tribe.id, biggest.id, take));
        const secondWanted = recruit - take;
        if (armies.filter((a) => a.owner === tribe.id).length < MAX_AI_ARMIES && secondWanted >= AI_MIN_RECRUIT) {
          biggest.pop -= secondWanted;
          tribe.eco.wood -= secondWanted * WOOD_PER_WARRIOR;
          armies.push(makeAiArmy(nextId++, tribe.id, biggest.id, secondWanted));
        }
      }
    } else if (existingHome) {
      biggest.pop -= recruit;
      tribe.eco.wood -= recruit * WOOD_PER_WARRIOR;
      existingHome.warriors += recruit;
      existingHome.startWarriors = Math.max(existingHome.startWarriors, existingHome.warriors);
    }
  }

  armies = armies.filter((army) => army.warriors > 0);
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
    const list = armyByProvince.get(army.province);
    const entry = { owner: army.owner, warriors: army.warriors };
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
  for (let i = 0; i < armies.length; i++) {
    const army = armies[i]!;
    if (army.owner < 2 || army.battle !== null || (army.gatherDays ?? 0) > 0) continue;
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
    if (enemyTarget !== null && (ownSet.has(enemyTarget) || !defendingAssigned.has(army.owner))) {
      if (ownSet.has(enemyTarget)) defendingAssigned.add(army.owner);
      if (enemyTarget === army.province) continue;
      const route = findArmyPath(world, army.province, enemyTarget, enter);
      if (route) {
        armies[i] = applyTaskRoute(army, route, ownSet.has(enemyTarget) ? 'defend' : 'march', world);
        continue;
      }
    }

    const readyCount = armies.filter((a) => a.owner === army.owner && a.battle === null && (a.gatherDays ?? 0) === 0).length;
    const hasOwnThreat = armies.some((other) => warCheck(army.owner, other.owner) && ownSet.has(other.province));
    if (hasOwnThreat && readyCount >= 2 && !defendingAssigned.has(army.owner)) {
      defendingAssigned.add(army.owner);
      armies[i] = { ...army, task: 'defend', target: null, path: [], daysLeft: 0 };
      continue;
    }

    const provRoute = findEnemyProvinceTarget(army, world, owners, warCheck, allyCheck, defendedByOwner, playerArmyWithin3);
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
