/** Game calendar: 365-day years, fixed month lengths, no leap years. Tick 0 = 1 March 3000 BC. */

export const START_YEAR = -3000;

export interface GameDate {
  day: number;
  /** 1..12 */
  month: number;
  /** BC is negative, there is no year 0: ... -2, -1, 1, 2 ... */
  year: number;
}

export const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
export const YEAR_DAYS = 365;
/** Days from 1 January to 1 March. */
export const START_DAY_OF_YEAR = 59;

export function dateOfTick(tick: number): GameDate {
  const total = tick + START_DAY_OF_YEAR;
  const yearIndex = Math.floor(total / YEAR_DAYS);
  let rest = total - yearIndex * YEAR_DAYS;
  let month = 1;
  for (const len of MONTH_DAYS) {
    if (rest < len) break;
    rest -= len;
    month++;
  }
  const y = START_YEAR + yearIndex;
  return { day: rest + 1, month, year: y >= 0 ? y + 1 : y };
}

/**
 * How deep in winter a day is, 0..1, for the map look: 1 from 21 December to 30 January
 * (±20 days around 10 January), fading to 0 at ±48 days (late November, 27 February), so the
 * 1 March start is snow-free. Display only, not game rules.
 */
export function winterness(tick: number): number {
  const dayOfYear = (tick + START_DAY_OF_YEAR) % YEAR_DAYS;
  const d = Math.abs(dayOfYear - 9);
  const dist = Math.min(d, YEAR_DAYS - d);
  const t = Math.min(1, Math.max(0, (dist - 20) / 28));
  return 1 - t * t * (3 - 2 * t);
}
