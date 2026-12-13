import { GATHER_DAYS, type ArmyState } from '../game/armies';
import { provinceName } from '../game/names';
import { formatInt, t, type RuKey } from '../i18n/ru';
import { ArmyPanel, type ArmyPanelHandlers } from './armyPanel';
import { signedAmount } from './breakdownModel';
import { el } from './dom';
import { militaryFoodForecast, militaryForecastLine, militaryStrengthHint, militarySummary, musterStatus, recruitmentPreview, recruitSite } from './recruitmentModel';
import './militaryWindow.css';

export interface MilitaryHandlers extends ArmyPanelHandlers {
  onRecruit(province: number, size: number, confirmed: boolean): void;
  onCancel(id: number): void;
  onMapPick(): void;
  onClose(): void;
}
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const amount = (n: number) => number.format(n / 100);
const SUMMARY_KEYS = ['military.ready', 'military.requested', 'military.gathering', 'military.training',
  'military.returning', 'military.militia', 'military.levy', 'military.slots', 'military.strength'] as const satisfies readonly RuKey[];
const line = (label: string, value: string) => {
  const row = el('div', 'military__line');
  row.append(el('span', '', label), el('strong', 'ui-num', value));
  return row;
};
function button(label: string, action: () => void): HTMLButtonElement {
  const b = el('button', 'ui-button', label);
  b.type = 'button'; b.addEventListener('click', () => { if (!b.disabled) action(); });
  return b;
}

export class MilitaryWindow {
  readonly element = el('div', 'military');
  private readonly summary = el('div', 'military__summary');
  private readonly summaryValues = new Map<RuKey, HTMLElement>();
  private readonly strengthRow = el('div', 'military__line military__strength');
  private readonly site = el('select', 'military__select');
  private readonly size = el('input', 'military__size');
  private readonly minus = button('−', () => this.adjust(-1));
  private readonly plus = button('+', () => this.adjust(1));
  private readonly max = button(t('military.max'), () => this.adjust(Infinity));
  private readonly info = el('div', 'military__preview');
  private readonly confirm = el('input');
  private readonly confirmRow = el('label', 'military__warning');
  private readonly start = button(t('military.start'), () => this.submit());
  private readonly queue = el('div', 'military__queue');
  private readonly armyPanel: ArmyPanel;
  private state: ArmyState | null = null;
  private tick = 0;
  private selected: number | null = null;
  private sitesKey = '';
  private preview: ReturnType<typeof recruitmentPreview> = null;

  constructor(parent: HTMLElement, private readonly handlers: MilitaryHandlers, settings?: HTMLElement) {
    const header = el('div', 'military__header');
    header.append(el('h2', 'ui-title', t('military.title')), button(t('military.close'), handlers.onClose));
    const left = el('section', 'military__column');
    // Keep summary nodes mounted: replacing a hovered row every game tick dismisses its tooltip.
    for (const key of SUMMARY_KEYS) {
      const row = key === 'military.strength' ? this.strengthRow : el('div', 'military__line');
      const value = el('strong', 'ui-num');
      row.append(el('span', '', t(key)), value);
      this.summaryValues.set(key, value);
      this.summary.append(row);
    }
    this.strengthRow.tabIndex = 0;
    const siteLabel = el('label', 'military__field', t('military.site'));
    this.site.setAttribute('aria-label', t('military.site'));
    siteLabel.append(this.site);
    this.site.addEventListener('change', () => this.selectProvince(Number(this.site.value)));
    this.size.type = 'number'; this.size.step = '1'; this.size.min = '5'; this.size.value = '20';
    this.size.setAttribute('aria-label', t('military.size'));
    this.size.addEventListener('input', () => { this.confirm.checked = false; this.renderPreview(); });
    const controls = el('div', 'military__controls');
    controls.append(this.minus, this.size, this.plus, this.max);
    this.confirm.type = 'checkbox';
    this.confirm.addEventListener('change', () => this.syncSubmit());
    this.confirmRow.append(this.confirm, el('span', '', t('military.confirm')));
    this.start.classList.add('ui-button--primary');
    left.append(this.summary, el('h3', '', t('military.recruit')), siteLabel, button(t('military.mapPick'), handlers.onMapPick),
      el('label', 'ui-label', t('military.size')), controls, this.info, this.confirmRow, this.start);
    const right = el('section', 'military__column');
    right.append(el('h3', '', t('military.queue')), this.queue, el('h3', '', t('military.units')));
    this.armyPanel = new ArmyPanel(right, handlers);
    if (settings) right.append(settings);
    this.element.append(header, left, right); parent.append(this.element);
  }

  update(state: ArmyState, ordering: number | null, selected: number | null, hint: string | null = null): void {
    this.state = state; this.tick = state.tick ?? 0;
    const m = militarySummary(state);
    const values: Record<(typeof SUMMARY_KEYS)[number], string> = {
      'military.ready': formatInt(m.ready), 'military.requested': formatInt(m.requested),
      'military.gathering': formatInt(m.gathered) + ' / ' + formatInt(m.gatheringRequested),
      'military.training': formatInt(m.training), 'military.returning': formatInt(m.returning),
      'military.militia': formatInt(m.militia), 'military.levy': formatInt(m.committed) + ' / ' + formatInt(m.limit),
      'military.slots': m.slots + ' / ' + m.armyLimit, 'military.strength': number.format(m.strength),
    };
    for (const key of SUMMARY_KEYS) {
      const node = this.summaryValues.get(key)!;
      if (node.textContent !== values[key]) node.textContent = values[key];
    }
    const strengthHint = militaryStrengthHint(state);
    if (this.strengthRow.title !== strengthHint) this.strengthRow.title = strengthHint;
    this.strengthRow.setAttribute('aria-label', t('military.strength') + ': ' + values['military.strength'] + '. ' + strengthHint);
    const sites = state.eco.provinces.map(p => ({ id: p.id, ...recruitSite(state, p.id) }));
    if (!sites.some(p => p.id === this.selected)) {
      this.selected = sites.find(p => p.max >= 5)?.id ?? sites[0]?.id ?? null;
      this.confirm.checked = false;
    }
    const key = JSON.stringify(sites);
    if (key !== this.sitesKey) {
      this.sitesKey = key;
      this.site.replaceChildren(...sites.map(p => {
        const option = el('option', '', provinceName(state.eco.seed, p.id) + ' · ' + formatInt(p.max));
        option.value = String(p.id); return option;
      }));
    }
    this.site.value = this.selected === null ? '' : String(this.selected);
    this.site.disabled = sites.length === 0;
    if (document.activeElement !== this.size) this.clampSize();
    this.renderPreview();
    this.queue.replaceChildren(...(state.eco.musterOrders ?? []).map(o => {
      const status = musterStatus(state, o);
      const card = el('section', 'military__order');
      const progress = el('progress', 'military__progress');
      progress.max = o.phase === 'training' ? GATHER_DAYS : o.requested;
      progress.value = o.phase === 'training' ? GATHER_DAYS - o.trainingDaysLeft : o.gathered;
      card.append(el('strong', '', provinceName(state.eco.seed, o.province)),
        line(t('military.requested'), formatInt(o.requested)),
        line(t('military.gathered'), formatInt(o.gathered)),
        el('span', '', o.phase === 'training' ? t('army.musterTraining').replace('{n}', String(o.trainingDaysLeft)) : t('military.gathering')),
        progress, el('p', 'military__note', status.blocker ?? t('military.eta').replace('{n}', String(status.days))),
        el('p', 'military__note', t('military.refund').replace('{n}', amount(status.refund))),
        button(t('military.cancel'), () => this.handlers.onCancel(o.id)));
      return card;
    }));
    if (!state.eco.musterOrders?.length) this.queue.append(el('p', 'military__note', t('military.empty')));
    this.armyPanel.update(state, ordering, selected, hint);
  }

  selectProvince(id: number): boolean {
    if (!this.state?.eco.provinces.some(p => p.id === id)) return false;
    this.selected = id; this.site.value = String(id); this.confirm.checked = false;
    this.clampSize(); this.renderPreview(); return true;
  }

  clear(): void {
    this.state = null; this.selected = null; this.sitesKey = ''; this.size.value = '20'; this.confirm.checked = false;
    this.preview = null; this.armyPanel.clear(); this.queue.replaceChildren();
    for (const value of this.summaryValues.values()) value.textContent = '';
    this.strengthRow.title = ''; this.strengthRow.removeAttribute('aria-label');
  }

  private limit(): number { return this.state && this.selected !== null ? recruitSite(this.state, this.selected).max : 0; }
  private clampSize(): void {
    const max = this.limit();
    this.size.max = String(Math.max(5, max));
    const next = String(Math.max(5, Math.min(max, Math.round(Number(this.size.value)) || 5)));
    if (next !== this.size.value) this.confirm.checked = false;
    this.size.value = next;
  }
  private adjust(delta: number): void {
    this.size.value = String(Math.max(5, Math.min(this.limit(), (Math.round(Number(this.size.value)) || 5) + delta)));
    this.confirm.checked = false; this.renderPreview();
  }
  private renderPreview(): void {
    const state = this.state, id = this.selected, size = Number(this.size.value);
    const site = state && id !== null ? recruitSite(state, id) : { max: 0, blocker: t('army.recruitErr.notOwn') };
    this.size.max = String(Math.max(5, site.max));
    this.minus.disabled = site.max < 5 || size <= 5; this.plus.disabled = site.max < 5 || size >= site.max; this.max.disabled = site.max < 5;
    this.preview = state && id !== null && Number.isSafeInteger(size) && size >= 5 && size <= site.max
      ? recruitmentPreview(state, id, size, this.tick) : null;
    const p = this.preview;
    this.info.replaceChildren(line(t('military.available'), formatInt(site.max)));
    if (!p) this.info.append(el('p', 'military__note', site.blocker ?? t('military.invalidSize')));
    else {
      this.info.append(line(t('military.cost'), amount(p.cost)), line(t('military.civilians'), p.before + ' → ' + p.after),
        el('p', 'military__note', t('military.eta').replace('{n}', String(p.days))),
        el('h4', '', t('military.monthly')),
        line(t('resource.food'), signedAmount(p.food) + ' (' + signedAmount(p.foodDelta) + ')'),
        line(t('resource.wood'), signedAmount(p.wood) + ' (' + signedAmount(p.woodDelta) + ')'),
        line(t('resource.stone'), signedAmount(p.stone) + ' (' + signedAmount(p.stoneDelta) + ')'));
    }
    const forecast = p ?? (state ? militaryFoodForecast(state, this.tick) : null);
    if (forecast) {
      this.info.append(el('h4', '', t(p ? 'military.forecast' : 'military.currentForecast')),
        el('p', forecast.firstShortage === null ? 'military__forecast ui-num' : 'military__forecast military__warning ui-num',
          militaryForecastLine(forecast, this.tick)),
        el('p', 'military__note', t('military.assumption')));
      if (forecast.stock.includes(null)) this.info.append(el('p', 'military__note', t('military.afterShortage')));
    }
    this.confirmRow.hidden = !p || p.firstShortage === null;
    if (this.confirmRow.hidden) this.confirm.checked = false;
    this.syncSubmit();
  }
  private syncSubmit(): void {
    this.start.disabled = !this.preview || (this.preview.firstShortage !== null && !this.confirm.checked);
  }
  private submit(): void {
    if (this.start.disabled || this.selected === null) return;
    this.handlers.onRecruit(this.selected, Number(this.size.value), this.confirm.checked);
    this.confirm.checked = false; this.syncSubmit();
  }
}
