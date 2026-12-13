import type { Army } from '../game/armies';
import {
  attitudeWord,
  clampAttitude,
  giftError,
  giftWait,
  TRADE_MIN_ATTITUDE,
  tradeError,
  tradeMaterialAmount,
  tradeMaterialGain,
  tradeWait,
  type AttitudeWord,
  type TradeError,
  type GiftKind,
  type TradeGet,
} from '../game/diplomacy';
import { totalPop, type Economy } from '../game/economy';
import { relationOf } from '../game/relations';
import { fillText } from '../game/choices';
import { manpower } from '../game/manpower';
import { dangerWord, musterByOwner, readinessStrength, strength, warriors, type DangerWord, type Muster } from '../game/strength';
import type { Relation, Tribe } from '../game/tribes';
import { formatInt, t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { giftFoodChips, giftWoodChips, tradeChips, type Chip } from './actionChips';
import { tribeColourHex } from './tribeRender';
import { tribeDisplayName } from './tribeSession';

export type NeighboursSort = 'nearest' | 'attitude' | 'population' | 'strength';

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
  chips: Chip[];
  disabled: boolean;
  blocker: string | null;
  note: string | null;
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
  ownStrength: number;
  strengthText: string;
  ownStrengthText: string;
  ownForceText: string;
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
  tradeStone: TradeOptionModel;
  tradeWood: TradeOptionModel;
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

const strengthNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const EMPTY_MUSTER: Muster = { ready: 0, gathering: 0 };

function forceText(eco: Economy, muster: Muster): string {
  return fillText(t('tribe.force'), {
    ready: formatInt(muster.ready), gathering: formatInt(muster.gathering + (eco.musterOrders ?? []).reduce((n, o) => n + o.gathered, 0)), militia: formatInt(warriors(eco)),
  });
}

function tradeBlocker(error: TradeError | null, eco: Economy, tribe: Tribe, get: TradeGet): string | null {
  switch (error) {
    case 'notMet': return t('neighbours.tradeNotMet');
    case 'noFood': return t('neighbours.tradeNoFood');
    case 'noStorage': return t('neighbours.tradeNoSpace');
    case 'theyLack': return t(get === 'stone' ? 'neighbours.tradeNoStone' : 'neighbours.tradeNoWood');
    case 'notFriendly': return t('neighbours.tradeNotFriendly').replace('{n}', String(TRADE_MIN_ATTITUDE));
    case 'tooSoon': return t('neighbours.tradeCooldown').replace('{n}', String(tradeWait(eco, tribe)));
    case null: return null;
  }
}

function tradeOption(eco: Economy, tribe: Tribe, get: TradeGet): TradeOptionModel {
  const error = tradeError({ eco, tribes: [tribe] }, tribe.id, 'food', get);
  const gain = tradeMaterialGain(eco, tribe, get);
  return {
    label: t(get === 'stone' ? 'neighbours.tradeStone' : 'neighbours.tradeWood'),
    chips: tradeChips(eco, tribe, get),
    disabled: error !== null,
    blocker: tradeBlocker(error, eco, tribe, get),
    note: error === null && gain < tradeMaterialAmount(eco, tribe, get) ? t('neighbours.tradeLimitedSpace') : null,
  };
}

export function tribeCardModel(
  eco: Economy, tribe: Tribe, world?: World, distances?: ReadonlyMap<number, number> | null,
  armies?: readonly Army[], musters?: ReadonlyMap<number, Muster>,
): TribeCardModel {
  const state = { eco, tribes: [tribe] };
  const attitude = clampAttitude(tribe.attitude);
  const word = attitudeWord(attitude);
  const waitGift = giftWait(eco, tribe);
  const giftBlocker = waitGift > 0 ? t('neighbours.giftCooldown').replace('{n}', String(waitGift)) : null;
  const foodErr = giftError(state, tribe.id, 'food');
  const woodErr = giftError(state, tribe.id, 'wood');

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
  const counts = musters ?? (armies ? musterByOwner(armies) : undefined);
  const own = counts?.get(1) ?? EMPTY_MUSTER;
  const other = counts?.get(tribe.id) ?? EMPTY_MUSTER;
  const ownStrength = armies ? readinessStrength(eco, armies, 1) : strength(eco, own.ready);
  const tribeStrength = armies ? readinessStrength(tribe.eco, armies, tribe.id) : strength(tribe.eco, other.ready);
  const danger = dangerWord(tribeStrength, ownStrength);
  const dangerLabel = t(`danger.${danger}`);
  const levyCount = manpower(tribe.eco, armies ?? [], tribe.id).available;

  return {
    id: tribe.id,
    name: tribeDisplayName(tribe, eco.seed),
    colour: tribeColourHex(tribe.colour),
    kin: tribe.kin,
    relation,
    warMonths,
    hasPact,
    tribeStrength,
    ownStrength,
    strengthText: fillText(t('tribe.strengthValue'), { n: strengthNumber.format(tribeStrength), danger: dangerLabel }),
    ownStrengthText: t('tribe.ownStrength').replace('{n}', strengthNumber.format(ownStrength)),
    ownForceText: forceText(eco, own),
    dangerWord: danger,
    dangerLabel,
    forceText: `${forceText(tribe.eco, other)} · ${t('tribe.levy').replace('{n}', formatInt(levyCount))}`,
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
    tradeStone: tradeOption(eco, tribe, 'stone'),
    tradeWood: tradeOption(eco, tribe, 'wood'),
  };
}

export function neighboursListModel(
  eco: Economy, tribes: readonly Tribe[], world?: World, sort: NeighboursSort = 'nearest', armies?: readonly Army[],
): TribeCardModel[] {
  const capital = eco.provinces[0]?.id;
  const distances = world && capital !== undefined ? capitalDistances(world, capital) : null;
  const musters = armies ? musterByOwner(armies) : undefined;
  return tribes
    .filter((tribe) => tribe.met)
    .map((tribe) => ({
      pop: totalPop(tribe.eco),
      card: tribeCardModel(eco, tribe, world, distances, armies, musters),
    }))
    .sort((a, b) => {
      if (sort === 'attitude') return b.card.attitude - a.card.attitude || a.card.id - b.card.id;
      if (sort === 'population') return b.pop - a.pop || b.card.provincesCount - a.card.provincesCount || a.card.id - b.card.id;
      if (sort === 'strength') return b.card.tribeStrength - a.card.tribeStrength || a.card.id - b.card.id;
      const da = a.card.distanceSteps ?? Number.MAX_SAFE_INTEGER;
      const db = b.card.distanceSteps ?? Number.MAX_SAFE_INTEGER;
      return da - db || a.card.id - b.card.id;
    })
    .map(({ card }) => card);
}

export function supplierText(cards: readonly TribeCardModel[], get: TradeGet): string {
  const material = t(get === 'stone' ? 'neighbours.supplierStone' : 'neighbours.supplierWood');
  let best: TribeCardModel | undefined;
  const option = (card: TribeCardModel) => get === 'stone' ? card.tradeStone : card.tradeWood;
  for (const card of cards) {
    const offer = option(card);
    if (offer.disabled) continue;
    const distance = card.distanceSteps ?? Infinity;
    const bestDistance = best?.distanceSteps ?? Infinity;
    if (!best || distance < bestDistance || (distance === bestDistance && card.id < best.id)) best = card;
  }
  if (best) return fillText(t(best.distanceText ? 'neighbours.supplierNearest' : 'neighbours.supplierAvailable'), {
    material, name: best.name, distance: best.distanceText ?? '',
  });
  return fillText(t(cards.length > 0 ? 'neighbours.supplierUnavailable' : 'neighbours.supplierUnknown'), { material });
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
