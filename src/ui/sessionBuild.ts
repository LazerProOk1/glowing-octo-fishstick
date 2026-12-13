import type { BuildingId } from '../game/buildings';
import { cancelConstruction, moveConstruction, queueBuilding } from '../game/construction';
import type { Economy } from '../game/economy';
import { t } from '../i18n/ru';
import type { BuildState } from './constructionModel';

export type BuildCommand =
  | { kind: 'place'; province: number; slot: number; building: BuildingId }
  | { kind: 'move'; id: number; index: number }
  | { kind: 'cancel'; id: number };
export interface BuildHost {
  state(): BuildState | null;
  command(action: BuildCommand): string | null;
  marks(marks: Uint8Array | null): void;
  hover(id: number | null): void;
  locate(id: number): void;
  selectedProvince?(): number | null;
  updateInfo?(): void;
}

/** Bind commands to a live state provider; never advance the clock or cache an economy. */
export function bindBuildHost(host: Omit<BuildHost, 'command'>, commit: (eco: Economy) => void): BuildHost {
  return { ...host, command: action => {
    const state = host.state();
    if (!state) return t('construction.changed');
    const result = applyBuildCommand(state, action);
    if (typeof result === 'string') return result;
    commit(result);
    return null;
  } };
}
export function applyBuildCommand(state: BuildState, action: BuildCommand): Economy | string {
  const { eco, world } = state;
  if (action.kind === 'place') {
    const next = queueBuilding(eco, world, action.province, action.slot, action.building);
    return typeof next === 'string' ? t(`construction.error.${next}`) : next;
  }
  if (!(eco.constructionQueue ?? []).some(o => o.id === action.id)) return t('construction.changed');
  return action.kind === 'move' ? moveConstruction(eco, action.id, action.index) : cancelConstruction(eco, action.id);
}
