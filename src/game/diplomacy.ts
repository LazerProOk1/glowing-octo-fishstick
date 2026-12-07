import type { World } from '../sim/world/types';
import { choiceDef, type PendingChoice } from './choices';
import { authorityCap, foodCap, materialCap, pushEvents, type Economy } from './economy';
import type { GameEvent } from './events';
import type { Tribe } from './tribes';
import { isSeenNow } from './visibility';

export type AttitudeWord = 'hostile' | 'wary' | 'calm' | 'friendly';
export type GiftKind = 'food' | 'wood';
export type GiftError = 'notMet' | 'tooSoon' | 'noFood' | 'noWood';
export type TradeGive = 'food';
export type TradeGet = 'stone' | 'wood';
export type TradeError = 'notMet' | 'notFriendly' | 'tooSoon' | 'noFood' | 'theyLack';

export interface DiplomacyState {
  eco: Economy;
  tribes: Tribe[];
  tick?: number;
}

export const GIFT_FOOD = 5000;
export const GIFT_WOOD = 3000;
export const GIFT_FOOD_AUTHORITY = 100;
export const GIFT_FOOD_ATTITUDE = 10;
export const GIFT_WOOD_ATTITUDE = 6;
export const GIFT_COOLDOWN_MONTHS = 3;

export const TRADE_GIVE_FOOD = 6000;
export const TRADE_GET_MATERIAL = 3000;
export const TRADE_MIN_ATTITUDE = 20;
export const TRADE_COOLDOWN_MONTHS = 6;
export const TRADE_ATTITUDE = 3;

const MAX_BORDER_LOSS = 3;

export function clampAttitude(attitude: number): number {
  return Math.max(-100, Math.min(100, Math.trunc(attitude)));
}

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
  return tribes.map((tribe) => {
    const pairs = borders.get(tribe.id) ?? 0;
    let attitude = tribe.attitude;
    if (pairs > 0) attitude -= Math.min(MAX_BORDER_LOSS, pairs);
    else if (attitude > 0) attitude -= 1;
    else if (attitude < 0) attitude += 1;
    attitude = clampAttitude(attitude);
    return attitude === tribe.attitude ? tribe : { ...tribe, attitude };
  });
}

export function checkContacts(
  eco: Economy, tribes: readonly Tribe[], vis: Uint8Array, tick: number,
): { eco: Economy; tribes: Tribe[] } {
  const events: GameEvent[] = [];
  const queue = [...(eco.pendingContacts ?? [])];
  let changed = false;

  const nextTribes = tribes.map((tribe) => {
    if (tribe.met || !tribe.eco.provinces.some(({ id }) => isSeenNow(vis, id))) return tribe;
    changed = true;
    events.push({ kind: 'metTribe', tick, tribe: tribe.id });
    if (eco.pending?.tribe !== tribe.id && !queue.includes(tribe.id)) queue.push(tribe.id);
    return { ...tribe, met: true };
  });

  if (!changed) return { eco, tribes: tribes as Tribe[] };

  let pending = eco.pending;
  if (pending === null && queue.length > 0) {
    const nextId = queue.shift()!;
    pending = { id: 'firstContact', province: null, tick, tribe: nextId };
  }
  const nextEco = pushEvents({ ...eco, pending, pendingContacts: queue }, events);
  return { eco: nextEco, tribes: nextTribes };
}

export function nextQueuedContact(eco: Economy, tick: number): Economy {
  const queue = eco.pendingContacts ?? [];
  if (eco.pending !== null || queue.length === 0) return eco;
  const [tribe, ...rest] = queue;
  return {
    ...eco,
    pending: { id: 'firstContact', province: null, tick, tribe },
    pendingContacts: rest,
  };
}

export function applyContactChoice(tribes: readonly Tribe[], pending: PendingChoice, index: number): Tribe[] {
  if (pending.id !== 'firstContact' || pending.tribe === undefined) return tribes as Tribe[];
  const delta = choiceDef('firstContact').options[index]?.attitude ?? 0;
  if (delta === 0) return tribes as Tribe[];
  return tribes.map((tribe) => tribe.id === pending.tribe
    ? { ...tribe, attitude: clampAttitude(tribe.attitude + delta) }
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
    ? { ...tribe, attitude: clampAttitude(tribe.attitude + attitudeDelta), lastGiftMonth: eco.monthsRun }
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
  if (!tribe || !tribe.met) return 'notMet';
  if (tribe.attitude < TRADE_MIN_ATTITUDE) return 'notFriendly';
  if (tradeWait(state.eco, tribe) > 0) return 'tooSoon';
  if (give === 'food' && state.eco.food < TRADE_GIVE_FOOD) return 'noFood';
  if (tribe.eco[get] < TRADE_GET_MATERIAL) return 'theyLack';
  return null;
}

export function trade<T extends DiplomacyState>(
  state: T, tribeId: number, give: TradeGive, get: TradeGet,
): T | TradeError {
  const error = tradeError(state, tribeId, give, get);
  if (error !== null) return error;
  const { eco, tribes, tick = 0 } = state;
  const matCap = materialCap(eco);
  const gained = Math.max(eco[get], Math.min(matCap, eco[get] + TRADE_GET_MATERIAL));
  const nextEco = pushEvents(
    { ...eco, food: eco.food - TRADE_GIVE_FOOD, [get]: gained },
    [{ kind: 'tradeDone', tick, tribe: tribeId, give, get }],
  );
  const nextTribes = tribes.map((tribe) => {
    if (tribe.id !== tribeId) return tribe;
    const tribeFoodCap = foodCap(tribe.eco);
    const tribeFood = Math.max(tribe.eco.food, Math.min(tribeFoodCap, tribe.eco.food + TRADE_GIVE_FOOD));
    return {
      ...tribe,
      attitude: clampAttitude(tribe.attitude + TRADE_ATTITUDE),
      lastTradeMonth: eco.monthsRun,
      eco: { ...tribe.eco, food: tribeFood, [get]: tribe.eco[get] - TRADE_GET_MATERIAL },
    };
  });
  return { ...state, eco: nextEco, tribes: nextTribes };
}
