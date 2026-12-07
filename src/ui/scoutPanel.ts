import { provinceName } from '../game/names';
import { daysLeft, type Scout, type Scouts } from '../game/scouts';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { el } from './dom';
import { icon } from './icons';
import './scoutPanel.css';

export function scoutStatus(world: World, scouts: Scouts, scout: Scout): string {
  if (scout.auto) return t('scout.exploring');
  if (scout.next === null || scout.target === null) return t('scout.waiting');
  return t('scout.walking').replace('{name}', provinceName(world.params.seed, scout.target))
    .replace('{n}', String(daysLeft(scouts, world, scout.id)));
}

interface ScoutRow {
  root: HTMLElement;
  status: HTMLElement;
  lead: HTMLButtonElement;
  auto: HTMLButtonElement;
}

function action(label: string, handler: () => void): HTMLButtonElement {
  const button = el('button', 'ui-button scout-panel__button', label);
  button.type = 'button';
  button.addEventListener('click', handler);
  button.addEventListener('keydown', (event) => {
    // Space should activate the button, not the global pause shortcut.
    if (event.code === 'Space') event.stopPropagation();
  });
  return button;
}

export class ScoutPanel {
  private readonly root = el('div', 'scout-panel');
  private readonly rows = new Map<number, ScoutRow>();
  private readonly hint = el('p', 'scout-panel__hint', t('scout.orderHint'));
  private readonly empty = el('p', 'scout-panel__empty', t('scout.empty'));

  constructor(
    parent: HTMLElement,
    private readonly onLead: (id: number) => void,
    private readonly onAuto: (id: number) => void,
  ) {
    this.root.setAttribute('aria-label', t('scout.panel'));
    this.hint.hidden = true;
    this.root.append(this.hint, this.empty, el('p', 'scout-panel__howto', t('scout.howToHire')));
    parent.append(this.root);
  }

  update(world: World, scouts: Scouts, ordering: number | null): void {
    for (const [id, row] of this.rows) {
      if (scouts.list.some((scout) => scout.id === id)) continue;
      row.root.remove();
      this.rows.delete(id);
    }
    for (const scout of scouts.list) {
      const row = this.rows.get(scout.id) ?? this.createRow(scout.id);
      const status = scoutStatus(world, scouts, scout);
      if (row.status.textContent !== status) row.status.textContent = status;
      row.lead.setAttribute('aria-pressed', String(scout.id === ordering));
      row.auto.setAttribute('aria-pressed', String(scout.auto));
    }
    this.hint.hidden = ordering === null || !this.rows.has(ordering);
    this.empty.hidden = this.rows.size > 0;
  }

  clear(): void {
    for (const row of this.rows.values()) row.root.remove();
    this.rows.clear();
    this.hint.hidden = true;
    this.empty.hidden = false;
  }

  private createRow(id: number): ScoutRow {
    const name = t('scout.name').replace('{n}', String(id));
    const root = el('div', 'scout-panel__row');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', name);
    const details = el('div', 'scout-panel__details');
    const status = el('p', 'scout-panel__status');
    details.append(el('h2', 'scout-panel__name', name), status);

    const lead = action(t('scout.lead'), () => this.onLead(id));
    const auto = action(t('scout.auto'), () => this.onAuto(id));
    const actions = el('div', 'scout-panel__actions');
    actions.append(lead, auto);
    root.append(icon('scout', 'scout-panel__icon'), details, actions);
    this.root.insertBefore(root, this.hint);
    const row = { root, status, lead, auto };
    this.rows.set(id, row);
    return row;
  }
}
