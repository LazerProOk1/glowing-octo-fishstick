import type { Way } from '../content/biomes/types';
import { dateOfTick } from '../game/calendar';
import { foodForecast, type Economy } from '../game/economy';
import { seasonOfMonth, type Season } from '../game/seasons';
import { allowedWays, WAY_SEASON_PERCENT } from '../game/ways';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import type { IconName } from './icons';

export const SEASONS: readonly Season[] = ['winter', 'spring', 'summer', 'autumn'];
/** Bars saturate at 200 %: the autumn harvest (400 %) reads as "huge", and 30–130 % stay legible. */
const MAX_PERCENT = 200;
const BAR_PX = 24;
/** A zero season keeps a 2px stub, so "nothing" is visible rather than a gap. */
const STUB_PX = 2;

export interface SeasonBar { season: Season; height: number; current: boolean; title: string }
export interface WayChoice { way: Way; icon: IconName; title: string; current: boolean }
export interface WaySection {
  current: { way: Way; icon: IconName; name: string };
  bars: SeasonBar[];
  choices: WayChoice[];
  retrain: string | null;
}

export function wayIcon(way: Way): IconName {
  return `way-${way}`;
}

export function seasonBars(way: Way, tick: number): SeasonBar[] {
  const now = seasonOfMonth(dateOfTick(tick).month);
  return SEASONS.map((season) => {
    const percent = WAY_SEASON_PERCENT[way][season];
    return {
      season,
      height: Math.max(STUB_PX, Math.round(BAR_PX * Math.min(percent, MAX_PERCENT) / MAX_PERCENT)),
      current: season === now,
      title: t('way.bar').replace('{season}', t(`season.${season}`)).replace('{n}', String(percent)),
    };
  });
}

export function wayChoices(world: World, id: number, current: Way): WayChoice[] {
  return allowedWays(world, id).map((way) => ({
    way, icon: wayIcon(way), current: way === current,
    title: `${t(`way.${way}`)}. ${seasonBarsSummary(way)}`,
  }));
}

function seasonBarsSummary(way: Way): string {
  return SEASONS.map((season) => `${t(`season.${season}`)} ${WAY_SEASON_PERCENT[way][season]} %`).join(' · ');
}

/** Null when the province has no way (nothing to work the land with). */
export function waySection(world: World, id: number, way: Way | null, retrain: number, tick: number): WaySection | null {
  if (way === null) return null;
  return {
    current: { way, icon: wayIcon(way), name: t(`way.${way}`) },
    bars: seasonBars(way, tick),
    choices: wayChoices(world, id, way),
    retrain: retrain > 0 ? t('way.retrain').replace('{n}', String(retrain)) : null,
  };
}

export interface FoodNote { note: string; lines: string[] }

/** Warning note when the store runs out within three months, plus tooltip lines. */
export function foodForecastModel(eco: Economy, world: World, tick: number): FoodNote {
  const months = foodForecast(eco, world, tick);
  const note = months > 3 ? '' : months === 0 ? t('food.ending') : t('food.note').replace('{n}', String(months));
  return {
    note,
    lines: [
      t('food.spoiled').replace('{n}', String(Math.floor(eco.lastMonth.spoiled / 100))),
      months >= 12 ? t('food.lastsYear') : t('food.lasts').replace('{n}', String(months)),
    ],
  };
}
