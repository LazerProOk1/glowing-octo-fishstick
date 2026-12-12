import { authorityCap, type Economy } from './economy';

export type FeastError = 'noFood' | 'noWood' | 'tooSoon' | 'noAuthorityRoom';

export const FEAST_FOOD = 10_000;
export const FEAST_WOOD = 3_000;
export const FEAST_AUTHORITY = 600;
export const FEAST_COOLDOWN_MONTHS = 6;

/** Monthly updates left before the next feast is allowed; 0 means now. */
export function feastWait(eco: Economy): number {
  if (eco.lastFeastMonth === undefined) return 0;
  return Math.max(0, FEAST_COOLDOWN_MONTHS - (eco.monthsRun - eco.lastFeastMonth));
}

/** Potential authority gain, in hundredths, if the feast can go ahead. */
export function feastAuthorityGain(eco: Economy): number {
  return Math.max(0, Math.min(FEAST_AUTHORITY, authorityCap(eco) - eco.authority));
}

export function feastError(eco: Economy): FeastError | null {
  if (feastAuthorityGain(eco) === 0) return 'noAuthorityRoom';
  if (feastWait(eco) > 0) return 'tooSoon';
  if (eco.food < FEAST_FOOD) return 'noFood';
  if (eco.wood < FEAST_WOOD) return 'noWood';
  return null;
}

export function holdFeast(eco: Economy): Economy | FeastError {
  const error = feastError(eco);
  if (error !== null) return error;
  return {
    ...eco,
    food: eco.food - FEAST_FOOD,
    wood: eco.wood - FEAST_WOOD,
    authority: eco.authority + feastAuthorityGain(eco),
    lastFeastMonth: eco.monthsRun,
  };
}
