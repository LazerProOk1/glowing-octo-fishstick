import { resolveChoice } from '../game/choices';
import { applyContactChoice, giveGift, trade, type GiftKind, type TradeGet } from '../game/diplomacy';
import type { Economy } from '../game/economy';
import { provinceName } from '../game/names';
import { resolveRelationChoice } from '../game/relations';
import { validSaveNeighboursForWorld, validTribesForWorld, type GameSave } from '../game/save';
import { spawnTribes, tribeName, type Tribe } from '../game/tribes';
import { isVisible } from '../game/visibility';
import { formatInt, t } from '../i18n/ru';
import type { World } from '../sim/world/types';

/** Old saves get deterministic neighbours around the player's existing territory. */
export function restoreTribes(save: GameSave, world: World, playerIds: readonly number[]): Tribe[] | null {
  const { tribes } = save;
  if (!validSaveNeighboursForWorld(save, world)) return null;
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

export function formatRelationFood(food: number): string {
  const whole = formatInt(food / 100);
  const rest = food % 100;
  return rest === 0 ? whole : `${whole},${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}

export function performGift(
  eco: Economy, tribes: Tribe[], tick: number, tribeId: number, kind: GiftKind,
): { eco: Economy; tribes: Tribe[] } | null {
  const result = giveGift({ eco, tribes, tick }, tribeId, kind);
  return typeof result === 'string' ? null : result;
}

export function performTrade(
  eco: Economy, tribes: Tribe[], tick: number, tribeId: number, get: TradeGet,
): { eco: Economy; tribes: Tribe[] } | null {
  const result = trade({ eco, tribes, tick }, tribeId, 'food', get);
  return typeof result === 'string' ? null : result;
}

/** All decisions commit player stocks and neighbour state together. */
export function performChoice(
  eco: Economy, tribes: Tribe[], world: World, tick: number, index: number,
): { eco: Economy; tribes: Tribe[] } | null {
  const { pending } = eco;
  if (pending === null) return null;
  if (pending.id === 'peaceOffer' || pending.id === 'tributeDemand') {
    if (pending.tribe === undefined) return null;
    const result = resolveRelationChoice({ eco, tribes, world, tick }, pending.id, pending.tribe, index);
    return result.eco.pending === null ? { eco: result.eco, tribes: result.tribes } : null;
  }
  const updated = resolveChoice(eco, world, index, tick);
  return typeof updated === 'string' ? null : { eco: updated, tribes: applyContactChoice(tribes, pending, index) };
}
