import { BUILDINGS, buildingDef, canBuild, type BuildError, type BuildingDef, type BuildingId } from '../game/buildings';
import { canQueueBuilding, constructionEligible, constructionPrice } from '../game/construction';
import { report, type Economy, type ProvinceEco, type Slot } from '../game/economy';
import { hasFlint } from '../game/finds';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { el } from './dom';
import { icon } from './icons';
import type { TooltipCard } from './richTooltip';

interface BuildChoice {
  id: BuildingId;
  name: string;
  effect: string;
  cost: string;
  duration: string;
  reason: string | null;
}

const priceNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const priceText = (hundredths: number): string => priceNumber.format(hundredths / 100);

/** The reason a building cannot start, with the missing amount for a price. */
function reasonText(error: Exclude<BuildError, 'notOwn' | 'badSlot' | 'slotBusy'>, eco: Economy, def: BuildingDef): string {
  const price = constructionPrice(eco, def.id);
  if (error === 'noWood') return t('build.needWood').replace('{n}', priceText(price.wood - eco.wood));
  if (error === 'noStone') return t('build.needStone').replace('{n}', priceText(price.stone - eco.stone));
  return t(`build.${error}`);
}

/** «+25% еды · +12 в мес.»: the percent and what it would add in this province this season. */
function effectText(eco: Economy, world: World, owned: ProvinceEco, def: BuildingDef): string {
  const effect = t(`effect.${def.id}`);
  const built = { ...owned, slots: [...owned.slots, { building: def.id, monthsLeft: 0 }] };
  const flint = hasFlint(eco, world, owned.id);
  const now = report(world, owned, eco.season, 0, flint, eco.unrest);
  const then = report(world, built, eco.season, 0, flint, eco.unrest);
  if (def.capacityPercent > 0 && then.cap > now.cap) {
    return t('build.people').replace('{effect}', effect).replace('{n}', `+${then.cap - now.cap}`);
  }
  const kind = def.foodPercent > 0 ? 'food' : def.woodPercent > 0 ? 'wood' : def.stonePercent > 0 ? 'stone' : null;
  const gain = kind ? Math.floor((then.produce[kind] - now.produce[kind]) / 100) : 0;
  return gain > 0 ? t('build.perMonth').replace('{effect}', effect).replace('{n}', `+${gain}`) : effect;
}

/** Null means the slot itself is no longer a valid place to offer construction. */
export function buildMenuModel(eco: Economy, world: World, province: number, slot: number): BuildChoice[] | null {
  const choices: BuildChoice[] = [];
  const owned = eco.provinces.find(({ id }) => id === province);
  for (const def of BUILDINGS) {
    const { id, months } = def;
    const { wood, stone } = constructionPrice(eco, id);
    const error = canBuild(eco, world, province, slot, id);
    if (error === 'notOwn' || error === 'badSlot' || error === 'slotBusy' || !owned) return null;
    const cost = [
      wood ? t('build.wood').replace('{n}', priceText(wood)) : '',
      stone ? t('build.stone').replace('{n}', priceText(stone)) : '',
    ].filter(Boolean).join(' · ');
    choices.push({
      id, name: t(`building.${id}`), effect: effectText(eco, world, owned, def), cost,
      duration: t('build.months').replace('{n}', String(months)), reason: error ? reasonText(error, eco, def) : null,
    });
  }
  return choices;
}

export interface GranaryGuide { province: number; slot: number; kind: 'choose' | 'working' }

/** Guide the player to the first granary without starting construction on their behalf. */
export function granaryGuide(eco: Economy, world: World): GranaryGuide | null {
  if (eco.goalsDone.includes('granary')) return null;
  let working: GranaryGuide | null = null;
  let ready: GranaryGuide | null = null;
  let queueable: GranaryGuide | null = null;
  let blocked: GranaryGuide | null = null;
  const uncontested = new Set<number>();
  for (const province of eco.provinces) {
    const { id, slots } = province;
    if (!world.provinces[id]?.isLand) continue;
    const granary = slots.findIndex((slot) => slot?.building === 'granary');
    if (granary >= 0) {
      if (slots[granary]?.monthsLeft === 0) return null;
      working ??= { province: id, slot: granary, kind: 'working' };
    }
    const slot = slots.indexOf(null);
    if (slot < 0) continue;
    const error = canQueueBuilding(eco, world, id, slot, 'granary');
    const candidate: GranaryGuide = { province: id, slot, kind: 'choose' };
    if (error === null) {
      if (constructionEligible(province, uncontested) && !slots.some(s => s !== null && s.monthsLeft > 0)) ready ??= candidate;
      else queueable ??= candidate;
    } else if (error === 'noWood' || error === 'queueFull') blocked ??= candidate;
  }
  return working ?? ready ?? queueable ?? blocked;
}

export function buildingSlotModel(slot: Slot | null) {
  if (!slot) return null;
  const { building, monthsLeft } = slot;
  const name = t(`building.${building}`);
  const remaining = monthsLeft > 0 ? t('build.left').replace('{n}', String(monthsLeft)) : null;
  return {
    id: building,
    name,
    remaining,
    title: monthsLeft > 0
      ? t('build.remaining').replace('{n}', String(monthsLeft))
      : `${name}: ${t(`effect.${building}`)}`,
    /** Hover card: the name, how long is left (while building) and what the building does. */
    card: {
      title: name,
      value: remaining ?? '',
      rows: [],
      note: t(`effect.${building}`),
    } satisfies TooltipCard,
    progress: monthsLeft > 0 ? 1 - monthsLeft / buildingDef(building).months : null,
  };
}

export function buildChoiceButton(choice: BuildChoice, onSelect: (id: BuildingId) => void): HTMLButtonElement {
  const { id, name, effect, cost, duration, reason } = choice;
  const button = el('button', 'build-menu__choice');
  button.type = 'button';
  button.disabled = reason !== null;
  button.title = reason ?? effect;
  button.dataset.building = id;
  const iconBox = el('span', 'build-menu__icon-box');
  iconBox.append(icon(id, 'build-menu__icon'));
  const description = el('span', 'build-menu__description');
  description.append(el('span', 'build-menu__name', name), el('span', 'build-menu__effect', effect));
  // The reason stays readable on a dimmed row, so the player sees why without hovering.
  if (reason !== null) description.append(el('span', 'build-menu__reason', reason));
  const terms = el('span', 'build-menu__terms');
  terms.append(el('span', undefined, cost), el('span', undefined, duration));
  button.append(iconBox, description, terms);
  button.addEventListener('click', () => onSelect(id));
  return button;
}
