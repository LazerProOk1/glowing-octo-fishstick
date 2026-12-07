import { foodCap, totalPop, type Economy } from '../game/economy';
import { t } from '../i18n/ru';
import { el } from './dom';

const resources = ['food', 'wood', 'stone'] as const;

interface ResourceCell {
  label: string;
  value: string;
  cap: string;
  delta: string;
  title: string;
}

export function resourceBarModel(eco: Economy): ResourceCell[] {
  const label = t('resource.population');
  const value = String(totalPop(eco));
  return [
    { label, value, cap: '', delta: '', title: `${label}: ${value}` },
    ...resources.map((resource) => {
      const label = t(`resource.${resource}`);
      const food = resource === 'food';
      const change = Math.floor(eco.lastMonth[resource] / 100);
      const delta = change > 0 ? `+${change}` : change < 0 ? `−${-change}` : '';
      const title = (food ? t('resource.foodTitle') : t('resource.monthlyTitle'))
        .replace('{label}', label)
        .replace('{delta}', delta || '0');
      return {
        label,
        value: String(Math.floor(eco[resource] / 100)),
        cap: food ? ` / ${Math.floor(foodCap(eco) / 100)}` : '',
        delta,
        title,
      };
    }),
  ];
}

export class ResourceBar {
  private readonly root = el('section', 'resourcebar');

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    parent.append(this.root);
  }

  update(eco: Economy): void {
    this.root.replaceChildren(...resourceBarModel(eco).map(({ label, value, cap, delta, title }) => {
      const cell = el('div', 'resourcebar__cell');
      cell.title = title;
      const values = el('div', 'resourcebar__value', value);
      if (cap) values.append(el('span', 'resourcebar__cap', cap));
      if (delta) {
        const tone = delta.startsWith('+') ? 'positive' : 'negative';
        values.append(el('span', `resourcebar__delta resourcebar__delta--${tone}`, delta));
      }
      cell.append(el('div', 'resourcebar__label', label), values);
      return cell;
    }));
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
  }
}
