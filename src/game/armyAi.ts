import type { World } from '../sim/world/types';
import {
  applyTaskRoute, buildOwnSets, buildWarCheck, canEnterWith, nextArmyId, ownersFromState, WOOD_PER_WARRIOR,
  type Army,
} from './armies';
import { findArmyPath, landStepsWithin } from './armyPath';
import { totalPop, type Economy } from './economy';
import type { Tribe } from './tribes';

export const WAR_WARRIOR_PERCENT = 8;
export const PEACE_WARRIOR_PERCENT = 5;
const MAX_AI_ARMIES = 2;
const AI_MIN_PROVINCE_POP = 15;
const AI_MIN_RECRUIT = 5;
const ENEMY_ARMY_SEARCH_STEPS = 6;
const DEFENDED_PENALTY_STEPS = 2;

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
): number | null {
  let best: { province: number; warriors: number; steps: number } | null = null;
  const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck);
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
    if (!hasWarEnemy || totalEnemy >= 2 * army.warriors) return;
    if (
      !best
      || totalEnemy < best.warriors
      || (totalEnemy === best.warriors && (steps < best.steps || (steps === best.steps && id < best.province)))
    ) {
      best = { province: id, warriors: totalEnemy, steps };
    }
  });
  return best ? (best as { province: number }).province : null;
}

function findEnemyProvinceTarget(
  army: Army,
  world: World,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
  defendedProvinces: ReadonlySet<number>,
): number[] | null {
  const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck);
  const isEnemyProv = (id: number): boolean => {
    const owner = owners[id] ?? 0;
    return owner !== 0 && warCheck(army.owner, owner);
  };
  const undefended = findArmyPath(
    world,
    army.province,
    (id) => isEnemyProv(id) && !defendedProvinces.has(id),
    enter,
  );
  const anyEnemy = findArmyPath(world, army.province, isEnemyProv, enter);
  if (!undefended) return anyEnemy;
  if (!anyEnemy) return undefended;
  // Prefer undefended provinces unless a defended target is substantially closer.
  return undefended.length <= anyEnemy.length + DEFENDED_PENALTY_STEPS ? undefended : anyEnemy;
}

/** Monthly AI army recruitment, target selection, retreat and peacetime demobilisation. */
export function stepArmyAi(input: StepArmyAiInput): StepArmyAiResult {
  const { eco, world } = input;
  if (input.tribes.length === 0) return { tribes: [], armies: input.armies as Army[] };

  const anyWar = input.tribes.some(isAtWar);
  if (!anyWar && !input.armies.some((army) => army.owner >= 2)) {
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
  let nextId = nextArmyId(armies);

  // Phase 1: Recruit at war or disband down to 5% at peace.
  for (const tribe of tribes) {
    if (tribe.eco.provinces.length === 0) continue;
    const pop = totalPop(tribe.eco);
    const tribeArmies = armies.filter((army) => army.owner === tribe.id);
    let curWarriors = tribeArmies.reduce((sum, army) => sum + army.warriors, 0);

    if (!isAtWar(tribe)) {
      const target = Math.floor(pop * PEACE_WARRIOR_PERCENT / 100);
      const ownSet = ownSets.get(tribe.id)!;
      for (const army of tribeArmies) {
        if (army.battle !== null) continue;
        if (!ownSet.has(army.province)) {
          if (army.task !== 'home') {
            const route = findArmyPath(
              world,
              army.province,
              (id) => ownSet.has(id),
              (id) => canEnterWith(tribe.id, id, world, owners, warCheck),
            );
            if (route) Object.assign(army, applyTaskRoute(army, route, 'home', world));
          }
          continue;
        }
        if (curWarriors <= target) continue;
        const excess = curWarriors - target;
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
      continue;
    }

    // At war: keep up to 20% of pop, recruited monthly in the biggest province, up to 2 armies.
    const desired = Math.floor(pop * WAR_WARRIOR_PERCENT / 100);
    if (curWarriors >= desired) continue;
    const biggest = tribe.eco.provinces.slice().sort((a, b) => b.pop - a.pop || a.id - b.id)[0];
    if (!biggest) continue;
    const availablePop = Math.max(0, biggest.pop - AI_MIN_PROVINCE_POP);
    const availableWood = Math.floor(tribe.eco.wood / WOOD_PER_WARRIOR);
    const recruit = Math.min(desired - curWarriors, availablePop, availableWood);
    if (recruit <= 0) continue;

    const existingHome = tribeArmies.find((army) => army.battle === null && army.province === biggest.id);
    const splitCap = Math.max(1, Math.ceil(desired / MAX_AI_ARMIES));

    if (tribeArmies.length < MAX_AI_ARMIES && (!existingHome || tribeArmies.length === 1 && existingHome.warriors >= splitCap)) {
      if (recruit < AI_MIN_RECRUIT && tribeArmies.length > 0) {
        if (existingHome) {
          biggest.pop -= recruit;
          tribe.eco.wood -= recruit * WOOD_PER_WARRIOR;
          existingHome.warriors += recruit;
          existingHome.startWarriors = Math.max(existingHome.startWarriors, existingHome.warriors);
        }
        continue;
      }
      const take = tribeArmies.length === 0 ? Math.min(recruit, splitCap) : recruit;
      if (take > 0) {
        biggest.pop -= take;
        tribe.eco.wood -= take * WOOD_PER_WARRIOR;
        const created: Army = {
          id: nextId++,
          owner: tribe.id,
          province: biggest.id,
          warriors: take,
          startWarriors: take,
          task: 'defend',
          target: null,
          path: [],
          daysLeft: 0,
          battle: null,
          occupyDays: 0,
        };
        armies.push(created);
        curWarriors += take;
        // If this was the first army and we still want a second army right away, create it if enough remains.
        const secondWanted = Math.min(desired - curWarriors, Math.max(0, biggest.pop - AI_MIN_PROVINCE_POP), Math.floor(tribe.eco.wood / WOOD_PER_WARRIOR));
        if (armies.filter((a) => a.owner === tribe.id).length < MAX_AI_ARMIES && secondWanted >= AI_MIN_RECRUIT) {
          biggest.pop -= secondWanted;
          tribe.eco.wood -= secondWanted * WOOD_PER_WARRIOR;
          armies.push({
            id: nextId++,
            owner: tribe.id,
            province: biggest.id,
            warriors: secondWanted,
            startWarriors: secondWanted,
            task: 'defend',
            target: null,
            path: [],
            daysLeft: 0,
            battle: null,
            occupyDays: 0,
          });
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

  // Build spatial lookup for Phase 2 targeting.
  const armyByProvince = new Map<number, { owner: number; warriors: number }[]>();
  const playerDefended = new Set<number>();
  for (const army of armies) {
    const list = armyByProvince.get(army.province);
    const entry = { owner: army.owner, warriors: army.warriors };
    if (list) list.push(entry);
    else armyByProvince.set(army.province, [entry]);
    if (army.owner === 1) playerDefended.add(army.province);
  }

  // Phase 2: Issue movement orders to AI armies at war.
  for (let i = 0; i < armies.length; i++) {
    const army = armies[i]!;
    if (army.owner < 2 || army.battle !== null) continue;
    const tribe = tribes.find((t) => t.id === army.owner);
    if (!tribe || !isAtWar(tribe)) continue;

    const ownSet = ownSets.get(army.owner) ?? new Set<number>();
    const { friendly, enemy } = localEnemyStrength(army, armies, world, warCheck);
    if (enemy >= 2 * friendly && !ownSet.has(army.province)) {
      const route = findArmyPath(
        world,
        army.province,
        (id) => ownSet.has(id),
        (id) => canEnterWith(army.owner, id, world, owners, warCheck),
      );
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

    const enter = (id: number) => canEnterWith(army.owner, id, world, owners, warCheck);
    const enemyTarget = findWeakestEnemyWithin(army, armyByProvince, world, owners, warCheck);
    if (enemyTarget !== null) {
      if (enemyTarget === army.province) continue;
      const route = findArmyPath(world, army.province, enemyTarget, enter);
      if (route) {
        armies[i] = applyTaskRoute(army, route, 'march', world);
        continue;
      }
    }

    const provRoute = findEnemyProvinceTarget(army, world, owners, warCheck, playerDefended);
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
