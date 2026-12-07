import { monthBreakdown } from '../game/breakdown';
import { authorityUpkeep, foodCap, materialCap, provinceReport, totalPop, type Economy } from '../game/economy';
import { provinceName } from '../game/names';
import { formatInt, t, translate } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { sectionCard } from './breakdownModel';
import { el } from './dom';
import { icon } from './icons';
import { attachRichTooltip, type TooltipCard, type TooltipHandle } from './richTooltip';
import { foodForecastModel, wayIcon } from './wayModel';

const resources = ['food', 'wood', 'stone'] as const;

interface ResourceCell {
  resource: 'population' | 'authority' | (typeof resources)[number];
  label: string;
  value: string;
  cap: string;
  delta: string;
  title: string;
  note?: string;
  /** Hover card with the reasons behind the monthly change; needs the world. */
  card: TooltipCard | null;
}

const statusIcons = { building: 'built', settling: 'settlers', hungry: 'famine' } as const;
type ProvinceStatus = keyof typeof statusIcons;

interface ProvinceRow {
  id: number;
  name: string;
  way: ReturnType<typeof wayIcon> | null;
  biome: string;
  population: string;
  food: string;
  statuses: ProvinceStatus[];
}

function signedInt(n: number): string {
  return `${n > 0 ? '+' : ''}${formatInt(n)}`;
}

const authorityNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

function signedAuthority(hundredths: number): string {
  const sign = hundredths > 0 ? '+' : hundredths < 0 ? '−' : '';
  return `${sign}${authorityNumber.format(Math.abs(hundredths) / 100)}`;
}

function authorityCell(eco: Economy, population: number, card: TooltipCard | null): ResourceCell {
  const delta = signedAuthority(eco.lastMonth.authority);
  const upkeep = authorityUpkeep(eco.provinces.length);
  return {
    resource: 'authority',
    label: t('resource.authority'),
    value: formatInt(Math.round(eco.authority / 100)),
    cap: '',
    delta: eco.lastMonth.authority === 0 ? '' : t('resource.authorityDelta').replace('{delta}', delta),
    title: t('resource.authorityTitle')
      .replace('{delta}', delta)
      .replace('{income}', signedAuthority(population))
      .replace('{upkeep}', signedAuthority(-upkeep)),
    card,
  };
}

export function resourceBarModel(eco: Economy, world?: World, tick = 0): ResourceCell[] {
  const label = t('resource.population');
  const population = totalPop(eco);
  const value = formatInt(population);
  const breakdown = world ? monthBreakdown(eco, world, tick) : null;
  return [
    {
      resource: 'population', label, value, cap: '', delta: '', title: `${label}: ${value}`,
      card: breakdown ? sectionCard(label, value, breakdown.population, { hundredths: false }) : null,
    },
    ...resources.map((resource) => {
      const label = t(`resource.${resource}`);
      const food = resource === 'food';
      const change = Math.floor(eco.lastMonth[resource] / 100);
      const delta = change === 0 ? '' : signedInt(change);
      const title = (food ? t('resource.foodTitle') : t('resource.monthlyTitle'))
        .replace('{label}', label)
        .replace('{delta}', delta || '0');
      const forecast = food && world ? foodForecastModel(eco, world, tick) : null;
      const amount = formatInt(Math.floor(eco[resource] / 100));
      const cap = ` / ${formatInt(Math.floor((food ? foodCap(eco) : materialCap(eco)) / 100))}`;
      return {
        resource,
        label,
        value: amount,
        cap,
        delta,
        title: forecast ? [title, ...forecast.lines].join('\n') : title,
        ...(forecast?.note ? { note: forecast.note } : {}),
        card: breakdown ? sectionCard(label, `${amount}${cap}`, breakdown[resource], forecast ? { note: forecast.lines.join('\n') } : {}) : null,
      };
    }),
    authorityCell(eco, population, breakdown ? sectionCard(t('resource.authority'), formatInt(Math.round(eco.authority / 100)), breakdown.authority) : null),
  ];
}

export function provinceListModel(world: World, eco: Economy): ProvinceRow[] {
  const rows: ProvinceRow[] = [];
  for (const { id, slots, settling = 0, way } of eco.provinces) {
    const province = world.provinces[id];
    if (!province?.isLand) continue;
    const report = provinceReport(eco, world, id);
    if (!report) continue;
    const biome = world.biomes.find((entry) => entry.id === province.biome);
    const statuses: ProvinceStatus[] = [];
    if (slots.some((slot) => slot && slot.monthsLeft > 0)) statuses.push('building');
    if (settling > 0) statuses.push('settling');
    // Food is pooled, so local production below consumption does not mean a province is starving.
    if (eco.famineStreak > 0 && report.pop > 0) statuses.push('hungry');
    rows.push({
      id,
      name: provinceName(world.params.seed, id),
      way: way ? wayIcon(way) : null,
      biome: biome ? translate(biome.nameKey) : province.biome,
      population: `${formatInt(report.pop)} / ${formatInt(report.cap)}`,
      food: signedInt(Math.floor((report.produce.food - report.eat) / 100)),
      statuses,
    });
  }
  return rows;
}

export class ResourceBar {
  private readonly root = el('section', 'resourcebar');
  private readonly cells = el('div', 'resourcebar__stocks');
  private readonly toggle = el('button', 'ui-button resourcebar__toggle');
  private readonly list = el('ul', 'province-list ui-panel');
  private snapshot: { eco: Economy; world: World } | null = null;
  private readonly stocks = new Map<string, { cell: HTMLElement; card: TooltipCard | null; tip: TooltipHandle }>();

  constructor(
    parent: HTMLElement,
    private readonly onProvinceClick: (id: number) => void,
    private readonly onListOpen: () => void = () => {},
  ) {
    this.root.hidden = true;
    this.list.hidden = true;
    this.list.id = 'owned-province-list';
    this.toggle.type = 'button';
    this.toggle.setAttribute('aria-expanded', 'false');
    this.toggle.setAttribute('aria-controls', this.list.id);
    this.toggle.addEventListener('click', () => {
      if (this.closeList()) return;
      this.onListOpen();
      this.list.hidden = false;
      this.toggle.setAttribute('aria-expanded', 'true');
      this.renderList();
    });
    this.root.addEventListener('keydown', (event) => {
      if (event.code === 'Space' && event.target instanceof HTMLButtonElement) event.stopPropagation();
    });
    this.root.append(this.cells, this.toggle, this.list);
    parent.append(this.root);
  }

  update(eco: Economy, world: World, tick = 0): void {
    this.snapshot = { eco, world };
    const models = resourceBarModel(eco, world, tick);
    this.cells.replaceChildren(...models.map(({ resource, label, value, cap, delta, note, card }) => {
      let entry = this.stocks.get(resource);
      if (!entry) {
        const cell = el('div', 'resourcebar__cell');
        const holder = { cell, card, tip: null as unknown as TooltipHandle };
        holder.tip = attachRichTooltip(cell, () => holder.card);
        entry = holder;
        this.stocks.set(resource, entry);
      }
      entry.card = card;
      const { cell } = entry;
      cell.setAttribute('aria-label', label);
      const values = el('div', 'resourcebar__value', value);
      if (cap) values.append(el('span', 'resourcebar__cap', cap));
      if (delta) {
        const tone = delta.startsWith('+') ? 'positive' : 'negative';
        values.append(el('span', `resourcebar__delta resourcebar__delta--${tone}`, delta));
      }
      if (note) values.append(el('span', 'resourcebar__delta resourcebar__delta--negative', note));
      cell.replaceChildren(icon(resource, `resourcebar__icon resourcebar__icon--${resource}`), values);
      return cell;
    }));
    for (const { tip } of this.stocks.values()) tip.refresh();
    this.toggle.textContent = t('provinceList.toggle').replace('{n}', formatInt(eco.provinces.length));
    this.toggle.disabled = eco.provinces.length === 0;
    if (this.toggle.disabled) this.closeList();
    else if (!this.list.hidden) this.renderList();
  }

  private renderList(): void {
    if (!this.snapshot) return;
    const { eco, world } = this.snapshot;
    const focused = (document.activeElement as HTMLElement | null)?.dataset.province;
    let focusTarget: HTMLButtonElement | undefined;
    const rows = provinceListModel(world, eco).map(({ id, name, way, biome, population, food, statuses }) => {
      const row = el('li');
      const button = el('button', 'ui-button province-list__row');
      button.type = 'button';
      button.dataset.province = String(id);
      if (button.dataset.province === focused) focusTarget = button;
      button.addEventListener('click', () => {
        this.closeList();
        this.onProvinceClick(id);
      });
      const location = el('span', 'province-list__location');
      const biomeLine = el('span', 'province-list__biome');
      if (way) biomeLine.append(icon(way, 'province-list__way'));
      biomeLine.append(biome);
      location.append(el('span', 'province-list__name', name), biomeLine);
      const foodValue = el('span', 'province-list__food');
      foodValue.title = t('provinceList.food').replace('{n}', food);
      foodValue.setAttribute('role', 'img');
      foodValue.setAttribute('aria-label', foodValue.title);
      foodValue.append(icon('food'), el('span', undefined, food));
      const indicators = el('span', 'province-list__statuses');
      for (const status of statuses) {
        const indicator = el('span', `province-list__status province-list__status--${status}`);
        indicator.title = t(`provinceList.${status}`);
        indicator.setAttribute('role', 'img');
        indicator.setAttribute('aria-label', indicator.title);
        indicator.append(icon(statusIcons[status]));
        indicators.append(indicator);
      }
      button.append(location, el('span', undefined, population), foodValue, indicators);
      row.append(button);
      return row;
    });
    this.list.replaceChildren(...rows);
    focusTarget?.focus({ preventScroll: true });
  }

  closeList(): boolean {
    if (this.list.hidden) return false;
    if (this.list.contains(document.activeElement)) this.toggle.focus();
    this.list.hidden = true;
    this.toggle.setAttribute('aria-expanded', 'false');
    return true;
  }

  get element(): HTMLElement {
    return this.root;
  }

  setVisible(on: boolean): void {
    if (!on) {
      this.closeList();
      this.snapshot = null;
      this.list.replaceChildren();
    }
    this.root.hidden = !on;
  }
}
