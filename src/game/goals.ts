import type { World } from '../sim/world/types';
import { canQueueBuilding } from './construction';
import { authorityCap, totalPop, type Economy } from './economy';
import type { GameEvent } from './events';
import { feastError } from './feast';
import { ownedFinds } from './finds';
import { canSendSettlers, type Settlers } from './settlers';

export type GoalId = 'firstWinter' | 'pop250' | 'granary' | 'feastDone' | 'secondVillage' | 'firstFind' | 'ownFind'
  | 'pop400' | 'fiveProvinces' | 'allWays' | 'eightProvinces'
  | 'pop1000' | 'twelveProvinces' | 'threeFinds' | 'bigVillage';

interface GoalDef {
  id: GoalId;
  category: 'survival' | 'population' | 'construction' | 'feast' | 'settlement' | 'finds' | 'ways';
  /** Authority in whole units. */
  reward: number;
  progress: (eco: Economy, world: World) => { value: number; target: number };
}

const ACTIVE_GOALS = 3;

const flag = (done: boolean) => ({ value: done ? 1 : 0, target: 1 });
const atLeast = (value: number, target: number) => ({ value, target });

export const GOALS: readonly GoalDef[] = [
  // Twelve monthly updates after the 1 March start lead to 1 March of the second year.
  { id: 'firstWinter', category: 'survival', reward: 5, progress: (eco) => flag(eco.monthsRun >= 12 && totalPop(eco) > 0) },
  { id: 'pop250', category: 'population', reward: 5, progress: (eco) => atLeast(totalPop(eco), 250) },
  {
    id: 'granary', category: 'construction', reward: 3,
    progress: (eco) => flag(eco.provinces.some(({ slots }) => slots.some((slot) =>
      slot?.building === 'granary' && slot.monthsLeft === 0))),
  },
  { id: 'feastDone', category: 'feast', reward: 3, progress: (eco) => flag((eco.lastFeastMonth ?? -1) >= 0) },
  { id: 'secondVillage', category: 'settlement', reward: 5, progress: (eco) => atLeast(eco.provinces.length, 4) },
  { id: 'firstFind', category: 'finds', reward: 3, progress: (eco) => atLeast(eco.knownFinds.length, 1) },
  { id: 'ownFind', category: 'finds', reward: 5, progress: (eco, world) => flag(ownedFinds(eco, world).length > 0) },
  { id: 'pop400', category: 'population', reward: 8, progress: (eco) => atLeast(totalPop(eco), 400) },
  { id: 'fiveProvinces', category: 'settlement', reward: 8, progress: (eco) => atLeast(eco.provinces.length, 5) },
  {
    id: 'allWays', category: 'ways', reward: 6,
    progress: (eco) => atLeast(new Set(eco.provinces.flatMap(({ way }) => way === null ? [] : [way])).size, 3),
  },
  { id: 'eightProvinces', category: 'settlement', reward: 12, progress: (eco) => atLeast(eco.provinces.length, 8) },
  { id: 'pop1000', category: 'population', reward: 10, progress: (eco) => atLeast(totalPop(eco), 1000) },
  { id: 'twelveProvinces', category: 'settlement', reward: 8, progress: (eco) => atLeast(eco.provinces.length, 12) },
  { id: 'threeFinds', category: 'finds', reward: 8, progress: (eco, world) => atLeast(ownedFinds(eco, world).length, 3) },
  { id: 'bigVillage', category: 'population', reward: 6, progress: (eco) => atLeast(Math.max(0, ...eco.provinces.map(({ pop }) => pop)), 100) },
];

function goalDef(id: GoalId): GoalDef {
  return GOALS.find((goal) => goal.id === id)!;
}

export function goalReward(id: GoalId): number {
  return goalDef(id).reward;
}

/** Booleans report 0 or 1 out of 1. The value is capped at the target. */
export function goalProgress(eco: Economy, world: World, id: GoalId): { value: number; target: number } {
  const { value, target } = goalDef(id).progress(eco, world);
  return { value: Math.min(value, target), target };
}

/** Prefer peaceful actions the current economy supports, without using hidden map data. */
export function activeGoals(
  eco: Economy,
  world: World,
  owners?: Int16Array,
  settlers?: readonly Settlers[],
): GoalId[] {
  const owned = new Set(eco.provinces.map(({ id }) => id));
  const productive = (id: number): boolean => {
    const target = world.provinces[id];
    return target?.isLand === true && !owned.has(id)
      && (owners?.[id] ?? 0) === 0
      && (world.biomes.find((biome) => biome.id === target.biome)?.economy?.capacity ?? 0) > 0;
  };
  // Any eligible origin can reach a free border target by land, not only its own neighbours.
  // Owned borders are visible. Traversal uses the same land connectivity as settler pathing.
  const targets = new Set(eco.provinces.flatMap(({ id }) =>
    (world.provinces[id]?.neighbors ?? []).filter(productive)));
  const queue = targets.size === 0 ? [] : eco.provinces
    .filter(({ id }) => canSendSettlers(eco, settlers ?? [], id) === null)
    .map(({ id }) => id);
  const seen = new Set(queue);
  let canPrepareExpansion = false;
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    if (targets.has(id)) { canPrepareExpansion = true; break; }
    for (const neighbor of world.provinces[id]?.neighbors ?? []) {
      if (seen.has(neighbor) || !world.provinces[neighbor]?.isLand) continue;
      seen.add(neighbor);
      queue.push(neighbor);
    }
  }
  const canBuildGranary = eco.provinces.some(({ id, slots }) => slots.some((slot, index) =>
    slot?.building === 'granary' || (slot === null && canQueueBuilding(eco, world, id, index, 'granary') === null)));
  const hasUnownedFind = eco.knownFinds.some((id) => !owned.has(id));
  const priority = ({ id, category }: GoalDef): number => {
    if (category === 'construction') return canBuildGranary ? 0 : 2;
    if (category === 'settlement') return canPrepareExpansion ? 0 : 2;
    if (category === 'finds') return id === 'firstFind' || hasUnownedFind ? 0 : 2;
    if (category === 'feast') return feastError(eco) === null ? 1 : 2;
    return 1;
  };
  const unfinished = GOALS.filter(({ id }) => !eco.goalsDone.includes(id))
    .sort((a, b) => priority(a) - priority(b));
  const selected: GoalId[] = [];
  const categories = new Set<GoalDef['category']>();
  for (const { id, category } of unfinished) {
    if (categories.has(category)) continue;
    selected.push(id);
    categories.add(category);
    if (selected.length === ACTIVE_GOALS) return selected;
  }
  // Only repeat categories to fill a sparse late-game list, never the tribe-wide population thresholds.
  const populationThresholds: readonly GoalId[] = ['pop250', 'pop400', 'pop1000'];
  for (const { id } of unfinished) {
    if (selected.includes(id)) continue;
    if (populationThresholds.includes(id) && selected.some((goal) => populationThresholds.includes(goal))) continue;
    selected.push(id);
    if (selected.length === ACTIVE_GOALS) break;
  }
  return selected;
}

/** Marks every newly reached goal (any goal, not only active ones) done once and pays its reward. */
export function checkGoals(eco: Economy, world: World, tick: number): { eco: Economy; events: GameEvent[] } {
  const reached = GOALS.filter(({ id, progress }) => {
    if (eco.goalsDone.includes(id)) return false;
    const { value, target } = progress(eco, world);
    return value >= target;
  });
  return grantGoals(eco, reached, tick);
}

/** Construction has only one goal. Award it when daily work completes, not at the next month. */
export function checkGranaryGoal(eco: Economy, tick: number): { eco: Economy; events: GameEvent[] } {
  const goal = goalDef('granary');
  if (eco.goalsDone.includes(goal.id) || !eco.provinces.some(p => p.slots.some(s => s?.building === 'granary' && s.monthsLeft === 0))) return { eco, events: [] };
  return grantGoals(eco, [goal], tick);
}

function grantGoals(eco: Economy, reached: readonly GoalDef[], tick: number): { eco: Economy; events: GameEvent[] } {
  if (reached.length === 0) return { eco, events: [] };
  const reward = reached.reduce((sum, goal) => sum + goal.reward * 100, 0);
  return {
    eco: {
      ...eco,
      goalsDone: [...eco.goalsDone, ...reached.map(({ id }) => id)],
      authority: Math.min(authorityCap(eco), eco.authority + reward),
    },
    events: reached.map(({ id }) => ({ kind: 'goalDone', tick, goal: id })),
  };
}
