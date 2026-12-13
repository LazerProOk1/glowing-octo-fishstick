import type { Way } from '../content/biomes/types';
import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import type { ReturningWarriors } from './armies';
import { buildingDef, expandSlots, slotCount, type BuildingId } from './buildings';
import { dateOfTick } from './calendar';
import type { ChoiceMonths, PendingChoice } from './choices';
import { distantUpkeep } from './distantUpkeep';
import { MAX_EVENTS, type GameEvent } from './events';
import { findAuthority, FLINT_PERCENT, hasFlint } from './finds';
import { checkGoals, type GoalId } from './goals';
import { applyMigration } from './migration';
import { seasonOfMonth, type Season } from './seasons';
import { defaultWay, WAY_SEASON_PERCENT } from './ways';
import { economyModifiers, economySpoilage, prestigeResearchIncome, provinceModifiers } from './tech/economyEffects';
import type { ResearchState } from './tech/state';

export { canBuild, startBuilding, type BuildError } from './buildings';
export { allowedWays, defaultWay, setWay, WAY_SEASON_PERCENT, type WayError } from './ways';
export type { Way } from '../content/biomes/types';

export interface Slot {
  building: BuildingId;
  /** Zero means construction is complete. */
  monthsLeft: number;
}

export interface ProvinceEco {
  id: number;
  pop: number;
  /** Growth remainder in units of 1 / (1000 * capacity). */
  carry: number;
  slots: (Slot | null)[];
  way: Way | null;
  /** Months of reduced food production remaining after a change of way. */
  retrain?: number;
  /** The way before the current retraining; switching back to it cancels the retraining. */
  prevWay?: Way | null;
  /** Months of reduced production remaining after founding. */
  settling?: number;
  /** Net people arriving through migration in the last month. */
  moved?: number;
  shortMonths?: never;
}

/** Resource changes in hundredths per month. */
export interface Flow {
  food: number;
  wood: number;
  stone: number;
}

export interface FallenTribe {
  id: number;
  name: string | null;
  origin?: number;
}

export interface Economy {
  research?: ResearchState;
  provinces: ProvinceEco[];
  food: number;
  wood: number;
  stone: number;
  authority: number;
  unrest?: boolean;
  unrestMonths?: number;
  lastFeastMonth?: number;
  lastMonth: Flow & { authority: number; spoiled: number };
  monthsRun: number;
  seed: string;
  season: Season;
  famineStreak: number;
  events: GameEvent[];
  /** Provinces whose find is known, sorted. */
  knownFinds: number[];
  goalsDone: GoalId[];
  pending: PendingChoice | null;
  /** Tribe ids waiting for their first-contact choice when another choice was pending. */
  pendingContacts?: number[];
  /** `monthsRun` when each choice was last made; choices are rolled by the caller (`rollChoice`). */
  lastChoiceMonth: ChoiceMonths;
  /** Destroyed tribes kept in memory for journal event names. */
  fallenTribes?: FallenTribe[];
  /** Disbanded warriors returning to their province over 20 days. */
  returningWarriors?: ReturningWarriors[];
  /** `monthsRun` when the player last met a tribe or heard rumours. */
  lastContactMonth?: number;
}

export interface ProvinceReport {
  id: number;
  pop: number;
  cap: number;
  foodWorkers: number;
  otherWorkers: number;
  produce: Flow;
  eat: number;
  season: Season;
}

export const FOOD_PER_PERSON = 100;
export function authorityCap(eco: Pick<Economy, 'provinces'>): number { return 5000 + 1000 * eco.provinces.length; }
/** Monthly authority upkeep in hundredths for provinces beyond the third. */
export function authorityUpkeep(provinces: number): number {
  const extra = Math.max(0, provinces - 3);
  return 30 * extra + 5 * extra * extra;
}
const TOWN_TIER_THRESHOLDS = [60, 150] as const;
const START_POP = [90, 40, 30] as const;
/** Food workers are sized to feed everyone at the base yield, before seasonal or building changes. */
const FOOD_TARGET_PERCENT = 100;
export const DISEASE_CHANCE = { base: 5, crowded: 60, winter: 20, cold: 20 }; // Per thousand.
const DISEASE_DEATHS_PERCENT = 8;
const GROWTH_PER_MILLE = 8;
const WELL_FED_GROWTH_PER_MILLE = 14;

export function currentSeason(tick: number): Season {
  return seasonOfMonth(dateOfTick(tick).month);
}

export function newEconomy(world: World, group: readonly number[]): Economy {
  return {
    provinces: group.map((id, i) => {
      const pop = START_POP[i] ?? 30;
      return {
        id, pop, carry: 0, way: defaultWay(world, id),
        slots: Array.from({ length: slotCount(world.provinces[id]!.cellCount, pop) }, () => null),
      };
    }),
    food: 60000, wood: 5000, stone: 0, authority: 1000,
    unrest: false, unrestMonths: 0, lastFeastMonth: -12,
    lastMonth: { food: 0, wood: 0, stone: 0, authority: 0, spoiled: 0 },
    monthsRun: 0, seed: world.params.seed, season: currentSeason(0), famineStreak: 0,
    events: [], knownFinds: [], goalsDone: [], pending: null, pendingContacts: [], lastChoiceMonth: {},
  };
}

export function pushEvents(eco: Economy, events: GameEvent[]): Economy {
  if (events.length === 0 && eco.events.length <= MAX_EVENTS) return eco;
  return { ...eco, events: [...eco.events, ...events].slice(-MAX_EVENTS) };
}

export function totalPop(eco: Economy): number {
  return eco.provinces.reduce((sum, { pop }) => sum + pop, 0);
}

export function isWellFed(eco: Economy): boolean {
  return eco.food >= totalPop(eco) * FOOD_PER_PERSON * 2;
}

export function shrineAuthority(eco: Economy): number {
  let count = 0;
  let income = 0;
  for (const { slots } of eco.provinces) {
    for (const slot of slots) {
      if (slot?.monthsLeft !== 0) continue;
      const base = buildingDef(slot.building).authority;
      if (base > 0) income += Math.floor(base / ++count);
    }
  }
  return income;
}

export function winterFirewood(season: Season, population: number): number {
  return season === 'winter' ? Math.floor(population * 10) : 0;
}

/** Monthly authority income from the tribe's population, in hundredths. */
export function populationAuthority(population: number): number {
  return Math.floor(population * 3 / 2);
}

/** Closing authority balance before storage bounds or rewards. */
export function monthlyAuthority(eco: Economy, world: World): number {
  const mods = economyModifiers(eco);
  return eco.authority + Math.floor(populationAuthority(totalPop(eco)) * (100 + mods.populationAuthority) / 100)
    + findAuthority(eco, world) + prestigeResearchIncome(eco, world) + shrineAuthority(eco)
    - Math.floor(authorityUpkeep(eco.provinces.length) * (100 + mods.territorialUpkeep) / 100) - distantUpkeep(eco, world);
}

/**
 * Wood and stone storage (hundredths): 300 + 2 per person, plus each built granary's food cap
 * (the granary is the tribe's store). Production over the cap is lost, so wood is spent on
 * buildings instead of piling up into meaningless numbers.
 */
export function materialCap(eco: Economy): number {
  return 30000 + 200 * totalPop(eco) + builtFoodCap(eco);
}

export function builtFoodCap(eco: Economy): number {
  let cap = 0;
  for (const { slots } of eco.provinces) {
    for (const slot of slots) {
      if (slot?.monthsLeft === 0) cap += buildingDef(slot.building).foodCap;
    }
  }
  return Math.floor(cap * (100 + economyModifiers(eco).granaryCapacity) / 100);
}

export function foodCap(eco: Economy): number {
  return 50000 + 600 * totalPop(eco) + builtFoodCap(eco);
}

/** Extra capacity of a province on a coast or lake. */
export const WATER_CAPACITY = 40;

export function report(
  world: World, provinceEco: ProvinceEco, season: Season, elapsed = 0, flint = false, unrest = false,
  research?: Pick<ReturnType<typeof provinceModifiers>, 'foodOutput' | 'materialOutput'>,
): ProvinceReport {
  const { id, pop, slots, way, settling = 0, retrain = 0 } = provinceEco;
  const province = world.provinces[id]!;
  const economy = world.biomes.find((biome) => biome.id === province.biome)?.economy;
  const waterside = province.coastal || province.lakeside;
  const baseCap = (economy?.capacity ?? 0) + (waterside ? WATER_CAPACITY : 0);
  const foodYield = (economy?.food ?? 0) + (waterside ? 20 : 0);
  const foodWorkers = way === null ? 0 : foodYield === 0
    ? pop : Math.min(pop, Math.ceil(pop * FOOD_TARGET_PERCENT / foodYield));
  const otherWorkers = pop - foodWorkers;
  const woodYield = economy?.wood ?? 0;
  const stoneYield = economy?.stone ?? 0;
  const otherYield = woodYield + stoneYield;
  const woodWorkers = otherYield === 0 ? 0 : Math.floor(otherWorkers * woodYield / otherYield);
  const wayPercent = way === null ? 0 : WAY_SEASON_PERCENT[way][season];
  let foodPercent = 100 + (research?.foodOutput ?? 0);
  let woodPercent = 100 + (flint ? FLINT_PERCENT : 0) + (research?.materialOutput ?? 0);
  let stonePercent = woodPercent;
  let stoneFlat = 0;
  let capacityPercent = 100;
  for (const slot of slots) {
    if (slot?.monthsLeft !== 0) continue;
    const def = buildingDef(slot.building);
    foodPercent += def.foodPercent;
    woodPercent += def.woodPercent;
    stonePercent += def.stonePercent;
    if (stoneYield > 0) stoneFlat += def.stoneFlat;
    capacityPercent += def.capacityPercent;
  }
  const productionDivisor = settling > elapsed ? 2 : 1;
  const foodDivisor = settling > elapsed || retrain > elapsed ? 2 : 1;
  const produce = {
    food: Math.floor(foodWorkers * foodYield * wayPercent * foodPercent / (10_000 * foodDivisor)),
    wood: Math.floor(woodWorkers * Math.floor(woodYield * woodPercent / 100) / productionDivisor),
    stone: Math.floor(((otherWorkers - woodWorkers) * Math.floor(stoneYield * stonePercent / 100) + Math.floor(stoneFlat * (100 + (research?.materialOutput ?? 0)) / 100))
      / productionDivisor),
  };
  if (unrest) {
    produce.food = Math.floor(produce.food * 90 / 100);
    produce.wood = Math.floor(produce.wood * 80 / 100);
    produce.stone = Math.floor(produce.stone * 80 / 100);
  }
  return {
    id,
    pop,
    cap: Math.floor(baseCap * capacityPercent / 100),
    foodWorkers,
    otherWorkers,
    produce,
    eat: pop * FOOD_PER_PERSON,
    season,
  };
}

export function provinceReport(eco: Economy, world: World, id: number): ProvinceReport | null {
  const province = eco.provinces.find((p) => p.id === id);
  return province ? report(world, province, eco.season, 0, hasFlint(eco, world, id), eco.unrest, provinceModifiers(eco, world, province)) : null;
}

export function monthlyFood(
  start: number, reports: readonly ProvinceReport[], cap: number, protectedFood: number, spoilage: number,
  extraEat = 0,
): { food: number; spoiled: number } {
  const stock = reports.reduce((sum, { produce, eat }) => sum + produce.food - eat, start) - extraEat;
  const spoiled = Math.floor(Math.max(0, stock - protectedFood) * spoilage / 100);
  return { food: Math.min(cap, stock - spoiled), spoiled };
}

/**
 * Food stock after each of the next `months` monthly updates, starting with the next one: future
 * seasons, spoilage, penalties and unrest; population and caps are held at today's values.
 */
export function foodProjection(eco: Economy, world: World, tick: number, months = 12, armyWarriors = 0): number[] {
  let { food, authority } = eco;
  const cap = foodCap(eco);
  const protectedFood = builtFoodCap(eco);
  const spoilage = economySpoilage(eco, world);
  const { month } = dateOfTick(tick);
  const authorityChange = monthlyAuthority(eco, world) - authority;
  const authCap = authorityCap(eco);
  const extraEat = armyWarriors * FOOD_PER_PERSON;
  const path: number[] = [];
  for (let elapsed = 0; elapsed < months; elapsed++) {
    const season = seasonOfMonth((month + elapsed) % 12 + 1);
    authority += authorityChange;
    const unrest = authority < 0;
    authority = Math.max(0, Math.min(authCap, authority));
    const reports = eco.provinces.map((province) =>
      report(world, province, season, elapsed, hasFlint(eco, world, province.id), unrest, provinceModifiers(eco, world, province)));
    food = monthlyFood(food, reports, cap, protectedFood, spoilage, extraEat).food;
    path.push(food);
    if (food <= 0) break;
  }
  return path;
}

/** Months to an empty store, starting at the next monthly update; 12 means a year or more. */
export function foodForecast(eco: Economy, world: World, tick: number, armyWarriors = 0): number {
  if (eco.food <= 0) return 0;
  const empty = foodProjection(eco, world, tick, 12, armyWarriors).findIndex((food) => food <= 0);
  return empty < 0 ? 12 : empty + 1;
}

/** One month of a province's population: starvation losses, growth, then overcrowding. */
export function monthlyPop(
  start: number, carry: number, cap: number, fed: boolean, wellFed = false, growthBonus = 0,
): { pop: number; carry: number; growth: number; crowd: number } {
  let pop = start;
  let rest = carry;
  let growth = 0;
  if (fed && pop < cap) {
    // Full growth up to half the cap, then easing linearly to 0 at the cap.
    const total = Math.floor(growthNumerator(pop, cap, wellFed) * (100 + growthBonus) / 100) + carry;
    const divisor = 1000 * cap;
    growth = Math.floor(total / divisor);
    pop += growth;
    rest = total % divisor;
  }
  let crowd = 0;
  if (pop > cap) {
    crowd = Math.ceil(pop * 2 / 100);
    pop -= crowd;
  }
  return { pop, carry: rest, growth, crowd };
}

function growthNumerator(pop: number, cap: number, wellFed: boolean): number {
  const rate = wellFed ? WELL_FED_GROWTH_PER_MILLE : GROWTH_PER_MILLE;
  return Math.max(pop, 25) * rate * Math.min(cap, 2 * (cap - pop));
}

/** Expected growth of a fed province this month in tenths of a person (for display only). */
export function growthTenths(pop: number, cap: number, wellFed = false): number {
  if (pop >= cap || cap <= 0) return 0;
  return Math.floor(10 * growthNumerator(pop, cap, wellFed) / (1000 * cap));
}

/** Disease chance per thousand for a province this month. */
export function diseaseChance(pop: number, cap: number, season: Season, cold = false): number {
  return DISEASE_CHANCE.base
    + (pop * 100 > cap * 90 ? DISEASE_CHANCE.crowded : 0)
    + (season === 'winter' ? DISEASE_CHANCE.winter : 0)
    + (cold ? DISEASE_CHANCE.cold : 0);
}

/** People lacking food after spoilage, and how many of them die this month. */
export function famineOf(foodAfterSpoilage: number, population: number): { shortfall: number; deaths: number } {
  const shortfall = foodAfterSpoilage < 0 ? Math.ceil(-foodAfterSpoilage / FOOD_PER_PERSON) : 0;
  return { shortfall, deaths: Math.min(population, Math.ceil(shortfall * 20 / 100)) };
}

export function starvationLosses(provinces: readonly ProvinceEco[], deaths: number, population: number): number[] {
  const losses = provinces.map(({ pop }) => deaths === 0 ? 0 : Math.floor(deaths * pop / population));
  let remainder = deaths - losses.reduce((sum, loss) => sum + loss, 0);
  if (remainder > 0) {
    const largestFirst = provinces.map(({ pop }, index) => ({ pop, index }));
    largestFirst.sort((a, b) => b.pop - a.pop || a.index - b.index);
    for (const { pop, index } of largestFirst) {
      if (losses[index]! >= pop) continue;
      losses[index]! += 1;
      if (--remainder === 0) break;
    }
  }
  return losses;
}

function townTier(pop: number): 1 | 2 | 3 {
  return pop >= TOWN_TIER_THRESHOLDS[1] ? 3 : pop >= TOWN_TIER_THRESHOLDS[0] ? 2 : 1;
}

/** Runs on day 1 after tick 0, using the season of the month that just started. */
export function stepEconomy(
  eco: Economy, world: World, tick: number, player = true, armyWarriors = 0, growthBonus = 0,
): Economy {
  if (tick <= 0) return eco;
  const { day, month } = dateOfTick(tick);
  if (day !== 1) return eco;
  const season = seasonOfMonth(month);
  const rawAuthority = monthlyAuthority(eco, world);
  const unrest = rawAuthority < 0;
  const authority = Math.max(0, Math.min(authorityCap(eco), rawAuthority));
  const reports = eco.provinces.map((province) =>
    report(world, province, season, 0, hasFlint(eco, world, province.id), unrest, provinceModifiers(eco, world, province)));
  const events: GameEvent[] = [];
  if (player && unrest !== (eco.unrest ?? false)) events.push({ kind: unrest ? 'unrestStarts' : 'unrestEnds', tick });
  let { wood, stone } = eco;
  for (const { produce } of reports) {
    wood += produce.wood;
    stone += produce.stone;
  }
  const { food: foodAfterSpoilage, spoiled } = monthlyFood(
    eco.food, reports, foodCap(eco), builtFoodCap(eco), economySpoilage(eco, world), armyWarriors * FOOD_PER_PERSON,
  );
  const population = totalPop(eco);
  const modifiers = economyModifiers(eco);
  const firewood = Math.floor(winterFirewood(season, population) * (100 + modifiers.winterFirewood) / 100);
  const cold = firewood > wood;
  wood = Math.max(0, wood - firewood);
  const wellFed = isWellFed(eco);
  const { shortfall, deaths } = famineOf(foodAfterSpoilage, population);
  const losses = starvationLosses(eco.provinces, deaths, population);
  if (player && deaths > 0 && eco.famineStreak === 0) events.push({ kind: 'famine', tick, deaths });
  const food = Math.max(0, foodAfterSpoilage);

  const provinces = eco.provinces.map((province, i) => {
    const { id, settling = 0, retrain = 0 } = province;
    let { pop, carry } = province;
    const { cap } = reports[i]!;
    ({ pop, carry } = monthlyPop(pop - losses[i]!, carry, cap, food > 0, wellFed, growthBonus));

    const chance = Math.floor(diseaseChance(pop, cap, season, cold) * (100 + modifiers.diseaseChance) / 100);
    const draw = createRng(`${eco.seed}#d#${eco.monthsRun}#${id}`).int(0, 1000);
    if (draw < chance && pop > 0) {
      const deaths = Math.ceil(pop * DISEASE_DEATHS_PERCENT / 100);
      pop -= deaths;
      if (player) events.push({ kind: 'disease', tick, province: id, deaths });
    }
    return {
      ...province, pop, carry,
      ...(settling > 0 ? { settling: settling - 1 } : {}),
      ...(retrain > 0 ? { retrain: retrain - 1 } : {}),
    };
  });

  applyMigration(world, provinces, reports);
  for (const province of provinces) {
    province.slots = expandSlots(province.slots, world.provinces[province.id]!.cellCount, province.pop);
    if (!province.slots.some((slot) => slot && slot.monthsLeft > 0)) continue;
    province.slots = province.slots.map((slot) => {
      if (!slot || slot.monthsLeft === 0) return slot;
      const monthsLeft = slot.monthsLeft - 1;
      if (player && monthsLeft === 0) events.push({ kind: 'built', tick, province: province.id, building: slot.building });
      return { ...slot, monthsLeft };
    });
  }
  if (player) {
    for (const [i, { id, pop }] of provinces.entries()) {
      const tier = townTier(pop);
      if (tier !== 1 && tier > townTier(eco.provinces[i]!.pop)) {
        events.push({ kind: 'townGrew', tick, province: id, tier });
      }
    }
    if (month === 12) events.push({ kind: 'winterStarts', tick });
    if (month === 3) events.push({ kind: 'springStarts', tick });
  }

  const next: Economy = {
    ...eco, provinces, food, wood, stone, authority, unrest, season,
    monthsRun: eco.monthsRun + 1,
    famineStreak: shortfall > 0 ? eco.famineStreak + 1 : 0,
  };
  // Decline can lower storage capacity below the stocks kept earlier in the month.
  next.food = Math.min(food, foodCap(next));
  const matCap = materialCap(next);
  next.wood = Math.max(0, Math.min(wood, matCap));
  next.stone = Math.max(0, Math.min(stone, matCap));
  next.lastMonth = {
    food: next.food - eco.food, wood: next.wood - eco.wood, stone: next.stone - eco.stone,
    authority: next.authority - eco.authority, spoiled,
  };
  if (!player) return next;
  const goals = checkGoals(next, world, tick);
  return pushEvents(goals.eco, [...events, ...goals.events]);
}
