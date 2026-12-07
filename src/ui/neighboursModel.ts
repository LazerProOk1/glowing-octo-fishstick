import {
  attitudeWord,
  clampAttitude,
  giftError,
  giftWait,
  TRADE_MIN_ATTITUDE,
  tradeError,
  tradeWait,
  type AttitudeWord,
  type GiftKind,
  type TradeGet,
} from '../game/diplomacy';
import { totalPop, type Economy } from '../game/economy';
import type { Tribe } from '../game/tribes';
import { formatInt, t } from '../i18n/ru';
import { giftFoodChips, giftWoodChips, tradeChips, type Chip } from './actionChips';
import { tribeColourHex } from './tribeRender';
import { tribeDisplayName } from './tribeSession';

export interface DiplomacyHandlers {
  onGift(tribeId: number, kind: GiftKind): void;
  onTrade(tribeId: number, get: TradeGet): void;
}

export interface GiftActionModel {
  label: string;
  chips: Chip[];
  disabled: boolean;
}

export interface TradeOptionModel {
  label: string;
  disabled: boolean;
  blocker: string | null;
}

export interface TribeCardModel {
  id: number;
  name: string;
  colour: string;
  kin: boolean;
  attitude: number;
  attitudeWord: AttitudeWord;
  attitudeLabel: string;
  attitudeRatio: number;
  provincesCount: number;
  provincesText: string;
  popApprox: number;
  peopleText: string;
  giftFood: GiftActionModel;
  giftWood: GiftActionModel;
  giftBlocker: string | null;
  tradeChips: Chip[];
  tradeStone: TradeOptionModel;
  tradeWood: TradeOptionModel;
  tradeBlocker: string | null;
}

function provinceWord(n: number): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (last === 1 && abs !== 11) return t('bd.provinces.one');
  if (last >= 2 && last <= 4 && (abs < 12 || abs > 14)) return t('bd.provinces.few');
  return t('bd.provinces.many');
}

export function approxTribePop(pop: number): number {
  if (pop <= 0) return 0;
  return Math.max(10, Math.round(pop / 10) * 10);
}

export function tribeCardModel(eco: Economy, tribe: Tribe): TribeCardModel {
  const state = { eco, tribes: [tribe] };
  const attitude = clampAttitude(tribe.attitude);
  const word = attitudeWord(attitude);
  const waitGift = giftWait(eco, tribe);
  const giftBlocker = waitGift > 0 ? t('neighbours.giftCooldown').replace('{n}', String(waitGift)) : null;
  const foodErr = giftError(state, tribe.id, 'food');
  const woodErr = giftError(state, tribe.id, 'wood');

  const waitTrade = tradeWait(eco, tribe);
  const tradeBlocker = attitude < TRADE_MIN_ATTITUDE
    ? t('neighbours.tradeNotFriendly')
    : waitTrade > 0
      ? t('neighbours.tradeCooldown').replace('{n}', String(waitTrade))
      : null;
  const stoneErr = tradeError(state, tribe.id, 'food', 'stone');
  const woodTradeErr = tradeError(state, tribe.id, 'food', 'wood');
  const provincesCount = tribe.eco.provinces.length;
  const popApprox = approxTribePop(totalPop(tribe.eco));

  return {
    id: tribe.id,
    name: tribeDisplayName(tribe, eco.seed),
    colour: tribeColourHex(tribe.colour),
    kin: tribe.kin,
    attitude,
    attitudeWord: word,
    attitudeLabel: t(`attitude.${word}`),
    attitudeRatio: (attitude + 100) / 200,
    provincesCount,
    provincesText: t('neighbours.provinces')
      .replace('{n}', formatInt(provincesCount))
      .replace('{word}', provinceWord(provincesCount)),
    popApprox,
    peopleText: t('neighbours.people').replace('{n}', formatInt(popApprox)),
    giftFood: {
      label: t('neighbours.giftFood'),
      chips: giftFoodChips(eco),
      disabled: foodErr !== null,
    },
    giftWood: {
      label: t('neighbours.giftWood'),
      chips: giftWoodChips(eco),
      disabled: woodErr !== null,
    },
    giftBlocker,
    tradeChips: tradeChips(eco),
    tradeStone: {
      label: t('neighbours.tradeStone'),
      disabled: stoneErr !== null,
      blocker: stoneErr === 'theyLack' ? t('neighbours.tradeNoStone') : null,
    },
    tradeWood: {
      label: t('neighbours.tradeWood'),
      disabled: woodTradeErr !== null,
      blocker: woodTradeErr === 'theyLack' ? t('neighbours.tradeNoWood') : null,
    },
    tradeBlocker,
  };
}

export function neighboursListModel(eco: Economy, tribes: readonly Tribe[]): TribeCardModel[] {
  return tribes
    .filter((tribe) => tribe.met)
    .sort((a, b) => a.id - b.id)
    .map((tribe) => tribeCardModel(eco, tribe));
}

export function unseenTribeCount(
  tribes: readonly Pick<Tribe, 'id' | 'met'>[],
  seen: ReadonlySet<number> | undefined,
): number {
  if (seen === undefined) return 0;
  let count = 0;
  for (const tribe of tribes) {
    if (tribe.met && !seen.has(tribe.id)) count++;
  }
  return count;
}
