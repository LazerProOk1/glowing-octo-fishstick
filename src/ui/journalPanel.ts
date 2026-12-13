import type { GameEvent } from '../game/events';
import type { HistoryState } from '../game/history';
import type { Tribe } from '../game/tribes';
import { t, type RuKey } from '../i18n/ru';
import type { BattleEndedEvent } from './armyControl';
import { el } from './dom';
import type { EventRow } from './eventFeed';
import { icon } from './icons';
import { LOG_FILTERS, logEntries, logEntryItems, type LogEntryItem, type LogFilter } from './logModel';

export type JournalFilter = LogFilter | 'neighbours';

export const JOURNAL_FILTERS: readonly { id: JournalFilter; label: RuKey }[] = [
  ...LOG_FILTERS,
  { id: 'neighbours', label: 'log.filter.neighbours' },
];

const NEIGHBOUR_KINDS: ReadonlySet<string> = new Set(['metTribe', 'seceded', 'giftGiven', 'tradeDone']);
const NEIGHBOUR_CHOICES: ReadonlySet<string> = new Set([
  'firstContact', 'famineRequest', 'borderDispute', 'defectors', 'marriage', 'peaceOffer', 'tributeDemand',
]);

export function isNeighbourEvent(event: GameEvent): boolean {
  if (NEIGHBOUR_KINDS.has(event.kind) || 'tribe' in event) return true;
  return event.kind === 'choiceMade' && NEIGHBOUR_CHOICES.has(event.choice);
}

export function journalEntries(
  events: readonly GameEvent[], seed: string, filter: JournalFilter, tribes?: readonly Tribe[],
): EventRow[] {
  if (filter !== 'neighbours') return logEntries(events, seed, filter, tribes);
  return logEntries(events.filter(isNeighbourEvent), seed, 'all', tribes);
}

function journalEntryItems(
  events: readonly GameEvent[], seed: string, filter: JournalFilter, tribes?: readonly Tribe[], history?: HistoryState,
): LogEntryItem[] {
  if (filter !== 'neighbours') return logEntryItems(events, seed, filter, tribes, undefined, history);
  return logEntryItems(events.filter(isNeighbourEvent), seed, 'all', tribes, undefined, history);
}

/** «Журнал»: every event, newest first, with filter chips. */
export class JournalPanel {
  readonly element = el('div', 'journal');
  private readonly chips = new Map<JournalFilter, HTMLButtonElement>();
  private readonly list = el('ol', 'journal__list');
  private filter: JournalFilter = 'all';
  private last: { events: readonly GameEvent[]; seed: string; tribes?: readonly Tribe[]; history?: HistoryState } = { events: [], seed: '' };

  constructor(private readonly onBattle?: (event: BattleEndedEvent) => void) {
    const bar = el('div', 'journal__filters');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', t('log.filters'));
    for (const { id, label } of JOURNAL_FILTERS) {
      const chip = el('button', 'ui-button journal__chip', t(label));
      chip.type = 'button';
      chip.addEventListener('click', () => {
        this.filter = id;
        this.update(this.last.events, this.last.seed, this.last.tribes, this.last.history);
      });
      this.chips.set(id, chip);
      bar.append(chip);
    }
    this.element.append(bar, this.list);
  }

  update(events: readonly GameEvent[], seed: string, tribes?: readonly Tribe[], history?: HistoryState): void {
    this.last = { events, seed, tribes, history };
    for (const [id, chip] of this.chips) chip.setAttribute('aria-pressed', String(id === this.filter));
    const rows = journalEntryItems(events, seed, this.filter, tribes, history).map(({ row: { date, text, tone, icon: name }, battle }) => {
      const row = el('li', `journal__row journal__row--${tone}`);
      const body = el('div', 'journal__body');
      body.append(el('div', 'journal__date', date), el('div', 'journal__text', text));
      if (battle && this.onBattle) {
        const open = (): void => this.onBattle?.(battle);
        row.classList.add('journal__row--clickable');
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        row.title = t('battle.openHint');
        row.addEventListener('click', open);
        row.addEventListener('keydown', (event) => {
          if (event.code === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            open();
          }
        });
      }
      row.append(icon(name, 'journal__icon'), body);
      return row;
    });
    if (rows.length === 0) rows.push(el('li', 'side-panel__empty', t('log.empty')));
    this.list.replaceChildren(...rows);
  }
}
