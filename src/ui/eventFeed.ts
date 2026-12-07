import { dateOfTick } from '../game/calendar';
import type { BuildingId } from '../game/buildings';
import type { GameEvent } from '../game/events';
import { provinceName } from '../game/names';
import { formatDate, t } from '../i18n/ru';
import { el } from './dom';
import './eventFeed.css';

const VISIBLE_EVENTS = 5;

type Tone = 'neutral' | 'warning';

interface EventRow {
  date: string;
  text: string;
  tone: Tone;
}

const builtKey = {
  farm: 'event.builtF',
  sawmill: 'event.builtF',
  quarry: 'event.builtF',
  granary: 'event.builtM',
  housing: 'event.builtN',
} as const satisfies Record<BuildingId, string>;

function eventMessage(event: GameEvent, seed: string): Pick<EventRow, 'text' | 'tone'> {
  switch (event.kind) {
    case 'winterStarts':
    case 'springStarts':
      return { text: t(`event.${event.kind}`), tone: 'neutral' };
    case 'famine':
      return { text: t('event.famine').replace('{n}', String(event.deaths)), tone: 'warning' };
    case 'disease':
      return {
        text: t('event.disease').replace('{name}', provinceName(seed, event.province))
          .replace('{n}', String(event.deaths)),
        tone: 'warning',
      };
    case 'built':
      return {
        text: t(builtKey[event.building]).replace('{name}', provinceName(seed, event.province))
          .replace('{building}', t(`building.${event.building}`).toLowerCase()),
        tone: 'neutral',
      };
    case 'townGrew':
      return {
        text: t(event.tier === 2 ? 'event.village' : 'event.city').replace('{name}', provinceName(seed, event.province)),
        tone: 'neutral',
      };
  }
}

function eventRow(event: GameEvent, seed: string): EventRow {
  return { date: formatDate(dateOfTick(event.tick)), ...eventMessage(event, seed) };
}

function visibleEvents(events: readonly GameEvent[]): GameEvent[] {
  return events.slice(-VISIBLE_EVENTS);
}

export function eventLines(events: readonly GameEvent[], seed: string): EventRow[] {
  return visibleEvents(events).map((event) => eventRow(event, seed));
}

function createRow({ date, text, tone }: EventRow): HTMLLIElement {
  const row = el('li', `event-feed__row event-feed__row--${tone}`);
  row.append(el('div', 'event-feed__date', date), el('div', 'event-feed__message', text));
  return row;
}

export class EventFeed {
  private readonly root = el('ol', 'event-feed');
  // The economy keeps the existing event objects when it appends and trims history.
  private rows = new Map<GameEvent, HTMLLIElement>();
  private events: readonly GameEvent[] | undefined;
  private seed: string | undefined;

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    parent.append(this.root);
  }

  update(events: readonly GameEvent[], seed: string): void {
    if (events === this.events && seed === this.seed) return;

    const nextRows = new Map<GameEvent, HTMLLIElement>();
    const sameWorld = seed === this.seed;
    const visible = visibleEvents(events);
    const kept = new Set(visible);
    for (const [event, row] of this.rows) {
      if (!sameWorld || !kept.has(event)) row.remove();
    }
    let cursor = this.root.firstChild;
    for (const event of visible) {
      const row = (sameWorld ? this.rows.get(event) : undefined) ?? createRow(eventRow(event, seed));
      if (row === cursor) cursor = cursor.nextSibling;
      else this.root.insertBefore(row, cursor);
      nextRows.set(event, row);
    }
    this.rows = nextRows;
    this.events = events;
    this.seed = seed;
    this.root.hidden = nextRows.size === 0;
  }
}
