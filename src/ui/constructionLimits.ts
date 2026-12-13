import { SLOT_POP_FIRST, SLOT_POP_SECOND, slotCount } from '../game/buildings';
import { BUILD_CREW_POP, MAX_BUILD_CREWS, MIN_BUILD_POP, constructionEligible, constructionCrews } from '../game/construction';
import type { Economy, ProvinceEco } from '../game/economy';
import { formatInt, t } from '../i18n/ru';

export function crewGrowth(eco: Economy, contested: ReadonlySet<number>) {
  let population = 0;
  for (const p of eco.provinces) if (constructionEligible(p, contested)) population += p.pop;
  const crews = constructionCrews(eco, contested);
  const target = crews < MAX_BUILD_CREWS ? (crews + 1) * BUILD_CREW_POP : null;
  return { population, target, missing: target === null ? 0 : target - population };
}
export type CrewGrowth = ReturnType<typeof crewGrowth>;

/** Use actual reserved slot count: past population bonuses never disappear. */
export function slotGrowth(cellCount: number, p: Pick<ProvinceEco, 'pop' | 'slots'>) {
  const base = slotCount(cellCount);
  const max = slotCount(cellCount, SLOT_POP_SECOND);
  const pending = Math.max(0, slotCount(cellCount, p.pop) - p.slots.length);
  const nextPopulation = [SLOT_POP_FIRST, SLOT_POP_SECOND].find(n => n > p.pop && slotCount(cellCount, n) > p.slots.length) ?? null;
  return { base, max, pending, nextPopulation, reserved: p.slots.some(s => s !== null && s.monthsLeft > 0) };
}
export type SlotGrowth = ReturnType<typeof slotGrowth>;

export function crewGrowthText(growth: CrewGrowth): string {
  return growth.target === null
    ? t('construction.crewsMax').replace('{max}', String(MAX_BUILD_CREWS))
    : t('construction.crewsNext').replace('{pop}', formatInt(growth.population))
      .replace('{target}', formatInt(growth.target)).replace('{missing}', formatInt(growth.missing));
}
export function crewRulesText(): string {
  return t('construction.crewsRules').replace('{min}', String(MIN_BUILD_POP));
}
export function slotRulesText(): string {
  return t('construction.slotsRules').replace('{first}', String(SLOT_POP_FIRST)).replace('{second}', String(SLOT_POP_SECOND));
}
export function slotGrowthText(growth: SlotGrowth): string {
  if (growth.pending) return t('construction.slotsPending');
  if (growth.nextPopulation !== null) return t('construction.slotsNext').replace('{pop}', formatInt(growth.nextPopulation));
  return t('construction.slotsMax').replace('{max}', formatInt(growth.max));
}
