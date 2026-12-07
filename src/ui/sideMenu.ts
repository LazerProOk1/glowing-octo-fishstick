import { t } from '../i18n/ru';
import { el } from './dom';
import { icon } from './icons';
import { MENU_ITEMS, type MenuId } from './menuModel';
import { attachRichTooltip } from './richTooltip';
import './sideMenu.css';

/** Gap between the resource bar and the menu column. */
const BAR_GAP = 8;

/**
 * Publishes the free top of the left column as `--left-top` on `host`, following the resource bar
 * (it may wrap into more rows on narrow screens). Menu, panels and the province card all use it.
 */
export function followBar(host: HTMLElement, bar: HTMLElement): void {
  const sync = (): void => {
    if (bar.hidden) return;
    host.style.setProperty('--left-top', `${Math.ceil(bar.getBoundingClientRect().bottom) + BAR_GAP}px`);
  };
  new ResizeObserver(sync).observe(bar);
  new MutationObserver(sync).observe(bar, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('resize', sync);
  sync();
}

/** Left-edge column of four buttons that open the side panels. */
export class SideMenu {
  private readonly root = el('nav', 'side-menu');
  private readonly buttons = new Map<MenuId, { button: HTMLButtonElement; badge: HTMLElement }>();

  constructor(parent: HTMLElement, private readonly onPick: (id: MenuId) => void) {
    this.root.hidden = true;
    this.root.setAttribute('aria-label', t('menu.label'));
    for (const item of MENU_ITEMS) {
      const button = el('button', 'side-menu__button');
      button.type = 'button';
      button.setAttribute('aria-label', t(item.name));
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => this.onPick(item.id));
      button.addEventListener('keydown', (event) => {
        if (event.code === 'Space') event.stopPropagation();
      });
      const badge = el('span', 'side-menu__badge ui-num');
      badge.hidden = true;
      button.append(icon(item.icon, 'side-menu__icon'), el('span', 'side-menu__key', t(item.key)), badge);
      attachRichTooltip(button, () => ({ title: t(item.name), value: t(item.key), rows: [], note: t(item.hint) }));
      this.buttons.set(item.id, { button, badge });
      this.root.append(button);
    }
    parent.append(this.root);
  }

  setBadges(badges: Record<MenuId, string | null>): void {
    for (const [id, { badge }] of this.buttons) {
      const text = badges[id];
      badge.hidden = text === null;
      if (text !== null && badge.textContent !== text) badge.textContent = text;
    }
  }

  setActive(active: MenuId | null): void {
    for (const [id, { button }] of this.buttons) {
      const on = id === active;
      button.classList.toggle('side-menu__button--active', on);
      button.setAttribute('aria-pressed', String(on));
    }
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
  }
}
