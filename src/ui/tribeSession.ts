import { validTribesForWorld, type GameSave } from '../game/save';
import { spawnTribes, type Tribe } from '../game/tribes';
import { isVisible } from '../game/visibility';
import type { World } from '../sim/world/types';

/** Old saves get deterministic neighbours around the player's existing territory. */
export function restoreTribes(save: GameSave, world: World, playerIds: readonly number[]): Tribe[] | null {
  const { tribes } = save;
  if (tribes === null) return spawnTribes(world, playerIds);
  return validTribesForWorld(tribes, world, playerIds) ? tribes : null;
}

/** Hide previews for occupied land without revealing unknown owners through fog. */
export function isKnownTribeLand(tribes: readonly Tribe[], vis: Uint8Array, id: number): boolean {
  return isVisible(vis, id) && tribes.some(({ eco }) => eco.provinces.some((province) => province.id === id));
}
