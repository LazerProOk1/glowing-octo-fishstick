import type { HistoryState } from '../game/history';
import { eventDate } from './historyModel';
import type { FallenTribe } from '../game/economy';
import type { GameEvent } from '../game/events';
import type { Tribe } from '../game/tribes';
import { type RuKey } from '../i18n/ru';
import type { BattleEndedEvent } from './armyControl';
import { eventRow, isKeyEvent, isKeyEventKind, type EventRow } from './eventFeed';
import { digestFinds, digestText, type LogItem } from './findDigest';

export type LogFilter = 'all' | 'key' | 'tribe' | 'nature';
export const LOG_FILTERS: readonly { id: LogFilter; label: RuKey }[] = [
  { id: 'all', label: 'log.filter.all' },
  { id: 'key', label: 'log.filter.key' },
  { id: 'tribe', label: 'log.filter.tribe' },
  { id: 'nature', label: 'log.filter.nature' },
];

type Kind = GameEvent['kind'];

/** Nature: seasons, hunger, sickness. Tribe: what the people do. Every kind is in exactly one of them. */
const NATURE: ReadonlySet<Kind> = new Set<Kind>(['winterStarts', 'springStarts', 'famine', 'disease']);
export function matchesFilter(kind: Kind, filter: LogFilter): boolean {
  switch (filter) {
    case 'all': return true;
    case 'key': return isKeyEventKind(kind);
    case 'nature': return NATURE.has(kind);
    case 'tribe': return !NATURE.has(kind);
  }
}

function itemRow(item: LogItem, seed: string, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[], history?: HistoryState): EventRow {
  if (item.kind !== 'findDigest') return eventRow(item, seed, tribes, fallen, history);
  return {
    date: eventDate(item.tick, history), text: digestText(item), tone: 'neutral', icon: `find-${item.finds[0]!.find}`,
  };
}

export interface LogEntryItem {
  row: EventRow;
  battle?: BattleEndedEvent;
}

/** Log rows with optional battle report link, newest first. */
export function logEntryItems(
  events: readonly GameEvent[], seed: string, filter: LogFilter, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[], history?: HistoryState,
): LogEntryItem[] {
  const items = digestFinds(events.filter((event) => filter === 'key' ? isKeyEvent(event) : matchesFilter(event.kind, filter)));
  return items.reverse().map((item) => ({
    row: itemRow(item, seed, tribes, fallen, history),
    ...(item.kind === 'battleEnded' ? { battle: item } : {}),
  }));
}

/** Log rows, newest first (events are stored oldest first); a month's finds share one row. */
export function logEntries(
  events: readonly GameEvent[], seed: string, filter: LogFilter, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[],
): EventRow[] {
  return logEntryItems(events, seed, filter, tribes, fallen).map(({ row }) => row);
}
