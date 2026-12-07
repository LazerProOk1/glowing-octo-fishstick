import type { GameEvent } from '../game/events';
import type { Tribe } from '../game/tribes';
import { t } from '../i18n/ru';
import { el } from './dom';
import { icon } from './icons';
import { LOG_FILTERS, logEntries, type LogFilter } from './logModel';

/** «Журнал»: every event, newest first, with filter chips. */
export class JournalPanel {
  readonly element = el('div', 'journal');
  private readonly chips = new Map<LogFilter, HTMLButtonElement>();
  private readonly list = el('ol', 'journal__list');
  private filter: LogFilter = 'all';
  private last: { events: readonly GameEvent[]; seed: string; tribes?: readonly Tribe[] } = { events: [], seed: '' };

  constructor() {
    const bar = el('div', 'journal__filters');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', t('log.filters'));
    for (const { id, label } of LOG_FILTERS) {
      const chip = el('button', 'ui-button journal__chip', t(label));
      chip.type = 'button';
      chip.addEventListener('click', () => {
        this.filter = id;
        this.update(this.last.events, this.last.seed, this.last.tribes);
      });
      chip.addEventListener('keydown', (event) => {
        if (event.code === 'Space') event.stopPropagation();
      });
      this.chips.set(id, chip);
      bar.append(chip);
    }
    this.element.append(bar, this.list);
  }

  update(events: readonly GameEvent[], seed: string, tribes?: readonly Tribe[]): void {
    this.last = { events, seed, tribes };
    for (const [id, chip] of this.chips) chip.setAttribute('aria-pressed', String(id === this.filter));
    const rows = logEntries(events, seed, this.filter, tribes).map(({ date, text, tone, icon: name }) => {
      const row = el('li', `journal__row journal__row--${tone}`);
      const body = el('div', 'journal__body');
      body.append(el('div', 'journal__date', date), el('div', 'journal__text', text));
      row.append(icon(name, 'journal__icon'), body);
      return row;
    });
    if (rows.length === 0) rows.push(el('li', 'side-panel__empty', t('log.empty')));
    this.list.replaceChildren(...rows);
  }
}
