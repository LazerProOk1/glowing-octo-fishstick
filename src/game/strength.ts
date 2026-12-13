import type { Economy } from './economy';
import type { Army } from './armies';
import { combatPower } from './militia';
import { LEVY_PERCENT } from './manpower';

export type DangerWord = 'muchStronger' | 'stronger' | 'equal' | 'weaker' | 'muchWeaker';

/** Able fighters: army warriors (1.0×) plus 10% of settlement population (militia). */
export function warriors(eco: Pick<Economy, 'provinces'>, armyWarriors = 0): number {
  const population = eco.provinces.reduce((sum, { pop }) => sum + pop, 0);
  return armyWarriors + Math.floor(population * 10 / 100);
}

/** Shared national levy percentage. */
export { LEVY_PERCENT };

export function levy(eco: Pick<Economy, 'provinces'>): number {
  return Math.floor(eco.provinces.reduce((sum, { pop }) => sum + pop, 0) * LEVY_PERCENT / 100);
}

export interface Muster {
  ready: number;
  gathering: number;
}

export function musterByOwner(
  armies: readonly { owner: number; warriors: number; gatherDays?: number }[],
): Map<number, Muster> {
  const counts = new Map<number, Muster>();
  for (const { owner, warriors: count, gatherDays } of armies) {
    const muster = counts.get(owner) ?? { ready: 0, gathering: 0 };
    if ((gatherDays ?? 0) > 0) muster.gathering += count;
    else muster.ready += count;
    counts.set(owner, muster);
  }
  return counts;
}

export function strengthHundredths(eco: Pick<Economy, 'provinces'>, armyWarriors = 0): number {
  return warriors(eco, armyWarriors) * (100 + 5 * Math.min(eco.provinces.length, 10));
}

export function strength(eco: Pick<Economy, 'provinces'>, armyWarriors = 0): number {
  return strengthHundredths(eco, armyWarriors) / 100;
}

export function armyWarriorsByOwner(armies: readonly { owner: number; warriors: number }[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const { owner, warriors: count } of armies) {
    counts.set(owner, (counts.get(owner) ?? 0) + count);
  }
  return counts;
}

export function readyWarriorsByOwner(armies: readonly Army[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const army of armies) counts.set(army.owner, (counts.get(army.owner) ?? 0) + combatPower(army));
  for (const [owner, power] of counts) counts.set(owner, Math.floor(power / 100));
  return counts;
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

/** Shared readiness estimate for military and diplomatic displays; excludes unfinished formations. */
export function readinessStrength(eco: Pick<Economy, 'provinces'>, armies: readonly Army[], owner: number): number {
  return strength(eco, readyWarriorsByOwner(armies).get(owner) ?? 0);
}
