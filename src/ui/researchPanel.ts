import { DIRECTIONS, ERAS, TECHNOLOGIES, techDef, type DirectionId, type TechId } from '../content/technologies';
import type { Army } from '../game/armies';
import type { Economy } from '../game/economy';
import { autoContinuationEnabled, nextResearchCandidate } from '../game/tech/continuation';
import { activateResearchFocus } from '../game/tech/focus';
import { researchInputs, researchOf } from '../game/tech/integration';
import { effectiveCost, practicePercent, researchCapacity, researchForecasts } from '../game/tech/speed';
import { canResearch, completedCount, EFFORT_PRESETS, eraOf, pauseResearch, selectResearch, setAutoContinuation, setResearchEffort, type ResearchState } from '../game/tech/state';
import type { Tribe } from '../game/tribes';
import { researchRu as r, techDirectionRu, techEraRu, techRu } from '../i18n/techRu';
import type { World } from '../sim/world/types';
import { el } from './dom';
import { adjustResearchEffort, idleResearchDirections, idleResearchText, latestResearchCompletions, researchFocusHint, researchNoticeTarget, researchNoticeText } from './researchModel';
import { tribeDisplayName } from './tribeSession';
import './researchPanel.css';

const number = (n: number): string => (n / 100).toFixed(2).replace('.', ',');
function button(text: string, action: () => void, disabled = false): HTMLButtonElement {
  const b = el('button', 'ui-button research__button', text);
  b.type = 'button';
  b.disabled = disabled;
  b.addEventListener('click', action);
  return b;
}

interface PanelData { eco: Economy; world: World; tribes: readonly Tribe[]; armies: readonly Army[] }

export class ResearchPanel {
  readonly element = el('div', 'research');
  private selected: TechId | null = null;
  private tab: 'tree' | 'directions' | 'peoples' = 'tree';
  private data: PanelData | null = null;

  constructor(private readonly onChange: (state: ResearchState) => void, private readonly onClose: () => void) {}

  clear(): void {
    this.selected = null;
    this.tab = 'tree';
    this.data = null;
    this.element.replaceChildren();
  }

  update(eco: Economy, world: World, tribes: readonly Tribe[], armies: readonly Army[]): void {
    this.data = { eco, world, tribes, armies };
    this.render();
  }

  chooseNext(direction?: DirectionId): void {
    if (!this.data) return;
    const state = researchOf(this.data.eco);
    const candidate = direction ? state.active[direction] ?? nextResearchCandidate(state, direction)
      : researchNoticeTarget(state, latestResearchCompletions(state));
    if (candidate) this.selected = candidate;
    this.tab = 'tree';
    this.render(true);
    this.element.querySelector('.research__tech[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  private command(next: ResearchState | null): void {
    if (next !== null) this.onChange(next);
  }

  private render(resetDetails = false): void {
    const data = this.data;
    if (!data) return;
    const { eco, world, tribes, armies } = data;
    const state = researchOf(eco);
    const tabs = el('div', 'research__tabs');
    const tree = button(r.tree, () => { this.tab = 'tree'; this.render(); });
    const directions = button(r.directions, () => { this.tab = 'directions'; this.render(); });
    const peoples = button(r.peoples, () => { this.tab = 'peoples'; this.render(); });
    tree.setAttribute('aria-pressed', String(this.tab === 'tree'));
    directions.setAttribute('aria-pressed', String(this.tab === 'directions'));
    peoples.setAttribute('aria-pressed', String(this.tab === 'peoples'));
    tabs.append(el('strong', 'research__title', r.title), tree, directions, peoples,
      el('strong', 'research__era', techEraRu[eraOf(state.completed)]), button(r.close, this.onClose));
    const auto = el('label', 'research__auto');
    const check = el('input');
    check.type = 'checkbox';
    check.checked = autoContinuationEnabled(state);
    check.addEventListener('change', () => this.command(setAutoContinuation(state, check.checked)));
    auto.title = r.autoHint;
    auto.append(check, el('span', '', r.autoContinue));
    const header = el('header', 'research__header');
    header.append(tabs, auto);
    const status = el('div', 'research__status');
    for (const d of DIRECTIONS) {
      const current = state.active[d];
      const row = el('div', 'research__status-row');
      row.append(el('strong', '', techDirectionRu[d]), el('span', '', current ? techRu[current].name : idleResearchText(state, d)));
      if (!current && nextResearchCandidate(state, d)) row.append(button(r.next, () => this.chooseNext(d)));
      else if (current) row.append(el('small', 'research__note', Math.min(100, Math.floor((state.progress[current] ?? 0) * 100 / effectiveCost(state, current))) + '% · ' + state.effort[d] + '%'));
      status.append(row);
    }
    header.append(status);
    const discoveries = latestResearchCompletions(state);
    if (discoveries.length) header.append(el('small', 'research__recent', researchNoticeText(state, discoveries, false)));
    if (this.tab === 'peoples') {
      const panel = this.comparison(data, state);
      panel.classList.add('research__pane');
      const oldTop = this.element.querySelector('.research__peoples')?.scrollTop ?? 0;
      this.element.replaceChildren(header, panel);
      panel.scrollTop = oldTop;
      return;
    }
    const inputs = researchInputs(eco, world, armies, 1, tribes.filter((t) => t.met).length);
    const capacity = researchCapacity(state, inputs);
    const forecasts = researchForecasts(state, inputs, eco.monthsRun + 1);
    const summary = el('div', 'research__summary',
      r.capacity + ': ' + number(capacity.capacity) + ' · ' + r.population + ': ' + inputs.population
      + ' · ' + r.houses + ': ' + capacity.scholarlyGroups + ' · ' + r.literacy + ': +' + number(capacity.literacyBonus)
      + ' · ' + r.crisis + ': ' + capacity.crisisPercent + '%');
    if (this.tab === 'directions') {
      const slots = el('div', 'research__slots');
      for (const d of DIRECTIONS) {
        const current = forecasts[d];
        const card = el('section', 'research__slot');
        card.append(el('strong', '', techDirectionRu[d]), el('div', '', current ? techRu[current.id].name : r.empty));
        const progress = el('progress', 'research__progress');
        progress.max = current?.cost ?? 1;
        progress.value = Math.min(progress.max, current?.progress ?? 0);
        card.append(progress, el('div', '', current ? Math.min(100, Math.floor(current.progress * 100 / current.cost)) + '% · '
          + (current.months === null ? r.noSpeed : current.months + ' ' + r.months) : r.noSpeed));
        const effort = el('div', 'research__effort');
        effort.append(
          button('−', () => this.command(setResearchEffort(state, adjustResearchEffort(state.effort, d, -5))), state.effort[d] === 0),
          el('span', '', state.effort[d] + '%'),
          button('+', () => this.command(setResearchEffort(state, adjustResearchEffort(state.effort, d, 5))), state.effort[d] === 100),
        );
        const focus = activateResearchFocus(state, d, eco.monthsRun);
        const hint = researchFocusHint(state, d, eco.monthsRun);
        const focusButton = button(r.focus, () => this.command(focus), focus === null);
        focusButton.title = hint;
        card.append(effort, el('div', '', r.effective + ': ' + number(current?.allocated ?? 0)),
          focusButton, el('small', 'research__focus-hint', hint));
        if (current) card.append(button(r.pause, () => this.command(pauseResearch(state, d))));
        slots.append(card);
      }
      const presets = el('div', 'research__tabs');
      for (const key of ['balanced', 'economic', 'social', 'military', 'equal'] as const) {
        presets.append(button(r[key], () => this.command(setResearchEffort(state, EFFORT_PRESETS[key]))));
      }
      const controls = el('div', 'research__pane research__controls');
      controls.append(summary, slots, presets, el('p', 'research__note', r.redistributed));
      const oldTop = this.element.querySelector('.research__controls')?.scrollTop ?? 0;
      this.element.replaceChildren(header, controls);
      controls.scrollTop = oldTop;
      return;
    }
    const treeScroll = el('div', 'research__scroll research__pane');
    if (!this.selected) {
      const d = idleResearchDirections(state)[0];
      this.selected = (d ? nextResearchCandidate(state, d) : null) ?? DIRECTIONS.map(d => state.active[d]).find(id => id !== null) ?? null;
    }
    const grid = el('div', 'research__grid');
    for (const era of ERAS) {
      const section = el('section', 'research__column');
      section.append(el('h3', '', techEraRu[era]));
      for (const direction of DIRECTIONS) {
        const lane = el('div', 'research__lane');
        lane.append(el('h4', '', techDirectionRu[direction]));
        const cards = el('div', 'research__cards');
        for (const def of TECHNOLOGIES.filter((t) => t.era === era && t.direction === direction)) {
          const status = state.completed[def.id] !== undefined ? 'completed'
            : state.active[direction] === def.id ? 'active' : !canResearch(state, def.id) ? 'locked'
            : state.progress[def.id] !== undefined ? 'paused' : 'available';
          const b = button(techRu[def.id].name + ' · ' + r[status], () => { this.selected = def.id; this.render(true); });
          b.classList.add('research__tech', 'research__tech--' + status);
          b.setAttribute('aria-pressed', String(this.selected === def.id));
          if (def.prerequisites.length > 0) {
            b.append(el('small', 'research__prerequisites', r.requirements + ': ' + def.prerequisites.map((id) => techRu[id].name).join(', ')));
          }
          cards.append(b);
        }
        lane.append(cards);
        section.append(lane);
      }
      grid.append(section);
    }
    treeScroll.append(grid);
    const oldScroll = this.element.querySelector('.research__scroll')?.scrollTop ?? 0;
    const oldDetails = resetDetails ? 0 : this.element.querySelector('.research__detail-content')?.scrollTop ?? 0;
    const details = el('section', 'research__details');
    const detailContent = el('div', 'research__detail-content research__pane');
    if (this.selected) {
      const id = this.selected;
      const def = techDef(id);
      const text = techRu[id];
      const f = forecasts[def.direction];
      const action = button(state.completed[id] !== undefined ? r.completed : state.active[def.direction] === id ? r.active : r.select,
        () => this.command(selectResearch(state, def.direction, id)), !canResearch(state, id) || state.active[def.direction] === id);
      action.classList.add('ui-button--primary');
      details.append(el('h3', '', text.name), action);
      detailContent.append(el('p', '', text.description), el('p', 'research__note', text.history),
        el('p', '', r.requirements + ': ' + (def.prerequisites.map((p) => techRu[p].name).join(', ') || r.noRequirements)));
      if (def.eraGate) detailContent.append(el('p', '', r.gate.replace('{era}', techEraRu[def.eraGate.previousEra])
        .replace('{n}', String(completedCount(state.completed, def.eraGate.previousEra)))
        .replace('{total}', String(def.eraGate.requiredCount)).replace('{tech}', techRu[def.eraGate.requiredTechnology].name)));
      detailContent.append(el('p', '', r.baseCost + ': ' + def.baseCost + ' · ' + r.cost + ': ' + number(effectiveCost(state, id))
        + ' · ' + r.diffusion + ': −' + (state.diffusion[id] ?? 0) + '%'),
        el('p', '', r.practice + ': +' + practicePercent(id, inputs.counts) + '% · ' + r.progress + ': ' + number(state.progress[id] ?? 0)));
      if (f?.id === id) detailContent.append(el('p', '', r.capacity + ': ' + number(f.speed) + ' · ' + r.eta + ': '
        + (f.months === null ? r.noSpeed : f.months + ' ' + r.months)));
    } else detailContent.append(el('p', '', r.chooseCard));
    details.append(detailContent);
    const body = el('div', 'research__body');
    body.append(treeScroll, details);
    this.element.replaceChildren(header, body);
    treeScroll.scrollTop = oldScroll;
    detailContent.scrollTop = oldDetails;
  }

  private comparison(data: PanelData, state: ResearchState): HTMLElement {
    const panel = el('div', 'research__peoples');
    const own = el('section', 'research__details');
    own.append(el('h3', '', r.ourPeople + ' · ' + techEraRu[eraOf(state.completed)]),
      el('p', '', r.discovered + ': ' + Object.keys(state.completed).length + ' / 26'));
    panel.append(own);
    for (const tribe of data.tribes.filter((t) => t.met).sort((a, b) => a.id - b.id)) {
      const intel = state.intelligence.find((i) => i.ownerId === tribe.id);
      const row = el('section', 'research__details');
      row.append(el('h3', '', tribeDisplayName(tribe, data.eco.seed)));
      if (!intel) row.append(el('p', '', r.noIntel));
      else row.append(el('p', '', techEraRu[intel.era] + ' · ' + r.discovered + ': ' + intel.completed.length + ' / 26'),
        el('small', '', r.observed.replace('{n}', String(Math.max(0, data.eco.monthsRun - intel.month)))),
        el('p', '', intel.completed.map((id) => techRu[id].name).join(', ')));
      panel.append(row);
    }
    return panel;
  }
}
