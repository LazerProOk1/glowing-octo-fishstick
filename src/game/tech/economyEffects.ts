import type { World } from '../../sim/world/types';
import type { Economy, ProvinceEco } from '../economy';
import { findsOf, ownedFinds, spoilagePercent } from '../finds';
import { researchAdjustedCost, researchModifiers, researchSpoilagePercent, type ResearchModifiers } from './effects';
import { newResearch } from './state';

export function economyModifiers(eco: Economy): ResearchModifiers {
  return researchModifiers(eco.research ?? newResearch());
}

export function provinceModifiers(eco: Economy, world: World, province: ProvinceEco): ResearchModifiers {
  const land = world.provinces[province.id];
  const find = eco.knownFinds.includes(province.id) ? findsOf(world).get(province.id) : undefined;
  const river = (world.edgesOf?.[province.id] ?? []).some((index) => {
    const edge = world.adjacency?.[index];
    return edge !== undefined && edge.length > 0 && !edge.strait && edge.riverLength > 0;
  });
  return researchModifiers(eco.research ?? newResearch(), {
    flintProvince: find === 'flint', copperProvince: find === 'copper',
    fields: province.way === 'fields', riverFields: province.way === 'fields' && river,
    coastalFishing: province.way === 'fish' && land?.coastal === true,
  });
}

export function economySpoilage(eco: Economy, world: World): number {
  const modifiers = researchModifiers(eco.research ?? newResearch(), {
    ownedSalt: ownedFinds(eco, world).some((entry) => entry.find === 'salt'),
  });
  return researchSpoilagePercent(spoilagePercent(eco, world), modifiers);
}

export function prestigeResearchIncome(eco: Economy, world: World): number {
  if (eco.research?.completed.B09 === undefined) return 0;
  const prestige = ownedFinds(eco, world).filter((entry) => entry.find === 'amber' || entry.find === 'obsidian').length;
  return researchAdjustedCost(prestige * 100, 25) - prestige * 100;
}
