import type { ProvinceEco } from './economy';
import type { Season } from './seasons';

const FOOD_PER_PERSON = 100; // Mirrors economy.ts; a value import would be circular.

export const DISEASE_CHANCE = { base: 5, crowded: 60, winter: 20, cold: 20 }; // Per thousand.
const GROWTH_PER_MILLE = 8;
const WELL_FED_GROWTH_PER_MILLE = 14;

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

