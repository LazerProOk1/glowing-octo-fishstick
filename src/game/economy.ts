import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import { buildingDef, slotCount, type BuildingId } from './buildings';
import { dateOfTick } from './calendar';
import { MAX_EVENTS, type GameEvent } from './events';
import { SEASON_FOOD_PERCENT, seasonOfMonth, type Season } from './seasons';

export { canBuild, startBuilding, type BuildError } from './buildings';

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
  /** Months of reduced production remaining after founding. */
  settling?: number;
  shortMonths?: never;
}

/** Resource changes in hundredths per month. */
export interface Flow {
  food: number;
  wood: number;
  stone: number;
}

export interface Economy {
  provinces: ProvinceEco[];
  food: number;
  wood: number;
  stone: number;
  authority: number;
  lastMonth: Flow & { authority: number };
  monthsRun: number;
  seed: string;
  season: Season;
  famineStreak: number;
  events: GameEvent[];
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

const FOOD_PER_PERSON = 100;
export const AUTHORITY_CAP = 10_000;
const TOWN_TIER_THRESHOLDS = [150, 400] as const;
/**
 * Food workers are sized to feed everyone at the base (spring) yield: summer and autumn give a
 * surplus, winter a deficit, the year is slightly short (seasons average 97.5%) — farms and
 * granaries are the answer, not an automatic stockpile. Was 110 in 1.2 (no winter then).
 */
const FOOD_TARGET_PERCENT = 100;
const DISEASE_CHANCE = { base: 10, crowded: 80, winter: 30 }; // Per thousand.
const DISEASE_DEATHS_PERCENT = 8;

export function currentSeason(tick: number): Season {
  return seasonOfMonth(dateOfTick(tick).month);
}

export function newEconomy(world: World, group: readonly number[]): Economy {
  return {
    provinces: group.map((id, i) => ({
      id, pop: i === 0 ? 120 : 50, carry: 0,
      slots: Array.from({ length: slotCount(world.provinces[id]!.cellCount) }, () => null),
    })),
    food: 30000,
    wood: 5000,
    stone: 0,
    authority: 1000,
    lastMonth: { food: 0, wood: 0, stone: 0, authority: 0 },
    monthsRun: 0,
    seed: world.params.seed,
    season: currentSeason(0),
    famineStreak: 0,
    events: [],
  };
}

export function pushEvents(eco: Economy, events: GameEvent[]): Economy {
  if (events.length === 0 && eco.events.length <= MAX_EVENTS) return eco;
  return { ...eco, events: [...eco.events, ...events].slice(-MAX_EVENTS) };
}

export function totalPop(eco: Economy): number {
  return eco.provinces.reduce((sum, { pop }) => sum + pop, 0);
}

/**
 * Wood and stone storage (hundredths): 300 + 2 per person, plus each built granary's food cap
 * (the granary is the tribe's store). Production over the cap is lost, so wood is spent on
 * buildings instead of piling up into meaningless numbers.
 */
export function materialCap(eco: Economy): number {
  return 30000 + 200 * totalPop(eco) + builtFoodCap(eco);
}

function builtFoodCap(eco: Economy): number {
  let cap = 0;
  for (const { slots } of eco.provinces) {
    for (const slot of slots) {
      if (slot?.monthsLeft === 0) cap += buildingDef(slot.building).foodCap;
    }
  }
  return cap;
}

export function foodCap(eco: Economy): number {
  return 50000 + 600 * totalPop(eco) + builtFoodCap(eco);
}

function report(world: World, { id, pop, slots, settling = 0 }: ProvinceEco, season: Season): ProvinceReport {
  const province = world.provinces[id]!;
  const economy = world.biomes.find((biome) => biome.id === province.biome)?.economy;
  const baseCap = Math.floor(province.cellCount * (economy?.capacity ?? 0) / 10);
  const foodYield = (economy?.food ?? 0) + (province.coastal || province.lakeside ? 20 : 0);
  const foodWorkers = foodYield === 0 ? pop : Math.min(pop, Math.ceil(pop * FOOD_TARGET_PERCENT / foodYield));
  const otherWorkers = pop - foodWorkers;
  const woodYield = economy?.wood ?? 0;
  const stoneYield = economy?.stone ?? 0;
  const otherYield = woodYield + stoneYield;
  const woodWorkers = otherYield === 0 ? 0 : Math.floor(otherWorkers * woodYield / otherYield);
  let foodPercent = SEASON_FOOD_PERCENT[season];
  let woodPercent = 100;
  let stonePercent = 100;
  let capacityPercent = 100;
  for (const slot of slots) {
    if (slot?.monthsLeft !== 0) continue;
    const def = buildingDef(slot.building);
    foodPercent += def.foodPercent;
    woodPercent += def.woodPercent;
    stonePercent += def.stonePercent;
    capacityPercent += def.capacityPercent;
  }
  const productionDivisor = settling > 0 ? 2 : 1;
  return {
    id,
    pop,
    cap: Math.floor(baseCap * capacityPercent / 100),
    foodWorkers,
    otherWorkers,
    produce: {
      food: Math.floor(foodWorkers * Math.floor(foodYield * foodPercent / 100) / productionDivisor),
      wood: Math.floor(woodWorkers * Math.floor(woodYield * woodPercent / 100) / productionDivisor),
      stone: Math.floor((otherWorkers - woodWorkers) * Math.floor(stoneYield * stonePercent / 100) / productionDivisor),
    },
    eat: pop * FOOD_PER_PERSON,
    season,
  };
}

export function provinceReport(eco: Economy, world: World, id: number): ProvinceReport | null {
  const province = eco.provinces.find((p) => p.id === id);
  return province ? report(world, province, eco.season) : null;
}

function starvationLosses(provinces: readonly ProvinceEco[], deaths: number, population: number): number[] {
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
export function stepEconomy(eco: Economy, world: World, tick: number): Economy {
  if (tick <= 0) return eco;
  const { day, month } = dateOfTick(tick);
  if (day !== 1) return eco;

  const season = seasonOfMonth(month);
  const reports = eco.provinces.map((province) => report(world, province, season));
  const events: GameEvent[] = [];
  let { food, wood, stone } = eco;
  for (const { produce, eat } of reports) {
    food += produce.food - eat;
    wood += produce.wood;
    stone += produce.stone;
  }

  food = Math.min(foodCap(eco), food);
  const population = totalPop(eco);
  const upkeep = 50 * Math.max(0, eco.provinces.length - 3);
  const authority = Math.max(0, Math.min(AUTHORITY_CAP, eco.authority + population - upkeep));
  const shortfall = food < 0 ? Math.ceil(-food / FOOD_PER_PERSON) : 0;
  const deaths = Math.min(population, Math.ceil(shortfall * 20 / 100));
  const losses = starvationLosses(eco.provinces, deaths, population);
  if (deaths > 0 && eco.famineStreak === 0) events.push({ kind: 'famine', tick, deaths });
  food = Math.max(0, food);

  const provinces = eco.provinces.map((province, i) => {
    const { id, settling = 0 } = province;
    let { pop, carry } = province;
    const { cap } = reports[i]!;
    pop -= losses[i]!;
    if (food > 0 && pop < cap) {
      const growth = pop * 15 * (cap - pop) + carry;
      const divisor = 1000 * cap;
      pop += Math.floor(growth / divisor);
      carry = growth % divisor;
    }
    if (pop > cap) pop -= Math.ceil(pop * 2 / 100);

    const chance = DISEASE_CHANCE.base
      + (pop * 100 > cap * 90 ? DISEASE_CHANCE.crowded : 0)
      + (season === 'winter' ? DISEASE_CHANCE.winter : 0);
    const draw = createRng(`${eco.seed}#d#${eco.monthsRun}#${id}`).int(0, 1000);
    if (draw < chance && pop > 0) {
      const deaths = Math.ceil(pop * DISEASE_DEATHS_PERCENT / 100);
      pop -= deaths;
      events.push({ kind: 'disease', tick, province: id, deaths });
    }
    return { ...province, pop, carry, ...(settling > 0 ? { settling: settling - 1 } : {}) };
  });

  for (const province of provinces) {
    if (!province.slots.some((slot) => slot && slot.monthsLeft > 0)) continue;
    province.slots = province.slots.map((slot) => {
      if (!slot || slot.monthsLeft === 0) return slot;
      const monthsLeft = slot.monthsLeft - 1;
      if (monthsLeft === 0) events.push({ kind: 'built', tick, province: province.id, building: slot.building });
      return { ...slot, monthsLeft };
    });
  }
  for (const [i, { id, pop }] of provinces.entries()) {
    const tier = townTier(pop);
    if (tier !== 1 && tier > townTier(eco.provinces[i]!.pop)) {
      events.push({ kind: 'townGrew', tick, province: id, tier });
    }
  }
  if (month === 12) events.push({ kind: 'winterStarts', tick });
  if (month === 3) events.push({ kind: 'springStarts', tick });

  const next: Economy = {
    ...eco, provinces, food, wood, stone, authority, season,
    monthsRun: eco.monthsRun + 1,
    famineStreak: shortfall > 0 ? eco.famineStreak + 1 : 0,
  };
  // Decline can lower storage capacity below the food kept earlier in the month.
  next.food = Math.min(food, foodCap(next));
  const matCap = materialCap(next);
  next.wood = Math.max(Math.min(wood, matCap), Math.min(eco.wood, wood));
  next.stone = Math.max(Math.min(stone, matCap), Math.min(eco.stone, stone));
  next.lastMonth = {
    food: next.food - eco.food, wood: next.wood - eco.wood, stone: next.stone - eco.stone,
    authority: next.authority - eco.authority,
  };
  return pushEvents(next, events);
}
