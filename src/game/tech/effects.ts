import { TECH_IDS, techDef, type EffectCondition, type EffectKind } from '../../content/technologies';
import type { ResearchState } from './state';

export type EffectContext = Partial<Record<EffectCondition, boolean>>;
export type ResearchModifiers = Record<EffectKind, number>;

export function researchModifiers(state: ResearchState, context: EffectContext = {}): ResearchModifiers {
  const result: ResearchModifiers = {
    weaponPower: 0, materialOutput: 0, granaryCapacity: 0, spoilagePoints: 0, foodOutput: 0,
    settlerWoodCost: 0, populationAuthority: 0, baseResearchHundredths: 0, constructionWoodCost: 0,
    winterFirewood: 0, territorialUpkeep: 0, settlerFoodCost: 0, attackPower: 0, diseaseChance: 0,
    prestigeAuthority: 0, quarryWoodCost: 0, recruitWoodCost: 0, settlerAuthorityCost: 0,
  };
  for (const id of TECH_IDS) {
    if (state.completed[id] === undefined) continue;
    for (const effect of techDef(id).effects) {
      if (effect.condition !== undefined && !context[effect.condition]) continue;
      if (effect.kind === 'weaponPower') result.weaponPower = Math.max(result.weaponPower, effect.amount);
      else result[effect.kind] += effect.amount;
    }
  }
  result.foodOutput = Math.min(40, result.foodOutput);
  result.materialOutput = Math.min(40, result.materialOutput);
  result.attackPower = Math.min(25 - result.weaponPower, result.attackPower);
  return result;
}

export function combatResearchPercent(state: ResearchState, context: EffectContext = {}): number {
  const mods = researchModifiers(state, context);
  return mods.weaponPower + mods.attackPower;
}

/** Integer cost helper; construction cost checks and deductions should share this function. */
export function researchAdjustedCost(base: number, percent: number): number {
  if (!Number.isSafeInteger(base) || base < 0 || !Number.isSafeInteger(percent) || percent < -100
    || !Number.isSafeInteger(100 + percent)) throw new RangeError('Invalid research cost');
  const adjusted = BigInt(base) * BigInt(100 + percent) / 100n;
  if (adjusted > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Research cost overflow');
  return Number(adjusted);
}

export function researchSpoilagePercent(base: number, mods: ResearchModifiers): number {
  return Math.max(1, base + mods.spoilagePoints);
}
