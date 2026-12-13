import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { combatPower, combatReady } from './militia';
import { withWarriors } from './armyOrigins';
import { findArmyPath, isRiverEdge } from './armyPath';
import type { GameEvent } from './events';
import type { Tribe } from './tribes';
import { researchBattleDamage } from './tech/militaryEffects';

export const BATTLE_TERRAINS = ['plains', 'hills', 'mountains', 'forest', 'jungle'] as const;
export const BATTLE_REASONS = [
  'terrainHills',
  'terrainMountains',
  'terrainForest',
  'terrainJungle',
  'riverCrossing',
  'outnumbered',
  'outnumbering',
  'attrition',
] as const;

export type BattleTerrain = (typeof BATTLE_TERRAINS)[number];
export type BattleReason = (typeof BATTLE_REASONS)[number];

export interface BattleSide {
  owner: number;
  startWarriors: number;
}

export interface Battle {
  id: number;
  province: number;
  attacker: BattleSide;
  defender: BattleSide;
  days: number;
  river: boolean;
  terrain: BattleTerrain;
  hadAttrition: boolean;
  attAttrition?: boolean;
  defAttrition?: boolean;
}

export interface BattleSideReport {
  owner: number;
  start: number;
  end: number;
}

export interface BattleReasons {
  ours: BattleReason[];
  theirs: BattleReason[];
}

export interface BattleReport {
  province: number;
  attacker: BattleSideReport;
  defender: BattleSideReport;
  winner: number;
  terrain: BattleTerrain;
  river: boolean;
  ratio: number;
  reasons: BattleReasons;
}

export function battleTerrain(world: World, provinceId: number): BattleTerrain {
  const province = world.provinces[provinceId];
  if (!province) return 'plains';
  const biome = world.biomes.find((entry) => entry.id === province.biome);
  if (province.biome === 'mountains' || biome?.tags?.includes('mountain')) return 'mountains';
  if (province.biome === 'hills' || biome?.tags?.includes('hill')) return 'hills';
  if (province.biome === 'jungle') return 'jungle';
  if (province.biome === 'forest' || province.biome === 'mushroom_forest' || province.biome === 'magic_forest') {
    return 'forest';
  }
  return 'plains';
}

function terrainDefensePct(terrain: BattleTerrain): number {
  switch (terrain) {
    case 'mountains': return 150;
    case 'hills': return 125;
    case 'forest':
    case 'jungle': return 110;
    default: return 100;
  }
}

function distributeLosses(armies: Army[], indices: number[], totalLoss: number): void {
  if (totalLoss <= 0 || indices.length === 0) return;
  const totalWarriors = indices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);
  if (totalWarriors <= 0) return;
  const clamped = Math.min(totalWarriors, totalLoss);
  const shares = indices.map((idx) => Math.floor(clamped * armies[idx]!.warriors / totalWarriors));
  let remainder = clamped - shares.reduce((sum, s) => sum + s, 0);
  if (remainder > 0) {
    const ordered = indices
      .map((idx, pos) => ({ idx, pos, warriors: armies[idx]!.warriors, id: armies[idx]!.id }))
      .sort((a, b) => b.warriors - a.warriors || a.id - b.id);
    for (const item of ordered) {
      if (shares[item.pos]! >= item.warriors) continue;
      shares[item.pos]! += 1;
      if (--remainder === 0) break;
    }
  }
  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i]!;
    armies[idx] = withWarriors(armies[idx]!, armies[idx]!.warriors - shares[i]!);
  }
}

function nearestOwnProvince(
  world: World,
  from: number,
  owner: number,
  ownSet: ReadonlySet<number>,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
): number | null {
  if (ownSet.size === 0) return null;
  if (ownSet.has(from)) return from;
  const canEnter = (id: number): boolean => {
    const provOwner = owners[id] ?? 0;
    return provOwner === 0 || provOwner === owner || warCheck(owner, provOwner);
  };
  const legal = findArmyPath(world, from, (id) => ownSet.has(id), canEnter);
  if (legal && legal.length > 0) return legal[legal.length - 1]!;
  // Fallback over any land if peace borders block retreat from an enclave.
  const anyLand = findArmyPath(world, from, (id) => ownSet.has(id), (id) => world.provinces[id]?.isLand === true);
  if (anyLand && anyLand.length > 0) return anyLand[anyLand.length - 1]!;
  return [...ownSet].sort((a, b) => a - b)[0] ?? null;
}

function buildReasons(battle: Battle, winner: number): BattleReasons {
  const perspective = (battle.attacker.owner === 1 || battle.defender.owner === 1) ? 1 : winner;
  const isDefender = perspective === battle.defender.owner;
  const ours: { reason: BattleReason; weight: number }[] = [];
  const theirs: { reason: BattleReason; weight: number }[] = [];

  const terrainReason: { reason: BattleReason; weight: number } | null =
    battle.terrain === 'mountains' ? { reason: 'terrainMountains', weight: 50 }
    : battle.terrain === 'hills' ? { reason: 'terrainHills', weight: 25 }
    : battle.terrain === 'jungle' ? { reason: 'terrainJungle', weight: 10 }
    : battle.terrain === 'forest' ? { reason: 'terrainForest', weight: 10 }
    : null;
  if (terrainReason) {
    (isDefender ? ours : theirs).push(terrainReason);
  }

  if (battle.river) {
    (isDefender ? theirs : ours).push({ reason: 'riverCrossing', weight: 20 });
  }

  const ourStart = isDefender ? battle.defender.startWarriors : battle.attacker.startWarriors;
  const theirStart = isDefender ? battle.attacker.startWarriors : battle.defender.startWarriors;
  if (ourStart >= 2 * theirStart && theirStart > 0) {
    ours.push({ reason: 'outnumbering', weight: 40 });
  } else if (theirStart >= 2 * ourStart && ourStart > 0) {
    theirs.push({ reason: 'outnumbered', weight: 40 });
  }

  const ourAttrition = isDefender ? (battle.defAttrition ?? false) : (battle.attAttrition ?? false);
  const theirAttrition = isDefender ? (battle.attAttrition ?? false) : (battle.defAttrition ?? false);
  if (ourAttrition) ours.push({ reason: 'attrition', weight: 15 });
  if (theirAttrition) theirs.push({ reason: 'attrition', weight: 15 });
  if (!ourAttrition && !theirAttrition && battle.hadAttrition && battle.attAttrition === undefined && battle.defAttrition === undefined) {
    ours.push({ reason: 'attrition', weight: 15 });
  }

  ours.sort((a, b) => b.weight - a.weight);
  theirs.sort((a, b) => b.weight - a.weight);
  return {
    ours: ours.slice(0, 3).map(({ reason }) => reason),
    theirs: theirs.slice(0, 3).map(({ reason }) => reason),
  };
}

export interface StepBattlesInput {
  armies: readonly Army[];
  battles: readonly Battle[];
  world: World;
  owners: Int16Array;
  tribes: readonly Tribe[];
  ownSets: ReadonlyMap<number, ReadonlySet<number>>;
  warCheck: (a: number, b: number) => boolean;
  arrivedFrom: ReadonlyMap<number, number>;
  tick: number;
  attritionProvinces: ReadonlySet<number>;
  attritionOwners?: ReadonlyMap<number, ReadonlySet<number>>;
  technologyPower?: (owner: number, province: number, attacking: boolean) => number;
}

export interface StepBattlesResult {
  armies: Army[];
  battles: Battle[];
  events: GameEvent[];
}

export function stepBattles(input: StepBattlesInput): StepBattlesResult {
  const { world, owners, ownSets, warCheck, arrivedFrom, tick, attritionProvinces, attritionOwners } = input;
  let armies = input.armies.slice(); // Every write below replaces the slot with a new object.
  const battles = input.battles.map((battle) => ({
    ...battle,
    attacker: { ...battle.attacker },
    defender: { ...battle.defender },
  }));
  const events: GameEvent[] = [];

  // Group armies by province.
  const byProvince = new Map<number, number[]>();
  for (let i = 0; i < armies.length; i++) {
    if (!combatReady(armies[i]!)) { if (armies[i]!.battle !== null) armies[i] = { ...armies[i]!, battle: null }; continue; }
    const p = armies[i]!.province;
    const list = byProvince.get(p);
    if (list) list.push(i);
    else byProvince.set(p, [i]);
  }

  const activeByProvince = new Map<number, Battle>();
  for (const battle of battles) activeByProvince.set(battle.province, battle);
  let nextBattleId = battles.reduce((max, b) => Math.max(max, b.id), 0) + 1;

  // Join existing battles or start new battles where opposing warring owners share a province.
  for (const [province, indices] of byProvince) {
    const existing = activeByProvince.get(province);
    if (existing) {
      for (const idx of indices) {
        const army = armies[idx]!;
        if (army.battle !== null) continue;
        if (army.owner === existing.attacker.owner) {
          existing.attacker.startWarriors += army.warriors;
          if (army.attrition) { existing.attAttrition = true; existing.hadAttrition = true; }
          armies[idx] = { ...army, battle: existing.id, occupyDays: 0 };
          const prev = arrivedFrom.get(army.id);
          if (prev !== undefined && existing.days < 3 && isRiverEdge(world, prev, province)) {
            existing.river = true;
          }
        } else if (army.owner === existing.defender.owner) {
          existing.defender.startWarriors += army.warriors;
          if (army.attrition) { existing.defAttrition = true; existing.hadAttrition = true; }
          armies[idx] = { ...army, battle: existing.id, occupyDays: 0 };
        }
      }
      continue;
    }

    // Collect distinct owners in province (sorted for determinism); a single owner cannot fight.
    const firstOwner = armies[indices[0]!]!.owner;
    if (indices.every(idx => armies[idx]!.owner === firstOwner)) continue;
    const ownerList = [...new Set(indices.map((idx) => armies[idx]!.owner))].sort((a, b) => a - b);

    let pair: [number, number] | null = null;
    for (let i = 0; i < ownerList.length && !pair; i++) {
      for (let j = i + 1; j < ownerList.length; j++) {
        if (warCheck(ownerList[i]!, ownerList[j]!)) {
          pair = [ownerList[i]!, ownerList[j]!];
          break;
        }
      }
    }
    if (!pair) continue;

    const [ownerA, ownerB] = pair;
    const provOwner = owners[province] ?? 0;
    let defenderOwner: number;
    let attackerOwner: number;
    if (provOwner === ownerA) {
      defenderOwner = ownerA;
      attackerOwner = ownerB;
    } else if (provOwner === ownerB) {
      defenderOwner = ownerB;
      attackerOwner = ownerA;
    } else {
      const aWasHere = indices.some((idx) => armies[idx]!.owner === ownerA && !arrivedFrom.has(armies[idx]!.id));
      const bWasHere = indices.some((idx) => armies[idx]!.owner === ownerB && !arrivedFrom.has(armies[idx]!.id));
      if (aWasHere && !bWasHere) {
        defenderOwner = ownerA;
        attackerOwner = ownerB;
      } else if (bWasHere && !aWasHere) {
        defenderOwner = ownerB;
        attackerOwner = ownerA;
      } else {
        defenderOwner = ownerA;
        attackerOwner = ownerB;
      }
    }

    const defIndices = indices.filter((idx) => armies[idx]!.owner === defenderOwner);
    const attIndices = indices.filter((idx) => armies[idx]!.owner === attackerOwner);
    const defStart = defIndices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);
    const attStart = attIndices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);
    const river = attIndices.some((idx) => {
      const prev = arrivedFrom.get(armies[idx]!.id);
      return prev !== undefined && isRiverEdge(world, prev, province);
    });
    const battleId = nextBattleId++;
    const terrain = battleTerrain(world, province);
    const provAttr = attritionOwners?.get(province);
    const attAttrition = attIndices.some((idx) => armies[idx]!.attrition === true) || (provAttr?.has(attackerOwner) ?? false);
    const defAttrition = defIndices.some((idx) => armies[idx]!.attrition === true) || (provAttr?.has(defenderOwner) ?? false);
    const battle: Battle = {
      id: battleId,
      province,
      attacker: { owner: attackerOwner, startWarriors: attStart },
      defender: { owner: defenderOwner, startWarriors: defStart },
      days: 0,
      river,
      terrain,
      hadAttrition: attAttrition || defAttrition || attritionProvinces.has(province),
      attAttrition,
      defAttrition,
    };
    battles.push(battle);
    activeByProvince.set(province, battle);
    for (const idx of [...defIndices, ...attIndices]) {
      armies[idx] = { ...armies[idx]!, battle: battleId, occupyDays: 0 };
    }
    if (attackerOwner === 1 || defenderOwner === 1) {
      const enemy = attackerOwner === 1 ? defenderOwner : attackerOwner;
      events.push({ kind: 'battleStarted', tick, province, enemy });
    }
  }

  // Resolve one day for each active battle.
  const remainingBattles: Battle[] = [];
  for (const battle of battles) {
    const provAttr = attritionOwners?.get(battle.province);
    if (provAttr?.has(battle.attacker.owner)) battle.attAttrition = true;
    if (provAttr?.has(battle.defender.owner)) battle.defAttrition = true;
    if (battle.attAttrition || battle.defAttrition || attritionProvinces.has(battle.province)) battle.hadAttrition = true;
    const attIndices: number[] = [];
    const defIndices: number[] = [];
    for (let i = 0; i < armies.length; i++) {
      const army = armies[i]!;
      if (army.battle !== battle.id) continue;
      if (army.owner === battle.attacker.owner) attIndices.push(i);
      else if (army.owner === battle.defender.owner) defIndices.push(i);
    }

    let attWarriors = attIndices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);
    let defWarriors = defIndices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);

    if (attWarriors > 0 && defWarriors > 0) {
      const defTerrainPct = terrainDefensePct(battle.terrain);
      const attRiverPct = battle.river && battle.days < 3 ? 80 : 100;
      const attPower = attIndices.reduce((sum, idx) => sum + combatPower(armies[idx]!), 0);
      const defPower = defIndices.reduce((sum, idx) => sum + combatPower(armies[idx]!), 0);
      const attOutnumberPct = attPower >= 2 * defPower ? 110 : 100;
      const defOutnumberPct = defPower >= 2 * attPower ? 110 : 100;

      // Exact integer ceil(enemyPower * 4 / 1000) where power = warriors * terrainPct/100 * riverPct/100 * outnumberPct/100.
      const defTech = input.technologyPower?.(battle.defender.owner, battle.province, false) ?? 0;
      const attTech = input.technologyPower?.(battle.attacker.owner, battle.province, true) ?? 0;
      const attDailyLoss = researchBattleDamage(defPower, defTerrainPct, 100, defOutnumberPct, defTech, 100);
      const defDailyLoss = researchBattleDamage(attPower, 100, attRiverPct, attOutnumberPct, attTech, 100);

      distributeLosses(armies, attIndices, attDailyLoss);
      distributeLosses(armies, defIndices, defDailyLoss);

      attWarriors = attIndices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);
      defWarriors = defIndices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);
      battle.days += 1;
    }
    const attBroke = attWarriors === 0 || attWarriors * 10 < battle.attacker.startWarriors * 4;
    const defBroke = defWarriors === 0 || defWarriors * 10 < battle.defender.startWarriors * 4;

    if (!attBroke && !defBroke) {
      remainingBattles.push(battle);
      continue;
    }

    let winnerOwner: number;
    let loserOwner: number;
    let loserIndices: number[];
    let winnerIndices: number[];
    if (attBroke && !defBroke) {
      winnerOwner = battle.defender.owner;
      loserOwner = battle.attacker.owner;
      loserIndices = attIndices;
      winnerIndices = defIndices;
    } else if (defBroke && !attBroke) {
      winnerOwner = battle.attacker.owner;
      loserOwner = battle.defender.owner;
      loserIndices = defIndices;
      winnerIndices = attIndices;
    } else {
      // Both broke simultaneously: higher remaining ratio wins; tie goes to defender.
      const attRatio = attWarriors * battle.defender.startWarriors;
      const defRatio = defWarriors * battle.attacker.startWarriors;
      if (attRatio > defRatio) {
        winnerOwner = battle.attacker.owner;
        loserOwner = battle.defender.owner;
        loserIndices = defIndices;
        winnerIndices = attIndices;
      } else {
        winnerOwner = battle.defender.owner;
        loserOwner = battle.attacker.owner;
        loserIndices = attIndices;
        winnerIndices = defIndices;
      }
    }

    for (const idx of winnerIndices) {
      armies[idx] = { ...armies[idx]!, battle: null };
    }
    const loserOwn = ownSets.get(loserOwner) ?? new Set<number>();
    const retreatTarget = nearestOwnProvince(world, battle.province, loserOwner, loserOwn, owners, warCheck);
    for (const idx of loserIndices) {
      const army = armies[idx]!;
      const retreatLoss = Math.ceil(army.warriors * 10 / 100);
      const afterLoss = Math.max(0, army.warriors - retreatLoss);
      if (army.kind === 'militia') {
        armies[idx] = { ...withWarriors(army, afterLoss), battle: null, task: 'home' };
      } else if (afterLoss === 0 || retreatTarget === null) {
        armies[idx] = { ...army, warriors: 0, battle: null };
      } else {
        const retreated: Army = {
          ...withWarriors(army, afterLoss),
          province: retreatTarget,
          task: 'defend',
          target: null,
          path: [],
          daysLeft: 0,
          battle: null,
          occupyDays: 0,
        };
        delete retreated.gatherDays;
        armies[idx] = retreated;
      }
    }
    const attEnd = attIndices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);
    const defEnd = defIndices.reduce((sum, idx) => sum + armies[idx]!.warriors, 0);

    if (battle.attacker.owner === 1 || battle.defender.owner === 1) {
      const winnerStart = winnerOwner === battle.attacker.owner ? battle.attacker.startWarriors : battle.defender.startWarriors;
      const loserStart = winnerOwner === battle.attacker.owner ? battle.defender.startWarriors : battle.attacker.startWarriors;
      const enemy = battle.attacker.owner === 1 ? battle.defender.owner : battle.attacker.owner;
      const report: BattleReport = {
        province: battle.province,
        attacker: { owner: battle.attacker.owner, start: battle.attacker.startWarriors, end: attEnd },
        defender: { owner: battle.defender.owner, start: battle.defender.startWarriors, end: defEnd },
        winner: winnerOwner,
        terrain: battle.terrain,
        river: battle.river,
        ratio: loserStart > 0 ? Math.round(winnerStart * 100 / loserStart) : 100,
        reasons: buildReasons(battle, winnerOwner),
      };
      events.push({ kind: 'battleEnded', tick, province: battle.province, enemy, report });
    }
  }

  armies = armies.filter((army) => army.warriors > 0);
  return { armies, battles: remainingBattles, events };
}
