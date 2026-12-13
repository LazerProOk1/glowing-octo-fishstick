import { otherMilitaryPeople } from './manpower';
import type { World } from '../sim/world/types';
import { buildingDef } from './buildings';
import { dateOfTick } from './calendar';
import { governance, governanceUpkeep } from './governance';
import {
  authorityCap, builtFoodCap, diseaseChance, DISEASE_CHANCE, famineOf, foodCap, FOOD_PER_PERSON,
  isWellFed, materialCap, monthlyAuthority, monthlyFood, monthlyPop, localPopulationAuthority, report, shrineAuthority,
  starvationLosses, totalPop, winterFirewood,
  type Economy, type ProvinceEco, type ProvinceReport,
} from './economy';
import { findAuthority, hasFlint } from './finds';
import { economyModifiers, economySpoilage, prestigeResearchIncome, provinceModifiers } from './tech/economyEffects';
import { applyMigration } from './migration';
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
  const kept = merge(lines).filter(({ key, amount }) => amount !== 0 || key === 'way' || key === 'disease' || key === 'cold');
  return { total: kept.reduce((sum, { amount }) => sum + amount, 0), lines: kept };
}

/** Production lines of one province for the given season; they add up to its `report` numbers. */
function provinceParts(
  world: World, province: ProvinceEco, season: Season, flint: boolean, unrest: boolean, eco: Economy,
): Parts & { eat: BreakdownLine; actual: ProvinceReport } {
  const loyal = { ...province, control: 100 };
  const plain = { ...loyal, settling: 0, retrain: 0 };
  const calm = report(world, loyal, season, 0, flint);
  const controlled = report(world, province, season, 0, flint);
  const beforeResearch = unrest ? report(world, province, season, 0, flint, true) : controlled;
  const actual = report(world, province, season, 0, flint, unrest, provinceModifiers(eco, world, province));
  const technologyLine = (kind: keyof Parts): BreakdownLine => ({ key: 'research', amount: actual.produce[kind] - beforeResearch.produce[kind] });
  const full = report(world, plain, season, 0, flint);
  const noFlint = report(world, plain, season, 0, false);
  const stoneYield = world.biomes.find(({ id }) => id === world.provinces[province.id]!.biome)?.economy?.stone ?? 0;
  const quarryAmount = stoneYield > 0
    ? province.slots.reduce((sum, slot) => sum + (slot?.monthsLeft === 0 ? buildingDef(slot.building).stoneFlat : 0), 0)
    : 0;
  const settling = (province.settling ?? 0) > 0;
  const penalty = (amount: number): BreakdownLine => ({ key: settling ? 'settling' : 'retrain', amount, detail: { n: 1 } });
  const food: BreakdownLine[] = [];
  if (province.way !== null) {
    food.push({
      key: 'way', amount: full.produce.food,
      detail: { way: province.way, n: 1, percent: WAY_SEASON_PERCENT[province.way][season], season },
    });
  }
  const unrestLine = (kind: keyof Parts): BreakdownLine => ({
    key: 'unrest', amount: beforeResearch.produce[kind] - controlled.produce[kind], detail: { percent: kind === 'food' ? 10 : 20 },
  });
  const controlLine = (kind: keyof Parts): BreakdownLine => ({ key: 'control', amount: controlled.produce[kind] - calm.produce[kind] });
  food.push(penalty(calm.produce.food - full.produce.food), controlLine('food'), unrestLine('food'), technologyLine('food'));
  const material = (kind: 'wood' | 'stone'): BreakdownLine[] => [
    { key: 'work', amount: noFlint.produce[kind] - (kind === 'stone' ? quarryAmount : 0), detail: { n: 1 } },
    ...(kind === 'stone' ? [{ key: 'quarry', amount: quarryAmount }] : []),
    { key: 'flint', amount: full.produce[kind] - noFlint.produce[kind], detail: { n: 1 } },
    { key: 'settling', amount: calm.produce[kind] - full.produce[kind], detail: { n: 1 } },
    controlLine(kind), unrestLine(kind), technologyLine(kind),
  ];
  return {
    food, wood: material('wood'), stone: material('stone'), actual,
    eat: { key: 'eat', amount: -actual.eat, detail: { people: province.pop } },
  };
}

/** What one province adds this month (the numbers of its «За месяц» card), by reason. */
export function provinceBreakdown(eco: Economy, world: World, id: number): ProvinceBreakdown | null {
  const province = eco.provinces.find((entry) => entry.id === id);
  if (!province) return null;
  const { eat, food, wood, stone } = provinceParts(world, province, eco.season, hasFlint(eco, world, id), eco.unrest ?? false, eco);
  return { food: section([...food, eat]), wood: section(wood), stone: section(stone) };
}

/** Why each stock will change at the next monthly update: the same numbers `stepEconomy` applies. */
export function monthBreakdown(eco: Economy, world: World, tick: number, armyWarriors = 0): MonthBreakdown {
  const season = seasonOfMonth(dateOfTick(tick).month % 12 + 1);
  const rawAuthority = monthlyAuthority(eco, world);
  const unrest = rawAuthority < 0;
  const parts = eco.provinces.map((province) => provinceParts(world, province, season, hasFlint(eco, world, province.id), unrest, eco));
  const reports = parts.map(({ actual }) => actual);
  const population = totalPop(eco);
  const spoilage = economySpoilage(eco, world);
  const mods = economyModifiers(eco);
  const protectedFood = builtFoodCap(eco);

  const militaryPeople = armyWarriors + otherMilitaryPeople(eco);
  const armyFood = militaryPeople * FOOD_PER_PERSON;
  const { food: stored, spoiled } = monthlyFood(eco.food, reports, foodCap(eco), protectedFood, spoilage, armyFood);
  const { shortfall, deaths } = famineOf(stored, population);
  const losses = starvationLosses(eco.provinces, deaths, population);
  const fed = stored > 0;
  const wellFed = isWellFed(eco);
  const sumKind = (kind: 'food' | 'wood' | 'stone'): BreakdownLine[] => parts.flatMap((entry) => entry[kind]);
  const woodBase = sumKind('wood');
  const availableWood = eco.wood + woodBase.reduce((sum, { amount }) => sum + amount, 0);
  const firewood = Math.floor(winterFirewood(season, population) * (100 + mods.winterFirewood) / 100);
  const riskChance = (pop: number, cap: number): number => Math.floor(diseaseChance(pop, cap, season, cold) * (100 + mods.diseaseChance) / 100);
  const cold = firewood > availableWood;
  const burnedWood = Math.min(availableWood, firewood);
  let growth = 0;
  let plenty = 0;
  let crowd = 0;
  let crowded = 0;
  let risky = 0;
  const next: ProvinceEco[] = eco.provinces.map((province, i) => {
    const cap = reports[i]!.cap;
    const start = province.pop - losses[i]!;
    const month = monthlyPop(start, province.carry, cap, fed, wellFed);
    const baseGrowth = wellFed ? monthlyPop(start, province.carry, cap, fed, false).growth : month.growth;
    growth += baseGrowth;
    plenty += month.growth - baseGrowth;
    crowd += month.crowd;
    if (month.crowd > 0) crowded++;
    if (riskChance(month.pop, cap) > Math.floor(DISEASE_CHANCE.base * (100 + mods.diseaseChance) / 100)) risky++;
    return {
      ...province, pop: month.pop,
      slots: province.slots.map((slot) => slot && slot.monthsLeft > 0 ? { ...slot, monthsLeft: slot.monthsLeft - 1 } : slot),
    };
  });
  const risk = Math.floor(Math.max(0, ...next.map(({ pop }, i) => riskChance(pop, reports[i]!.cap))) / 10);
  // Disease is a risk note, not part of this projection; project migration after ordinary growth.
  applyMigration(world, next, reports);
  const after: Economy = { ...eco, provinces: next };

  const foodBase = sumKind('food');
  const foodLines: BreakdownLine[] = [
    ...foodBase,
    { key: 'eat', amount: -population * FOOD_PER_PERSON, detail: { people: population } },
    { key: 'armyEat', amount: -armyFood, detail: { people: militaryPeople } },
    { key: 'spoil', amount: -spoiled, detail: { percent: spoilage, protected: Math.floor(protectedFood / 100) } },
    { key: 'unmet', amount: shortfall > 0 ? -Math.min(0, stored) : 0, detail: { people: shortfall } },
  ];
  const foodBefore = foodLines.reduce((sum, { amount }) => sum + amount, 0);
  const foodTotal = Math.min(Math.max(0, stored), foodCap(after)) - eco.food;
  foodLines.push({ key: 'cap', amount: foodTotal - foodBefore });

  const materials = (kind: 'wood' | 'stone'): BreakdownSection => {
    const lines = kind === 'wood'
      ? [...woodBase, ...(burnedWood > 0 ? [{ key: 'firewood', amount: -burnedWood }] : [])]
      : sumKind(kind);
    const gained = eco[kind] + lines.reduce((sum, { amount }) => sum + amount, 0);
    const cap = materialCap(after);
    const kept = Math.max(0, Math.min(gained, cap));
    return section([...lines, { key: 'cap', amount: kept - gained, detail: { cap: Math.floor(cap / 100) } }]);
  };

  const shrineCount = eco.provinces.reduce((n, { slots }) =>
    n + slots.filter((slot) => slot?.monthsLeft === 0 && buildingDef(slot.building).authority > 0).length, 0);
  const g = governance(eco, world);
  const authorityLines: BreakdownLine[] = [
    { key: 'people', amount: localPopulationAuthority(eco), detail: { people: population } },
    { key: 'finds', amount: findAuthority(eco, world) },
    { key: 'shrines', amount: shrineAuthority(eco), detail: { n: shrineCount } },
    { key: 'upkeep', amount: -governanceUpkeep(eco, world, false), detail: { burden: g.burden, capacity: g.capacity } },
    { key: 'research', amount: Math.floor(localPopulationAuthority(eco) * (100 + mods.populationAuthority) / 100) - localPopulationAuthority(eco)
      + prestigeResearchIncome(eco, world) + governanceUpkeep(eco, world, false) - governanceUpkeep(eco, world) },
    { key: 'unrestAuthority', amount: Math.max(0, -rawAuthority) },
    { key: 'bound', amount: Math.min(0, authorityCap(eco) - rawAuthority) },
  ];

  // Internal moves cancel out for the tribe.
  const movedIn = next.reduce((sum, { moved = 0 }) => sum + Math.max(0, moved), 0);
  const movedOut = next.reduce((sum, { moved = 0 }) => sum + Math.min(0, moved), 0);
  return {
    season,
    food: section(foodLines),
    wood: materials('wood'),
    stone: materials('stone'),
    authority: section(authorityLines),
    population: section([
      { key: 'growth', amount: growth },
      { key: 'plenty', amount: plenty },
      { key: 'crowd', amount: -crowd, detail: { n: crowded } },
      { key: 'starve', amount: -deaths },
      { key: 'movedIn', amount: movedIn },
      { key: 'movedOut', amount: movedOut },
      ...(cold ? [{ key: 'cold', amount: 0 }] : []),
      { key: 'disease', amount: 0, detail: { percent: risk, n: risky } },
    ]),
  };
}
