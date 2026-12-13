import './actionChips.css';
import type { Economy } from '../game/economy';
import { GIFT_FOOD, GIFT_WOOD, TRADE_GIVE_FOOD, tradeMaterialGain, type TradeGet } from '../game/diplomacy';
import { FEAST_FOOD, FEAST_WOOD, feastError, feastWait } from '../game/feast';
import { PACT_COST, WAR_COST } from '../game/relations';
import { SCOUT_FOOD, SCOUT_POP, MAX_SCOUTS, type HireError } from '../game/scouts';
import {
  SETTLER_POP, settlerCosts, type SettleError,
} from '../game/settlers';
import type { Tribe } from '../game/tribes';
import { t, type RuKey } from '../i18n/ru';
import { el } from './dom';
import { attachRichTooltip, type TooltipCard } from './richTooltip';

/** The province keeps at least this many people after scouts or settlers leave (see canSendSettlers). */
const SETTLERS_LEFT_BEHIND = 15;
const SCOUT_LEFT_BEHIND = 2;

export interface Chip {
  text: string;
  /** True when the player cannot pay this part of the price now. */
  short: boolean;
  /** Hover card «есть 7 из 10» for a short chip. */
  card: TooltipCard | null;
}

type Kind = 'people' | 'food' | 'wood' | 'authority';
const TITLE: Record<Kind, RuKey> = {
  people: 'resource.population', food: 'resource.food', wood: 'resource.wood', authority: 'resource.authority',
};

/** `need` and `have` are whole units; the people chip is never "short", that is a blocker line. */
function chip(kind: Kind, need: number, have: number): Chip {
  const short = kind !== 'people' && have < need;
  const value = t('act.have').replace('{have}', String(Math.max(0, have))).replace('{need}', String(need));
  return {
    text: t(`act.${kind}`).replace('{n}', String(need)),
    short,
    card: short ? { title: t(TITLE[kind]), value, rows: [] } : null,
  };
}

const whole = (hundredths: number): number => Math.floor(hundredths / 100);

export function scoutChips(eco: Economy, province: number): Chip[] {
  const pop = eco.provinces.find(({ id }) => id === province)?.pop ?? 0;
  return [
    chip('people', SCOUT_POP, pop - SCOUT_LEFT_BEHIND),
    chip('food', whole(SCOUT_FOOD), whole(eco.food)),
  ];
}

export function settleChips(eco: Economy, province: number): Chip[] {
  const pop = eco.provinces.find(({ id }) => id === province)?.pop ?? 0;
  const costs = settlerCosts(eco);
  const have = (stock: number, cost: number): number => cost % 100 === 0 ? whole(stock) : stock / 100;
  return [
    chip('people', SETTLER_POP, pop - SETTLERS_LEFT_BEHIND),
    chip('food', costs.food / 100, have(eco.food, costs.food)),
    chip('wood', costs.wood / 100, have(eco.wood, costs.wood)),
    chip('authority', costs.authority / 100, have(eco.authority, costs.authority)),
  ];
}

/** Price of a feast; a short part shows in the warning colour. */
export function feastChips(eco: Economy): Chip[] {
  return [chip('food', whole(FEAST_FOOD), whole(eco.food)), chip('wood', whole(FEAST_WOOD), whole(eco.wood))];
}

export function giftFoodChips(eco: Economy): Chip[] {
  return [chip('food', whole(GIFT_FOOD), whole(eco.food))];
}

export function giftWoodChips(eco: Economy): Chip[] {
  return [chip('wood', whole(GIFT_WOOD), whole(eco.wood))];
}

const hundredths = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

export function tradeChips(eco: Economy, tribe: Tribe, get: TradeGet): Chip[] {
  const cost = chip('food', whole(TRADE_GIVE_FOOD), whole(eco.food));
  const gain = tradeMaterialGain(eco, tribe, get);
  const amount = t(get === 'stone' ? 'act.tradeStone' : 'act.wood').replace('{n}', hundredths.format(gain / 100));
  return [{ ...cost, text: `${cost.text} → ${amount}` }];
}

export function pactChips(eco: Economy): Chip[] {
  return [chip('authority', whole(PACT_COST), whole(eco.authority))];
}

export function warChips(eco: Economy): Chip[] {
  return [chip('authority', whole(WAR_COST), whole(eco.authority))];
}

/** Price shortages are already shown by the chips. */
export function feastBlocker(eco: Economy): string | null {
  const error = feastError(eco);
  if (error === 'noAuthorityRoom') return t('feast.noAuthorityRoom');
  return error === 'tooSoon' ? t('feast.tooSoon').replace('{n}', String(feastWait(eco))) : null;
}

/** A muted line for a reason that is not a price: a limit, a busy group or a too small home. */
export function scoutBlocker(error: HireError | null): string | null {
  if (error === 'limit') return t('act.scoutLimit').replaceAll('{n}', String(MAX_SCOUTS));
  if (error === 'noPeople') return t('act.minPop').replace('{n}', String(SCOUT_POP + SCOUT_LEFT_BEHIND));
  return null;
}

export function settleBlocker(error: SettleError | null): string | null {
  if (error === 'busy') return t('act.busy');
  if (error === 'unrest') return t('settle.unrest');
  if (error === 'noPeople') return t('act.minPop').replace('{n}', String(SETTLER_POP + SETTLERS_LEFT_BEHIND));
  return null;
}

export function renderChips(chips: readonly Chip[]): HTMLElement {
  const list = el('div', 'action-chips');
  for (const { text, short, card } of chips) {
    const item = el('span', short ? 'action-chip action-chip--short ui-num' : 'action-chip ui-num', text);
    if (card) attachRichTooltip(item, () => card);
    list.append(item);
  }
  return list;
}
