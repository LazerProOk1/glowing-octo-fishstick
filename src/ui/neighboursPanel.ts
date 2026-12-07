import type { Economy } from '../game/economy';
import type { Tribe } from '../game/tribes';
import { t } from '../i18n/ru';
import { el } from './dom';
import { neighboursListModel, type DiplomacyHandlers } from './neighboursModel';
import { renderAttitudeMeter, renderTribeActions, renderTribeTitle } from './tribeActions';
import './neighboursPanel.css';

/** «Соседи» side panel: met tribes, their attitude, size, gifts and trade. */
export class NeighboursPanel {
  readonly element = el('div', 'neighbours');
  private readonly list = el('ul', 'neighbours__list');
  private readonly empty = el('p', 'side-panel__empty', t('neighbours.empty'));

  constructor(private readonly handlers: DiplomacyHandlers) {
    this.element.append(this.empty, this.list);
  }

  update(eco: Economy, tribes: readonly Tribe[]): void {
    const active = (document.activeElement as { dataset?: { tribeAction?: string } } | null)?.dataset?.tribeAction;
    const cards = neighboursListModel(eco, tribes);
    this.empty.hidden = cards.length > 0;
    this.list.hidden = cards.length === 0;
    if (cards.length === 0) {
      this.list.replaceChildren();
      return;
    }
    const items = cards.map((card) => {
      const item = el('li', 'neighbours__item');
      const meta = el('p', 'neighbours__meta ui-num', `${card.provincesText} · ${card.peopleText}`);
      item.append(
        renderTribeTitle(card),
        meta,
        renderAttitudeMeter(card),
        renderTribeActions(card, this.handlers),
      );
      return item;
    });
    this.list.replaceChildren(...items);
    if (active) {
      const target = this.list.querySelector<HTMLButtonElement>(`button[data-tribe-action="${active}"]`);
      if (target && !target.disabled) target.focus({ preventScroll: true });
    }
  }

  clear(): void {
    this.empty.hidden = false;
    this.list.hidden = true;
    this.list.replaceChildren();
  }
}
