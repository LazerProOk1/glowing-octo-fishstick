import type { BuildingId } from '../game/buildings';
import { provinceBreakdown } from '../game/breakdown';
import { provinceReport, type Economy } from '../game/economy';
import { provinceName } from '../game/names';
import { MAX_SCOUTS, SCOUT_FOOD, SCOUT_POP, type HireError } from '../game/scouts';
import { SETTLER_AUTHORITY, SETTLER_FOOD, SETTLER_POP, SETTLER_WOOD, type SettleError } from '../game/settlers';
import { findsOf } from '../game/finds';
import { isVisible } from '../game/visibility';
import { t, translate } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { sectionCard } from './breakdownModel';
import { buildChoiceButton, buildingSlotModel, buildMenuModel } from './buildMenu';
import { el } from './dom';
import { findLine } from './findModel';
import { icon } from './icons';
import { attachRichTooltip, type TooltipCard } from './richTooltip';
import { waySection, type WaySection } from './wayModel';
import type { Way } from '../content/biomes/types';

const SETTLER_COST = t('settle.cost')
  .replace('{people}', String(SETTLER_POP))
  .replace('{food}', String(SETTLER_FOOD / 100))
  .replace('{wood}', String(SETTLER_WOOD / 100))
  .replace('{authority}', String(SETTLER_AUTHORITY / 100));

function signedWhole(hundredths: number): string {
  const whole = Math.floor(hundredths / 100);
  return whole < 0 ? `−${-whole}` : whole > 0 ? `+${whole}` : '0';
}

/** Hover cards for the «За месяц» rows: this province's own reasons. */
function monthlyCards(eco: Economy, world: World, id: number): Record<'food' | 'wood' | 'stone', TooltipCard> | null {
  const breakdown = provinceBreakdown(eco, world, id);
  if (!breakdown) return null;
  const card = (resource: 'food' | 'wood' | 'stone') =>
    sectionCard(t(`resource.${resource}`), signedWhole(breakdown[resource].total), breakdown[resource]);
  return { food: card('food'), wood: card('wood'), stone: card('stone') };
}

/** Only visible land provinces have a panel; only owned ones show economic details. */
export function provincePanelModel(
  world: World, eco: Economy, vis: Uint8Array, id: number | null, hireError: HireError | null = null, tick = 0,
) {
  if (id === null || !isVisible(vis, id)) return null;
  const province = world.provinces[id];
  if (!province?.isLand) return null;

  const biome = world.biomes.find((b) => b.id === province.biome);
  const biomeName = biome ? translate(biome.nameKey) : province.biome;
  const location = {
    name: provinceName(world.params.seed, id),
    biome: biomeName.charAt(0).toUpperCase() + biomeName.slice(1),
    find: eco.knownFinds.includes(id) ? findLine(findsOf(world).get(id)!) : null,
  };
  const report = provinceReport(eco, world, id);
  const owned = eco.provinces.find((entry) => entry.id === id);
  if (!report || !owned) {
    return {
      ...location,
      owned: null,
      status: t('province.neutral'),
      size: t('province.size').replace('{n}', String(province.cellCount)),
    };
  }
  return {
    ...location,
    hire: {
      cost: t('scout.cost').replace('{food}', String(SCOUT_FOOD / 100)).replace('{people}', String(SCOUT_POP)),
      reason: hireError === null ? null : t(`scout.${hireError}`).replace('{n}', String(MAX_SCOUTS)),
    },
    construction: {
      province: id,
      slots: owned.slots.map((entry, slot) => ({
        building: buildingSlotModel(entry),
        choices: entry ? null : buildMenuModel(eco, world, id, slot),
      })),
    },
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
      cards: monthlyCards(eco, world, id),
      slots: owned.slots.length,
      way: waySection(world, id, owned.way, owned.retrain ?? 0, tick),
    },
  };
}

type PanelModel = ReturnType<typeof provincePanelModel>;
type OwnedProvince = NonNullable<NonNullable<PanelModel>['owned']>;
type Construction = Extract<PanelModel, { construction: object }>['construction'];

function row(label: string, value: string, signed = false, card: TooltipCard | null = null): HTMLElement {
  const item = el('div', 'province-panel__row');
  if (card) attachRichTooltip(item, () => card);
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
  private readonly menu = el('div', 'build-menu');
  private readonly hire = el('div', 'province-panel__hire');
  private readonly hireButton = el('button', 'ui-button province-panel__hire-button', t('scout.hire'));
  private readonly hireCost = el('p', 'province-panel__secondary');
  private readonly hireReason = el('p', 'province-panel__hire-reason');
  private readonly settle = el('div', 'province-panel__settle');
  private readonly settleButton = el('button', 'ui-button province-panel__settle-button', t('settle.send'));
  private readonly settleReason = el('p', 'province-panel__settle-reason');
  private construction: Construction | null = null;
  private triggers: (HTMLButtonElement | null)[] = [];
  private openSlot: number | null = null;

  constructor(
    parent: HTMLElement,
    onClose: () => void,
    private readonly onBuild: (province: number, slot: number, building: BuildingId) => void,
    onHire: (province: number) => void,
    onSettle: (province: number) => void,
    private readonly onWay: (province: number, way: Way) => void = () => {},
  ) {
    const close = el('button', 'ui-button province-panel__close', '×');
    close.type = 'button';
    close.title = t('province.close');
    close.setAttribute('aria-label', t('province.close'));
    close.addEventListener('click', onClose);

    this.root.hidden = true;
    this.menu.hidden = true;
    this.menu.setAttribute('role', 'group');
    this.hire.hidden = true;
    this.hireButton.type = 'button';
    this.hireButton.addEventListener('click', () => {
      if (this.construction && !this.hireButton.disabled) onHire(this.construction.province);
    });
    this.hireReason.tabIndex = -1;
    this.hire.append(this.hireButton, this.hireCost, this.hireReason);
    this.settle.hidden = true;
    this.settleButton.type = 'button';
    this.settleButton.addEventListener('click', () => {
      if (this.construction && !this.settle.hidden && !this.settleButton.disabled) {
        onSettle(this.construction.province);
      }
    });
    this.settleReason.tabIndex = -1;
    this.settle.append(this.settleButton, el('p', 'province-panel__secondary', SETTLER_COST), this.settleReason);
    this.root.addEventListener('keydown', this.keepSpaceOnButton);
    this.root.append(this.name, close, this.biome, this.details, this.menu, this.hire, this.settle);
    parent.append(this.root);
  }

  update(model: PanelModel): void {
    const construction = model && 'construction' in model ? model.construction : null;
    const sameProvince = this.construction?.province === construction?.province;
    if (!sameProvince) this.settle.hidden = true;
    if (!sameProvince || (this.openSlot !== null && !construction?.slots[this.openSlot]?.choices)) {
      this.dismissMenu();
    }
    const focusedTrigger = this.triggers.findIndex((button) => button === document.activeElement);
    this.construction = construction;
    this.triggers = [];
    this.root.hidden = model === null;
    if (!model) return;

    this.root.setAttribute('aria-label', model.name);
    this.name.textContent = model.name;
    this.biome.textContent = model.biome;
    this.hire.hidden = !('hire' in model);
    if ('construction' in model) {
      this.showOwned(model.owned, model.construction.slots, model.find);
      const { cost, reason } = model.hire;
      const hireFocused = document.activeElement === this.hireButton;
      const reasonFocused = document.activeElement === this.hireReason;
      this.hireButton.disabled = reason !== null;
      this.hireButton.title = reason ?? '';
      this.hireCost.textContent = cost;
      this.hireReason.textContent = reason ?? '';
      this.hireReason.hidden = reason === null;
      if (sameProvince && hireFocused && reason !== null) this.hireReason.focus({ preventScroll: true });
      if (sameProvince && reasonFocused && reason === null) this.hireButton.focus({ preventScroll: true });
      if (sameProvince) this.triggers[focusedTrigger]?.focus({ preventScroll: true });
      if (this.openSlot !== null) this.showMenu(this.openSlot);
    } else {
      this.details.replaceChildren(
        el('p', 'province-panel__secondary', model.status),
        el('p', 'province-panel__secondary', model.size),
        ...(model.find === null ? [] : [el('p', 'province-panel__find', model.find)]),
      );
    }
  }

  setSettlerAction(home: number | null, error: SettleError | null): void {
    this.settle.hidden = home === null || home !== this.construction?.province;
    if (this.settle.hidden) return;
    const reason = error === null ? '' : t(`settle.${error}`);
    const wasFocused = document.activeElement === this.settleButton;
    const reasonFocused = document.activeElement === this.settleReason;
    this.settleButton.disabled = error !== null;
    this.settleButton.title = reason;
    this.settleReason.textContent = reason;
    this.settleReason.hidden = error === null;
    if (wasFocused && error !== null) this.settleReason.focus({ preventScroll: true });
    if (reasonFocused && error === null) this.settleButton.focus({ preventScroll: true });
  }

  private showOwned({ population, fill, foodWorkers, otherWorkers, flow, cards, way }: OwnedProvince, slots: Construction['slots'], find: string | null): void {
    const meter = el('div', 'province-panel__meter');
    const bar = el('div', 'province-panel__meter-fill');
    bar.style.width = `${fill * 100}%`;
    meter.setAttribute('aria-hidden', 'true');
    meter.append(bar);

    const workers = el('dl', 'province-panel__stats');
    workers.append(row(t('province.foodWorkers'), String(foodWorkers)), row(t('province.otherWorkers'), String(otherWorkers)));

    const monthly = el('dl', 'province-panel__stats');
    monthly.append(
      row(t('resource.food'), flow.food, true, cards?.food), row(t('resource.wood'), flow.wood, true, cards?.wood),
      row(t('resource.stone'), flow.stone, true, cards?.stone),
    );

    const boxes = el('div', 'province-panel__slots');
    slots.forEach(({ building }, index) => {
      if (!building) {
        const button = el('button', 'province-panel__slot province-panel__slot--empty');
        button.type = 'button';
        button.title = t('build.open').replace('{n}', String(index + 1));
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-expanded', String(this.openSlot === index));
        button.addEventListener('click', () => {
          if (this.openSlot === index) this.dismissMenu(true);
          else this.showMenu(index, true);
        });
        this.triggers.push(button);
        boxes.append(button);
      } else {
        const box = el('span', 'province-panel__slot');
        box.title = building.title;
        box.setAttribute('aria-label', building.title);
        box.append(icon(building.id, 'province-panel__slot-icon'));
        if (building.progress !== null) {
          box.classList.add('province-panel__slot--working');
          const progress = el('span', 'province-panel__slot-progress');
          progress.style.width = `${100 * building.progress}%`;
          box.append(progress);
        }
        this.triggers.push(null);
        boxes.append(box);
      }
    });

    this.details.replaceChildren(
      el('h3', 'province-panel__subhead', t('resource.population')),
      el('p', 'province-panel__population', population), meter,
      ...this.wayNodes(way),
      el('h3', 'province-panel__subhead', t('province.work')), workers,
      el('h3', 'province-panel__subhead', t('province.monthlyNet')), monthly,
      el('h3', 'province-panel__subhead', t('province.buildings')), boxes,
      ...(find === null ? [] : [el('p', 'province-panel__find', find)]),
    );
  }

  private wayNodes(way: WaySection | null): HTMLElement[] {
    if (!way) return [];
    const head = el('div', 'way-current');
    const bars = el('span', 'way-bars');
    bars.setAttribute('role', 'group');
    for (const { height, current, title } of way.bars) {
      const bar = el('span', current ? 'way-bar way-bar--now' : 'way-bar');
      bar.style.height = `${height}px`;
      bar.title = title;
      bars.append(bar);
    }
    head.append(icon(way.current.icon, 'way-current__icon'), el('span', 'way-current__name', way.current.name), bars);
    const switcher = el('div', 'way-switch');
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', t('way.title'));
    for (const choice of way.choices) {
      const button = el('button', 'ui-button way-switch__button');
      button.type = 'button';
      button.title = choice.title;
      button.setAttribute('aria-label', choice.title);
      button.setAttribute('aria-pressed', String(choice.current));
      button.disabled = choice.current;
      button.append(icon(choice.icon));
      button.addEventListener('click', () => {
        if (this.construction) this.onWay(this.construction.province, choice.way);
      });
      switcher.append(button);
    }
    const nodes = [el('h3', 'province-panel__subhead', t('way.title')), head, switcher];
    if (way.retrain) nodes.push(el('p', 'way-retrain', way.retrain));
    return nodes;
  }

  private readonly keepSpaceOnButton = (event: KeyboardEvent): void => {
    // Let Space activate the focused button instead of reaching the global pause shortcut.
    if (event.code === 'Space' && event.target instanceof HTMLButtonElement) event.stopPropagation();
  };

  private showMenu(slot: number, focus = false): void {
    const construction = this.construction;
    const choices = construction?.slots[slot]?.choices;
    const trigger = this.triggers[slot];
    if (!construction || !choices || !trigger) {
      this.dismissMenu();
      return;
    }
    if (this.openSlot === null) {
      window.addEventListener('keydown', this.onEscape, true);
      document.addEventListener('pointerdown', this.onOutside, true);
      document.addEventListener('click', this.onOutside, true);
    } else if (this.openSlot !== slot) {
      this.triggers[this.openSlot]?.setAttribute('aria-expanded', 'false');
    }
    this.openSlot = slot;
    trigger.setAttribute('aria-expanded', 'true');
    this.menu.setAttribute('aria-label', trigger.title);
    this.menu.hidden = false;

    const active = document.activeElement;
    const focusId = active instanceof HTMLButtonElement && this.menu.contains(active) ? active.dataset.building : undefined;
    const buttons = choices.map((choice) => buildChoiceButton(choice, (building) => {
      this.dismissMenu();
      this.onBuild(construction.province, slot, building);
    }));
    this.menu.replaceChildren(...buttons);
    if (focus || focusId !== undefined) {
      if (focus) this.menu.scrollIntoView({ block: 'nearest' });
      const firstEnabled = buttons.find((button) => !button.disabled);
      const sameChoice = buttons.find((button) => !button.disabled && button.dataset.building === focusId);
      (sameChoice ?? firstEnabled ?? trigger).focus({ preventScroll: true });
    }
  }

  private dismissMenu(restoreFocus = false): void {
    if (this.openSlot === null) return;
    const trigger = this.triggers[this.openSlot];
    this.openSlot = null;
    this.menu.hidden = true;
    this.menu.replaceChildren();
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus();
    window.removeEventListener('keydown', this.onEscape, true);
    document.removeEventListener('pointerdown', this.onOutside, true);
    document.removeEventListener('click', this.onOutside, true);
  }

  private readonly onEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) this.dismissMenu(true);
  };

  private readonly onOutside = (event: Event): void => {
    const target = event.target;
    if (this.openSlot !== null && target instanceof Node && !this.menu.contains(target)
        && !this.triggers[this.openSlot]?.contains(target)) this.dismissMenu();
  };
}
