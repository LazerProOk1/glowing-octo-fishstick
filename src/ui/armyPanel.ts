import type { ArmyState } from '../game/armies';
import { t } from '../i18n/ru';
import { armyRowModel, returningWarriorRows, type ArmyActionState } from './armyControl';
import { el } from './dom';
import { icon } from './icons';
import './armyPanel.css';

export interface ArmyPanelHandlers {
  onDefend(id: number): void;
  onMarch(id: number): void;
  onHome(id: number): void;
  onDisband(id: number): void;
  onMerge?(province: number): void;
  onShow(id: number): void;
}

interface ArmyRow {
  root: HTMLElement;
  warriors: HTMLElement;
  badge: HTMLElement;
  location: HTMLElement;
  task: HTMLElement;
  occupyWrap: HTMLElement;
  occupyText: HTMLElement;
  occupyFill: HTMLElement;
  defend: HTMLButtonElement;
  march: HTMLButtonElement;
  home: HTMLButtonElement;
  disband: HTMLButtonElement;
  merge: HTMLButtonElement;
  reasons: HTMLElement;
  gatheringText: HTMLElement;
}

function actionButton(label: string, handler: () => void): HTMLButtonElement {
  const button = el('button', 'ui-button army-panel__button', label);
  button.type = 'button';
  button.addEventListener('click', () => {
    if (!button.disabled) handler();
  });
  button.addEventListener('keydown', (event) => {
    if (event.code === 'Space') event.stopPropagation();
  });
  return button;
}

function syncButton(button: HTMLButtonElement, state: ArmyActionState): void {
  button.disabled = state.disabled;
  button.setAttribute('aria-pressed', String(state.pressed));
  button.title = state.reason ?? '';
}

export class ArmyPanel {
  private readonly root = el('div', 'army-panel');
  private readonly rows = new Map<number, ArmyRow>();
  private readonly hint = el('p', 'army-panel__hint', t('army.marchHint'));
  private readonly empty = el('p', 'army-panel__empty', t('army.empty'));
  private readonly returning = el('section', 'army-panel__returning-list');
  private readonly returnRows = el('ul', 'army-panel__returning ui-num');

  constructor(
    parent: HTMLElement,
    private readonly handlers: ArmyPanelHandlers,
  ) {
    this.root.setAttribute('aria-label', t('army.panel'));
    this.hint.hidden = true;
    this.returning.hidden = true;
    this.returning.append(el('h3', 'ui-label', t('army.returningTitle')), this.returnRows,
      el('p', 'army-panel__returning', t('army.returningRisk')));
    this.root.append(this.hint, this.empty, this.returning, el('p', 'army-panel__howto', t('army.howToRecruit')));
    parent.append(this.root);
  }

  update(
    state: ArmyState,
    orderingArmyId: number | null,
    selectedArmyId: number | null,
    marchHintText: string | null = null,
  ): void {
    const playerArmies = state.armies.filter((army) => army.owner === 1);
    for (const [id, row] of this.rows) {
      if (playerArmies.some((army) => army.id === id)) continue;
      row.root.remove();
      this.rows.delete(id);
    }

    for (const army of playerArmies) {
      const model = armyRowModel(state, army, orderingArmyId, selectedArmyId);
      const row = this.rows.get(army.id) ?? this.createRow(army.id, model.name);
      row.root.classList.toggle('army-panel__row--selected', model.selected);
      if (row.warriors.textContent !== model.warriors) row.warriors.textContent = model.warriors;
      row.badge.hidden = !model.inBattle;
      if (row.location.textContent !== model.location) row.location.textContent = model.location;
      if (row.task.textContent !== model.taskText) row.task.textContent = model.taskText;

      row.occupyWrap.hidden = model.occupyText === null;
      const progress = model.occupyText ?? '';
      if (row.occupyText.textContent !== progress) row.occupyText.textContent = progress;
      row.occupyFill.style.width = `${Math.round(model.occupyRatio * 100)}%`;

      syncButton(row.defend, model.defend);
      syncButton(row.march, model.march);
      syncButton(row.home, model.home);
      syncButton(row.disband, model.disband);
      row.merge.hidden = !model.canMerge;
      row.merge.onclick = () => this.handlers.onMerge?.(model.mergeProvince);

      const reasonsText = model.reasons.join(' · ');
      row.reasons.textContent = reasonsText;
      row.reasons.hidden = model.reasons.length === 0;

      row.gatheringText.textContent = model.gatheringText ?? '';
      row.gatheringText.hidden = model.gatheringText === null;
    }

    const orderingActive = orderingArmyId !== null && this.rows.has(orderingArmyId);
    this.hint.hidden = !orderingActive;
    if (orderingActive) {
      this.hint.textContent = marchHintText ?? t('army.marchHint');
    }
    this.empty.hidden = this.rows.size > 0;
    const returning = returningWarriorRows(state.eco);
    this.returning.hidden = returning.length === 0;
    this.returnRows.replaceChildren(...returning.map((text) => el('li', undefined, text)));
  }

  clear(): void {
    for (const row of this.rows.values()) row.root.remove();
    this.rows.clear();
    this.hint.hidden = true;
    this.empty.hidden = false;
    this.returning.hidden = true;
    this.returnRows.replaceChildren();
  }

  private createRow(id: number, name: string): ArmyRow {
    const root = el('div', 'army-panel__row');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', name);

    const head = el('div', 'army-panel__head');
    const titleWrap = el('div', 'army-panel__title-wrap');
    const warriors = el('span', 'army-panel__warriors ui-num');
    const badge = el('span', 'army-panel__badge', t('army.inBattle'));
    badge.hidden = true;
    titleWrap.append(icon('sword', 'army-panel__icon'), el('h3', 'army-panel__name', name), warriors);
    head.append(titleWrap, badge);

    const location = el('p', 'army-panel__meta');
    const task = el('p', 'army-panel__status');

    const occupyWrap = el('div', 'army-panel__occupy');
    occupyWrap.hidden = true;
    const occupyText = el('p', 'army-panel__occupy-text ui-num');
    const occupyBar = el('div', 'army-panel__progress');
    const occupyFill = el('div', 'army-panel__progress-fill');
    occupyBar.append(occupyFill);
    occupyWrap.append(occupyText, occupyBar);

    const defend = actionButton(t('army.btn.defend'), () => this.handlers.onDefend(id));
    const march = actionButton(t('army.btn.march'), () => this.handlers.onMarch(id));
    const home = actionButton(t('army.btn.home'), () => this.handlers.onHome(id));
    const disband = actionButton(t('army.btn.disband'), () => this.handlers.onDisband(id));
    const merge = actionButton(t('army.btn.merge'), () => undefined);
    merge.hidden = true;
    const show = actionButton(t('army.toArmy'), () => this.handlers.onShow(id));

    const actions = el('div', 'army-panel__actions');
    actions.append(defend, march, home, disband, show, merge);

    const reasons = el('p', 'army-panel__reasons');
    reasons.hidden = true;

    const gatheringText = el('p', 'army-panel__gathering ui-num');
    gatheringText.hidden = true;

    root.append(head, location, task, occupyWrap, actions, reasons, gatheringText);
    this.root.insertBefore(root, this.hint);
    const row: ArmyRow = {
      root, warriors, badge, location, task, occupyWrap, occupyText, occupyFill,
      defend, march, home, disband, merge, reasons, gatheringText,
    };
    this.rows.set(id, row);
    return row;
  }
}
