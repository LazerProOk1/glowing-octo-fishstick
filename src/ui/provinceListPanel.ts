import { provinceReport, type Economy } from '../game/economy';
import { provinceName } from '../game/names';
import { canSendSettlers, type Settlers } from '../game/settlers';
import { formatInt, t, translate } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { el } from './dom';
import { icon } from './icons';
import { wayIcon } from './wayModel';

const statusIcons = { building: 'built', settling: 'settlers', hungry: 'famine' } as const;
type ProvinceStatus = keyof typeof statusIcons;
export type ProvinceSort = 'pop' | 'food' | 'settlers';

const SORT_OPTIONS: readonly { id: ProvinceSort; label: 'provinceList.sortPop' | 'provinceList.sortFood' | 'provinceList.sortSettlers' }[] = [
  { id: 'pop', label: 'provinceList.sortPop' },
  { id: 'food', label: 'provinceList.sortFood' },
  { id: 'settlers', label: 'provinceList.sortSettlers' },
];

export interface ProvinceRow {
  id: number;
  name: string;
  way: ReturnType<typeof wayIcon> | null;
  biome: string;
  population: string;
  pop: number;
  food: string;
  foodNet: number;
  canSettle: boolean;
  statuses: ProvinceStatus[];
}

function signedInt(n: number): string {
  return `${n > 0 ? '+' : ''}${formatInt(n)}`;
}

export function provinceListModel(
  world: World, eco: Economy, sort: ProvinceSort = 'pop', settlers: readonly Settlers[] = [],
): ProvinceRow[] {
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
    const foodNet = report.produce.food - report.eat;
    rows.push({
      id,
      name: provinceName(world.params.seed, id),
      way: way ? wayIcon(way) : null,
      biome: biome ? translate(biome.nameKey) : province.biome,
      population: `${formatInt(report.pop)} / ${formatInt(report.cap)}`,
      pop: report.pop,
      food: signedInt(Math.floor(foodNet / 100)),
      foodNet,
      canSettle: canSendSettlers(eco, settlers, id) === null,
      statuses,
    });
  }
  return rows.sort((a, b) => {
    if (sort === 'food') return b.foodNet - a.foodNet || b.pop - a.pop;
    if (sort === 'settlers') return Number(b.canSettle) - Number(a.canSettle) || b.pop - a.pop;
    return b.pop - a.pop;
  });
}

/** Content of the «Провинции» side panel: sort buttons and one button per owned province. */
export class ProvinceListPanel {
  readonly element = el('div', 'province-list-panel');
  private readonly sortBar = el('div', 'province-list__filters');
  private readonly caption = el('div', 'province-list__caption', t('provinceList.foodCaption'));
  private readonly list = el('ul', 'province-list');
  private readonly chips = new Map<ProvinceSort, HTMLButtonElement>();
  private sort: ProvinceSort = 'pop';
  private last: { world: World; eco: Economy; settlers: readonly Settlers[] } | null = null;

  constructor(private readonly onPick: (id: number) => void) {
    this.sortBar.setAttribute('role', 'group');
    this.sortBar.setAttribute('aria-label', t('provinceList.sortLabel'));
    for (const { id, label } of SORT_OPTIONS) {
      const chip = el('button', 'ui-button province-list__chip', t(label));
      chip.type = 'button';
      if (id === 'food') chip.title = t('provinceList.foodCaption');
      chip.addEventListener('click', () => {
        this.sort = id;
        this.render();
      });
      chip.addEventListener('keydown', (event) => {
        if (event.code === 'Space') event.stopPropagation();
      });
      this.chips.set(id, chip);
      this.sortBar.append(chip);
    }
    this.element.append(this.sortBar, this.caption, this.list);
  }

  update(world: World, eco: Economy, settlers: readonly Settlers[] = []): void {
    this.last = { world, eco, settlers };
    this.render();
  }

  private render(): void {
    if (!this.last) return;
    const { world, eco, settlers } = this.last;
    for (const [id, chip] of this.chips) chip.setAttribute('aria-pressed', String(id === this.sort));
    const focused = (document.activeElement as HTMLElement | null)?.dataset.province;
    let focusTarget: HTMLButtonElement | undefined;
    const rows = provinceListModel(world, eco, this.sort, settlers).map(({ id, name, way, biome, population, food, statuses }) => {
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
      foodValue.title = t('provinceList.foodMonth').replace('{n}', food);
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
    const empty = rows.length === 0;
    this.sortBar.hidden = empty;
    this.caption.hidden = empty;
    if (empty) {
      this.list.replaceChildren(el('li', 'side-panel__empty', t('provinceList.empty')));
      return;
    }
    this.list.replaceChildren(...rows);
    focusTarget?.focus({ preventScroll: true });
  }
}
