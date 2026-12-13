import { DISBAND_RETURN_DAYS, GATHER_DAYS, OCCUPY_DAYS, type Army, type ReturningWarriors } from './armies';
import { BATTLE_REASONS, BATTLE_TERRAINS, type Battle } from './battles';
import { dateOfTick } from './calendar';
import { withWarriors } from './armyOrigins';
import { combatReady } from './militia';
import { cancelMuster } from './recruitment';
import { clearUnfinishedBuildings, dropConstructionIn } from './construction';
export { stepMilitaryReturns as stepReturningWarriors } from './militaryReturn';
import { pushEvents, type Economy, type FallenTribe } from './economy';
import type { GameEvent } from './events';
import { capturedControl, reconcileCapital } from './governance';
import { seasonOfMonth } from './seasons';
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
  // Every write below replaces the slot with a new object, so shallow sharing is safe.
  let armies = input.armies.slice();
  let battles = input.battles.slice();
  const { owners, warCheck, tick } = input;
  const events: GameEvent[] = [];
  const progressing = new Set<number>();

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
    if (indices.some((idx) => combatReady(armies[idx]!) && (armies[idx]!.battle !== null || armies[idx]!.owner === defOwner))) continue;

    const occupiers = indices.filter((idx) => {
      const army = armies[idx]!;
      return army.kind !== 'militia' && combatReady(army) && army.path.length === 0 && warCheck(army.owner, defOwner);
    });
    if (occupiers.length === 0) continue;

    const attackerOwner = armies[occupiers[0]!]!.owner;
    const sameSide = occupiers.filter((idx) => armies[idx]!.owner === attackerOwner);
    let maxDays = 0;
    for (const idx of sameSide) {
      progressing.add(idx);
      const nextDays = armies[idx]!.occupyDays + 1;
      armies[idx] = { ...armies[idx]!, occupyDays: nextDays };
      if (nextDays > maxDays) maxDays = nextDays;
    }
    // Warn when occupation is one day before capture (day 19 of 20), only for enemy occupation of player land.
    if (maxDays === OCCUPY_DAYS - 1 && defOwner === 1 && attackerOwner !== 1) {
      events.push({ kind: 'occupationWarning', tick, province, by: attackerOwner });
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
        for (const o of eco.musterOrders ?? []) if (o.province === province) eco = cancelMuster(eco, o.id);
        eco = {
          ...dropConstructionIn(eco, new Set([province])),
          provinces: eco.provinces.filter((p) => p.id !== province),
          pending,

        };
      }
    } else {
      const loserIdx = tribes.findIndex((t) => t.id === defOwner);
      if (loserIdx >= 0) {
        let loser = tribes[loserIdx]!;
        for (const o of loser.eco.musterOrders ?? []) if (o.province === province) loser = { ...loser, eco: cancelMuster(loser.eco, o.id) };
        movedProvince = loser.eco.provinces.find((p) => p.id === province) ?? null;
        if (movedProvince) {
          let updatedLoser: Tribe = {
            ...loser,
            eco: {
              ...dropConstructionIn(loser.eco, new Set([province])),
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
      ...capturedControl(clearUnfinishedBuildings(movedProvince)),
      pop: Math.floor(movedProvince.pop * 90 / 100),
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
          origin: loser.origin ?? province,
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
        const lost = armies.filter(a => a.owner === loser.id).reduce((sum, a) => sum + a.warriors, 0)
          + (loser.eco.returningWarriors ?? []).reduce((sum, g) => sum + g.warriors, 0)
          + (loser.eco.musterOrders ?? []).reduce((sum, o) => sum + o.gathered, 0);
        if (lost > 0) events.push({ kind: 'militaryLost', tick, tribe: loser.id, warriors: lost });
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

  armies = armies.map((army, idx) => !progressing.has(idx) && army.occupyDays > 0 ? { ...army, occupyDays: 0 } : army)
    .filter((army) => army.warriors > 0);
  if (events.length > 0) eco = pushEvents(eco, events);
  return {
    eco: reconcileCapital(eco),
    tribes: tribes.map(t => { const next = reconcileCapital(t.eco); return next === t.eco ? t : { ...t, eco: next }; }),
    armies, battles,
  };
}

/**
 * Attrition (foreign/free land only; never on own land):
 * - Periodic every 30 days: -1% warriors (min 1 when > 20).
 * - Winter monthly tick: -2% warriors (min 1 when > 20) only in foreign/free land.
 * - Food shortage of the owner (food <= 0 on monthly tick): -3% per month.
 */
export function stepArmyAttrition(
  inputArmies: readonly Army[],
  owners: Int16Array,
  eco: Economy,
  tribes: readonly Tribe[],
  tick: number,
  newMonth: boolean,
): { armies: Army[]; attritionProvinces: Set<number>; attritionOwners: Map<number, Set<number>> } {
  const periodic = tick > 0 && tick % 30 === 0;
  const winterMonth = newMonth && seasonOfMonth(dateOfTick(tick).month) === 'winter';
  const hasFlaggedHome = inputArmies.some((a) => a.attrition && a.battle === null && (owners[a.province] ?? 0) === a.owner);
  if (!periodic && !newMonth && !hasFlaggedHome) {
    return { armies: inputArmies as Army[], attritionProvinces: new Set(), attritionOwners: new Map() };
  }

  const hungryOwners = new Set<number>();
  if (newMonth) {
    if (eco.food <= 0) hungryOwners.add(1);
    for (const tribe of tribes) {
      if (tribe.eco.food <= 0) hungryOwners.add(tribe.id);
    }
  }
  if (!periodic && !winterMonth && hungryOwners.size === 0 && !hasFlaggedHome) {
    return { armies: inputArmies as Army[], attritionProvinces: new Set(), attritionOwners: new Map() };
  }

  const attritionProvinces = new Set<number>();
  const attritionOwners = new Map<number, Set<number>>();
  const armies: Army[] = [];
  for (const army of inputArmies) {
    const provOwner = owners[army.province] ?? 0;
    if (provOwner === army.owner) {
      // No attrition on own land.
      if (army.attrition && army.battle === null) {
        const rested = { ...army };
        delete rested.attrition;
        armies.push(rested);
      } else {
        armies.push(army);
      }
      continue;
    }
    let warriors = army.warriors;
    if (periodic && warriors > 20) {
      warriors = Math.max(0, warriors - Math.max(1, Math.floor(warriors / 100)));
    }
    // Winter attrition only in foreign/free land (provOwner !== army.owner, already checked above).
    if (winterMonth && warriors > 20) {
      warriors = Math.max(0, warriors - Math.max(1, Math.floor(warriors * 2 / 100)));
    }
    if (newMonth && hungryOwners.has(army.owner) && warriors > 0) {
      warriors = Math.max(0, warriors - Math.ceil(warriors * 3 / 100));
    }
    const suffered = warriors < army.warriors;
    if (suffered) {
      attritionProvinces.add(army.province);
      let set = attritionOwners.get(army.province);
      if (!set) { set = new Set(); attritionOwners.set(army.province, set); }
      set.add(army.owner);
    }
    if (warriors > 0) {
      armies.push(!suffered ? army : { ...withWarriors(army, warriors), attrition: true });
    }
  }
  return { armies, attritionProvinces, attritionOwners };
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
  'battleStarted', 'battleEnded', 'provinceCaptured', 'provinceLost', 'tribeDestroyed', 'warriorsReturned',
  'occupationWarning', 'armyReady', 'militaryLost',
];

function validSideReport(v: unknown): boolean {
  return isObj(v) && onlyKeys(v, ['owner', 'start', 'end'])
    && validOwnerId(v.owner) && isNonnegInt(v.start) && isNonnegInt(v.end);
}

function validReasonList(v: unknown): boolean {
  return Array.isArray(v) && v.length <= 3 && v.every((r) => oneOf(BATTLE_REASONS, r));
}

function validBattleReport(v: unknown): boolean {
  return isObj(v) && onlyKeys(v, ['province', 'attacker', 'defender', 'winner', 'terrain', 'river', 'ratio', 'reasons'])
    && isNonnegInt(v.province) && validSideReport(v.attacker) && validSideReport(v.defender)
    && validOwnerId(v.winner) && oneOf(BATTLE_TERRAINS, v.terrain) && typeof v.river === 'boolean'
    && isNonnegInt(v.ratio) && isObj(v.reasons) && onlyKeys(v.reasons, ['ours', 'theirs'])
    && validReasonList(v.reasons.ours) && validReasonList(v.reasons.theirs);
}

export function migrateArmyEvent(v: unknown): unknown {
  if (!isObj(v) || v.kind !== 'battleEnded' || !isObj(v.report) || !Array.isArray(v.report.reasons)) return v;
  const isDef = isObj(v.report.defender) && v.report.defender.owner === 1;
  const ours: unknown[] = [];
  const theirs: unknown[] = [];
  for (const r of v.report.reasons) {
    if (r === 'outnumbering' || (r === 'riverCrossing' && !isDef) || (typeof r === 'string' && r.startsWith('terrain') && isDef)) ours.push(r);
    else theirs.push(r);
  }
  return { ...v, report: { ...v.report, reasons: { ours, theirs } } };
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
    case 'militaryLost': return onlyKeys(v, ['kind', 'tick', 'tribe', 'warriors'])
      && validTribeId(v.tribe) && isNonnegInt(v.warriors) && v.warriors >= 1;
    case 'armyReady':
    case 'warriorsReturned': return onlyKeys(v, ['kind', 'tick', 'province', 'warriors'])
      && isNonnegInt(v.province) && isNonnegInt(v.warriors) && v.warriors >= 1;
    case 'tribeDestroyed': return onlyKeys(v, ['kind', 'tick', 'tribe', 'by'])
      && validTribeId(v.tribe) && validOwnerId(v.by);
    case 'occupationWarning': return onlyKeys(v, ['kind', 'tick', 'province', 'by'])
      && isNonnegInt(v.province) && validOwnerId(v.by);
    default: return false;
  }
}

export function validReturningWarriors(v: unknown): v is ReturningWarriors {
  return isObj(v) && onlyKeys(v, ['province', 'warriors', 'daysLeft', 'current', 'path', 'travelDaysLeft', 'displaced'])
    && isNonnegInt(v.province) && isNonnegInt(v.warriors) && v.warriors >= 1
    && isNonnegInt(v.daysLeft) && v.daysLeft >= 1 && v.daysLeft <= DISBAND_RETURN_DAYS
    && (v.displaced === undefined || typeof v.displaced === 'boolean')
    && (v.current === undefined ? v.path === undefined && v.travelDaysLeft === undefined
      : isNonnegInt(v.current) && Array.isArray(v.path) && v.path.every(isNonnegInt) && isNonnegInt(v.travelDaysLeft));
}

export function validArmyRecord(v: unknown): v is Army {
  return isObj(v) && onlyKeys(v, ['id', 'num', 'owner', 'province', 'warriors', 'startWarriors', 'task', 'target', 'path', 'daysLeft', 'battle', 'occupyDays', 'gatherDays', 'attrition', 'kind', 'recruitmentOriginCounts', 'militiaHome'])
    && isNonnegInt(v.id) && v.id >= 1 && (v.num === undefined || (isNonnegInt(v.num) && v.num >= 1))
    && validOwnerId(v.owner) && isNonnegInt(v.province)
    && isNonnegInt(v.warriors) && v.warriors >= 1 && isNonnegInt(v.startWarriors) && v.startWarriors >= 1
    && oneOf(ARMY_TASKS, v.task) && (v.target === null || isNonnegInt(v.target))
    && Array.isArray(v.path) && v.path.every(isNonnegInt) && isNonnegInt(v.daysLeft)
    && (v.battle === null || (isNonnegInt(v.battle) && v.battle >= 1))
    && isNonnegInt(v.occupyDays) && v.occupyDays <= OCCUPY_DAYS
    && (v.gatherDays === undefined || (isNonnegInt(v.gatherDays) && v.gatherDays <= GATHER_DAYS))
    && (v.attrition === undefined || typeof v.attrition === 'boolean')
    && (v.kind === undefined || v.kind === 'regular' || v.kind === 'militia')
    && (v.kind === 'militia' ? isNonnegInt(v.militiaHome) && v.militiaHome === v.province && Array.isArray(v.path) && v.path.length === 0 : v.militiaHome === undefined)
    && (v.recruitmentOriginCounts === undefined || (Array.isArray(v.recruitmentOriginCounts) && v.recruitmentOriginCounts.every((o: unknown) => isObj(o) && isNonnegInt(o.province) && isNonnegInt(o.warriors))));
}

export function validBattleRecord(v: unknown): v is Battle {
  const side = (s: unknown) => isObj(s) && onlyKeys(s, ['owner', 'startWarriors'])
    && validOwnerId(s.owner) && isNonnegInt(s.startWarriors) && s.startWarriors >= 1;
  return isObj(v) && onlyKeys(v, ['id', 'province', 'attacker', 'defender', 'days', 'river', 'terrain', 'hadAttrition', 'attAttrition', 'defAttrition'])
    && isNonnegInt(v.id) && v.id >= 1 && isNonnegInt(v.province)
    && side(v.attacker) && side(v.defender)
    && isNonnegInt(v.days) && typeof v.river === 'boolean' && oneOf(BATTLE_TERRAINS, v.terrain)
    && typeof v.hadAttrition === 'boolean'
    && (v.attAttrition === undefined || typeof v.attAttrition === 'boolean')
    && (v.defAttrition === undefined || typeof v.defAttrition === 'boolean');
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
      if (a.recruitmentOriginCounts && (a.recruitmentOriginCounts.some(o => !land(o.province)) || a.recruitmentOriginCounts.reduce((n, o) => n + o.warriors, 0) !== a.warriors)) return false;
      if (a.battle !== null && !battleIds.has(a.battle)) return false;
      let prev = a.province;
      for (const step of a.path) {
        if (!land(step) || !world.provinces[prev]?.neighbors.includes(step)) return false;
        prev = step;
      }
      return true;
    });
}
