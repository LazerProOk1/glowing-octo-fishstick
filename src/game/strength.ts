import type { Economy } from './economy';

export type DangerWord = 'muchStronger' | 'stronger' | 'equal' | 'weaker' | 'muchWeaker';

export function warriors(eco: Pick<Economy, 'provinces'>): number {
  const population = eco.provinces.reduce((sum, { pop }) => sum + pop, 0);
  return Math.floor(population * 15 / 100);
}

export function strengthHundredths(eco: Pick<Economy, 'provinces'>): number {
  return warriors(eco) * (100 + 5 * Math.min(eco.provinces.length, 10));
}

export function strength(eco: Pick<Economy, 'provinces'>): number {
  return strengthHundredths(eco) / 100;
}

export function dangerWord(tribeStrength: number, playerStrength: number): DangerWord {
  const own = Math.round(playerStrength * 100);
  const other = Math.round(tribeStrength * 100);
  if (own === 0) return other === 0 ? 'equal' : 'muchStronger';
  if (other * 2 >= own * 3) return 'muchStronger';
  if (other * 10 >= own * 11) return 'stronger';
  if (other * 10 > own * 9) return 'equal';
  if (other * 5 > own * 3) return 'weaker';
  return 'muchWeaker';
}
