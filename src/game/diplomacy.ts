import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { dateOfTick, START_YEAR } from './calendar';
import { civilianChoiceReady, choiceDef, isNeighbourChoiceId, type PendingChoice } from './choices';
import { authorityCap, foodCap, materialCap, pushEvents, type Economy } from './economy';
import type { GameEvent } from './events';
import { applyNeighbourChoice } from './neighbourEvents';
import { changeAttitude, clampAttitude, type Tribe } from './tribes';
import { EXPLORED, isSeenNow, isVisible } from './visibility';

export type AttitudeWord = 'hostile' | 'wary' | 'calm' | 'friendly';
export type GiftKind = 'food' | 'wood';
export type GiftError = 'notMet' | 'tooSoon' | 'noFood' | 'noWood';
export type TradeGive = 'food';
export type TradeGet = 'stone' | 'wood';
export type TradeError = 'notMet' | 'notFriendly' | 'tooSoon' | 'noFood' | 'theyLack' | 'noStorage';

export interface DiplomacyState {
  eco: Economy;
  tribes: Tribe[];
  tick?: number;
  armies?: readonly Army[];
}

export const GIFT_FOOD = 5000;
export const GIFT_WOOD = 3000;
export const GIFT_FOOD_AUTHORITY = 100;
export const GIFT_FOOD_ATTITUDE = 10;
export const GIFT_WOOD_ATTITUDE = 6;
export const GIFT_COOLDOWN_MONTHS = 2;

export const TRADE_GIVE_FOOD = 6000;
export const TRADE_GET_MATERIAL = 3000;
const TRADE_GET_SURPLUS_MATERIAL = 4500;
export const TRADE_MIN_ATTITUDE = 10;
export const TRADE_COOLDOWN_MONTHS = 3;
export const TRADE_ATTITUDE = 3;

const MAX_BORDER_LOSS = 3;
const GRUDGE_DECAY_MONTHS = 6;
const STRENGTH_GRUDGE = 15;
const GIFT_GRUDGE_RELIEF = 2;
export const RUMOUR_MONTHS = 6;

export { clampAttitude } from './tribes';

export function attitudeWord(attitude: number): AttitudeWord {
  if (attitude <= -50) return 'hostile';
  if (attitude <= -10) return 'wary';
  if (attitude < 30) return 'calm';
  return 'friendly';
}

export function stepAttitude(
  tribes: readonly Tribe[], world: World, eco: Economy, owners: Int16Array,
): Tribe[] {
  const borders = new Map<number, number>();
  for (const { id } of eco.provinces) {
    for (const neighbor of world.provinces[id]?.neighbors ?? []) {
      const owner = owners[neighbor] ?? 0;
      if (owner >= 2) borders.set(owner, (borders.get(owner) ?? 0) + 1);
    }
  }
  const decay = eco.monthsRun > 0 && eco.monthsRun % GRUDGE_DECAY_MONTHS === 0 ? 1 : 0;
  return tribes.map((tribe) => {
    const pairs = borders.get(tribe.id) ?? 0;
    const previousGrudge = tribe.grudge ?? 0;
    const grudge = Math.max(0, previousGrudge - decay);
    if (pairs > 0) {
      const next = changeAttitude(tribe, -Math.min(MAX_BORDER_LOSS, pairs), 'borderFriction', eco.monthsRun);
      return next === tribe && grudge === previousGrudge ? tribe : { ...next, grudge };
    }
    const attitude = clampAttitude(tribe.attitude + Math.sign(-grudge - tribe.attitude));
    return attitude === tribe.attitude && grudge === previousGrudge ? tribe : { ...tribe, attitude, grudge };
  });
}

/** Use the pre-step tribes to distinguish new settlements from existing territory. */
export function checkContacts(
  eco: Economy, tribes: readonly Tribe[], vis: Uint8Array, tick: number,
  world?: World, previousTribes?: readonly Tribe[],
): { eco: Economy; tribes: Tribe[]; vis: Uint8Array } {
  const events: GameEvent[] = [];
  const queue = [...(eco.pendingContacts ?? [])];
  let nextVis = vis;
  const reveal = (id: number): void => {
    // Read the original fog so exploration cannot chain through a day's new reveals.
    if (isVisible(vis, id)) return;
    if (nextVis === vis) nextVis = vis.slice();
    nextVis[id] = EXPLORED;
  };
  const previous = world && previousTribes && previousTribes !== tribes
    ? new Map(previousTribes.map((tribe) => [tribe.id, tribe]))
    : undefined;

  const nextTribes = tribes.map((tribe) => {
    if (tribe.met) {
      const oldProvinces = previous?.get(tribe.id)?.eco.provinces;
      if (world && oldProvinces && oldProvinces !== tribe.eco.provinces) {
        const oldIds = new Set(oldProvinces.map(({ id }) => id));
        for (const { id } of tribe.eco.provinces) {
          if (oldIds.has(id) || isVisible(vis, id)) continue;
          if (world.provinces[id]?.neighbors.some((neighbor) =>
            world.provinces[neighbor]?.isLand && isVisible(vis, neighbor))) reveal(id);
        }
      }
      return tribe;
    }
    if (!tribe.eco.provinces.some(({ id }) => isSeenNow(vis, id))) return tribe;
    for (const { id } of tribe.eco.provinces) reveal(id);
    events.push({ kind: 'metTribe', tick, tribe: tribe.id });
    if (eco.pending?.tribe !== tribe.id && !queue.includes(tribe.id)) queue.push(tribe.id);
    return { ...tribe, met: true };
  });

  if (events.length === 0) return { eco, tribes: tribes as Tribe[], vis: nextVis };

  let pending = eco.pending;
  if (pending === null && queue.length > 0 && civilianChoiceReady(eco)) {
    const nextId = queue.shift()!;
    pending = { id: 'firstContact', province: null, tick, tribe: nextId };
  }
  const nextEco = pushEvents({ ...eco, pending, pendingContacts: queue, lastContactMonth: eco.monthsRun }, events);
  return { eco: nextEco, tribes: nextTribes, vis: nextVis };
}

/** Reveal one UNKNOWN province of an unmet tribe as EXPLORED and emit `tribeRumours`. */
export function revealTribeRumours(
  eco: Economy, tribes: readonly Tribe[], vis: Uint8Array, world: World, tick: number,
): { eco: Economy; vis: Uint8Array } {
  const unmet = tribes.filter((tribe) => !tribe.met && tribe.eco.provinces.some(({ id }) => !isVisible(vis, id)));
  if (unmet.length === 0) return { eco, vis };
  const completelyHidden = unmet.filter((tribe) => tribe.eco.provinces.every(({ id }) => !isVisible(vis, id)));
  const pool = completelyHidden.length > 0 ? completelyHidden : unmet;
  const origin = eco.provinces[0]?.id;
  const originCenter = origin !== undefined ? world.provinces[origin]?.center : undefined;

  let best: { tribe: number; province: number; dist: number } | null = null;
  for (const tribe of pool) {
    for (const { id } of tribe.eco.provinces) {
      if (isVisible(vis, id)) continue;
      const center = world.provinces[id]?.center;
      const dist = originCenter && center
        ? (center.x - originCenter.x) * (center.x - originCenter.x) + (center.y - originCenter.y) * (center.y - originCenter.y)
        : id;
      if (!best || dist < best.dist || (dist === best.dist && (tribe.id < best.tribe || (tribe.id === best.tribe && id < best.province)))) {
        best = { tribe: tribe.id, province: id, dist };
      }
    }
  }
  if (!best) return { eco, vis };
  const nextVis = vis.slice();
  nextVis[best.province] = EXPLORED;
  const nextEco = pushEvents(
    { ...eco, lastContactMonth: eco.monthsRun },
    [{ kind: 'tribeRumours', tick, tribe: best.tribe, province: best.province }],
  );
  return { eco: nextEco, vis: nextVis };
}

export function nextQueuedContact(eco: Economy, tick: number): Economy {
  const queue = eco.pendingContacts ?? [];
  if (eco.pending !== null || queue.length === 0 || !civilianChoiceReady(eco)) return eco;
  const [tribe, ...rest] = queue;
  return {
    ...eco,
    pending: { id: 'firstContact', province: null, tick, tribe },
    pendingContacts: rest,
  };
}

function monthAtTick(tick: number): number {
  const { month, year } = dateOfTick(tick);
  return (year - START_YEAR - (year > 0 ? 1 : 0)) * 12 + month - 3;
}

export function applyContactChoice(
  tribes: readonly Tribe[], pending: PendingChoice, index: number, month = monthAtTick(pending.tick),
): Tribe[] {
  if (pending.id !== 'firstContact') {
    const next = applyNeighbourChoice(tribes, pending, index);
    const { id, month: eventMonth } = pending;
    if (!isNeighbourChoiceId(id) || eventMonth === undefined || next === tribes) return next;
    const before = tribes.find((tribe) => tribe.id === pending.tribe);
    if (!before) return next;
    return next.map((tribe) => tribe.id === before.id && tribe.attitude !== before.attitude
      ? { ...tribe, memory: changeAttitude(before, tribe.attitude - before.attitude, id, eventMonth).memory }
      : tribe);
  }
  if (pending.tribe === undefined) return tribes as Tribe[];
  const delta = choiceDef('firstContact').options[index]?.attitude ?? 0;
  if (delta === 0) return tribes as Tribe[];
  return tribes.map((tribe) => tribe.id === pending.tribe
    ? {
      ...changeAttitude(tribe, delta, index === 2 ? 'showStrength' : 'contact', month),
      ...(index === 2 ? { grudge: (tribe.grudge ?? 0) + STRENGTH_GRUDGE } : {}),
    }
    : tribe);
}

export function giftWait(eco: Economy, tribe: Pick<Tribe, 'lastGiftMonth'>): number {
  return Math.max(0, GIFT_COOLDOWN_MONTHS - (eco.monthsRun - tribe.lastGiftMonth));
}

export function giftError(state: Pick<DiplomacyState, 'eco' | 'tribes'>, tribeId: number, kind: GiftKind): GiftError | null {
  const tribe = state.tribes.find((entry) => entry.id === tribeId);
  if (!tribe || !tribe.met) return 'notMet';
  if (giftWait(state.eco, tribe) > 0) return 'tooSoon';
  if (kind === 'food' && state.eco.food < GIFT_FOOD) return 'noFood';
  if (kind === 'wood' && state.eco.wood < GIFT_WOOD) return 'noWood';
  return null;
}

export function giveGift<T extends DiplomacyState>(state: T, tribeId: number, kind: GiftKind): T | GiftError {
  const error = giftError(state, tribeId, kind);
  if (error !== null) return error;
  const { eco, tribes, tick = 0 } = state;
  const food = kind === 'food' ? eco.food - GIFT_FOOD : eco.food;
  const wood = kind === 'wood' ? eco.wood - GIFT_WOOD : eco.wood;
  const authority = kind === 'food'
    ? Math.max(eco.authority, Math.min(authorityCap(eco), eco.authority + GIFT_FOOD_AUTHORITY))
    : eco.authority;
  const attitudeDelta = kind === 'food' ? GIFT_FOOD_ATTITUDE : GIFT_WOOD_ATTITUDE;
  const nextEco = pushEvents(
    { ...eco, food, wood, authority },
    [{ kind: 'giftGiven', tick, tribe: tribeId, resource: kind }],
  );
  const nextTribes = tribes.map((tribe) => tribe.id === tribeId
    ? {
      ...changeAttitude(tribe, attitudeDelta, 'gift', eco.monthsRun), lastGiftMonth: eco.monthsRun,
      grudge: Math.max(0, (tribe.grudge ?? 0) - GIFT_GRUDGE_RELIEF),
    }
    : tribe);
  return { ...state, eco: nextEco, tribes: nextTribes };
}

export function tradeWait(eco: Economy, tribe: Pick<Tribe, 'lastTradeMonth'>): number {
  return Math.max(0, TRADE_COOLDOWN_MONTHS - (eco.monthsRun - (tribe.lastTradeMonth ?? -99)));
}

export function tradeError(
  state: Pick<DiplomacyState, 'eco' | 'tribes'>, tribeId: number, give: TradeGive, get: TradeGet,
): TradeError | null {
  const tribe = state.tribes.find((entry) => entry.id === tribeId);
  return tribe ? checkTrade(state.eco, tribe, give, get) : 'notMet';
}

export function tradeMaterialAmount(eco: Economy, tribe: Tribe, get: TradeGet): number {
  return tribe.eco[get] >= 2 * eco[get] ? TRADE_GET_SURPLUS_MATERIAL : TRADE_GET_MATERIAL;
}

/** Actual amount stored by the buyer; the trade price and seller stock still use the full offer. */
export function tradeMaterialGain(eco: Economy, tribe: Tribe, get: TradeGet): number {
  return Math.max(0, Math.min(materialCap(eco) - eco[get], tradeMaterialAmount(eco, tribe, get)));
}

function checkTrade(eco: Economy, tribe: Tribe, give: TradeGive, get: TradeGet): TradeError | null {
  if (!tribe.met) return 'notMet';
  if (tribe.attitude < TRADE_MIN_ATTITUDE) return 'notFriendly';
  if (tradeWait(eco, tribe) > 0) return 'tooSoon';
  if (give === 'food' && eco.food < TRADE_GIVE_FOOD) return 'noFood';
  if (tribe.eco[get] < tradeMaterialAmount(eco, tribe, get)) return 'theyLack';
  if (tradeMaterialGain(eco, tribe, get) === 0) return 'noStorage';
  return null;
}

export function trade<T extends DiplomacyState>(
  state: T, tribeId: number, give: TradeGive, get: TradeGet,
): T | TradeError {
  const { eco, tribes, tick = 0 } = state;
  const trader = tribes.find((entry) => entry.id === tribeId);
  if (!trader) return 'notMet';
  const error = checkTrade(eco, trader, give, get);
  if (error !== null) return error;
  const amount = tradeMaterialAmount(eco, trader, get);
  const gained = tradeMaterialGain(eco, trader, get);
  const nextEco = pushEvents(
    { ...eco, food: eco.food - TRADE_GIVE_FOOD, [get]: eco[get] + gained },
    [{ kind: 'tradeDone', tick, tribe: tribeId, give, get }],
  );
  const nextTribes = tribes.map((tribe) => {
    if (tribe.id !== tribeId) return tribe;
    const tribeFoodCap = foodCap(tribe.eco);
    const tribeFood = Math.max(tribe.eco.food, Math.min(tribeFoodCap, tribe.eco.food + TRADE_GIVE_FOOD));
    return {
      ...changeAttitude(tribe, TRADE_ATTITUDE, 'trade', eco.monthsRun),
      lastTradeMonth: eco.monthsRun,
      eco: { ...tribe.eco, food: tribeFood, [get]: tribe.eco[get] - amount },
    };
  });
  return { ...state, eco: nextEco, tribes: nextTribes };
}
