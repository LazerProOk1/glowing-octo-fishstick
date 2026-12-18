import { relocationEventText } from './relocationEventModel';
import { dateOfTick } from '../game/calendar';
import type { Economy, FallenTribe } from '../game/economy';
import type { GameEvent } from '../game/events';
import { centuryMarkers, eventHistoryDayQ, historicalDate, type HistoryState } from '../game/history';
import { centuryText, eventDate } from './historyModel';
import { feastAuthorityGain } from '../game/feast';
import { activeGoals, goalProgress, goalReward, GOALS, type GoalId } from '../game/goals';
import { provinceName } from '../game/names';
import { seasonOfMonth } from '../game/seasons';
import type { Tribe } from '../game/tribes';
import { formatYear, t, type RuKey } from '../i18n/ru';
import { digestFinds, digestText } from './findDigest';
import { tribeNameById } from './tribeSession';
import { researchRu, techEraRu, techRu } from '../i18n/techRu';
import type { Settlers } from '../game/settlers';
import type { World } from '../sim/world/types';

export interface GoalView {
  id: GoalId;
  title: string;
  text: string;
  progress: string;
  /** 0..1 */
  ratio: number;
  reward: string;
}

export interface ChronicleLine {
  date: string;
  text: string;
  /** «date — text» */
  line: string;
  marker?: true;
}

export function feastPreview(eco: Economy): string | null {
  const gain = feastAuthorityGain(eco);
  return gain === 0 ? null : t('feast.text').replace('{n}', String(gain / 100).replace('.', ','));
}

export function goalViews(
  eco: Economy,
  world: World,
  owners?: Int16Array,
  settlers?: readonly Settlers[],
): GoalView[] {
  return activeGoals(eco, world, owners, settlers).map((id) => {
    const { value, target } = goalProgress(eco, world, id);
    // The reward still requires a completed granary. The visible bar follows paid daily work.
    const order = id === 'granary' && value === 0 ? (eco.constructionQueue ?? []).filter(o => o.building === 'granary')
      .sort((a, b) => b.doneDays * a.totalDays - a.doneDays * b.totalDays || a.id - b.id)[0] : undefined;
    const ratio = order ? order.doneDays / order.totalDays : target > 0 ? value / target : 0;
    const progress = order ? order.doneDays === 0 ? t('goal.granaryQueued') : Math.floor(ratio * 100) + '%'
      : t('goals.progress').replace('{value}', String(value)).replace('{target}', String(target));
    return {
      id,
      title: t(`goal.${id}`),
      text: t(`goalText.${id}`),
      progress, ratio,
      reward: t('chronicle.reward').replace('{n}', String(goalReward(id))),
    };
  });
}

export function goalsSummary(eco: Economy): { done: number; total: number } {
  return { done: eco.goalsDone.length, total: GOALS.length };
}

/** «Весна 2999 г. до н. э.» */
export function chronicleDate(tick: number, history?: HistoryState): string {
  if (history) return eventDate(tick, history);
  const { month, year } = dateOfTick(tick);
  const season = t(`season.${seasonOfMonth(month)}`);
  const label = season.charAt(0).toUpperCase() + season.slice(1);
  return t('chronicle.date').replace('{season}', label).replace('{year}', formatYear({ year }));
}

function chronicleText(
  event: GameEvent, seed: string, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[],
): string | null {
  const place = (province: number): string => provinceName(seed, province);
  switch (event.kind) {
    case 'eraAdvanced': return researchRu.eraEvent.replace('{era}', techEraRu[event.era]).replace('{tech}', techRu[event.technology].name);
    case 'knownTribeEraAdvanced': return researchRu.knownEraEvent.replace('{tribe}', tribeNameById(tribes, event.tribe, seed, fallen)).replace('{era}', techEraRu[event.era]);
    case 'technologyCompleted': return researchRu.techEvent.replace('{tech}', techRu[event.technology].name).replace('{description}', techRu[event.technology].description);
    case 'settled':
      return t('chronicle.settled').replace('{name}', place(event.province));
    case 'found':
      return t('chronicle.found').replace('{name}', place(event.province)).replace('{find}', t(`find.${event.find}`).toLowerCase());
    case 'townGrew': {
      const key: RuKey = event.tier === 2 ? 'event.townGrew' : 'event.cityGrew';
      return t(key).replace('{name}', place(event.province));
    }
    case 'famine':
      return t('chronicle.famine').replace('{n}', String(event.deaths));
    case 'goalDone':
      return t('chronicle.goalDone').replace('{goal}', t(`goal.${event.goal}`).toLowerCase());
    case 'armyReady':
      return t('event.armyReady').replace('{name}', place(event.province)).replace('{n}', String(event.warriors));
    case 'militaryLost':
      return t('event.militaryLost').replace('{tribe}', tribeNameById(tribes, event.tribe, seed, fallen)).replace('{n}', String(event.warriors));
    case 'tribeDestroyed':
      return t('chronicle.tribeDestroyed').replace('{tribe}', tribeNameById(tribes, event.tribe, seed, fallen));
    default:
      return relocationEventText(event, seed);
  }
}

/**
 * Dated chronicle lines of the tribe, newest first: settled, found, town growth, famine, goals done, tribe destroyed.
 * Several finds of one month make one line.
 */
export function chronicleLines(
  events: readonly GameEvent[], seed: string, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[], history?: HistoryState,
): ChronicleLine[] {
  const lines: { stamp: number; view: ChronicleLine }[] = [];
  const items = digestFinds(events);
  for (let i = items.length - 1; i >= 0; i--) {
    const event = items[i]!;
    const text = event.kind === 'findDigest' ? `${digestText(event)}.` : chronicleText(event, seed, tribes, fallen);
    if (text === null) continue;
    const date = chronicleDate(event.tick, history);
    const view = { date, text, line: t('chronicle.line').replace('{date}', date).replace('{text}', text) };
    lines.push({ stamp: history ? eventHistoryDayQ(history, event.tick) ?? -1 : event.tick, view });
  }
  if (history) {
    for (const stamp of centuryMarkers(history)) {
      const date = formatYear(historicalDate(stamp));
      const text = centuryText(stamp);
      lines.push({ stamp, view: { date, text, line: text, marker: true } });
    }
    lines.sort((a, b) => b.stamp - a.stamp);
  }
  return lines.map(({ view }) => view);
}
