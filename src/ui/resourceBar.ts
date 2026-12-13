import { monthBreakdown } from '../game/breakdown';
import { dateOfTick } from '../game/calendar';
import { authorityCap, foodCap, materialCap, totalPop, type Economy } from '../game/economy';
import { otherMilitaryPeople, relocationPeople } from '../game/manpower';
import { playerFoodPayments } from '../game/foodOutlook';
import type { Tribe } from '../game/tribes';
import { SETTLER_POP, type Settlers } from '../game/settlers';
import { governanceUpkeep } from '../game/governance';
import { formatInt, t } from '../i18n/ru';
import { MONTHS_NOMINATIVE } from '../i18n/ruRound2';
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

const compactNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

/** Whole number, abbreviated as «12,3 тыс.» once it reaches 10 000. */
export function formatBarInt(n: number): string {
  const whole = Math.trunc(n);
  if (Math.abs(whole) < 10_000) return formatInt(whole);
  const sign = whole < 0 ? '−' : '';
  const thousands = Math.trunc(Math.abs(whole) / 100) / 10;
  return sign + t('resource.thousands').replace('{n}', compactNumber.format(thousands));
}

function signedInt(n: number): string {
  return `${n > 0 ? '+' : ''}${formatBarInt(n)}`;
}

const authorityNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const exactAuthorityNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

function signedAuthority(hundredths: number): string {
  const sign = hundredths > 0 ? '+' : hundredths < 0 ? '−' : '';
  return `${sign}${authorityNumber.format(Math.abs(hundredths) / 100)}`;
}

function authorityCell(eco: Economy, world: World | undefined, breakdown: ReturnType<typeof monthBreakdown>['authority'] | null): ResourceCell {
  const capVal = authorityCap(eco);
  const wholeValue = Math.round(eco.authority / 100);
  const wholeCap = Math.round(capVal / 100);
  const cap = ` / ${formatBarInt(wholeCap)}`;
  const value = formatBarInt(wholeValue);
  const change = breakdown?.total ?? eco.lastMonth.authority;
  const atCap = eco.authority >= capVal;
  const overCap = eco.authority > capVal;
  const capNote = overCap ? t('authority.overCapNote') : atCap ? t('authority.capNote') : '';
  const delta = signedAuthority(change);
  const upkeep = world ? governanceUpkeep(eco, world) : undefined;
  const upkeepText = upkeep === undefined ? t('lands.upkeepUnknown') : upkeep === 0 ? '0' : `−${exactAuthorityNumber.format(upkeep / 100)}`;
  const unrest = eco.unrest ?? false;
  const spendHint = atCap ? t('resource.authoritySpendHint') : '';
  const note = [capNote, spendHint, unrest && t('unrest.note')].filter(Boolean).join('\n');
  // The domain breakdown accounts for the discount in its research line. Move that part into
  // the displayed upkeep line without changing the total or double-counting the discount.
  const gross = -(breakdown?.lines.find(line => line.key === 'upkeep')?.amount ?? 0);
  const discount = upkeep === undefined ? 0 : gross - upkeep;
  const shown = breakdown && upkeep !== undefined ? { ...breakdown, lines: breakdown.lines.map(line =>
    line.key === 'upkeep' ? { ...line, amount: -upkeep } : line.key === 'research' ? { ...line, amount: line.amount - discount } : line)
    .filter(line => line.key !== 'research' || line.amount !== 0) } : breakdown;
  const card = shown ? sectionCard(t('resource.authority'), `${formatInt(wholeValue)} / ${formatInt(wholeCap)}`, shown, note ? { note } : {}) : null;
  const upkeepIndex = shown?.lines.findIndex(line => line.key === 'upkeep') ?? -1;
  if (upkeepIndex >= 0 && card?.rows[upkeepIndex]) card.rows[upkeepIndex]!.amount = upkeepText;
  const titleBase = t('resource.authorityTitle')
    .replace('{delta}', delta)
    .replace('{upkeep}', upkeepText);
  return {
    resource: 'authority',
    label: t('resource.authority'),
    value,
    cap,
    delta: overCap ? t('authority.overCap') : atCap ? t('authority.atCap') : change === 0 ? '' : t('resource.authorityDelta').replace('{delta}', delta),
    title: [titleBase, capNote, spendHint].filter(Boolean).join('\n'),
    ...(unrest ? { note: t('unrest.badge'), warning: true } : {}),
    card,
  };
}

/**
 * Stocks with their change at the next monthly update. With the world the change is the
 * projection of the hover card (the same «Итого за месяц»); without it, last month's change.
 */
export function resourceBarModel(eco: Economy, world?: World, tick = 0, armyWarriors = 0, settlers: readonly Settlers[] = [], tribes: readonly Tribe[] = []): ResourceCell[] {
  const label = t('resource.population');
  const settled = totalPop(eco);
  const travelling = relocationPeople(eco) + settlers.length * SETTLER_POP;
  const population = settled + travelling;
  const travelNote = travelling > 0 ? t('resource.populationTravel').replace('{settled}', formatInt(settled))
    .replace('{travelling}', formatInt(travelling)) : '';
  const value = formatBarInt(population);
  const payments = world ? playerFoodPayments(tribes, eco.monthsRun) : undefined;
  const production = world ? monthBreakdown(eco, world, tick, armyWarriors) : null;
  // Tribute is collected after production, spoilage and the storage limit.
  const paid = production ? Math.min(Math.max(0, eco.food + production.food.total), payments?.[0] ?? 0) : 0;
  const breakdown = production && paid > 0 ? {
    ...production,
    food: { total: production.food.total - paid, lines: [...production.food.lines, { key: 'tributeFood', amount: -paid }] },
  } : production;
  const nextMonth = dateOfTick(tick).month % 12;
  return [
    {
      resource: 'population', label, value, cap: '', delta: '', title: [`${label}: ${formatInt(population)}`, travelNote].filter(Boolean).join('\n'),
      card: breakdown ? sectionCard(label, formatInt(population), breakdown.population, { hundredths: false, note: travelNote }) : null,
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
      const forecast = food && world ? foodForecastModel(eco, world, tick, armyWarriors, payments) : null;
      const wholeAmount = Math.floor(eco[resource] / 100);
      const stockCap = food ? foodCap(eco) : materialCap(eco);
      const wholeCap = Math.floor(stockCap / 100);
      const woodFull = resource === 'wood' && eco.wood >= stockCap;
      const amount = formatBarInt(wholeAmount);
      const cap = ` / ${formatBarInt(wholeCap)}`;
      const cardTitle = food
        ? t('food.forecastTitle').replace('{month}', MONTHS_NOMINATIVE[nextMonth] ?? '')
        : label;
      const extraLines = forecast ? [...forecast.lines, t('outlook.conditional')] : [];
      if (woodFull) extraLines.push(t('resource.woodFullHint'));
      const card = breakdown
        ? sectionCard(cardTitle, `${formatInt(wholeAmount)} / ${formatInt(wholeCap)}`, breakdown[resource], extraLines.length ? { note: extraLines.join('\n') } : {})
        : null;
      if (card && food && breakdown) {
        const index = breakdown.food.lines.findIndex(({ key }) => key === 'armyEat');
        const row = card.rows[index];
        if (row) row.label = t('bd.armyEat').replace('{people}', formatInt(armyWarriors + otherMilitaryPeople(eco)));
      }
      return {
        resource,
        label,
        value: amount,
        cap,
        delta,
        title: [title, ...extraLines].join('\n'),
        ...(woodFull ? { note: t('resource.woodFull') } : {}),
        ...(forecast?.note ? { note: forecast.note } : {}),
        card,
      };
    }),
    authorityCell(eco, world, breakdown?.authority ?? null),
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

  update(eco: Economy, world: World, tick = 0, armyWarriors = 0, settlers: readonly Settlers[] = [], tribes: readonly Tribe[] = []): void {
    const models = resourceBarModel(eco, world, tick, armyWarriors, settlers, tribes);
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
