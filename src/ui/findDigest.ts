import { dateOfTick } from '../game/calendar';
import type { GameEvent } from '../game/events';
import type { FindId } from '../game/finds';
import { t } from '../i18n/ru';

/** All finds of one calendar month folded into one record: «Разведчики нашли: кремень ×3, соль». */
export interface FindDigest {
  kind: 'findDigest';
  tick: number;
  /** Most frequent first, then in order of discovery. */
  finds: { find: FindId; n: number }[];
}

export type LogItem = GameEvent | FindDigest;

function monthKey(tick: number): number {
  const { year, month } = dateOfTick(tick);
  return year * 12 + month;
}

/**
 * Events (oldest first) with every month's finds folded into one digest at the place of that
 * month's last find. A month with a single find keeps its own event (it names the place).
 */
export function digestFinds(events: readonly GameEvent[]): LogItem[] {
  const months = new Map<number, { last: GameEvent; finds: Map<FindId, number>; count: number }>();
  for (const event of events) {
    if (event.kind !== 'found') continue;
    const key = monthKey(event.tick);
    const entry = months.get(key) ?? { last: event, finds: new Map<FindId, number>(), count: 0 };
    entry.last = event;
    entry.count++;
    entry.finds.set(event.find, (entry.finds.get(event.find) ?? 0) + 1);
    months.set(key, entry);
  }
  const items: LogItem[] = [];
  for (const event of events) {
    if (event.kind !== 'found') {
      items.push(event);
      continue;
    }
    const entry = months.get(monthKey(event.tick))!;
    if (entry.count === 1) items.push(event);
    else if (entry.last === event) {
      const finds = [...entry.finds].map(([find, n]) => ({ find, n })).sort((a, b) => b.n - a.n);
      items.push({ kind: 'findDigest', tick: event.tick, finds });
    }
  }
  return items;
}

export function digestText(digest: FindDigest): string {
  const list = digest.finds.map(({ find, n }) => {
    const name = t(`find.${find}`).toLowerCase();
    return n > 1 ? t('finds.count').replace('{find}', name).replace('{n}', String(n)) : name;
  });
  return t('finds.digest').replace('{list}', list.join(', '));
}
