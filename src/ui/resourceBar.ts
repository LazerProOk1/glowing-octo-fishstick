import { foodCap, materialCap, totalPop, type Economy } from '../game/economy';
import { SEASON_FOOD_PERCENT, type Season } from '../game/seasons';
import { formatInt, t } from '../i18n/ru';
import { el } from './dom';
import { icon } from './icons';

const resources = ['food', 'wood', 'stone'] as const;

interface ResourceCell {
  resource: 'population' | (typeof resources)[number];
  label: string;
  value: string;
  cap: string;
  delta: string;
  title: string;
}

export function seasonFoodTooltip(season: Season): string {
  return t('resource.seasonFood')
    .replace('{season}', t(`season.${season}`))
    .replace('{n}', String(SEASON_FOOD_PERCENT[season]));
}

export function resourceBarModel(eco: Economy): ResourceCell[] {
  const label = t('resource.population');
  const value = formatInt(totalPop(eco));
  return [
    { resource: 'population', label, value, cap: '', delta: '', title: `${label}: ${value}` },
    ...resources.map((resource) => {
      const label = t(`resource.${resource}`);
      const food = resource === 'food';
      const change = Math.floor(eco.lastMonth[resource] / 100);
      const delta = change > 0 ? `+${formatInt(change)}` : change < 0 ? formatInt(change) : '';
      const title = (food ? t('resource.foodTitle') : t('resource.monthlyTitle'))
        .replace('{label}', label)
        .replace('{delta}', delta || '0');
      return {
        resource,
        label,
        value: formatInt(Math.floor(eco[resource] / 100)),
        cap: ` / ${formatInt(Math.floor((food ? foodCap(eco) : materialCap(eco)) / 100))}`,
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
    this.root.replaceChildren(...resourceBarModel(eco).map(({ resource, label, value, cap, delta, title }) => {
      const cell = el('div', 'resourcebar__cell');
      cell.title = resource === 'food' ? `${title} ${seasonFoodTooltip(eco.season)}` : title;
      cell.setAttribute('aria-label', label);
      const values = el('div', 'resourcebar__value', value);
      if (cap) values.append(el('span', 'resourcebar__cap', cap));
      if (delta) {
        const tone = delta.startsWith('+') ? 'positive' : 'negative';
        values.append(el('span', `resourcebar__delta resourcebar__delta--${tone}`, delta));
      }
      cell.append(icon(resource, `resourcebar__icon resourcebar__icon--${resource}`), values);
      return cell;
    }));
  }

  get element(): HTMLElement {
    return this.root;
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
  }
}
