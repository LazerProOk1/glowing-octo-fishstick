import type { World } from '../../sim/world/types';
import type { Economy } from '../economy';
import { ownedFinds } from '../finds';
import { combatResearchPercent, researchAdjustedCost } from './effects';
import { economyModifiers } from './economyEffects';

export function technologyCombatPower(eco: Economy | undefined, world: World, province: number, attacking: boolean): number {
  const research = eco?.research;
  if (!eco || !research) return 0;
  const biome = world.provinces[province]?.biome;
  return combatResearchPercent(research, {
    ownedCopper: research.completed.B11 !== undefined && ownedFinds(eco, world).some((entry) => entry.find === 'copper'),
    plainsOrSteppeAttack: attacking && (biome === 'plains' || biome === 'steppe'),
  });
}

/** Exact rounded-up outgoing damage with the optional research power multiplier. */
export function researchBattleDamage(
  warriors: number, terrain: number, river: number, outnumber: number, techPercent: number, powerScale = 1,
): number {
  const divisor = 1_000_000_000 * powerScale;
  if (techPercent === 0) return Math.ceil(warriors * terrain * river * outnumber * 4 / divisor);
  const numerator = BigInt(warriors) * BigInt(terrain) * BigInt(river) * BigInt(outnumber) * 4n * BigInt(100 + techPercent);
  const scaled = BigInt(divisor) * 100n;
  return Number((numerator + scaled - 1n) / scaled);
}

/** Shared hooks for the construction and recruitment branches. Base prices are in stock hundredths. */
export function researchConstructionWoodCost(eco: Economy, building: string, base: number): number {
  const mods = economyModifiers(eco);
  return researchAdjustedCost(base, mods.constructionWoodCost + (building === 'quarry' ? mods.quarryWoodCost : 0));
}

export function researchRecruitWoodCost(eco: Economy, basePerWarrior: number): number {
  return researchAdjustedCost(basePerWarrior, economyModifiers(eco).recruitWoodCost);
}
