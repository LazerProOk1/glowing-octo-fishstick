import './wayPicker.css';
import type { Way } from '../content/biomes/types';
import { t } from '../i18n/ru';
import { el } from './dom';
import { icon } from './icons';
import { wayWinterLine, type StripCell, type WayCard, type WaySection } from './wayModel';
import type { FoodOutlook } from '../game/foodOutlook';

function strip(cells: readonly StripCell[], mini = false): HTMLElement {
  const box = el('div', mini ? 'way-strip way-strip--mini' : 'way-strip');
  for (const cell of cells) {
    const item = el('span', cell.current ? 'way-strip__cell way-strip__cell--now' : 'way-strip__cell');
    item.title = cell.title;
    item.append(el('span', 'way-strip__label', cell.label), el('span', 'way-strip__value ui-num', cell.text));
    box.append(item);
  }
  return box;
}

/** «Промысел» block: current way, season strip, and an inline list of the other ways. */
export class WayPicker {
  readonly root = el('div', 'way');
  private open = false;
  private section: WaySection | null = null;

  constructor(private readonly onPick: (way: Way) => void) {
    this.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.open || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      this.setOpen(false, 'toggle');
    });
  }

  /** Province changed or the card closed. */
  close(): void {
    this.open = false;
  }

  update(section: WaySection | null): void {
    this.section = section;
    this.root.hidden = section === null;
    if (section === null || !section.canSwitch) this.open = false;
    this.render();
  }

  private setOpen(open: boolean, focus: string): void {
    this.open = open;
    this.render(focus);
  }

  private render(focusKey?: string): void {
    const { section } = this;
    if (!section) {
      this.root.replaceChildren();
      return;
    }
    const active = document.activeElement;
    const keep = focusKey ?? (active instanceof HTMLElement && this.root.contains(active) ? active.dataset.focus : undefined);

    const head = el('div', 'way__head');
    head.append(icon(section.current.icon, 'way__icon'), el('span', 'way__name', section.current.name));
    if (section.canSwitch) {
      const toggle = el('button', 'ui-button way__change', t(this.open ? 'way.cancel' : 'way.change'));
      toggle.type = 'button';
      toggle.dataset.focus = 'toggle';
      toggle.setAttribute('aria-expanded', String(this.open));
      toggle.addEventListener('click', () => this.setOpen(!this.open, 'toggle'));
      head.append(toggle);
    }
    const nodes: HTMLElement[] = [head];
    if (this.open) nodes.push(this.list(section));
    else nodes.push(strip(section.current.strip), el('p', 'province-panel__secondary', section.current.blurb));
    if (section.retrain) {
      nodes.push(el('p', 'way__retrain', section.retrain.text), el('p', 'province-panel__secondary', section.retrain.note));
    }
    this.root.replaceChildren(...nodes);
    if (keep !== undefined) {
      this.root.querySelector<HTMLElement>(`[data-focus="${keep}"]`)?.focus({ preventScroll: true });
    }
  }

  private list(section: WaySection): HTMLElement {
    const list = el('div', 'way-list');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', t('way.title'));
    const winter = section.winter?.();
    for (const card of section.choices) list.append(this.option(card, winter?.options.get(card.way)));
    if (winter) list.append(el('p', 'province-panel__secondary', [
      t('outlook.conditional'), t(winter.outgoing ? 'outlook.payments' : 'outlook.noPayments'),
    ].join(' ')));
    list.append(el('p', 'province-panel__secondary way-list__footer', t('way.switchCost')));
    return list;
  }

  private option(card: WayCard, winter?: FoodOutlook): HTMLButtonElement {
    const button = el('button', card.current ? 'way-option way-option--now' : 'way-option');
    button.type = 'button';
    button.dataset.focus = card.way;
    if (card.current) button.setAttribute('aria-current', 'true');
    const title = el('span', 'way-option__title');
    title.append(icon(card.icon, 'way__icon'), el('span', 'way-option__name', card.name));
    if (card.current) title.append(el('span', 'way-option__now ui-label', t('way.now')));
    button.append(
      title, el('span', 'way-option__blurb', card.blurb), strip(card.strip, true),
      el('span', 'way-option__year ui-num', card.year),
    );
    if (winter) button.append(el('span', 'way-option__blurb', wayWinterLine(winter)));
    button.addEventListener('click', () => {
      this.open = false;
      if (!card.current) this.onPick(card.way);
      this.render('toggle');
    });
    return button;
  }
}
