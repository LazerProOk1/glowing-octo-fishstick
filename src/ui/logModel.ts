import { dateOfTick } from '../game/calendar';
import type { GameEvent } from '../game/events';
import type { Tribe } from '../game/tribes';
import { formatDate, type RuKey } from '../i18n/ru';
import { eventRow, type EventRow } from './eventFeed';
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
/** Important: what the player will want to notice later (the same set as the toasts). */
const KEY: ReadonlySet<Kind> = new Set<Kind>([
  'famine', 'disease', 'found', 'settled', 'settleFailed', 'goalDone', 'townGrew', 'mapExplored',
  'metTribe', 'seceded',
]);

export function matchesFilter(kind: Kind, filter: LogFilter): boolean {
  switch (filter) {
    case 'all': return true;
    case 'key': return KEY.has(kind);
    case 'nature': return NATURE.has(kind);
    case 'tribe': return !NATURE.has(kind);
  }
}

function itemRow(item: LogItem, seed: string, tribes?: readonly Tribe[]): EventRow {
  if (item.kind !== 'findDigest') return eventRow(item, seed, tribes);
  return {
    date: formatDate(dateOfTick(item.tick)), text: digestText(item), tone: 'neutral', icon: `find-${item.finds[0]!.find}`,
  };
}

/** Log rows, newest first (events are stored oldest first); a month's finds share one row. */
export function logEntries(events: readonly GameEvent[], seed: string, filter: LogFilter, tribes?: readonly Tribe[]): EventRow[] {
  const items = digestFinds(events.filter(({ kind }) => matchesFilter(kind, filter)));
  return items.reverse().map((item) => itemRow(item, seed, tribes));
}
