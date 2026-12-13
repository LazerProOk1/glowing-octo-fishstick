import { provinceName } from '../game/names';
import { t } from '../i18n/ru';
import { el } from './dom';
import { button, fill, line, note, signed } from './landsElements';
import { filterLands, journeyDays, landsError, landsModel, strengthenError, landsBurdenRows, landsControlRow, landsListText, landsOutputRows, landsSummaryRows, landsRatio, type LandTextRow, type LandsState, type LandsFilter, type LandRow } from './landsModel';
import { landsMarks } from './landsMap';
import { RelocationDialog, type DialogHandlers } from './relocationDialog';
import './landsWindow.css';

export interface LandsHandlers extends DialogHandlers { close(): void; showMap(id: number): void; marks(marks: Uint8Array | null): void }
const filters: LandsFilter[] = ['all', 'troubled', 'captured', 'disconnected'];
function textRow(row: LandTextRow): HTMLElement {
  const node = line(row.label, row.value);
  if (row.hint) {
    node.title = row.hint;
    node.classList.add('lands__help');
    node.tabIndex = 0;
    node.setAttribute('aria-label', row.label + ': ' + row.value + '. ' + row.hint);
  }
  return node;
}
function mapLegend(): HTMLElement {
  const legend = el('div', 'lands__legend');
  legend.setAttribute('role', 'group');
  legend.setAttribute('aria-label', t('lands.mapLegend'));
  for (const kind of ['high', 'medium', 'low', 'disconnected'] as const) {
    const item = el('span', 'lands__legend-item');
    const swatch = el('span', 'lands__swatch');
    swatch.dataset.kind = kind;
    swatch.setAttribute('aria-hidden', 'true');
    item.title = t(`lands.legend.${kind}Help`);
    item.append(swatch, el('span', '', t(`lands.legend.${kind}`)));
    legend.append(item);
  }
  return legend;
}
export class LandsWindow {
  readonly element = el('div', 'lands');
  private readonly summary = el('section', 'lands__summary');
  private readonly list = el('div', 'lands__list');
  private readonly select = el('select', 'lands__input');
  private readonly detail = el('section', 'lands__details');
  private readonly journeys = el('section', 'lands__details');
  private readonly status = el('p', 'lands__warning');
  private readonly dialog: RelocationDialog;
  private selected: number | null = null;
  private modelKey = '';
  private summaryKey = '';
  private detailKey = '';
  private journeysKey = '';
  private marksKey = '';
  private cached: { state: LandsState; model: ReturnType<typeof landsModel> } | null = null;

  constructor(parent: HTMLElement, private readonly handlers: LandsHandlers) {
    const header = el('header', 'lands__header');
    header.append(el('h2', 'ui-title', t('lands.title')), button(t('lands.close'), handlers.close));
    this.select.setAttribute('aria-label', t('lands.list'));
    for (const filter of filters) {
      const option = el('option', '', t(`lands.filter.${filter}`)); option.value = filter; this.select.append(option);
    }
    this.select.addEventListener('change', () => { this.modelKey = ''; this.update(); });
    const left = el('section', 'lands__column');
    left.append(el('h3', '', t('lands.list')), this.select, this.list);
    const right = el('section', 'lands__column');
    this.dialog = new RelocationDialog(handlers);
    this.status.setAttribute('role', 'status');
    right.append(this.detail, this.dialog.element, this.status, el('h3', '', t('lands.journeys')), this.journeys);
    this.element.append(header, this.summary, left, right); parent.append(this.element);
  }

  closeDialog(): boolean { return this.dialog.close(); }
  hide(): void { this.dialog.close(); this.marksKey = ''; this.handlers.marks(null); }
  clear(): void { this.hide(); this.selected = null; this.modelKey = ''; this.summaryKey = ''; this.detailKey = ''; this.journeysKey = ''; this.cached = null; this.status.textContent = ''; }
  update(): void {
    const state = this.handlers.state();
    if (!state) return;
    const old = this.cached?.state;
    const model = old && old.eco === state.eco && old.world === state.world && old.tick === state.tick
      && old.armies === state.armies && old.tribes === state.tribes && old.battles === state.battles
      ? this.cached!.model : landsModel(state);
    this.cached = { state, model };
    const marksKey = model.rows.map(p => p.id + ':' + (p.control >= 70 ? 2 : p.control >= 40 ? 1 : 0) + ':' + Number(p.distance === null)).join(',');
    if (marksKey !== this.marksKey) { this.marksKey = marksKey; this.handlers.marks(landsMarks(state.world.provinces.length, model.rows)); }
    const rows = filterLands(model.rows, this.select.value as LandsFilter);
    if (!rows.some(p => p.id === this.selected)) {
      this.selected = rows[0]?.id ?? null;
      this.dialog.close();
    }
    const summaryRows = landsSummaryRows(model);
    const summaryKey = JSON.stringify({ summaryRows, overload: model.overload, atRisk: model.atRisk });
    if (summaryKey !== this.summaryKey) {
      this.summaryKey = summaryKey;
      this.summary.replaceChildren(...summaryRows.map(textRow), mapLegend());
      if (model.overload) this.summary.append(note(fill('lands.overload', { n: model.overload }), true));
      if (model.atRisk) this.summary.append(note(fill('governance.low', { n: model.atRisk }), true));
    }
    const key = JSON.stringify({ model, filter: this.select.value, selected: this.selected });
    if (key !== this.modelKey) {
      this.modelKey = key;
      const nodes = rows.map(p => {
        const b = button('', () => { this.selected = p.id; this.dialog.close(); this.status.textContent = ''; this.update(); });
        b.classList.add('lands__land'); b.setAttribute('aria-pressed', String(p.id === this.selected));
        b.dataset.control = p.control < 40 ? 'low' : p.control < 70 ? 'medium' : 'high';
        b.append(el('strong', '', p.name + (p.capital ? ' · ' + t('lands.capital') : '')),
          el('span', 'lands__note', t('lands.population') + ': ' + p.population + ' · ' + t('lands.control') + ': ' + p.control + '%' + (p.change ? ' (' + fill('lands.controlChange', { n: signed(p.change) }) + ')' : '')),
          el('span', 'lands__note', landsListText(p)));
        return b;
      });
      this.list.replaceChildren(...nodes);
      if (!nodes.length) this.list.append(note(t('lands.empty')));
    }
    const row = rows.find(p => p.id === this.selected);
    this.renderDetail(state, row);
    this.dialog.update();
    this.renderJourneys(state);
  }

  private renderDetail(state: LandsState, p: LandRow | undefined): void {
    const error = p ? strengthenError(state, p.id) : null;
    const cooldown = p ? Math.max(0, 90 - state.tick + (state.eco.provinces.find(q => q.id === p.id)?.lastControlActionTick ?? -90)) : 0;
    const key = JSON.stringify({ p, error, cooldown });
    if (key === this.detailKey) return;
    this.detailKey = key; this.detail.replaceChildren();
    if (!p) return;
    const actions = el('div', 'lands__actions');
    const strengthen = button(t('lands.strengthen'), () => this.run({ kind: 'strengthen', id: p.id }));
    strengthen.disabled = error !== null;
    actions.append(strengthen, button(t('lands.relocate'), () => this.dialog.open('relocate', p.id)),
      button(t('lands.abandon'), () => this.dialog.open('abandon', p.id)), button(t('lands.showMap'), () => this.handlers.showMap(p.id)));
    this.detail.append(el('h3', '', p.name + (p.capital ? ' · ' + t('lands.capital') : '')), actions,
      line(t('lands.population'), landsRatio(p.population, p.cap)), line(t('lands.control'), p.control + '%'),
      textRow(landsControlRow(p)),
      ...p.reasons.filter(r => r.kind !== 'recovery' && r.delta !== 0).map(r => line(t(`lands.reason.${r.kind}`), signed(r.delta))),
      ...landsBurdenRows(p).map(textRow),
      line(t('lands.production'), p.production + '%'));
    if (p.control < 70) this.detail.append(note(t('lands.recruitBlocked'), true));
    if (p.control < 20 && !p.capital) this.detail.append(note(fill('lands.risk', { n: p.lowMonths }), true));
    for (const r of p.reasons) if (r.kind !== 'recovery' && r.delta !== 0) this.detail.append(note(t(`lands.advice.${r.kind}`)));
    if (p.integrationPenalty) this.detail.append(note(t('lands.advice.integration')));
    if (p.distancePenalty && p.distance !== null) this.detail.append(note(t('lands.advice.distance')));
    const output = landsOutputRows(p);
    this.detail.append(line(t('lands.buildings'), p.buildings.map(b => t(`building.${b}`)).join(', ') || t('lands.none')),
      el('h4', '', t('lands.output')), ...(output.length ? output.map(textRow) : [note(t('lands.noOutput'))]));
    if (p.control < 100) this.detail.append(note(fill('lands.strengthenCost', { n: Math.min(15, 100 - p.control) })));
    if (error === 'cooldown') this.detail.append(note(fill('lands.cooldown', { n: cooldown })));
    else if (error && error !== 'fullControl') this.detail.append(note(landsError(error)));
    if (error) strengthen.title = error === 'cooldown' ? fill('lands.cooldown', { n: cooldown }) : landsError(error);
  }
  private renderJourneys(state: LandsState): void {
    const groups = state.eco.relocationGroups ?? [];
    const key = JSON.stringify(groups);
    if (key === this.journeysKey) return;
    this.journeysKey = key;
    this.journeys.replaceChildren(...groups.map(g => {
      const card = el('div', 'lands__journey');
      const days = journeyDays(state.world, g);
      card.append(el('strong', '', fill('lands.journey', { from: provinceName(state.eco.seed, g.province), to: provinceName(state.eco.seed, g.target) })),
        note(g.initialPeople === g.people ? fill('lands.journeyNoDeaths', { n: g.people }) : fill('lands.journeyPeople', { n: g.people, deaths: g.initialPeople - g.people })),
        note(days === null ? fill('lands.displaced', { n: g.displacedDays }) : fill('lands.journeyDays', { n: days }), days === null),
        button(t('lands.return'), () => { if (window.confirm(t('lands.returnConfirm'))) this.run({ kind: 'return', id: g.id }); }));
      return card;
    }));
    if (!groups.length) this.journeys.append(note(t('lands.noJourneys')));
  }
  private run(action: Parameters<DialogHandlers['command']>[0]): void {
    this.status.textContent = this.handlers.command(action) ?? '';
    this.update();
  }
}
