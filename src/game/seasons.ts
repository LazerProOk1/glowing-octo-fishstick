export type Season = 'winter' | 'spring' | 'summer' | 'autumn';

/** The same calendar season applies everywhere; months are numbered 1–12. */
export function seasonOfMonth(month: number): Season {
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}
