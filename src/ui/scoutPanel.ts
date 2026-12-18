import { provinceName } from '../game/names';
import { daysLeft, type Scout, type Scouts } from '../game/scouts';
import { t } from '../i18n/ru';
import type { Economy } from '../game/economy';
import { scoutOrigin } from './scoutOrigin';
import type { World } from '../sim/world/types';
import { el } from './dom';
import { icon } from './icons';
import { scoutOrderHint } from './scoutControl';
import './scoutPanel.css';

export function scoutStatus(world: World, scouts: Scouts, scout: Scout, ordering = false): string {
  if (ordering) return t('scout.manualOrdering');
  if (scout.auto) return t('scout.exploring');
  if (scout.next === null || scout.target === null) return t(scout.exhausted === true ? 'scout.exhausted' : 'scout.waiting');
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
  return button;
}

export class ScoutPanel {
  private readonly root = el('div', 'scout-panel');
  private readonly rows = new Map<number, ScoutRow>();
  private readonly hint = el('p', 'scout-panel__hint');
  private readonly empty = el('p', 'scout-panel__empty', t('scout.empty'));

  private readonly hireSite: HTMLButtonElement | null;
  private site: number | null = null;

  constructor(
    parent: HTMLElement,
    private readonly onLead: (id: number) => void,
    private readonly onAuto: (id: number) => void,
    onHireSite?: (id: number) => void,
  ) {
    this.root.setAttribute('aria-label', t('scout.panel'));
    this.hint.hidden = true;
    this.root.append(this.hint, this.empty, el('p', 'scout-panel__howto', t('scout.howToHire')));
    this.hireSite = onHireSite ? action('', () => { if (this.site !== null) onHireSite(this.site); }) : null;
    if (this.hireSite) {
      this.hireSite.hidden = true;
      this.root.append(this.hireSite);
    }
    parent.append(this.root);
  }

  updateOrigin(eco: Economy): void {
    if (!this.hireSite) return;
    this.site = scoutOrigin(eco);
    if (this.site !== null) this.hireSite.textContent = t('scout.showOrigin').replace('{name}', provinceName(eco.seed, this.site));
    this.hireSite.hidden = this.site === null || this.rows.size > 0;
  }

  update(world: World, scouts: Scouts, ordering: number | null): void {
    for (const [id, row] of this.rows) {
      if (scouts.list.some((scout) => scout.id === id)) continue;
      row.root.remove();
      this.rows.delete(id);
    }
    for (const scout of scouts.list) {
      const row = this.rows.get(scout.id) ?? this.createRow(scout.id);
      const active = scout.id === ordering;
      const status = scoutStatus(world, scouts, scout, active);
      if (row.status.textContent !== status) row.status.textContent = status;
      const lead = t(active ? 'scout.cancelOrder' : 'scout.manualOrder');
      if (row.lead.textContent !== lead) row.lead.textContent = lead;
      row.lead.setAttribute('aria-pressed', String(active));
      row.auto.setAttribute('aria-pressed', String(scout.auto));
    }
    const active = scouts.list.find((scout) => scout.id === ordering);
    this.hint.hidden = !active;
    if (active) {
      const hint = scoutOrderHint(active.auto);
      if (this.hint.textContent !== hint) this.hint.textContent = hint;
    }
    this.empty.hidden = this.rows.size > 0;
    if (this.hireSite) this.hireSite.hidden = this.site === null || this.rows.size > 0;
  }

  clear(): void {
    for (const row of this.rows.values()) row.root.remove();
    this.rows.clear();
    this.hint.hidden = true;
    this.empty.hidden = false;
    this.site = null;
    if (this.hireSite) this.hireSite.hidden = true;
  }

  private createRow(id: number): ScoutRow {
    const name = t('scout.name').replace('{n}', String(id));
    const root = el('div', 'scout-panel__row');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', name);
    const details = el('div', 'scout-panel__details');
    const status = el('p', 'scout-panel__status');
    details.append(el('h2', 'scout-panel__name', name), status);

    // The same button cancels the order when this scout is already being ordered.
    const lead = action(t('scout.manualOrder'), () => this.onLead(id));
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
