import { OCCUPY_DAYS, type Army } from './armies';
import { BATTLE_REASONS, BATTLE_TERRAINS, type Battle } from './battles';
import { pushEvents, type Economy, type FallenTribe } from './economy';
import type { GameEvent } from './events';
import { changeAttitude, type Tribe } from './tribes';
import type { World } from '../sim/world/types';

export interface StepOccupationInput {
  eco: Economy;
  tribes: readonly Tribe[];
  armies: readonly Army[];
  battles: readonly Battle[];
  owners: Int16Array;
  warCheck: (a: number, b: number) => boolean;
  tick: number;
}

export interface StepOccupationResult {
  eco: Economy;
  tribes: Tribe[];
  armies: Army[];
  battles: Battle[];
}

function removeTribeFromOthers(tribes: Tribe[], deadId: number): Tribe[] {
  return tribes
    .filter((tribe) => tribe.id !== deadId)
    .map((tribe) => {
      const hasWar = tribe.wars?.includes(deadId) ?? false;
      const hasAlly = tribe.allies?.includes(deadId) ?? false;
      const hasEnd = tribe.warEnds !== undefined && deadId in tribe.warEnds;
      if (!hasWar && !hasAlly && !hasEnd) return tribe;
      const warEnds = tribe.warEnds ? { ...tribe.warEnds } : undefined;
      if (warEnds) delete warEnds[deadId];
      return {
        ...tribe,
        ...(hasWar ? { wars: tribe.wars!.filter((id) => id !== deadId) } : {}),
        ...(hasAlly ? { allies: tribe.allies!.filter((id) => id !== deadId) } : {}),
        ...(warEnds ? { warEnds } : {}),
      };
    });
}

export function stepOccupation(input: StepOccupationInput): StepOccupationResult {
  if (input.armies.length === 0) {
    return {
      eco: input.eco,
      tribes: input.tribes as Tribe[],
      armies: input.armies as Army[],
      battles: input.battles as Battle[],
    };
  }

  let eco = input.eco;
  let tribes = input.tribes.slice();
  let armies = input.armies.map((army) => ({ ...army }));
  let battles = input.battles.slice();
  const { owners, warCheck, tick } = input;
  const events: GameEvent[] = [];

  const byProvince = new Map<number, number[]>();
  for (let i = 0; i < armies.length; i++) {
    const p = armies[i]!.province;
    const list = byProvince.get(p);
    if (list) list.push(i);
    else byProvince.set(p, [i]);
  }

  for (const [province, indices] of byProvince) {
    const defOwner = owners[province] ?? 0;
    if (defOwner === 0) continue;

    // Must be no battle and no defender army in the province.
    if (indices.some((idx) => armies[idx]!.warriors > 0 && (armies[idx]!.battle !== null || armies[idx]!.owner === defOwner))) continue;

    const occupiers = indices.filter((idx) => {
      const army = armies[idx]!;
      return army.warriors > 0 && army.path.length === 0 && warCheck(army.owner, defOwner);
    });
    if (occupiers.length === 0) continue;

    const attackerOwner = armies[occupiers[0]!]!.owner;
    const sameSide = occupiers.filter((idx) => armies[idx]!.owner === attackerOwner);
    let maxDays = 0;
    for (const idx of sameSide) {
      const nextDays = armies[idx]!.occupyDays + 1;
      armies[idx] = { ...armies[idx]!, occupyDays: nextDays };
      if (nextDays > maxDays) maxDays = nextDays;
    }

    if (maxDays < OCCUPY_DAYS) continue;

    // Reset occupyDays for all armies in the captured province.
    for (const idx of indices) {
      armies[idx] = { ...armies[idx]!, occupyDays: 0 };
    }

    // Transfer ProvinceEco from defOwner to attackerOwner.
    let movedProvince = null;
    if (defOwner === 1) {
      movedProvince = eco.provinces.find((p) => p.id === province) ?? null;
      if (movedProvince) {
        const pending = eco.pending?.province === province ? null : eco.pending;
        eco = {
          ...eco,
          provinces: eco.provinces.filter((p) => p.id !== province),
          pending,
        };
      }
    } else {
      const loserIdx = tribes.findIndex((t) => t.id === defOwner);
      if (loserIdx >= 0) {
        const loser = tribes[loserIdx]!;
        movedProvince = loser.eco.provinces.find((p) => p.id === province) ?? null;
        if (movedProvince) {
          let updatedLoser: Tribe = {
            ...loser,
            eco: {
              ...loser.eco,
              provinces: loser.eco.provinces.filter((p) => p.id !== province),
            },
            settlers: loser.settlers.filter((group) => group.home !== province),
          };
          if (attackerOwner === 1) {
            updatedLoser = changeAttitude(updatedLoser, -30, 'capture', eco.monthsRun);
          }
          tribes[loserIdx] = updatedLoser;
        }
      }
    }

    if (!movedProvince) continue;

    const capturedEco = {
      ...movedProvince,
      pop: Math.max(1, Math.floor(movedProvince.pop * 90 / 100)),
    };
    owners[province] = attackerOwner;

    if (attackerOwner === 1) {
      eco = { ...eco, provinces: [...eco.provinces, capturedEco] };
      events.push({ kind: 'provinceCaptured', tick, province, from: defOwner });
    } else {
      const winnerIdx = tribes.findIndex((t) => t.id === attackerOwner);
      if (winnerIdx >= 0) {
        const winner = tribes[winnerIdx]!;
        tribes[winnerIdx] = {
          ...winner,
          eco: { ...winner.eco, provinces: [...winner.eco.provinces, capturedEco] },
        };
      }
      if (defOwner === 1) {
        events.push({ kind: 'provinceLost', tick, province, by: attackerOwner });
      }
    }

    // Check if the losing tribe has zero provinces left -> tribeDestroyed.
    if (defOwner >= 2) {
      const loser = tribes.find((t) => t.id === defOwner);
      if (loser && loser.eco.provinces.length === 0) {
        const fallen: FallenTribe = {
          id: loser.id,
          name: loser.name,
          ...(loser.origin !== undefined ? { origin: loser.origin } : {}),
        };
        const existingFallen = eco.fallenTribes ?? [];
        const fallenTribes = existingFallen.some((f) => f.id === loser.id)
          ? existingFallen
          : [...existingFallen, fallen];
        const pending = eco.pending?.tribe === loser.id ? null : eco.pending;
        const pendingContacts = eco.pendingContacts?.filter((id) => id !== loser.id);
        eco = {
          ...eco,
          fallenTribes,
          pending,
          ...(pendingContacts !== undefined ? { pendingContacts } : {}),
        };
        events.push({ kind: 'tribeDestroyed', tick, tribe: loser.id, by: attackerOwner });

        // Disband dead tribe's armies (keep indices intact during loop) and end any battles involving it.
        const cancelled = new Set<number>();
        battles = battles.filter((battle) => {
          if (battle.attacker.owner === loser.id || battle.defender.owner === loser.id) {
            cancelled.add(battle.id);
            return false;
          }
          return true;
        });
        for (let i = 0; i < armies.length; i++) {
          const army = armies[i]!;
          if (army.owner === loser.id) armies[i] = { ...army, warriors: 0, battle: null };
          else if (army.battle !== null && cancelled.has(army.battle)) armies[i] = { ...army, battle: null };
        }
        tribes = removeTribeFromOthers(tribes, loser.id);
      }
    }
  }

  armies = armies.filter((army) => army.warriors > 0);
  if (events.length > 0) eco = pushEvents(eco, events);
  return { eco, tribes, armies, battles };
}

/**
 * Attrition:
 * - In enemy or free land: -1% warriors every 30 days (min 1 when > 20).
 * - Food shortage of the owner (food <= 0 on monthly tick): -3% per month.
 */
export function stepArmyAttrition(
  inputArmies: readonly Army[],
  owners: Int16Array,
  eco: Economy,
  tribes: readonly Tribe[],
  tick: number,
  newMonth: boolean,
): { armies: Army[]; attritionProvinces: Set<number> } {
  const periodic = tick > 0 && tick % 30 === 0;
  if (!periodic && !newMonth) return { armies: inputArmies as Army[], attritionProvinces: new Set() };

  const hungryOwners = new Set<number>();
  if (newMonth) {
    if (eco.food <= 0) hungryOwners.add(1);
    for (const tribe of tribes) {
      if (tribe.eco.food <= 0) hungryOwners.add(tribe.id);
    }
  }
  if (!periodic && hungryOwners.size === 0) {
    return { armies: inputArmies as Army[], attritionProvinces: new Set() };
  }

  const attritionProvinces = new Set<number>();
  const armies: Army[] = [];
  for (const army of inputArmies) {
    let warriors = army.warriors;
    const provOwner = owners[army.province] ?? 0;
    if (periodic && provOwner !== army.owner && warriors > 20) {
      const loss = Math.max(1, Math.floor(warriors / 100));
      warriors = Math.max(0, warriors - loss);
      attritionProvinces.add(army.province);
    }
    if (newMonth && hungryOwners.has(army.owner) && warriors > 0) {
      const loss = Math.ceil(warriors * 3 / 100);
      warriors = Math.max(0, warriors - loss);
      attritionProvinces.add(army.province);
    }
    if (warriors > 0) {
      armies.push(warriors === army.warriors ? army : { ...army, warriors });
    }
  }
  return { armies, attritionProvinces };
}

export function validFallenTribe(v: unknown): boolean {
  if (!isObj(v) || !onlyKeys(v, ['id', 'name', 'origin']) || !validTribeId(v.id)) return false;
  return v.name === null
    ? isNonnegInt(v.origin)
    : isStr(v.name) && v.name.trim().length > 0 && (v.origin === undefined || isInt(v.origin));
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v);
const isNonnegInt = (v: unknown): v is number => isInt(v) && Number.isSafeInteger(v) && v >= 0;
const isStr = (v: unknown): v is string => typeof v === 'string';
const onlyKeys = (v: Obj, keys: readonly string[]): boolean => Object.keys(v).every((k) => keys.includes(k));
const oneOf = (list: readonly string[], v: unknown): boolean => isStr(v) && list.includes(v);
const validTribeId = (v: unknown): v is number => isInt(v) && v >= 2 && v <= 255;
const validOwnerId = (v: unknown): v is number => v === 1 || validTribeId(v);
const ARMY_TASKS = ['defend', 'march', 'home'];

export const ARMY_EVENT_KINDS: readonly string[] = [
  'battleStarted', 'battleEnded', 'provinceCaptured', 'provinceLost', 'tribeDestroyed',
];

function validSideReport(v: unknown): boolean {
  return isObj(v) && onlyKeys(v, ['owner', 'start', 'end'])
    && validOwnerId(v.owner) && isNonnegInt(v.start) && isNonnegInt(v.end);
}

function validBattleReport(v: unknown): boolean {
  return isObj(v) && onlyKeys(v, ['province', 'attacker', 'defender', 'winner', 'terrain', 'river', 'ratio', 'reasons'])
    && isNonnegInt(v.province) && validSideReport(v.attacker) && validSideReport(v.defender)
    && validOwnerId(v.winner) && oneOf(BATTLE_TERRAINS, v.terrain) && typeof v.river === 'boolean'
    && isNonnegInt(v.ratio) && Array.isArray(v.reasons) && v.reasons.length <= 3
    && v.reasons.every((r) => oneOf(BATTLE_REASONS, r));
}

export function validArmyEvent(v: Obj): boolean {
  if (!isNonnegInt(v.tick)) return false;
  switch (v.kind) {
    case 'battleStarted': return onlyKeys(v, ['kind', 'tick', 'province', 'enemy'])
      && isNonnegInt(v.province) && validOwnerId(v.enemy);
    case 'battleEnded': return onlyKeys(v, ['kind', 'tick', 'province', 'enemy', 'report'])
      && isNonnegInt(v.province) && validOwnerId(v.enemy) && validBattleReport(v.report);
    case 'provinceCaptured': return onlyKeys(v, ['kind', 'tick', 'province', 'from'])
      && isNonnegInt(v.province) && validOwnerId(v.from);
    case 'provinceLost': return onlyKeys(v, ['kind', 'tick', 'province', 'by'])
      && isNonnegInt(v.province) && validOwnerId(v.by);
    case 'tribeDestroyed': return onlyKeys(v, ['kind', 'tick', 'tribe', 'by'])
      && validTribeId(v.tribe) && validOwnerId(v.by);
    default: return false;
  }
}

export function validArmyRecord(v: unknown): v is Army {
  return isObj(v) && onlyKeys(v, ['id', 'owner', 'province', 'warriors', 'startWarriors', 'task', 'target', 'path', 'daysLeft', 'battle', 'occupyDays'])
    && isNonnegInt(v.id) && v.id >= 1 && validOwnerId(v.owner) && isNonnegInt(v.province)
    && isNonnegInt(v.warriors) && v.warriors >= 1 && isNonnegInt(v.startWarriors) && v.startWarriors >= 1
    && oneOf(ARMY_TASKS, v.task) && (v.target === null || isNonnegInt(v.target))
    && Array.isArray(v.path) && v.path.every(isNonnegInt) && isNonnegInt(v.daysLeft)
    && (v.battle === null || (isNonnegInt(v.battle) && v.battle >= 1))
    && isNonnegInt(v.occupyDays) && v.occupyDays <= OCCUPY_DAYS;
}

export function validBattleRecord(v: unknown): v is Battle {
  const side = (s: unknown) => isObj(s) && onlyKeys(s, ['owner', 'startWarriors'])
    && validOwnerId(s.owner) && isNonnegInt(s.startWarriors) && s.startWarriors >= 1;
  return isObj(v) && onlyKeys(v, ['id', 'province', 'attacker', 'defender', 'days', 'river', 'terrain', 'hadAttrition'])
    && isNonnegInt(v.id) && v.id >= 1 && isNonnegInt(v.province)
    && side(v.attacker) && side(v.defender)
    && isNonnegInt(v.days) && typeof v.river === 'boolean' && oneOf(BATTLE_TERRAINS, v.terrain)
    && typeof v.hadAttrition === 'boolean';
}

export function validArmiesForWorld(
  armies: readonly Army[],
  battles: readonly Battle[],
  world: World,
  byId: ReadonlyMap<number, Tribe>,
): boolean {
  const land = (id: number): boolean => world.provinces[id]?.isLand === true;
  const ownerOk = (id: number): boolean => id === 1 || byId.has(id);
  const battleIds = new Set(battles.map((b) => b.id));
  return battles.every((b) => land(b.province) && ownerOk(b.attacker.owner) && ownerOk(b.defender.owner))
    && armies.every((a) => {
      if (!land(a.province) || !ownerOk(a.owner)) return false;
      if (a.target !== null && !land(a.target)) return false;
      if (a.battle !== null && !battleIds.has(a.battle)) return false;
      let prev = a.province;
      for (const step of a.path) {
        if (!land(step) || !world.provinces[prev]?.neighbors.includes(step)) return false;
        prev = step;
      }
      return true;
    });
}

