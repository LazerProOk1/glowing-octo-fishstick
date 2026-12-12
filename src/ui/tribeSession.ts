import type { Army } from '../game/armies';
import { START_YEAR } from '../game/calendar';
import { resolveChoice } from '../game/choices';
import { applyContactChoice, giveGift, trade, type GiftKind, type TradeGet } from '../game/diplomacy';
import type { Economy, FallenTribe } from '../game/economy';
import { provinceName } from '../game/names';
import {
  declareWar, demandTribute, offerPeace, proposePact, resolveRelationChoice, type PeaceKind,
} from '../game/relations';
import { validSaveNeighboursForWorld, validTribesForWorld, type GameSave } from '../game/save';
import { updateStats, type GameStats } from '../game/stats';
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
  savedName?: string,
): string {
  const found = tribes?.find((tribe) => tribe.id === id) ?? fallen?.find((tribe) => tribe.id === id);
  return found ? tribeDisplayName(found, seed) : savedName ?? tribeName(seed, id - 2);
}

export function formatRelationFood(food: number): string {
  return formatInt(Math.round(food / 100));
}

export function formatMonthYear(monthsRun: number): string {
  const total = 2 + Math.max(0, monthsRun);
  const yearIndex = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const rawYear = START_YEAR + yearIndex;
  const year = rawYear >= 0 ? rawYear + 1 : rawYear;
  return `${MONTHS_GENITIVE[month - 1] ?? ''} ${formatYear({ year })}`;
}

function withDiplomacyStats(
  result: { eco: Economy; tribes: Tribe[] } | string,
  prevEco: Economy,
  stats?: GameStats,
): { eco: Economy; tribes: Tribe[]; stats?: GameStats } | null {
  if (typeof result === 'string') return null;
  return stats ? { ...result, stats: updateStats(stats, prevEco.events, result.eco) } : result;
}

export function performGift(
  eco: Economy, tribes: Tribe[], tick: number, tribeId: number, kind: GiftKind, stats?: GameStats,
): { eco: Economy; tribes: Tribe[]; stats?: GameStats } | null {
  return withDiplomacyStats(giveGift({ eco, tribes, tick }, tribeId, kind), eco, stats);
}

export function performTrade(
  eco: Economy, tribes: Tribe[], tick: number, tribeId: number, get: TradeGet, stats?: GameStats,
): { eco: Economy; tribes: Tribe[]; stats?: GameStats } | null {
  return withDiplomacyStats(trade({ eco, tribes, tick }, tribeId, 'food', get), eco, stats);
}

export function performWar(
  eco: Economy, tribes: Tribe[], tick: number, tribeId: number, stats?: GameStats, armies?: readonly Army[],
): { eco: Economy; tribes: Tribe[]; stats?: GameStats } | null {
  return withDiplomacyStats(declareWar({ eco, tribes, tick, ...(armies ? { armies } : {}) }, tribeId), eco, stats);
}

export function performPeace(
  eco: Economy, tribes: Tribe[], world: World, tick: number, tribeId: number, kind: PeaceKind,
  stats?: GameStats, armies?: readonly Army[],
): { eco: Economy; tribes: Tribe[]; stats?: GameStats } | null {
  return withDiplomacyStats(offerPeace({ eco, tribes, world, tick, ...(armies ? { armies } : {}) }, tribeId, kind), eco, stats);
}

export function performPact(
  eco: Economy, tribes: Tribe[], tick: number, tribeId: number, stats?: GameStats,
): { eco: Economy; tribes: Tribe[]; stats?: GameStats } | null {
  return withDiplomacyStats(proposePact({ eco, tribes, tick }, tribeId), eco, stats);
}

export function performTribute(
  eco: Economy, tribes: Tribe[], world: World, tick: number, tribeId: number,
  stats?: GameStats, armies?: readonly Army[],
): { eco: Economy; tribes: Tribe[]; stats?: GameStats } | null {
  return withDiplomacyStats(demandTribute({ eco, tribes, world, tick, ...(armies ? { armies } : {}) }, tribeId), eco, stats);
}

export function tribeDiplomacyHandlers(
  run: (fn: (eco: Economy, tribes: Tribe[], world: World, tick: number, armies?: readonly Army[]) => { eco: Economy; tribes: Tribe[] } | null) => void,
  onOpenTribe: (tribeId: number) => void,
): TribeWindowHandlers {
  return {
    onGift: (id, kind) => run((eco, tribes, _w, tick) => performGift(eco, tribes, tick, id, kind)),
    onTrade: (id, get) => run((eco, tribes, _w, tick) => performTrade(eco, tribes, tick, id, get)),
    onPact: (id) => run((eco, tribes, _w, tick) => performPact(eco, tribes, tick, id)),
    onTribute: (id) => run((eco, tribes, world, tick, armies) => performTribute(eco, tribes, world, tick, id, undefined, armies)),
    onWar: (id) => run((eco, tribes, _w, tick, armies) => performWar(eco, tribes, tick, id, undefined, armies)),
    onPeace: (id, kind) => run((eco, tribes, world, tick, armies) => performPeace(eco, tribes, world, tick, id, kind, undefined, armies)),
    onOpenTribe,
  };
}

/** All decisions commit player stocks and neighbour state together. */
export function performChoice(
  eco: Economy, tribes: Tribe[], world: World, tick: number, index: number,
  stats?: GameStats, armies?: readonly Army[],
): { eco: Economy; tribes: Tribe[]; stats?: GameStats } | null {
  const { pending } = eco;
  if (pending === null) return null;
  if (pending.id === 'peaceOffer' || pending.id === 'tributeDemand') {
    if (pending.tribe === undefined) return null;
    const result = resolveRelationChoice(
      { eco, tribes, world, tick, ...(armies ? { armies } : {}) }, pending.id, pending.tribe, index,
    );
    if (result.eco.pending !== null) return null;
    return {
      eco: result.eco,
      tribes: result.tribes,
      ...(stats ? { stats: updateStats(stats, eco.events, result.eco, { choicesMade: 1 }) } : {}),
    };
  }
  let updated = resolveChoice(eco, world, index, tick);
  if (typeof updated === 'string') return null;
  if (pending.id === 'firstContact') {
    const recipient = tribes.find(({ id }) => id === pending.tribe);
    const event = updated.events.at(-1);
    if (recipient && event?.kind === 'choiceMade') {
      // The journal can display this entry without the recipient's tribe record.
      const tribeName = tribeDisplayName(recipient, eco.seed);
      updated = { ...updated, events: [...updated.events.slice(0, -1), { ...event, tribeName }] };
    }
  }
  return {
    eco: updated,
    tribes: applyContactChoice(tribes, pending, index),
    ...(stats ? { stats: updateStats(stats, eco.events, updated) } : {}),
  };
}
