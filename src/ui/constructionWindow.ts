import type { BuildingId } from '../game/buildings';
import { MAX_BUILD_ORDERS } from '../game/construction';
import { t } from '../i18n/ru';
import { button, candidateStatus, fill, gainAmount, gainText, line, priceText, syncNodes } from './constructionElements';
import { BUILD_CATEGORIES, constructionMarks, constructionModel, sortBuildCandidates, type BuildCandidate, type BuildSort, type BuildState } from './constructionModel';
import { ConstructionQueue } from './constructionQueue';
import { crewGrowthText, crewRulesText, slotRulesText } from './constructionLimits';
import { el } from './dom';
import { icon } from './icons';
import type { BuildCommand, BuildHost } from './sessionBuild';
import './constructionWindow.css';

const sorts: BuildSort[] = ['benefit', 'slots', 'population', 'eta', 'name'];
export class ConstructionWindow {
  readonly element = el('div', 'construction');
  private readonly catalogue = new Map<BuildingId, { button: HTMLButtonElement; terms: HTMLElement }>();
  private readonly summary = el('div', 'construction__summary');
  private readonly sort = el('select', 'construction__select');
  private readonly list = el('div', 'construction__sites');
  private readonly empty = el('p', 'construction__note', t('construction.noLand'));
  private readonly details = el('div', 'construction__details');
  private readonly add = button(t('construction.add'), () => this.place());
  private readonly locate = button(t('construction.locate'), () => { if (this.selected !== null) this.host.locate(this.selected); });
  private readonly status = el('p', 'construction__warning');
  private readonly sitesPane = el('section', 'construction__pane');
  private readonly queuePane = el('section', 'construction__pane');
  private readonly sitesTab = button(t('construction.provinces'), () => this.showSites());
  private readonly queueTab = button(t('construction.queue'), () => this.showQueue());
  private readonly nodes = new Map<number, HTMLElement>();
  private readonly rows = new Map<number, (row: BuildCandidate) => void>();
  private readonly queue: ConstructionQueue;
  private building: BuildingId = 'granary';
  private selected: number | null = null;
  private marksKey: string | null = null;
  private cached: { state: BuildState; building: BuildingId; model: ReturnType<typeof constructionModel> } | null = null;

  constructor(parent: HTMLElement, private readonly host: BuildHost, close: () => void) {
    const header = el('header', 'construction__header');
    header.append(el('h2', 'ui-title', t('construction.title')), button(t('construction.close'), close));
    const left = el('section', 'construction__column');
    left.append(el('h3', '', t('construction.catalog')));
    for (const category of BUILD_CATEGORIES) {
      left.append(el('h4', 'construction__category', t(`construction.${category.id}`)));
      for (const id of category.buildings) {
        const b = button('', () => { this.building = id; this.showSites(); this.status.textContent = ''; this.update(); });
        b.classList.add('construction__building');
        const text = el('span', 'construction__building-text');
        const terms = el('span', 'construction__note ui-num');
        text.append(el('strong', '', t(`building.${id}`)), el('span', 'construction__note', t(`effect.${id}`)), terms);
        b.append(icon(id, 'construction__icon'), text);
        this.catalogue.set(id, { button: b, terms });
        left.append(b);
      }
    }
    const right = el('section', 'construction__column');
    this.sort.setAttribute('aria-label', t('construction.sort'));
    for (const sort of sorts) {
      const option = el('option', '', t(`construction.sort.${sort}`)); option.value = sort; this.sort.append(option);
    }
    this.sort.addEventListener('change', () => this.update());
    this.add.classList.add('ui-button--primary');
    this.status.setAttribute('role', 'status');
    this.queue = new ConstructionQueue(action => this.run(action), id => {
      this.selectProvince(id, false); this.host.locate(id);
    });
    const actions = el('div', 'construction__actions');
    actions.append(this.add, this.locate);
    const tabs = el('div', 'construction__tabs');
    tabs.append(this.sitesTab, this.queueTab);
    this.sitesPane.append(el('h3', '', t('construction.provinces')), this.sort, this.list, this.empty, this.details, actions);
    this.queuePane.append(el('h3', '', t('construction.queue')), this.queue.element);
    right.append(tabs, this.sitesPane, this.queuePane, this.status);
    this.showSites();
    this.element.append(header, this.summary, left, right);
    parent.append(this.element);
  }

  update(): void {
    const state = this.host.state();
    if (!state) return;
    const old = this.cached;
    const model = old && old.building === this.building && old.state.eco === state.eco
      && old.state.world === state.world && old.state.armies === state.armies && old.state.tribes === state.tribes
      ? old.model : constructionModel(state, this.building);
    this.cached = { state, building: this.building, model };
    const rows = sortBuildCandidates(model.rows, this.sort.value as BuildSort);
    if (!rows.some(p => p.id === this.selected)) this.selected = rows[0]?.id ?? null;
    const marksKey = this.selected + '|' + rows.map(r => r.id + ':' + r.status).sort().join(',');
    if (marksKey !== this.marksKey) {
      this.marksKey = marksKey;
      this.host.marks(constructionMarks(state.world.provinces.length, model.rows, this.selected));
    }
    const crews = line(t('construction.crews'), model.active + ' / ' + model.crews);
    crews.title = crewRulesText() + '\n' + t('construction.crewsSeparate') + '\n' + t('construction.techLimits');
    this.summary.replaceChildren(crews, line(t('construction.orders'), model.queue.length + ' / ' + MAX_BUILD_ORDERS),
      el('p', 'construction__note', crewGrowthText(model.crewGrowth) + ' ' + crewRulesText()),
      el('p', 'construction__note', t('construction.crewsSeparate') + ' ' + slotRulesText()),
      el('p', 'construction__note', t('construction.mapPick')), el('p', 'construction__note', t('construction.legend')));
    for (const entry of model.catalog) {
      const c = this.catalogue.get(entry.id)!;
      c.button.setAttribute('aria-pressed', String(entry.id === this.building));
      c.terms.textContent = priceText(entry.price) + ' · ' + fill('construction.days', { n: entry.days });
    }
    const ids = new Set(rows.map(r => r.id));
    for (const id of this.rows.keys()) if (!ids.has(id)) this.rows.delete(id);
    syncNodes(this.list, this.nodes, rows, row => this.createSite(row), (_node, row) => this.rows.get(row.id)!(row));
    this.empty.hidden = rows.length > 0;
    this.renderDetail(rows.find(p => p.id === this.selected));
    this.queue.update(model.queue);
    this.queueTab.textContent = t('construction.queue') + ' (' + model.queue.length + ')';
    this.host.updateInfo?.();
  }

  selectProvince(id: number, showSites = true): boolean {
    if (!this.host.state()?.eco.provinces.some(p => p.id === id)) return false;
    this.selected = id;
    if (showSites) this.showSites();
    this.status.textContent = '';
    this.update();
    if (showSites) this.nodes.get(id)?.scrollIntoView?.({ block: 'nearest' });
    return true;
  }
  selectBuilding(id: BuildingId): void { this.building = id; this.showSites(); this.update(); }
  /** Put keyboard users at the guided site, not on a vanished opening-strip button. */
  focusGuide(): void {
    const target = !this.queuePane.hidden ? this.queueTab : this.selected === null ? this.sitesTab : this.nodes.get(this.selected);
    (target ?? this.sitesTab).focus({ preventScroll: true });
  }
  showSites(): void { this.sitesPane.hidden = false; this.queuePane.hidden = true; this.sitesTab.setAttribute('aria-pressed', 'true'); this.queueTab.setAttribute('aria-pressed', 'false'); }
  showQueue(): void { this.sitesPane.hidden = true; this.queuePane.hidden = false; this.sitesTab.setAttribute('aria-pressed', 'false'); this.queueTab.setAttribute('aria-pressed', 'true'); }
  mapInfo(id: number | null): string | null {
    const row = this.cached?.model.rows.find(p => p.id === id);
    return row ? fill('construction.slots', { free: row.free, total: row.total }) + ' · ' + gainText(row.gain) + ' · ' + candidateStatus(row) : null;
  }
  closeConfirm(): boolean { return this.queue.closeConfirm(); }
  hide(): void {
    this.queue.hide(); this.host.marks(null); this.host.hover(null);
    this.marksKey = null; this.cached = null;
  }
  clear(): void {
    this.hide(); this.building = 'granary'; this.selected = null; this.sort.value = 'benefit'; this.showSites();
    this.queue.clear(); this.status.textContent = ''; this.list.replaceChildren(); this.nodes.clear(); this.rows.clear();
  }

  private createSite(initial: BuildCandidate): HTMLElement {
    let row = initial;
    const b = button('', () => this.selectProvince(row.id));
    b.classList.add('construction__site');
    const name = el('strong');
    const slots = el('span', 'construction__note');
    const gain = el('span', 'construction__note');
    const status = el('span', 'construction__site-status');
    b.append(name, slots, gain, status);
    b.addEventListener('pointerenter', () => this.host.hover(row.id));
    b.addEventListener('pointerleave', () => this.host.hover(null));
    b.addEventListener('focus', () => this.host.hover(row.id));
    b.addEventListener('blur', () => this.host.hover(null));
    this.rows.set(row.id, next => {
      row = next;
      b.dataset.status = row.status;
      b.setAttribute('aria-pressed', String(row.id === this.selected));
      name.textContent = row.name;
      slots.textContent = fill('construction.slots', { free: row.free, total: row.total }) + ' · ' + fill('construction.population', { n: row.population });
      gain.textContent = gainText(row.gain);
      status.textContent = candidateStatus(row);
    });
    return b;
  }

  private renderDetail(row: BuildCandidate | undefined): void {
    this.add.disabled = !row || row.error !== null;
    this.locate.disabled = !row;
    if (!row) { this.details.replaceChildren(); return; }
    this.details.replaceChildren(el('h4', '', t(`building.${this.building}`) + ' · ' + row.name),
      el('p', 'construction__note', fill('construction.copies', { built: row.built, reserved: row.reserved })),
      el('p', '', gainText(row.gain)), el('p', 'construction__note', candidateStatus(row)));
    if (row.error === 'badSlot') {
      this.details.append(el('p', 'construction__note', fill('construction.slotsBase', { n: row.growth.base })));
      if (row.growth.nextPopulation === null && !row.growth.pending) this.details.append(el('p', 'construction__note', t('construction.slotsNewLand')));
      if (row.growth.reserved) this.details.append(el('p', 'construction__note', t('construction.slotsReserved')));
    }
    if (row.error === 'maxReached') this.details.append(el('p', 'construction__note', fill('construction.copiesLimit', { n: row.buildingLimit })));
    if (row.gain.materialStorage !== undefined) this.details.append(line(t('construction.gain.materialStorage'), gainAmount(row.gain.materialStorage)));
    if (row.gain.spoilageSaved !== undefined) this.details.append(line(t('construction.gain.spoilage'), gainAmount(row.gain.spoilageSaved)));
    if (row.gain.annualFood !== undefined) this.details.append(line(t('construction.gain.annualFood'), gainAmount(row.gain.annualFood)),
      el('p', 'construction__note', t('construction.gain.seasonNote')));
    if (row.timing) this.details.append(el('p', 'construction__note', fill('construction.startIn', { n: row.timing.start }) + ' · ' + fill('construction.eta', { n: row.timing.finish })),
      el('p', 'construction__note', t('construction.estimate')));
    else if (!row.error) this.details.append(el('p', 'construction__note', t('construction.etaUnknown')));
    if (row.error && row.blocker) this.details.append(el('p', 'construction__note', t(`construction.block.${row.blocker}`)));
  }
  private place(): void {
    const row = this.cached?.model.rows.find(p => p.id === this.selected);
    if (!row || row.error) return;
    this.run({ kind: 'place', province: row.id, slot: row.slot, building: this.building });
  }
  private run(action: BuildCommand): void {
    this.status.textContent = this.host.command(action) ?? '';
    this.update();
  }
}
