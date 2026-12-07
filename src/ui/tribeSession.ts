import { START_YEAR } from '../game/calendar';
import { resolveChoice } from '../game/choices';
import { applyContactChoice, giveGift, trade, type GiftKind, type TradeGet } from '../game/diplomacy';
import type { Economy, FallenTribe } from '../game/economy';
import { provinceName } from '../game/names';
import {
  declareWar, demandTribute, offerPeace, proposePact, resolveRelationChoice, type PeaceKind,
} from '../game/relations';
import { validSaveNeighboursForWorld, validTribesForWorld, type GameSave } from '../game/save';
import { spawnTribes, tribeName, type Tribe } from '../game/tribes';
import { isVisible } from '../game/visibility';
import { formatInt, formatYear, MONTHS_GENITIVE, t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import type { TribeWindowHandlers } from './tribeWindowModel';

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

export function tribeNameById(
  tribes: readonly Tribe[] | undefined, id: number, seed: string, fallen?: readonly FallenTribe[],
): string {
  const found = tribes?.find((tribe) => tribe.id === id) ?? fallen?.find((tribe) => tribe.id === id);
  return found ? tribeDisplayName({ id: found.id, name: found.name, origin: found.origin }, seed) : tribeName(seed, id - 2);
}

export function formatRelationFood(food: number): string {
  const whole = formatInt(food / 100);
  const rest = food % 100;
  return rest === 0 ? whole : `${whole},${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}

export function formatMonthYear(monthsRun: number): string {
  const total = 2 + Math.max(0, monthsRun);
  const yearIndex = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const rawYear = START_YEAR + yearIndex;
  const year = rawYear >= 0 ? rawYear + 1 : rawYear;
  return `${MONTHS_GENITIVE[month - 1] ?? ''} ${formatYear({ year })}`;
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

export function performWar(
  eco: Economy, tribes: Tribe[], tick: number, tribeId: number,
): { eco: Economy; tribes: Tribe[] } | null {
  const result = declareWar({ eco, tribes, tick }, tribeId);
  return typeof result === 'string' ? null : result;
}

export function performPeace(
  eco: Economy, tribes: Tribe[], world: World, tick: number, tribeId: number, kind: PeaceKind,
): { eco: Economy; tribes: Tribe[] } | null {
  const result = offerPeace({ eco, tribes, world, tick }, tribeId, kind);
  return typeof result === 'string' ? null : result;
}

export function performPact(
  eco: Economy, tribes: Tribe[], tick: number, tribeId: number,
): { eco: Economy; tribes: Tribe[] } | null {
  const result = proposePact({ eco, tribes, tick }, tribeId);
  return typeof result === 'string' ? null : result;
}

export function performTribute(
  eco: Economy, tribes: Tribe[], world: World, tick: number, tribeId: number,
): { eco: Economy; tribes: Tribe[] } | null {
  const result = demandTribute({ eco, tribes, world, tick }, tribeId);
  return typeof result === 'string' ? null : result;
}

export function tribeDiplomacyHandlers(
  run: (fn: (eco: Economy, tribes: Tribe[], world: World, tick: number) => { eco: Economy; tribes: Tribe[] } | null) => void,
  onOpenTribe: (tribeId: number) => void,
): TribeWindowHandlers {
  return {
    onGift: (id, kind) => run((eco, tribes, _w, tick) => performGift(eco, tribes, tick, id, kind)),
    onTrade: (id, get) => run((eco, tribes, _w, tick) => performTrade(eco, tribes, tick, id, get)),
    onPact: (id) => run((eco, tribes, _w, tick) => performPact(eco, tribes, tick, id)),
    onTribute: (id) => run((eco, tribes, world, tick) => performTribute(eco, tribes, world, tick, id)),
    onWar: (id) => run((eco, tribes, _w, tick) => performWar(eco, tribes, tick, id)),
    onPeace: (id, kind) => run((eco, tribes, world, tick) => performPeace(eco, tribes, world, tick, id, kind)),
    onOpenTribe,
  };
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
