import { provinceName } from '../game/names';
import { validTribesForWorld, type GameSave } from '../game/save';
import { spawnTribes, tribeName, type Tribe } from '../game/tribes';
import { isVisible } from '../game/visibility';
import { t } from '../i18n/ru';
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

export function tribeDisplayName(tribe: Pick<Tribe, 'id' | 'name' | 'origin'>, seed: string): string {
  if (tribe.name !== null) return tribe.name;
  if (tribe.origin !== undefined) return t('tribe.kinName').replace('{name}', provinceName(seed, tribe.origin));
  return tribeName(seed, tribe.id - 2);
}

export function tribeNameById(tribes: readonly Tribe[] | undefined, id: number, seed: string): string {
  const found = tribes?.find((tribe) => tribe.id === id);
  return found ? tribeDisplayName(found, seed) : tribeName(seed, id - 2);
}
