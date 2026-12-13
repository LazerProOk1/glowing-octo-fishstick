import type { Way } from '../content/biomes/types';
import { intWithPrefix } from '../sim/rng';
import type { World } from '../sim/world/types';
import type { ReturningWarriors } from './armies';
import type { RelocationGroup } from './relocation';
import type { MusterOrder } from './recruitment';
import { otherMilitaryPeople } from './manpower';
import { buildingDef, expandSlots, slotCount, type BuildingId } from './buildings';
import { dateOfTick } from './calendar';
import { stepConstruction, type BuildOrder } from './construction';
import type { ChoiceMonths, PendingChoice } from './choices';
import { governanceUpkeep, productionPercent, updateControl } from './governance';
import { MAX_EVENTS, type GameEvent } from './events';
import { findAuthority, FLINT_PERCENT, hasFlint } from './finds';
import { checkGoals, type GoalId } from './goals';
import { applyMigration } from './migration';
import { diseaseChance, famineOf, monthlyPop, starvationLosses } from './populationGrowth';
export { diseaseChance, DISEASE_CHANCE, famineOf, growthTenths, monthlyPop, starvationLosses } from './populationGrowth';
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
  control?: number;
  lastMilitiaTick?: number;
  lowControlMonths?: number;
  lastControlActionTick?: number;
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
  constructionQueue?: BuildOrder[];
  provinces: ProvinceEco[];
  capitalId?: number;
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
  musterOrders?: MusterOrder[];
  nextMusterId?: number;
  relocationGroups?: RelocationGroup[];
  nextRelocationId?: number;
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
/** @deprecated Legacy count-only estimate; use governanceUpkeep for live decisions. */
export function authorityUpkeep(provinces: number): number {
  const extra = Math.max(0, provinces - 3);
  return 30 * extra + 5 * extra * extra;
}
const TOWN_TIER_THRESHOLDS = [60, 150] as const;
const START_POP = [90, 40, 30] as const;
/** Food workers are sized to feed everyone at the base yield, before seasonal or building changes. */
const FOOD_TARGET_PERCENT = 100;
const DISEASE_DEATHS_PERCENT = 8;

export function currentSeason(tick: number): Season {
  return seasonOfMonth(dateOfTick(tick).month);
}

export function newEconomy(world: World, group: readonly number[]): Economy {
  return {
    ...(group[0] === undefined ? {} : { capitalId: group[0] }),
    provinces: group.map((id, i) => {
      const pop = START_POP[i] ?? 30;
      return {
        id, pop, carry: 0, control: 100, way: defaultWay(world, id),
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
  for (const province of eco.provinces) {
    for (const slot of province.slots) {
      if (slot?.monthsLeft !== 0) continue;
      const base = buildingDef(slot.building).authority;
      if (base > 0) income += Math.floor(base * productionPercent(province) / (100 * ++count));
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

/** Population authority where each province counts at its control production percent. */
export function localPopulationAuthority(eco: Economy): number {
  return Math.floor(eco.provinces.reduce((n, p) => n + p.pop * productionPercent(p), 0) * 3 / 200);
}

/** Closing authority balance before storage bounds or rewards. */
export function monthlyAuthority(eco: Economy, world: World): number {
  const mods = economyModifiers(eco);
  return eco.authority + Math.floor(localPopulationAuthority(eco) * (100 + mods.populationAuthority) / 100)
    + findAuthority(eco, world) + prestigeResearchIncome(eco, world) + shrineAuthority(eco) - governanceUpkeep(eco, world);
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
  const control = productionPercent(provinceEco);
  produce.food = Math.floor(produce.food * control / 100);
  produce.wood = Math.floor(produce.wood * control / 100);
  produce.stone = Math.floor(produce.stone * control / 100);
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
  const extraEat = (armyWarriors + otherMilitaryPeople(eco)) * FOOD_PER_PERSON;
  const path: number[] = [];
  // Flint and research modifiers do not depend on the month: evaluate them once per province.
  const flint = eco.provinces.map((province) => hasFlint(eco, world, province.id));
  const research = eco.provinces.map((province) => provinceModifiers(eco, world, province));
  // Without a running settle/retrain timer a report depends only on season and unrest: reuse it.
  const steady = new Map<string, ProvinceReport[]>();
  for (let elapsed = 0; elapsed < months; elapsed++) {
    const season = seasonOfMonth((month + elapsed) % 12 + 1);
    authority += authorityChange;
    const unrest = authority < 0;
    authority = Math.max(0, Math.min(authCap, authority));
    const known = steady.get(`${season}${unrest}`) ?? [];
    steady.set(`${season}${unrest}`, known);
    const reports = eco.provinces.map((province, i) => (province.settling ?? 0) > elapsed || (province.retrain ?? 0) > elapsed
      ? report(world, province, season, elapsed, flint[i]!, unrest, research[i]!)
      : (known[i] ??= report(world, province, season, elapsed, flint[i]!, unrest, research[i]!)));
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

function townTier(pop: number): 1 | 2 | 3 {
  return pop >= TOWN_TIER_THRESHOLDS[1] ? 3 : pop >= TOWN_TIER_THRESHOLDS[0] ? 2 : 1;
}

/** Daily construction; production runs only on day 1 after tick 0. */
export function stepEconomy(
  eco: Economy, world: World, tick: number, player = true, armyWarriors = 0, growthBonus = 0, contested?: ReadonlySet<number>,
): Economy {
  if (tick <= 0) return eco;
  const { day, month } = dateOfTick(tick);
  if (day !== 1) return stepConstruction(eco, tick, player, contested);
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
    eco.food, reports, foodCap(eco), builtFoodCap(eco), economySpoilage(eco, world), (armyWarriors + otherMilitaryPeople(eco)) * FOOD_PER_PERSON,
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

  const diseaseDraw = intWithPrefix(`${eco.seed}#d#${eco.monthsRun}#`);
  const provinces = eco.provinces.map((province, i) => {
    const { id, settling = 0, retrain = 0 } = province;
    let { pop, carry } = province;
    const { cap } = reports[i]!;
    ({ pop, carry } = monthlyPop(pop - losses[i]!, carry, cap, food > 0, wellFed, growthBonus));

    const chance = Math.floor(diseaseChance(pop, cap, season, cold) * (100 + modifiers.diseaseChance) / 100);
    const draw = diseaseDraw(`${id}`, 0, 1000);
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
    province.slots = province.slots.map((slot, index) => {
      if (!slot || slot.monthsLeft === 0 || eco.constructionQueue?.some(o => o.province === province.id && o.slot === index)) return slot;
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

  const controlled = updateControl(eco, world, unrest, shortfall > 0, contested);
  const controls = new Map(controlled.provinces.map(p => [p.id, p]));
  const next: Economy = {
    ...controlled, provinces: provinces.map(p => {
      const updated = controls.get(p.id)!;
      return { ...p, control: updated.control, ...(updated.lowControlMonths === undefined ? {} : { lowControlMonths: updated.lowControlMonths }) };
    }), food, wood, stone, authority, unrest, season,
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
  if (!player) return stepConstruction(next, tick, false, contested);
  for (const p of next.provinces) {
    const before = eco.provinces.find(q => q.id === p.id)!;
    if ((before.control ?? 100) >= 20 && (p.control ?? 100) < 20) events.push({ kind: 'controlWarning', tick, province: p.id });
  }
  const goals = checkGoals(next, world, tick);
  return stepConstruction(pushEvents(goals.eco, [...events, ...goals.events]), tick, true, contested);
}
