import { formatInt, t, type RuKey } from '../i18n/ru';
import { el } from './dom';
import { slotGrowthText } from './constructionLimits';
import type { BuildCandidate, BuildGain } from './constructionModel';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const amount = (n: number): string => number.format(n / 100);
export function fill(key: RuKey, fields: Record<string, number | string>): string {
  let text = t(key);
  for (const [k, v] of Object.entries(fields)) text = text.replaceAll('{' + k + '}', String(v));
  return text;
}
export function button(text: string, action: () => void): HTMLButtonElement {
  const b = el('button', 'ui-button', text);
  b.type = 'button';
  b.addEventListener('click', () => { if (!b.disabled) action(); });
  return b;
}
export function line(label: string, value: string): HTMLElement {
  const row = el('div', 'construction__line');
  row.append(el('span', '', label), el('strong', 'ui-num', value));
  return row;
}
export function priceText(price: { wood: number; stone: number }): string {
  return [price.wood ? fill('build.wood', { n: amount(price.wood) }) : '',
    price.stone ? fill('build.stone', { n: amount(price.stone) }) : ''].filter(Boolean).join(' · ');
}
/** Estimates are rounded to whole units; actual payment/refund text keeps its precision. */
export function gainAmount(value: number, people = false): string {
  const whole = Math.round(Math.abs(value) / (people ? 1 : 100));
  return whole === 0 ? '0' : (value < 0 ? '−' : '+') + formatInt(whole);
}
export function gainText(gain: BuildGain): string {
  const label = gain.kind === 'food' && gain.season
    ? fill('construction.gain.seasonalFood', { season: t(`season.${gain.season}`) })
    : t(`construction.gain.${gain.kind}`);
  return label + ': ' + gainAmount(gain.value, gain.kind === 'capacity');
}
export function candidateStatus(row: BuildCandidate): string {
  if (row.error === 'badSlot') return t('construction.error.badSlot') + ' · ' + slotGrowthText(row.growth);
  if (row.error) return t(`construction.error.${row.error}`);
  if (row.blocker) return t(`construction.block.${row.blocker}`);
  return t(row.status === 'ready' ? 'construction.ready' : 'construction.waiting');
}
/** Reuse controls while time runs; moving a node only when its index changes preserves focus. */
export function syncNodes<T extends { id: number }>(
  parent: HTMLElement, cache: Map<number, HTMLElement>, items: readonly T[],
  create: (item: T) => HTMLElement, update: (node: HTMLElement, item: T) => void,
): void {
  const ids = new Set(items.map(item => item.id));
  for (const [id, node] of cache) if (!ids.has(id)) { node.remove(); cache.delete(id); }
  for (const [index, item] of items.entries()) {
    let node = cache.get(item.id);
    if (!node) { node = create(item); cache.set(item.id, node); }
    update(node, item);
    if (parent.children[index] !== node) {
      const focused = document.activeElement;
      const restore = focused instanceof HTMLElement && node.contains(focused);
      parent.insertBefore(node, parent.children[index] ?? null);
      if (restore) focused.focus({ preventScroll: true });
    }
  }
}
