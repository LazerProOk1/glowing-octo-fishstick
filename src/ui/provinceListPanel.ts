import { provinceReport, type Economy } from '../game/economy';
import { provinceName } from '../game/names';
import { formatInt, t, translate } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { el } from './dom';
import { icon } from './icons';
import { wayIcon } from './wayModel';

const statusIcons = { building: 'built', settling: 'settlers', hungry: 'famine' } as const;
type ProvinceStatus = keyof typeof statusIcons;

export interface ProvinceRow {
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

/** Content of the «Провинции» side panel: one button per owned province. */
export class ProvinceListPanel {
  readonly element = el('ul', 'province-list');

  constructor(private readonly onPick: (id: number) => void) {}

  update(world: World, eco: Economy): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.province;
    let focusTarget: HTMLButtonElement | undefined;
    const rows = provinceListModel(world, eco).map(({ id, name, way, biome, population, food, statuses }) => {
      const row = el('li');
      const button = el('button', 'ui-button province-list__row');
      button.type = 'button';
      button.dataset.province = String(id);
      if (button.dataset.province === focused) focusTarget = button;
      button.addEventListener('click', () => this.onPick(id));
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
      button.append(location, el('span', 'ui-num', population), foodValue, indicators);
      row.append(button);
      return row;
    });
    if (rows.length === 0) {
      const empty = el('li', 'side-panel__empty', t('provinceList.empty'));
      this.element.replaceChildren(empty);
      return;
    }
    this.element.replaceChildren(...rows);
    focusTarget?.focus({ preventScroll: true });
  }
}
