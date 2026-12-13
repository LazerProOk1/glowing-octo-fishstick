import { t } from '../i18n/ru';
import { amount, button, fill, syncNodes } from './constructionElements';
import type { constructionModel } from './constructionModel';
import { el } from './dom';
import type { BuildCommand } from './sessionBuild';

type Row = ReturnType<typeof constructionModel>['queue'][number];
export class ConstructionQueue {
  readonly element = el('div', 'construction__queue');
  private readonly list = el('div', 'construction__queue-list');
  private readonly empty = el('p', 'construction__note', t('construction.empty'));
  private readonly nodes = new Map<number, HTMLElement>();
  private readonly updates = new Map<number, (row: Row, count: number) => void>();
  private cancelling: number | null = null;
  private dragging: number | null = null;
  private rows: readonly Row[] = [];
  constructor(private readonly run: (command: BuildCommand) => void, private readonly locate: (id: number) => void) {
    this.element.append(this.list, this.empty);
  }
  update(rows: readonly Row[]): void {
    this.rows = rows;
    if (!rows.some(r => r.id === this.cancelling)) this.cancelling = null;
    if (!rows.some(r => r.id === this.dragging)) this.dragging = null;
    const ids = new Set(rows.map(r => r.id));
    for (const id of this.updates.keys()) if (!ids.has(id)) this.updates.delete(id);
    syncNodes(this.list, this.nodes, rows, row => this.create(row), (_node, row) => this.updates.get(row.id)!(row, rows.length));
    this.empty.hidden = rows.length > 0;
  }
  closeConfirm(): boolean {
    if (this.cancelling === null) return false;
    this.cancelling = null; this.update(this.rows); return true;
  }
  hide(): void { this.dragging = null; this.closeConfirm(); }
  clear(): void { this.hide(); this.update([]); }

  private create(initial: Row): HTMLElement {
    let row = initial;
    const card = el('section', 'construction__order');
    const heading = el('strong');
    const status = el('p', 'construction__note');
    const progress = el('progress', 'construction__progress');
    const detail = el('p', 'construction__note ui-num');
    const refund = el('p', 'construction__note');
    const overflow = el('p', 'construction__warning');
    const controls = el('div', 'construction__actions');
    const move = (index: number) => this.run({ kind: 'move', id: row.id, index });
    const up = button(t('construction.up'), () => move(row.index - 1));
    const down = button(t('construction.down'), () => move(row.index + 1));
    const top = button(t('construction.top'), () => move(0));
    const bottom = button(t('construction.bottom'), () => move(this.rows.length - 1));
    const cancel = button(t('construction.cancel'), () => { this.cancelling = row.id; this.update(this.rows); });
    controls.append(top, up, down, bottom, button(t('construction.locate'), () => this.locate(row.province)), cancel);
    const confirm = el('div', 'construction__actions');
    confirm.append(button(t('construction.confirmCancel'), () => {
      this.cancelling = null;
      this.run({ kind: 'cancel', id: row.id });
    }), button(t('construction.keep'), () => this.closeConfirm()));
    heading.draggable = true;
    heading.addEventListener('dragstart', e => {
      this.dragging = row.id;
      e.dataTransfer?.setData('text/plain', String(row.id));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    heading.addEventListener('dragend', () => { this.dragging = null; });
    card.addEventListener('dragover', e => {
      if (this.dragging === null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    });
    card.addEventListener('drop', e => {
      if (this.dragging === null) return;
      e.preventDefault();
      const id = this.dragging;
      this.dragging = null;
      this.run({ kind: 'move', id, index: row.index });
    });
    card.append(heading, status, progress, detail, refund, overflow, controls, confirm);
    this.updates.set(row.id, (next, count) => {
      row = next;
      const title = (row.index + 1) + '. ' + t(`building.${row.building}`) + ' · ' + row.name;
      if (heading.textContent !== title) heading.textContent = title;
      status.textContent = row.blocker ? t(`construction.block.${row.blocker}`) : t(row.active ? 'construction.active' : 'construction.waiting');
      progress.max = row.totalDays; progress.value = row.doneDays;
      progress.setAttribute('aria-label', title);
      detail.textContent = Math.floor(row.doneDays * 100 / row.totalDays) + '% · ' + row.doneDays + ' / '
        + fill('construction.days', { n: row.totalDays }) + ' · ' + (row.timing ? fill('construction.eta', { n: row.timing.finish }) : t('construction.etaUnknown'));
      refund.textContent = row.refund ? fill('construction.refund', { wood: amount(row.refund.wood), stone: amount(row.refund.stone) }) : '';
      overflow.hidden = !row.refund || !(row.refund.overflowWood || row.refund.overflowStone);
      overflow.textContent = row.refund ? fill('construction.overflow', { wood: amount(row.refund.overflowWood), stone: amount(row.refund.overflowStone) }) : '';
      top.disabled = up.disabled = row.index === 0;
      bottom.disabled = down.disabled = row.index >= count - 1;
      cancel.disabled = !row.refund;
      confirm.hidden = this.cancelling !== row.id || !row.refund;
    });
    return card;
  }
}
