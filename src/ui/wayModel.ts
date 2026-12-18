import type { Way } from '../content/biomes/types';
import { dateOfTick } from '../game/calendar';
import type { Economy } from '../game/economy';
import type { Army } from '../game/armies';
import type { Tribe } from '../game/tribes';
import { armyWarriorsByOwner } from '../game/strength';
import { otherMilitaryPeople } from '../game/manpower';
import { foodOutlook, playerFoodPayments, type FoodOutlook } from '../game/foodOutlook';
import { seasonOfMonth, type Season } from '../game/seasons';
import { allowedWays, setWay, WAY_SEASON_PERCENT } from '../game/ways';
import { formatInt, t } from '../i18n/ru';
import { MONTHS_PREPOSITIONAL } from '../i18n/ruMidgame';
import type { World } from '../sim/world/types';
import type { IconName } from './icons';

export const SEASONS: readonly Season[] = ['winter', 'spring', 'summer', 'autumn'];

export interface StripCell { season: Season; label: string; text: string; current: boolean; title: string }
export interface WayCard {
  way: Way;
  icon: IconName;
  name: string;
  blurb: string;
  strip: StripCell[];
  year: string;
  current: boolean;
}
interface WinterContext {
  eco: Economy;
  armies: readonly Pick<Army, 'owner' | 'warriors'>[];
  tribes: readonly Tribe[];
}
interface WinterComparison {
  outgoing: boolean;
  options: ReadonlyMap<Way, FoodOutlook>;
}
const lastWinter = new WeakMap<Economy, { world: World; key: string; value: WinterComparison }>();

/** One shared forecast per distinct choice, only while the picker is open. The sim advances forecasts
 * in whole months, so UI frame rate and day changes inside that month cannot change the comparison. */
function winterComparison(world: World, id: number, current: Way, tick: number, choices: readonly WayCard[],
  { eco, armies, tribes }: WinterContext): WinterComparison {
  const warriors = armyWarriorsByOwner(armies).get(1) ?? 0;
  const payments = playerFoodPayments(tribes, eco.monthsRun);
  const key = [id, dateOfTick(tick).month, current, warriors, payments?.join(',') ?? ''].join(':');
  const cached = lastWinter.get(eco);
  if (cached?.world === world && cached.key === key) return cached.value;
  const options = new Map<Way, FoodOutlook>();
  for (const { way } of choices) {
    const alternative = way === current ? eco : setWay(eco, world, id, way);
    if (typeof alternative !== 'string') options.set(way, foodOutlook(alternative, world, tick, warriors, payments));
  }
  const value = { outgoing: payments !== undefined, options };
  lastWinter.set(eco, { world, key, value });
  return value;
}

export interface WaySection {
  winter?: () => WinterComparison;
  current: WayCard;
  choices: WayCard[];
  canSwitch: boolean;
  /** Retraining line and the note that switching back is free; null when nobody is retraining. */
  retrain: { text: string; note: string } | null;
}

export function wayIcon(way: Way): IconName {
  return `way-${way}`;
}

/** Four labelled cells with the food percent of each season; a zero season reads «—». */
export function seasonStrip(way: Way, tick: number): StripCell[] {
  const now = seasonOfMonth(dateOfTick(tick).month);
  return SEASONS.map((season) => {
    const percent = WAY_SEASON_PERCENT[way][season];
    return {
      season,
      label: t(`way.season.${season}`),
      text: percent === 0 ? t('way.zero') : t('way.pct').replace('{n}', String(percent)),
      current: season === now,
      title: t('way.bar').replace('{season}', t(`season.${season}`)).replace('{n}', String(percent)),
    };
  });
}

/** Average of the four seasons: what a year of this way yields compared to a steady 100 %. */
export function yearlyPercent(way: Way): number {
  return Math.round(SEASONS.reduce((sum, season) => sum + WAY_SEASON_PERCENT[way][season], 0) / SEASONS.length);
}

export function wayCard(way: Way, current: Way, tick: number): WayCard {
  return {
    way, icon: wayIcon(way), name: t(`way.${way}`), blurb: t(`way.${way}.blurb`),
    strip: seasonStrip(way, tick), year: t('way.year').replace('{n}', String(yearlyPercent(way))),
    current: way === current,
  };
}

/** Null when the province has no way (nothing to work the land with). */
export function waySection(world: World, id: number, way: Way | null, retrain: number, tick: number,
  context?: WinterContext): WaySection | null {
  if (way === null) return null;
  const choices = allowedWays(world, id).map((choice) => wayCard(choice, way, tick));
  return {
    current: wayCard(way, way, tick),
    choices,
    ...(context && choices.length > 1 ? { winter: () => winterComparison(world, id, way, tick, choices, context) } : {}),
    canSwitch: choices.length > 1,
    retrain: retrain > 0
      ? { text: t('way.retrainNow').replace('{n}', String(retrain)), note: t('way.retrainBack') }
      : null,
  };
}

export interface FoodNote { note: string; lines: string[] }
export const FOOD_WARNING_MONTHS = 3;

/** «Кончится в апреле» or «До урожая хватит · меньше всего в июне: 120». */
export function outlookLine(outlook: Pick<FoodOutlook, 'emptyMonth' | 'lowest' | 'lowestMonth'>): string {
  if (outlook.emptyMonth !== null) {
    return t('outlook.empty').replace('{month}', MONTHS_PREPOSITIONAL[outlook.emptyMonth - 1] ?? '');
  }
  return t('outlook.lasts')
    .replace('{month}', MONTHS_PREPOSITIONAL[outlook.lowestMonth - 1] ?? '')
    .replace('{n}', formatInt(Math.floor(outlook.lowest / 100)));
}

export function winterOutlookLine(outlook: FoodOutlook): string {
  const minimum = outlook.winterMinimum;
  return minimum ? t('outlook.winterMin').replace('{n}', formatInt(Math.floor(minimum.stock / 100)))
    .replace('{month}', MONTHS_PREPOSITIONAL[minimum.month - 1] ?? '') : t('outlook.winterUnknown');
}

export function wayWinterLine(outlook: FoodOutlook): string {
  const empty = outlook.monthsUntilEmpty === 0 ? t('outlook.none') : outlook.emptyMonth !== null ? outlookLine(outlook) : '';
  return [winterOutlookLine(outlook), empty].filter(Boolean).join(' ');
}

/** Advice is conditional on real costs, not a second speculative projection. */
export function foodRecoveryHints(eco: Economy, armyWarriors: number, outgoing: boolean): string[] {
  const military = armyWarriors + otherMilitaryPeople(eco);
  return [t('outlook.helpFarm'), t('outlook.helpGranary'),
    ...(military > 0 ? [t('outlook.helpArmy').replace('{n}', formatInt(military))] : []),
    ...(outgoing ? [t('outlook.helpTribute')] : []),
    ...(eco.unrest || eco.provinces.some(p => (p.control ?? 100) < 70) ? [t('outlook.helpControl')] : []),
  ];
}

/** Warning note when the store runs out within three months, plus tooltip lines. */
export function foodForecastModel(eco: Economy, world: World, tick: number, armyWarriors = 0,
  outgoingPayments?: readonly number[],
): FoodNote {
  const outlook = foodOutlook(eco, world, tick, armyWarriors, outgoingPayments);
  const months = outlook.monthsUntilEmpty;
  const note = months === null || months > FOOD_WARNING_MONTHS
    ? outlook.winterMinimum?.stock === 0 ? t('outlook.winterRisk') : ''
    : months === 0 ? t('food.ending') : t('food.note').replace('{n}', String(months));
  return {
    note,
    lines: [
      t('food.spoiled').replace('{n}', String(Math.floor(eco.lastMonth.spoiled / 100))),
      eco.food <= 0 ? t('outlook.none') : outlookLine(outlook),
      ...(eco.provinces.length > 0 ? [winterOutlookLine(outlook),
        ...(outgoingPayments ? [t('outlook.payments')] : []),
        t('outlook.noPayments'),
        ...(months !== null ? foodRecoveryHints(eco, armyWarriors, outgoingPayments !== undefined) : []),
      ] : []),
    ],
  };
}
