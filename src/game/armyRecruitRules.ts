import type { Army, ArmyState } from './armies';
import { controlOf } from './governance';

export const MAX_PLAYER_ARMIES = 3;
export const MIN_RECRUIT_POP = 30;
export const WOOD_PER_WARRIOR = 100;
export const RECRUIT_SIZES = [10, 20, 30] as const;
export type RecruitSize = (typeof RECRUIT_SIZES)[number];
export type RecruitError = 'notOwn' | 'noPeople' | 'noWood' | 'limit' | 'control';

export function nextArmyId(armies: readonly Pick<Army, 'id'>[]): number {
  let maxId = 0;
  for (const army of armies) if (army.id > maxId) maxId = army.id;
  return maxId + 1;
}

export function recruitError(state: Pick<ArmyState, 'eco' | 'armies'>, province: number, size: RecruitSize): RecruitError | null {
  const owned = state.eco.provinces.find((entry) => entry.id === province);
  if (!owned) return 'notOwn';
  if (controlOf(owned) < 70) return 'control';
  if (owned.pop < MIN_RECRUIT_POP || owned.pop < size) return 'noPeople';
  if (state.eco.wood < size * WOOD_PER_WARRIOR) return 'noWood';
  if (state.armies.filter((army) => army.owner === 1).length >= MAX_PLAYER_ARMIES) return 'limit';
  return null;
}
