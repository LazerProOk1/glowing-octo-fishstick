import { provinceReport, type Economy } from '../game/economy';
import { provinceName } from '../game/names';
import { isVisible } from '../game/visibility';
import { t, translate } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { el } from './dom';

function signedWhole(hundredths: number): string {
  const whole = Math.floor(hundredths / 100);
  return whole < 0 ? `−${-whole}` : whole > 0 ? `+${whole}` : '0';
}

/** Only visible land provinces have a panel; only owned ones show economic details. */
export function provincePanelModel(world: World, eco: Economy, vis: Uint8Array, id: number | null) {
  if (id === null || !isVisible(vis, id)) return null;
  const province = world.provinces[id];
  if (!province?.isLand) return null;

  const biome = world.biomes.find((b) => b.id === province.biome);
  const biomeName = biome ? translate(biome.nameKey) : province.biome;
  const location = {
    name: provinceName(world.params.seed, id),
    biome: biomeName.charAt(0).toUpperCase() + biomeName.slice(1),
  };
  const report = provinceReport(eco, world, id);
  if (!report) {
    return {
      ...location,
      owned: null,
      status: t('province.neutral'),
      size: t('province.size').replace('{n}', String(province.cellCount)),
    };
  }
  return {
    ...location,
    owned: {
      pop: report.pop,
      cap: report.cap,
      population: t('province.population').replace('{pop}', String(report.pop)).replace('{cap}', String(report.cap)),
      fill: report.cap > 0 ? Math.min(1, report.pop / report.cap) : Number(report.pop > 0),
      foodWorkers: report.foodWorkers,
      otherWorkers: report.otherWorkers,
      flow: {
        food: signedWhole(report.produce.food - report.eat),
        wood: signedWhole(report.produce.wood),
        stone: signedWhole(report.produce.stone),
      },
      slots: Math.min(4, 1 + Math.floor(province.cellCount / 150)),
    },
  };
}

type OwnedProvince = NonNullable<NonNullable<ReturnType<typeof provincePanelModel>>['owned']>;

function row(label: string, value: string, signed = false): HTMLElement {
  const item = el('div', 'province-panel__row');
  const amount = el('dd', undefined, value);
  if (signed && value.startsWith('+')) amount.classList.add('province-panel__positive');
  if (signed && value.startsWith('−')) amount.classList.add('province-panel__negative');
  item.append(el('dt', undefined, label), amount);
  return item;
}

export class ProvincePanel {
  private readonly root = el('section', 'province-panel');
  private readonly name = el('h2', 'province-panel__name');
  private readonly biome = el('p', 'province-panel__secondary');
  private readonly details = el('div', 'province-panel__details');

  constructor(parent: HTMLElement, onClose: () => void) {
    const close = el('button', 'ui-button province-panel__close', '×');
    close.type = 'button';
    close.title = t('province.close');
    close.setAttribute('aria-label', t('province.close'));
    close.addEventListener('click', onClose);

    this.root.hidden = true;
    this.root.append(this.name, close, this.biome, this.details);
    parent.append(this.root);
  }

  update(model: ReturnType<typeof provincePanelModel>): void {
    this.root.hidden = model === null;
    if (!model) return;

    this.root.setAttribute('aria-label', model.name);
    this.name.textContent = model.name;
    this.biome.textContent = model.biome;
    if (model.owned) {
      this.showOwned(model.owned);
    } else {
      this.details.replaceChildren(
        el('p', 'province-panel__secondary', model.status),
        el('p', 'province-panel__secondary', model.size),
      );
    }
  }

  private showOwned({ population, fill, foodWorkers, otherWorkers, flow, slots }: OwnedProvince): void {
    const meter = el('div', 'province-panel__meter');
    const bar = el('div', 'province-panel__meter-fill');
    bar.style.width = `${fill * 100}%`;
    meter.setAttribute('aria-hidden', 'true');
    meter.append(bar);

    const workers = el('dl', 'province-panel__stats');
    workers.append(row(t('province.foodWorkers'), String(foodWorkers)), row(t('province.otherWorkers'), String(otherWorkers)));

    const monthly = el('dl', 'province-panel__stats');
    monthly.append(
      row(t('resource.food'), flow.food, true), row(t('resource.wood'), flow.wood, true),
      row(t('resource.stone'), flow.stone, true),
    );

    const boxes = el('div', 'province-panel__slots');
    for (let i = 0; i < slots; i++) boxes.append(el('span', 'province-panel__slot'));
    boxes.setAttribute('role', 'img');
    boxes.setAttribute('aria-label', t('province.emptySlots').replace('{n}', String(slots)));

    this.details.replaceChildren(
      el('h3', 'province-panel__subhead', t('resource.population')),
      el('p', 'province-panel__population', population), meter,
      el('h3', 'province-panel__subhead', t('province.work')), workers,
      el('h3', 'province-panel__subhead', t('province.monthlyNet')), monthly,
      el('h3', 'province-panel__subhead', t('province.buildings')), boxes,
      el('p', 'province-panel__hint', t('province.buildingsHint')),
    );
  }
}
