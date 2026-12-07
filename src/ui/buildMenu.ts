import { BUILDINGS, buildingDef, canBuild, type BuildingId } from '../game/buildings';
import type { Economy, Slot } from '../game/economy';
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

/** Null means the slot itself is no longer a valid place to offer construction. */
export function buildMenuModel(eco: Economy, world: World, province: number, slot: number): BuildChoice[] | null {
  const choices: BuildChoice[] = [];
  for (const { id, wood, stone, months } of BUILDINGS) {
    const error = canBuild(eco, world, province, slot, id);
    if (error === 'notOwn' || error === 'badSlot' || error === 'slotBusy') return null;
    const cost = [
      wood ? t('build.wood').replace('{n}', String(wood)) : '',
      stone ? t('build.stone').replace('{n}', String(stone)) : '',
    ].filter(Boolean).join(' · ');
    choices.push({
      id, name: t(`building.${id}`), effect: t(`effect.${id}`), cost,
      duration: t('build.months').replace('{n}', String(months)), reason: error ? t(`build.${error}`) : null,
    });
  }
  return choices;
}

export function buildingSlotModel(slot: Slot | null) {
  if (!slot) return null;
  const { building, monthsLeft } = slot;
  const name = t(`building.${building}`);
  return {
    id: building,
    name,
    title: monthsLeft > 0
      ? t('build.remaining').replace('{n}', String(monthsLeft))
      : `${name}: ${t(`effect.${building}`)}`,
    /** Hover card: the name, how long is left (while building) and what the building does. */
    card: {
      title: name,
      value: monthsLeft > 0 ? t('build.left').replace('{n}', String(monthsLeft)) : '',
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
  const terms = el('span', 'build-menu__terms');
  terms.append(el('span', undefined, cost), el('span', undefined, duration));
  button.append(iconBox, description, terms);
  button.addEventListener('click', () => onSelect(id));
  return button;
}
