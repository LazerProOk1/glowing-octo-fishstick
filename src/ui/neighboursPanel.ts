import type { Economy } from '../game/economy';
import type { Tribe } from '../game/tribes';
import { t, type RuKey } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { el } from './dom';
import {
  neighboursListModel,
  type NeighboursHandlers,
  type NeighboursSort,
} from './neighboursModel';
import { renderAttitudeMeter, renderTribeActions, renderTribeTitle } from './tribeActions';
import './neighboursPanel.css';

const SORT_OPTIONS: readonly { id: NeighboursSort; label: RuKey }[] = [
  { id: 'nearest', label: 'neighbours.sortNearest' },
  { id: 'attitude', label: 'neighbours.sortAttitude' },
  { id: 'strength', label: 'neighbours.sortStrength' },
];

/** «Соседи» side panel: met tribes, sorting, distance, attitude, locate button, gifts and trade. */
export class NeighboursPanel {
  readonly element = el('div', 'neighbours');
  private readonly sortBar = el('div', 'neighbours__filters');
  private readonly list = el('ul', 'neighbours__list');
  private readonly empty = el('p', 'side-panel__empty', t('neighbours.empty'));
  private readonly chips = new Map<NeighboursSort, HTMLButtonElement>();
  private sort: NeighboursSort = 'nearest';
  private last: { eco: Economy; tribes: readonly Tribe[]; world?: World } | null = null;

  constructor(private readonly handlers: NeighboursHandlers) {
    this.sortBar.setAttribute('role', 'group');
    this.sortBar.setAttribute('aria-label', t('neighbours.sortLabel'));
    for (const { id, label } of SORT_OPTIONS) {
      const chip = el('button', 'ui-button neighbours__chip', t(label));
      chip.type = 'button';
      chip.addEventListener('click', () => {
        this.sort = id;
        this.render();
      });
      chip.addEventListener('keydown', (event) => {
        if (event.code === 'Space') event.stopPropagation();
      });
      this.chips.set(id, chip);
      this.sortBar.append(chip);
    }
    this.sortBar.hidden = true;
    this.element.append(this.sortBar, this.empty, this.list);
  }

  update(eco: Economy, tribes: readonly Tribe[], world?: World): void {
    this.last = { eco, tribes, world };
    this.render();
  }

  clear(): void {
    this.last = null;
    this.sortBar.hidden = true;
    this.empty.hidden = false;
    this.list.hidden = true;
    this.list.replaceChildren();
  }

  private render(): void {
    if (!this.last) return;
    const { eco, tribes, world } = this.last;
    for (const [id, chip] of this.chips) chip.setAttribute('aria-pressed', String(id === this.sort));
    const active = (document.activeElement as { dataset?: { tribeAction?: string } } | null)?.dataset?.tribeAction;
    const cards = neighboursListModel(eco, tribes, world, this.sort);
    this.sortBar.hidden = cards.length === 0;
    this.empty.hidden = cards.length > 0;
    this.list.hidden = cards.length === 0;
    if (cards.length === 0) {
      this.list.replaceChildren();
      return;
    }
    const items = cards.map((card) => {
      const item = el('li', 'neighbours__item');
      const head = el('div', 'neighbours__head');
      head.append(renderTribeTitle(card));
      if (this.handlers.onShow && card.provinceIds.length > 0) {
        const showBtn = el('button', 'ui-button neighbours__show', t('neighbours.show'));
        showBtn.type = 'button';
        showBtn.dataset.tribeAction = `${card.id}:show`;
        showBtn.addEventListener('click', () => this.handlers.onShow?.(card.provinceIds));
        showBtn.addEventListener('keydown', (event) => {
          if (event.code === 'Space') event.stopPropagation();
        });
        head.append(showBtn);
      }
      const metaParts = [card.provincesText, card.peopleText, ...(card.distanceText ? [card.distanceText] : [])];
      const meta = el('p', 'neighbours__meta ui-num', metaParts.join(' · '));
      if (card.distanceTitle) meta.title = card.distanceTitle;
      item.append(
        head,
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
}
