import type { World } from '../sim/world/types';
import { dateOfTick } from './calendar';
import {
  AUTHORITY_CAP, authorityUpkeep, builtFoodCap, diseaseChance, DISEASE_CHANCE, famineOf, foodCap, FOOD_PER_PERSON,
  materialCap, monthlyFood, monthlyPop, report, starvationLosses, totalPop,
  type Economy, type ProvinceEco,
} from './economy';
import { findAuthority, hasFlint, spoilagePercent } from './finds';
import { seasonOfMonth, type Season } from './seasons';
import { WAY_SEASON_PERCENT } from './ways';

/**
 * One reason for a change. `key` names the reason (the UI picks the text); `detail` carries the
 * numbers the text needs. `n` counts provinces and is summed when lines are merged.
 */
export interface BreakdownLine {
  key: string;
  amount: number;
  detail?: Readonly<Record<string, number | string>>;
}

/** `total` is in hundredths (people for population) and equals the sum of `lines`. */
export interface BreakdownSection { total: number; lines: BreakdownLine[] }

export interface MonthBreakdown {
  season: Season;
  food: BreakdownSection;
  wood: BreakdownSection;
  stone: BreakdownSection;
  authority: BreakdownSection;
  population: BreakdownSection;
}

export interface ProvinceBreakdown {
  food: BreakdownSection;
  wood: BreakdownSection;
  stone: BreakdownSection;
}

type Parts = Record<'food' | 'wood' | 'stone', BreakdownLine[]>;

function merge(lines: readonly BreakdownLine[]): BreakdownLine[] {
  const merged = new Map<string, BreakdownLine>();
  for (const line of lines) {
    const id = `${line.key}:${line.detail?.way ?? ''}`;
    const old = merged.get(id);
    if (!old) {
      merged.set(id, line);
      continue;
    }
    const n = typeof old.detail?.n === 'number' && typeof line.detail?.n === 'number' ? old.detail.n + line.detail.n : undefined;
    merged.set(id, {
      key: line.key, amount: old.amount + line.amount,
      ...(old.detail ? { detail: n === undefined ? old.detail : { ...old.detail, n } } : {}),
    });
  }
  return [...merged.values()];
}

function section(lines: readonly BreakdownLine[]): BreakdownSection {
  const kept = merge(lines).filter(({ key, amount }) => amount !== 0 || key === 'way' || key === 'disease');
  return { total: kept.reduce((sum, { amount }) => sum + amount, 0), lines: kept };
}

/** Production lines of one province for the given season; they add up to its `report` numbers. */
function provinceParts(world: World, province: ProvinceEco, season: Season, flint: boolean): Parts & { eat: BreakdownLine } {
  const plain = { ...province, settling: 0, retrain: 0 };
  const actual = report(world, province, season, 0, flint);
  const full = report(world, plain, season, 0, flint);
  const noFlint = report(world, plain, season, 0, false);
  const settling = (province.settling ?? 0) > 0;
  const penalty = (amount: number): BreakdownLine => ({ key: settling ? 'settling' : 'retrain', amount, detail: { n: 1 } });
  const food: BreakdownLine[] = [];
  if (province.way !== null) {
    food.push({
      key: 'way', amount: full.produce.food,
      detail: { way: province.way, n: 1, percent: WAY_SEASON_PERCENT[province.way][season], season },
    });
  }
  food.push(penalty(actual.produce.food - full.produce.food));
  const material = (kind: 'wood' | 'stone'): BreakdownLine[] => [
    { key: 'work', amount: noFlint.produce[kind], detail: { n: 1 } },
    { key: 'flint', amount: full.produce[kind] - noFlint.produce[kind], detail: { n: 1 } },
    { key: 'settling', amount: actual.produce[kind] - full.produce[kind], detail: { n: 1 } },
  ];
  return {
    food, wood: material('wood'), stone: material('stone'),
    eat: { key: 'eat', amount: -actual.eat, detail: { people: province.pop } },
  };
}

/** What one province adds this month (the numbers of its «За месяц» card), by reason. */
export function provinceBreakdown(eco: Economy, world: World, id: number): ProvinceBreakdown | null {
  const province = eco.provinces.find((entry) => entry.id === id);
  if (!province) return null;
  const { eat, food, wood, stone } = provinceParts(world, province, eco.season, hasFlint(eco, world, id));
  return { food: section([...food, eat]), wood: section(wood), stone: section(stone) };
}

/** Why each stock will change at the next monthly update: the same numbers `stepEconomy` applies. */
export function monthBreakdown(eco: Economy, world: World, tick: number): MonthBreakdown {
  const season = seasonOfMonth(dateOfTick(tick).month % 12 + 1);
  const parts = eco.provinces.map((province) => provinceParts(world, province, season, hasFlint(eco, world, province.id)));
  const reports = eco.provinces.map((province) => report(world, province, season, 0, hasFlint(eco, world, province.id)));
  const population = totalPop(eco);
  const spoilage = spoilagePercent(eco, world);
  const protectedFood = builtFoodCap(eco);

  const { food: stored, spoiled } = monthlyFood(eco.food, reports, foodCap(eco), protectedFood, spoilage);
  const { shortfall, deaths } = famineOf(stored, population);
  const losses = starvationLosses(eco.provinces, deaths, population);
  const fed = stored > 0;
  let growth = 0;
  let crowd = 0;
  let crowded = 0;
  let risky = 0;
  const next: ProvinceEco[] = eco.provinces.map((province, i) => {
    const cap = reports[i]!.cap;
    const month = monthlyPop(province.pop - losses[i]!, province.carry, cap, fed);
    growth += month.growth;
    crowd += month.crowd;
    if (month.pop * 100 > cap * 90) crowded++;
    if (diseaseChance(month.pop, cap, season) > DISEASE_CHANCE.base) risky++;
    return {
      ...province, pop: month.pop,
      slots: province.slots.map((slot) => slot && slot.monthsLeft > 0 ? { ...slot, monthsLeft: slot.monthsLeft - 1 } : slot),
    };
  });
  const after: Economy = { ...eco, provinces: next };

  const sumKind = (kind: 'food' | 'wood' | 'stone'): BreakdownLine[] => parts.flatMap((entry) => entry[kind]);
  const foodBase = sumKind('food');
  const foodLines: BreakdownLine[] = [
    ...foodBase,
    { key: 'eat', amount: -population * FOOD_PER_PERSON, detail: { people: population } },
    { key: 'spoil', amount: -spoiled, detail: { percent: spoilage, protected: Math.floor(protectedFood / 100) } },
    { key: 'unmet', amount: shortfall > 0 ? -Math.min(0, stored) : 0, detail: { people: shortfall } },
  ];
  const foodBefore = foodLines.reduce((sum, { amount }) => sum + amount, 0);
  const foodTotal = Math.min(Math.max(0, stored), foodCap(after)) - eco.food;
  foodLines.push({ key: 'cap', amount: foodTotal - foodBefore });

  const materials = (kind: 'wood' | 'stone'): BreakdownSection => {
    const lines = sumKind(kind);
    const gained = eco[kind] + lines.reduce((sum, { amount }) => sum + amount, 0);
    const cap = materialCap(after);
    const kept = Math.max(Math.min(gained, cap), Math.min(eco[kind], gained));
    return section([...lines, { key: 'cap', amount: kept - gained, detail: { cap: Math.floor(cap / 100) } }]);
  };

  const income = population + findAuthority(eco, world) - authorityUpkeep(eco.provinces.length);
  const authority = Math.max(0, Math.min(AUTHORITY_CAP, eco.authority + income));
  const authorityLines: BreakdownLine[] = [
    { key: 'people', amount: population, detail: { people: population } },
    { key: 'finds', amount: findAuthority(eco, world) },
    { key: 'upkeep', amount: -authorityUpkeep(eco.provinces.length), detail: { provinces: eco.provinces.length } },
    { key: 'bound', amount: authority - eco.authority - income },
  ];

  const risk = Math.floor(Math.max(0, ...next.map(({ pop }, i) => diseaseChance(pop, reports[i]!.cap, season))) / 10);
  return {
    season,
    food: section(foodLines),
    wood: materials('wood'),
    stone: materials('stone'),
    authority: section(authorityLines),
    population: section([
      { key: 'growth', amount: growth },
      { key: 'crowd', amount: -crowd, detail: { n: crowded } },
      { key: 'starve', amount: -deaths },
      { key: 'disease', amount: 0, detail: { percent: risk, n: risky } },
    ]),
  };
}
