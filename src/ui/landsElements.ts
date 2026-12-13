import { formatInt, t, type RuKey } from '../i18n/ru';
import { el } from './dom';
const amountNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const amount = (n: number) => amountNumber.format(n / 100);
export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + formatInt(Math.abs(n));
export function fill(key: RuKey, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), t(key));
}
export function line(label: string, value: string): HTMLElement {
  const row = el('div', 'lands__line');
  row.append(el('span', '', label), el('strong', 'ui-num', value));
  return row;
}
export function button(label: string, action: () => void): HTMLButtonElement {
  const b = el('button', 'ui-button', label);
  b.type = 'button'; b.addEventListener('click', () => { if (!b.disabled) action(); });
  return b;
}
export const note = (text: string, warning = false) => el('p', warning ? 'lands__warning' : 'lands__note', text);
