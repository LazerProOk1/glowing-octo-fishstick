import type { Army, ArmyState } from './armies';
import { mergeOrigins } from './armyOrigins';

export function armyNumber(army: Pick<Army, 'id' | 'num'>): number {
  return army.num ?? army.id;
}

export function nextOwnerNumber(armies: readonly Army[], owner: number): number {
  let max = 0;
  for (const army of armies) if (army.owner === owner) max = Math.max(max, armyNumber(army));
  return max + 1;
}

export type MergeError = 'noGroup' | 'inBattle' | 'gathering';

function mergeCandidates(armies: readonly Army[], province: number): Army[] {
  return armies.filter((army) => army.owner === 1 && army.kind !== 'militia' && army.province === province);
}

/** Why the player's armies standing in `province` cannot be merged, or null when they can. */
export function mergeError(state: Pick<ArmyState, 'armies'>, province: number): MergeError | null {
  const group = mergeCandidates(state.armies, province);
  if (group.length < 2) return 'noGroup';
  if (group.some((army) => army.battle !== null)) return 'inBattle';
  if (group.some((army) => (army.gatherDays ?? 0) > 0)) return 'gathering';
  return null;
}

/** Merges every player army in `province` into the one with the lowest id; warriors sum up. */
export function mergeArmies<T extends ArmyState>(state: T, province: number): T | MergeError {
  const error = mergeError(state, province);
  if (error !== null) return error;
  const group = mergeCandidates(state.armies, province).sort((a, b) => a.id - b.id);
  const [keep] = group as [Army, ...Army[]];
  const merged: Army = {
    ...keep,
    recruitmentOriginCounts: mergeOrigins(group),
    warriors: group.reduce((sum, army) => sum + army.warriors, 0),
    startWarriors: group.reduce((sum, army) => sum + army.startWarriors, 0),
    task: 'defend',
    target: null,
    path: [],
    daysLeft: 0,
    occupyDays: Math.max(...group.map((army) => army.occupyDays)),
  };
  if (group.some((army) => army.attrition === true)) merged.attrition = true;
  const dropped = new Set(group.map((army) => army.id));
  return {
    ...state,
    armies: state.armies.flatMap((army) => army.id === keep.id ? [merged] : dropped.has(army.id) ? [] : [army]),
  };
}
