import type { GameEvent } from '../game/events';
import type { RuKey } from '../i18n/ru';
import { eventRow, type EventRow } from './eventFeed';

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
]);

export function matchesFilter(kind: Kind, filter: LogFilter): boolean {
  switch (filter) {
    case 'all': return true;
    case 'key': return KEY.has(kind);
    case 'nature': return NATURE.has(kind);
    case 'tribe': return !NATURE.has(kind);
  }
}

/** Log rows, newest first (events are stored oldest first). */
export function logEntries(events: readonly GameEvent[], seed: string, filter: LogFilter): EventRow[] {
  const rows: EventRow[] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (matchesFilter(event.kind, filter)) rows.push(eventRow(event, seed));
  }
  return rows;
}
