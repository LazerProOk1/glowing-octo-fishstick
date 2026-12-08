import type { Army } from '../game/armies';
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
import { relationOf } from '../game/relations';
import { fillText } from '../game/choices';
import { armyWarriorsByOwner, dangerWord, levy, strength, strengthHundredths, type DangerWord } from '../game/strength';
import type { Relation, Tribe } from '../game/tribes';
import { formatInt, t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { giftFoodChips, giftWoodChips, tradeChips, type Chip } from './actionChips';
import { tribeColourHex } from './tribeRender';
import { tribeDisplayName } from './tribeSession';

export type NeighboursSort = 'nearest' | 'attitude' | 'strength' | 'danger';

export interface DiplomacyHandlers {
  onGift(tribeId: number, kind: GiftKind): void;
  onTrade(tribeId: number, get: TradeGet): void;
  onOpenTribe?(tribeId: number): void;
}

export interface NeighboursHandlers extends DiplomacyHandlers {
  onShow?(provinceIds: readonly number[]): void;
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
  relation: Relation;
  warMonths: number | null;
  hasPact: boolean;
  tribeStrength: number;
  dangerWord: DangerWord;
  dangerLabel: string;
  forceText: string;
  attitude: number;
  attitudeWord: AttitudeWord;
  attitudeLabel: string;
  attitudeRatio: number;
  provincesCount: number;
  provincesText: string;
  provinceIds: number[];
  distanceSteps: number | null;
  distanceText: string | null;
  distanceTitle: string | null;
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

function pluralWord(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (last === 1 && abs !== 11) return one;
  if (last >= 2 && last <= 4 && (abs < 12 || abs > 14)) return few;
  return many;
}

function provinceWord(n: number): string {
  return pluralWord(n, t('bd.provinces.one'), t('bd.provinces.few'), t('bd.provinces.many'));
}

function stepWord(n: number): string {
  return pluralWord(n, t('neighbours.step.one'), t('neighbours.step.few'), t('neighbours.step.many'));
}

/** Breadth-first step distance from `capital` over land provinces' `neighbors`. */
export function capitalDistances(world: World, capital: number): Map<number, number> {
  const dist = new Map<number, number>();
  if (!world.provinces[capital]?.isLand) return dist;
  dist.set(capital, 0);
  const queue = [capital];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    const nextDist = dist.get(id)! + 1;
    for (const neighbor of world.provinces[id]?.neighbors ?? []) {
      if (dist.has(neighbor) || !world.provinces[neighbor]?.isLand) continue;
      dist.set(neighbor, nextDist);
      queue.push(neighbor);
    }
  }
  return dist;
}

function nearestSteps(tribe: Tribe, dist: ReadonlyMap<number, number> | null): number | null {
  if (!dist) return null;
  let best: number | null = null;
  for (const { id } of tribe.eco.provinces) {
    const d = dist.get(id);
    if (d !== undefined && (best === null || d < best)) best = d;
  }
  return best;
}

export function approxTribePop(pop: number): number {
  if (pop <= 0) return 0;
  return Math.max(10, Math.round(pop / 10) * 10);
}

export function tribeCardModel(
  eco: Economy, tribe: Tribe, world?: World, distances?: ReadonlyMap<number, number> | null,
  armies?: readonly Army[], warriorsByOwner?: ReadonlyMap<number, number>,
): TribeCardModel {
  const state = { eco, tribes: [tribe] };
  const attitude = clampAttitude(tribe.attitude);
  const word = attitudeWord(attitude);
  const waitGift = giftWait(eco, tribe);
  const giftBlocker = waitGift > 0 ? t('neighbours.giftCooldown').replace('{n}', String(waitGift)) : null;
  const foodErr = giftError(state, tribe.id, 'food');
  const woodErr = giftError(state, tribe.id, 'wood');

  const waitTrade = tradeWait(eco, tribe);
  const stoneErr = tradeError(state, tribe.id, 'food', 'stone');
  const woodTradeErr = tradeError(state, tribe.id, 'food', 'wood');
  const noStone = stoneErr === 'theyLack' ? t('trade.noStoneFirst') : null;
  const noWood = woodTradeErr === 'theyLack' ? t('trade.noWoodFirst') : null;
  const firstResourceBlocker = noStone ?? noWood;
  const tradeBlocker = firstResourceBlocker ?? (attitude < TRADE_MIN_ATTITUDE
    ? t('neighbours.tradeNotFriendly')
    : waitTrade > 0
      ? t('neighbours.tradeCooldown').replace('{n}', String(waitTrade))
      : null);
  const provinceIds = tribe.eco.provinces.map(({ id }) => id);
  const provincesCount = provinceIds.length;
  const popApprox = approxTribePop(totalPop(tribe.eco));
  const capital = eco.provinces[0]?.id;
  const distMap = distances !== undefined
    ? distances
    : world && capital !== undefined ? capitalDistances(world, capital) : null;
  const distanceSteps = nearestSteps(tribe, distMap);
  const stepText = distanceSteps !== null ? stepWord(distanceSteps) : null;
  const relation = relationOf(tribe, eco.monthsRun);
  const warMonths = relation === 'war' ? Math.max(0, eco.monthsRun - (tribe.warSince ?? eco.monthsRun)) : null;
  const hasPact = (tribe.pactUntil ?? 0) > eco.monthsRun;
  const counts = warriorsByOwner ?? (armies && armies.length > 0 ? armyWarriorsByOwner(armies) : undefined);
  const ownStrength = strength(eco, counts?.get(1) ?? 0);
  const tribeStr = strength(tribe.eco, counts?.get(tribe.id) ?? 0);
  const field = counts?.get(tribe.id) ?? 0;
  const levyCount = levy(tribe.eco);
  const danger = dangerWord(strength(tribe.eco, field + levyCount), ownStrength);

  return {
    id: tribe.id,
    name: tribeDisplayName(tribe, eco.seed),
    colour: tribeColourHex(tribe.colour),
    kin: tribe.kin,
    relation,
    warMonths,
    hasPact,
    tribeStrength: Math.round(tribeStr),
    dangerWord: danger,
    dangerLabel: t(`danger.${danger}`),
    forceText: fillText(t('tribe.force'), { field: formatInt(field), levy: formatInt(levyCount) }),
    attitude,
    attitudeWord: word,
    attitudeLabel: t(`attitude.${word}`),
    attitudeRatio: (attitude + 100) / 200,
    provincesCount,
    provincesText: t('neighbours.provinces')
      .replace('{n}', formatInt(provincesCount))
      .replace('{word}', provinceWord(provincesCount)),
    provinceIds,
    distanceSteps,
    distanceText: distanceSteps !== null && stepText !== null
      ? t('neighbours.distance').replace('{n}', formatInt(distanceSteps)).replace('{word}', stepText)
      : null,
    distanceTitle: distanceSteps !== null && stepText !== null
      ? t('neighbours.distanceTitle').replace('{n}', formatInt(distanceSteps)).replace('{word}', stepText)
      : null,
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
      blocker: noStone ?? (stoneErr !== null && stoneErr !== 'theyLack' ? t('neighbours.tradeNoStone') : null),
    },
    tradeWood: {
      label: t('neighbours.tradeWood'),
      disabled: woodTradeErr !== null,
      blocker: noWood ?? (woodTradeErr !== null && woodTradeErr !== 'theyLack' ? t('neighbours.tradeNoWood') : null),
    },
    tradeBlocker,
  };
}

export function neighboursListModel(
  eco: Economy, tribes: readonly Tribe[], world?: World, sort: NeighboursSort = 'nearest', armies?: readonly Army[],
): TribeCardModel[] {
  const capital = eco.provinces[0]?.id;
  const distances = world && capital !== undefined ? capitalDistances(world, capital) : null;
  const warriorsByOwner = armies && armies.length > 0 ? armyWarriorsByOwner(armies) : undefined;
  return tribes
    .filter((tribe) => tribe.met)
    .map((tribe) => ({
      pop: totalPop(tribe.eco),
      strength: strengthHundredths(tribe.eco, warriorsByOwner?.get(tribe.id) ?? 0),
      card: tribeCardModel(eco, tribe, world, distances, armies, warriorsByOwner),
    }))
    .sort((a, b) => {
      if (sort === 'attitude') return b.card.attitude - a.card.attitude || a.card.id - b.card.id;
      if (sort === 'strength') return b.pop - a.pop || b.card.provincesCount - a.card.provincesCount || a.card.id - b.card.id;
      if (sort === 'danger') return b.strength - a.strength || a.card.id - b.card.id;
      const da = a.card.distanceSteps ?? Number.MAX_SAFE_INTEGER;
      const db = b.card.distanceSteps ?? Number.MAX_SAFE_INTEGER;
      return da - db || a.card.id - b.card.id;
    })
    .map(({ card }) => card);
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
