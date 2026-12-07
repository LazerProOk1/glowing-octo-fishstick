import { AUTHORITY_CAP, type Economy } from './economy';

export type FeastError = 'noFood' | 'noWood' | 'tooSoon';

export const FEAST_FOOD = 10_000;
export const FEAST_WOOD = 2_000;
export const FEAST_AUTHORITY = 500;
const COOLDOWN_MONTHS = 12;

/** Monthly updates left before the next feast is allowed; 0 means now. */
export function feastWait(eco: Economy): number {
  return Math.max(0, COOLDOWN_MONTHS - (eco.monthsRun - (eco.lastFeastMonth ?? -COOLDOWN_MONTHS)));
}

export function holdFeast(eco: Economy): Economy | FeastError {
  if (feastWait(eco) > 0) return 'tooSoon';
  if (eco.food < FEAST_FOOD) return 'noFood';
  if (eco.wood < FEAST_WOOD) return 'noWood';
  return {
    ...eco,
    food: eco.food - FEAST_FOOD,
    wood: eco.wood - FEAST_WOOD,
    authority: Math.min(AUTHORITY_CAP, eco.authority + FEAST_AUTHORITY),
    lastFeastMonth: eco.monthsRun,
  };
}
