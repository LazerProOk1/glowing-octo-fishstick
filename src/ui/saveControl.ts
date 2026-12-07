import { decodeBase64, parseGame, serializeGame, type GameSave, type GameSnapshot } from '../game/save';
import type { World } from '../sim/world/types';
import { readSave, writeSave } from './saveStore';

/** The stored save of this world, or null when missing, damaged or made for another world. */
export function loadSave(worldKey: string): GameSave | null {
  const text = readSave(worldKey);
  const save = text === null ? null : parseGame(text);
  return save !== null && save.worldKey === worldKey ? save : null;
}

export function persistSnapshot(snapshot: GameSnapshot): void {
  writeSave(snapshot.worldKey, serializeGame(snapshot));
}

/** The decoded fog when the save fits this world (same province count, all ids in range), else null. */
export function saveVisibility(save: GameSave, world: World): Uint8Array | null {
  const count = world.provinces.length;
  const vis = decodeBase64(save.vis);
  if (vis === null || vis.length !== count) return null;
  const ok = (id: number | null): boolean => id === null || (id >= 0 && id < count);
  const { eco, scouts, settlers } = save;
  if (eco.provinces.length === 0 || !eco.provinces.every(({ id }) => ok(id) && id !== null)) return null;
  if (!eco.knownFinds.every(ok)) return null;
  if (eco.pending && !ok(eco.pending.province)) return null;
  const route = (ids: readonly number[]): boolean => ids.every(ok);
  if (!scouts.list.every((s) => ok(s.province) && ok(s.next) && ok(s.target) && route(s.path))) return null;
  if (settlers && !(ok(settlers.home) && ok(settlers.province) && ok(settlers.next) && ok(settlers.target)
    && route(settlers.path))) return null;
  return vis;
}

/** Runs `save` when the page is hidden or being closed. */
export function onPageLeave(save: () => void): void {
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
}
