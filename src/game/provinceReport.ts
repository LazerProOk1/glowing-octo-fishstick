import type { World } from '../sim/world/types';
import { buildingDef } from './buildings';
import type { Economy, Flow, ProvinceEco } from './economy';
import { FLINT_PERCENT, hasFlint } from './finds';
import { productionPercent } from './governance';
import type { Season } from './seasons';
import { provinceModifiers } from './tech/economyEffects';
import { WAY_SEASON_PERCENT } from './ways';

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
/** Food workers are sized to feed everyone at the base yield, before seasonal or building changes. */
const FOOD_TARGET_PERCENT = 100;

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
