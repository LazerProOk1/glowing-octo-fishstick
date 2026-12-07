import { monthBreakdown } from '../game/breakdown';
import { authorityUpkeep, foodCap, materialCap, totalPop, type Economy } from '../game/economy';
import { formatInt, t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { sectionCard } from './breakdownModel';
import { el } from './dom';
import { icon } from './icons';
import { attachRichTooltip, type TooltipCard, type TooltipHandle } from './richTooltip';
import { foodForecastModel } from './wayModel';

export { provinceListModel } from './provinceListPanel';

const resources = ['food', 'wood', 'stone'] as const;

interface ResourceCell {
  resource: 'population' | 'authority' | (typeof resources)[number];
  label: string;
  value: string;
  cap: string;
  delta: string;
  title: string;
  note?: string;
  /** Warning look for the whole cell (unrest). */
  warning?: boolean;
  /** Hover card with the reasons behind the monthly change; needs the world. */
  card: TooltipCard | null;
}

function signedInt(n: number): string {
  return `${n > 0 ? '+' : ''}${formatInt(n)}`;
}

const authorityNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

function signedAuthority(hundredths: number): string {
  const sign = hundredths > 0 ? '+' : hundredths < 0 ? '−' : '';
  return `${sign}${authorityNumber.format(Math.abs(hundredths) / 100)}`;
}

function authorityCell(eco: Economy, population: number, change: number, card: TooltipCard | null): ResourceCell {
  const delta = signedAuthority(change);
  const upkeep = authorityUpkeep(eco.provinces.length);
  const unrest = eco.unrest ?? false;
  return {
    resource: 'authority',
    label: t('resource.authority'),
    value: formatInt(Math.round(eco.authority / 100)),
    cap: '',
    delta: change === 0 ? '' : t('resource.authorityDelta').replace('{delta}', delta),
    title: t('resource.authorityTitle')
      .replace('{delta}', delta)
      .replace('{income}', signedAuthority(population))
      .replace('{upkeep}', signedAuthority(-upkeep)),
    ...(unrest ? { note: t('unrest.badge'), warning: true } : {}),
    card: card && unrest ? { ...card, note: [card.note, t('unrest.note')].filter(Boolean).join('\n') } : card,
  };
}

/**
 * Stocks with their change at the next monthly update. With the world the change is the
 * projection of the hover card (the same «Итого за месяц»); without it, last month's change.
 */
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
      // Truncated toward zero so the bar shows the whole part of the card's «Итого» (−121,4 → −121).
      const change = Math.trunc((breakdown ? breakdown[resource].total : eco.lastMonth[resource]) / 100);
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
    authorityCell(
      eco, population, breakdown ? breakdown.authority.total : eco.lastMonth.authority,
      breakdown ? sectionCard(t('resource.authority'), formatInt(Math.round(eco.authority / 100)), breakdown.authority) : null,
    ),
  ];
}

export class ResourceBar {
  private readonly root = el('section', 'resourcebar');
  private readonly cells = el('div', 'resourcebar__stocks');
  private readonly stocks = new Map<string, { cell: HTMLElement; card: TooltipCard | null; tip: TooltipHandle }>();

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    this.root.append(this.cells);
    parent.append(this.root);
  }

  update(eco: Economy, world: World, tick = 0): void {
    const models = resourceBarModel(eco, world, tick);
    this.cells.replaceChildren(...models.map(({ resource, label, value, cap, delta, note, warning, card }) => {
      let entry = this.stocks.get(resource);
      if (!entry) {
        const cell = el('div', `resourcebar__cell resourcebar__cell--${resource}`);
        const holder = { cell, card, tip: null as unknown as TooltipHandle };
        holder.tip = attachRichTooltip(cell, () => holder.card);
        entry = holder;
        this.stocks.set(resource, entry);
      }
      entry.card = card;
      const { cell } = entry;
      cell.setAttribute('aria-label', label);
      cell.classList.toggle('resourcebar__cell--warning', warning ?? false);
      const values = el('div', 'resourcebar__value', value);
      if (cap) values.append(el('span', 'resourcebar__cap', cap));
      const text = el('div', 'resourcebar__text');
      text.append(values);
      if (resource !== 'population') {
        // Second line of a fixed-width cell: the change at the next update and a short warning.
        const sub = el('div', 'resourcebar__sub');
        const tone = delta.startsWith('+') ? 'positive' : delta ? 'negative' : 'zero';
        sub.append(el('span', `resourcebar__delta resourcebar__delta--${tone}`, delta || t('resource.zero')));
        if (note) sub.append(el('span', 'resourcebar__delta resourcebar__delta--negative', note));
        text.append(sub);
      }
      cell.replaceChildren(icon(resource, `resourcebar__icon resourcebar__icon--${resource}`), text);
      return cell;
    }));
    for (const { tip } of this.stocks.values()) tip.refresh();
  }

  get element(): HTMLElement {
    return this.root;
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
  }
}
