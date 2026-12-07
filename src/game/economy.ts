import type { World } from '../sim/world/types';
import { dateOfTick } from './calendar';

export interface ProvinceEco {
  id: number;
  pop: number;
  /** Growth remainder in units of 1 / (1000 * capacity). */
  carry: number;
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
  lastMonth: Flow;
  monthsRun: number;
}

export interface ProvinceReport {
  id: number;
  pop: number;
  cap: number;
  foodWorkers: number;
  otherWorkers: number;
  produce: Flow;
  eat: number;
}

const FOOD_PER_PERSON = 100;

export function newEconomy(_world: World, group: readonly number[]): Economy {
  return {
    provinces: group.map((id, i) => ({ id, pop: i === 0 ? 120 : 50, carry: 0 })),
    food: 30000,
    wood: 5000,
    stone: 0,
    lastMonth: { food: 0, wood: 0, stone: 0 },
    monthsRun: 0,
  };
}

export function totalPop(eco: Economy): number {
  return eco.provinces.reduce((sum, { pop }) => sum + pop, 0);
}

export function foodCap(eco: Economy): number {
  return 50000 + 600 * totalPop(eco);
}

function report(world: World, { id, pop }: ProvinceEco): ProvinceReport {
  const province = world.provinces[id]!;
  const economy = world.biomes.find((biome) => biome.id === province.biome)?.economy;
  const cap = Math.floor(province.cellCount * (economy?.capacity ?? 0) / 10);
  const foodYield = (economy?.food ?? 0) + (province.coastal || province.lakeside ? 20 : 0);
  const foodWorkers = foodYield === 0 ? pop : Math.min(pop, Math.ceil(pop * 110 / foodYield));
  const otherWorkers = pop - foodWorkers;
  const woodYield = economy?.wood ?? 0;
  const stoneYield = economy?.stone ?? 0;
  const otherYield = woodYield + stoneYield;
  const woodWorkers = otherYield === 0 ? 0 : Math.floor(otherWorkers * woodYield / otherYield);
  return {
    id,
    pop,
    cap,
    foodWorkers,
    otherWorkers,
    produce: {
      food: foodWorkers * foodYield,
      wood: woodWorkers * woodYield,
      stone: (otherWorkers - woodWorkers) * stoneYield,
    },
    eat: pop * FOOD_PER_PERSON,
  };
}

export function provinceReport(eco: Economy, world: World, id: number): ProvinceReport | null {
  const province = eco.provinces.find((p) => p.id === id);
  return province ? report(world, province) : null;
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

/** Runs one month on day 1 after tick 0, leaving the input untouched. */
export function stepEconomy(eco: Economy, world: World, tick: number): Economy {
  if (tick <= 0 || dateOfTick(tick).day !== 1) return eco;

  const reports = eco.provinces.map((province) => report(world, province));
  let { food, wood, stone } = eco;
  for (const { produce, eat } of reports) {
    food += produce.food - eat;
    wood += produce.wood;
    stone += produce.stone;
  }

  food = Math.min(foodCap(eco), food);
  const population = totalPop(eco);
  const shortfall = food < 0 ? Math.ceil(-food / FOOD_PER_PERSON) : 0;
  const deaths = Math.min(population, Math.ceil(shortfall * 20 / 100));
  const losses = starvationLosses(eco.provinces, deaths, population);
  food = Math.max(0, food);

  const provinces = eco.provinces.map(({ id, pop, carry }, i) => {
    const { cap } = reports[i]!;
    pop -= losses[i]!;
    if (food > 0 && pop < cap) {
      const growth = pop * 15 * (cap - pop) + carry;
      const divisor = 1000 * cap;
      pop += Math.floor(growth / divisor);
      carry = growth % divisor;
    }
    if (pop > cap) pop -= Math.ceil(pop * 2 / 100);
    return { id, pop, carry };
  });

  const next: Economy = { provinces, food, wood, stone, lastMonth: eco.lastMonth, monthsRun: eco.monthsRun + 1 };
  // Decline can lower storage capacity below the food kept earlier in the month.
  next.food = Math.min(food, foodCap(next));
  next.lastMonth = { food: next.food - eco.food, wood: wood - eco.wood, stone: stone - eco.stone };
  return next;
}
