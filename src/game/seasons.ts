export type Season = 'winter' | 'spring' | 'summer' | 'autumn';

export const SEASON_FOOD_PERCENT: Record<Season, number> = {
  winter: 40,
  spring: 100,
  summer: 120,
  autumn: 130,
};

/** The same calendar season applies everywhere; months are numbered 1–12. */
export function seasonOfMonth(month: number): Season {
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}
