import { el } from './dom';
import './icons.css';

export type IconName =
  | 'population'
  | 'food'
  | 'wood'
  | 'stone'
  | 'farm'
  | 'sawmill'
  | 'quarry'
  | 'housing'
  | 'granary'
  | 'winter'
  | 'spring'
  | 'summer'
  | 'autumn'
  | 'famine'
  | 'disease'
  | 'built'
  | 'town'
  | 'journal'
  | 'scout'
  | 'explore'
  | 'settlers'
  | 'authority'
  | 'way-fields'
  | 'way-herds'
  | 'way-forage'
  | 'way-fish'
  | 'find-copper'
  | 'find-flint'
  | 'find-salt'
  | 'find-amber'
  | 'find-obsidian'
  | 'goals'
  | 'choice'
  | 'users-three'
  | 'sword';

export const ICON_URLS: Record<IconName, string> = {
  population: new URL('../../assets/icons/population.svg', import.meta.url).href,
  food: new URL('../../assets/icons/food.svg', import.meta.url).href,
  wood: new URL('../../assets/icons/wood.svg', import.meta.url).href,
  stone: new URL('../../assets/icons/stone.svg', import.meta.url).href,
  farm: new URL('../../assets/icons/farm.svg', import.meta.url).href,
  sawmill: new URL('../../assets/icons/sawmill.svg', import.meta.url).href,
  quarry: new URL('../../assets/icons/quarry.svg', import.meta.url).href,
  housing: new URL('../../assets/icons/housing.svg', import.meta.url).href,
  granary: new URL('../../assets/icons/granary.svg', import.meta.url).href,
  winter: new URL('../../assets/icons/winter.svg', import.meta.url).href,
  spring: new URL('../../assets/icons/spring.svg', import.meta.url).href,
  summer: new URL('../../assets/icons/summer.svg', import.meta.url).href,
  autumn: new URL('../../assets/icons/autumn.svg', import.meta.url).href,
  famine: new URL('../../assets/icons/famine.svg', import.meta.url).href,
  disease: new URL('../../assets/icons/disease.svg', import.meta.url).href,
  built: new URL('../../assets/icons/built.svg', import.meta.url).href,
  town: new URL('../../assets/icons/town.svg', import.meta.url).href,
  journal: new URL('../../assets/icons/journal.svg', import.meta.url).href,
  scout: new URL('../../assets/icons/scout.svg', import.meta.url).href,
  explore: new URL('../../assets/icons/explore.svg', import.meta.url).href,
  settlers: new URL('../../assets/icons/settlers.svg', import.meta.url).href,
  authority: new URL('../../assets/icons/authority.svg', import.meta.url).href,
  'way-fields': new URL('../../assets/icons/way-fields.svg', import.meta.url).href,
  'way-herds': new URL('../../assets/icons/way-herds.svg', import.meta.url).href,
  'way-forage': new URL('../../assets/icons/way-forage.svg', import.meta.url).href,
  'way-fish': new URL('../../assets/icons/way-fish.svg', import.meta.url).href,
  'find-copper': new URL('../../assets/icons/find-copper.svg', import.meta.url).href,
  'find-flint': new URL('../../assets/icons/find-flint.svg', import.meta.url).href,
  'find-salt': new URL('../../assets/icons/find-salt.svg', import.meta.url).href,
  'find-amber': new URL('../../assets/icons/find-amber.svg', import.meta.url).href,
  'find-obsidian': new URL('../../assets/icons/find-obsidian.svg', import.meta.url).href,
  'goals': new URL('../../assets/icons/goals.svg', import.meta.url).href,
  'choice': new URL('../../assets/icons/choice.svg', import.meta.url).href,
  'users-three': new URL('../../assets/icons/users-three.svg', import.meta.url).href,
  'sword': new URL('../../assets/icons/sword.svg', import.meta.url).href,
};

export function icon(name: IconName | 'shrine', cls = ''): HTMLElement {
  const node = el('span', cls ? `icon ${cls}` : 'icon');
  node.setAttribute('aria-hidden', 'true');
  node.style.setProperty('--icon', `url("${ICON_URLS[name === 'shrine' ? 'authority' : name]}")`);
  return node;
}
