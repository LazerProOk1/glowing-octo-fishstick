import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import { FOOD_PER_PERSON, foodCap, materialCap, newEconomy, pushEvents, totalPop, type Economy } from './economy';
import type { Tribe } from './tribes';
import { inheritResearch } from './tech/state';
import { clearUnfinishedBuildings, dropConstructionIn } from './construction';

export const UNREST_WARNING_MONTHS = 6;
export const SECESSION_MONTHS = 12;
export const MIN_REMAINING_PROVINCES = 2;
export const MIN_SECEDE_POP = 30;
export const KIN_ATTITUDE_GOOD = 30;
export const KIN_ATTITUDE_GRUDGE = -20;

const MAX_TRIBE_ID = 255;

function bfsDistances(world: World, start: number, allowed: ReadonlySet<number> | null): Map<number, number> {
  const dist = new Map<number, number>();
  if (allowed ? !allowed.has(start) : !world.provinces[start]?.isLand) return dist;
  dist.set(start, 0);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    const nextDist = dist.get(id)! + 1;
    for (const neighbor of world.provinces[id]?.neighbors ?? []) {
      if (dist.has(neighbor)) continue;
      if (allowed ? !allowed.has(neighbor) : !world.provinces[neighbor]?.isLand) continue;
      dist.set(neighbor, nextDist);
      queue.push(neighbor);
    }
  }
  return dist;
}

function reachableWithout(world: World, start: number, allowed: ReadonlySet<number>, skip: number): Set<number> {
  const seen = new Set<number>();
  if (start === skip || !allowed.has(start)) return seen;
  seen.add(start);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    for (const neighbor of world.provinces[id]?.neighbors ?? []) {
      if (neighbor === skip || seen.has(neighbor) || !allowed.has(neighbor)) continue;
      seen.add(neighbor);
      queue.push(neighbor);
    }
  }
  return seen;
}

function nextTribeId(tribes: readonly Tribe[]): number | null {
  const used = new Set(tribes.map(({ id }) => id));
  for (let id = 2; id <= MAX_TRIBE_ID; id++) {
    if (!used.has(id)) return id;
  }
  return null;
}

function nextFreeColour(tribes: readonly Tribe[]): number {
  const used = new Set(tribes.map(({ colour }) => colour));
  for (let colour = 0; ; colour++) {
    if (!used.has(colour)) return colour;
  }
}

interface SecessionPick {
  origin: number;
  dist: number;
  seceding: number[];
}

function pickSecession(eco: Economy, world: World): SecessionPick | null {
  if (eco.provinces.length <= MIN_REMAINING_PROVINCES) return null;
  const capital = eco.provinces[0]?.id;
  if (capital === undefined) return null;
  const ownedIds = new Set(eco.provinces.map(({ id }) => id));
  const ownedDist = bfsDistances(world, capital, ownedIds);
  let worldDist: Map<number, number> | null = null;

  let best: SecessionPick | null = null;
  for (const { id, pop } of eco.provinces) {
    if (id === capital || pop < MIN_SECEDE_POP) continue;
    let seceding: number[];
    let dist: number;
    if (ownedDist.has(id)) {
      const kept = reachableWithout(world, capital, ownedIds, id);
      seceding = [...ownedDist.keys()].filter((ownedId) => !kept.has(ownedId));
      dist = ownedDist.get(id)!;
    } else {
      seceding = [...reachableWithout(world, id, ownedIds, -1)];
      worldDist ??= bfsDistances(world, capital, null);
      dist = worldDist.get(id) ?? world.provinces.length;
    }
    if (eco.provinces.length - seceding.length < MIN_REMAINING_PROVINCES) continue;
    if (!best || dist > best.dist || (dist === best.dist && id < best.origin)) {
      best = { origin: id, dist, seceding };
    }
  }
  return best;
}

/** Monthly unrest tracker for the player: warns at 6 months, splits a kin tribe at 12. */
export function stepSecession(
  eco: Economy, tribes: readonly Tribe[], world: World, tick: number,
): { eco: Economy; tribes: Tribe[] } {
  if (!eco.unrest) {
    if ((eco.unrestMonths ?? 0) === 0) return { eco, tribes: tribes as Tribe[] };
    return { eco: { ...eco, unrestMonths: 0 }, tribes: tribes as Tribe[] };
  }
  const unrestMonths = (eco.unrestMonths ?? 0) + 1;
  if (unrestMonths === UNREST_WARNING_MONTHS) {
    return {
      eco: pushEvents({ ...eco, unrestMonths }, [{ kind: 'unrestWarning', tick }]),
      tribes: tribes as Tribe[],
    };
  }
  if (unrestMonths < SECESSION_MONTHS) {
    return { eco: { ...eco, unrestMonths }, tribes: tribes as Tribe[] };
  }

  const pick = pickSecession(eco, world);
  const newId = pick ? nextTribeId(tribes) : null;
  if (!pick || newId === null) {
    return { eco: { ...eco, unrestMonths }, tribes: tribes as Tribe[] };
  }

  const secedingSet = new Set(pick.seceding);
  const originProv = eco.provinces.find(({ id }) => id === pick.origin)!;
  const restSeceding = eco.provinces.filter(({ id }) => secedingSet.has(id) && id !== pick.origin);
  const tribeProvinces = [originProv, ...restSeceding].map(clearUnfinishedBuildings);
  const remaining = eco.provinces.filter(({ id }) => !secedingSet.has(id));

  const popAll = totalPop(eco);
  const popSeceding = tribeProvinces.reduce((sum, { pop }) => sum + pop, 0);
  const share = (stock: number): number => (popAll > 0 ? Math.floor(stock * popSeceding / popAll) : 0);
  const foodShare = share(eco.food);
  const woodShare = share(eco.wood);
  const stoneShare = share(eco.stone);

  const tribeEco = newEconomy(world, []);
  tribeEco.provinces = tribeProvinces;
  tribeEco.seed = `${eco.seed}:tribe:${newId}`;
  tribeEco.season = eco.season;
  tribeEco.monthsRun = eco.monthsRun;
  tribeEco.food = Math.min(foodCap(tribeEco), Math.max(popSeceding * FOOD_PER_PERSON * 3, foodShare));
  const matCap = materialCap(tribeEco);
  tribeEco.wood = Math.min(matCap, Math.max(2000, woodShare));
  tribeEco.stone = Math.min(matCap, stoneShare);
  tribeEco.authority = 1000;
  if (eco.research) {
    const completed = tribeProvinces.flatMap((p) => p.slots.filter((slot) => slot?.monthsLeft === 0));
    tribeEco.research = inheritResearch(eco.research, {
      farms: completed.filter((s) => s?.building === 'farm').length,
      shrines: completed.filter((s) => s?.building === 'shrine').length, readyWarriors: 0,
    });
  }

  const rng = createRng(`${eco.seed}#secede#${eco.monthsRun}#${pick.origin}`);
  const attitude = rng.int(0, 2) === 0 ? KIN_ATTITUDE_GOOD : KIN_ATTITUDE_GRUDGE;

  const kinTribe: Tribe = {
    id: newId,
    name: null,
    origin: pick.origin,
    colour: nextFreeColour(tribes),
    eco: tribeEco,
    settlers: [],
    kin: true,
    parent: 1,
    attitude,
    grudge: 0,
    met: true,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
  };

  const pending = eco.pending?.province !== null && eco.pending?.province !== undefined && secedingSet.has(eco.pending.province)
    ? null
    : eco.pending;

  const nextEco = pushEvents({
    ...dropConstructionIn(eco, secedingSet),
    provinces: remaining,
    food: Math.max(0, eco.food - foodShare),
    wood: Math.max(0, eco.wood - woodShare),
    stone: Math.max(0, eco.stone - stoneShare),
    unrestMonths: 0,
    pending,
  }, [{ kind: 'seceded', tick, tribe: newId, province: pick.origin }]);

  return { eco: nextEco, tribes: [...tribes, kinTribe] };
}
