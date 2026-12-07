import { AUTHORITY_CAP, type Economy } from './economy';

export type FeastError = 'noFood' | 'noWood' | 'tooSoon';

const FOOD_COST = 10_000;
const WOOD_COST = 2_000;
const AUTHORITY_GAIN = 500;
const COOLDOWN_MONTHS = 12;

export function holdFeast(eco: Economy): Economy | FeastError {
  if (eco.monthsRun - (eco.lastFeastMonth ?? -COOLDOWN_MONTHS) < COOLDOWN_MONTHS) return 'tooSoon';
  if (eco.food < FOOD_COST) return 'noFood';
  if (eco.wood < WOOD_COST) return 'noWood';
  return {
    ...eco,
    food: eco.food - FOOD_COST,
    wood: eco.wood - WOOD_COST,
    authority: Math.min(AUTHORITY_CAP, eco.authority + AUTHORITY_GAIN),
    lastFeastMonth: eco.monthsRun,
  };
}
