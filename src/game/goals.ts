import type { World } from '../sim/world/types';
import { authorityCap, totalPop, type Economy } from './economy';
import type { GameEvent } from './events';
import { ownedFinds } from './finds';

export type GoalId = 'firstWinter' | 'pop250' | 'granary' | 'feastDone' | 'secondVillage' | 'firstFind' | 'ownFind'
  | 'pop400' | 'fiveProvinces' | 'allWays' | 'eightProvinces'
  | 'pop1000' | 'twelveProvinces' | 'threeFinds' | 'bigVillage';

interface GoalDef {
  id: GoalId;
  /** Authority in whole units. */
  reward: number;
  progress: (eco: Economy, world: World) => { value: number; target: number };
}

const ACTIVE_GOALS = 3;

const flag = (done: boolean) => ({ value: done ? 1 : 0, target: 1 });
const atLeast = (value: number, target: number) => ({ value, target });

export const GOALS: readonly GoalDef[] = [
  // Twelve monthly updates after the 1 March start lead to 1 March of the second year.
  { id: 'firstWinter', reward: 5, progress: (eco) => flag(eco.monthsRun >= 12 && totalPop(eco) > 0) },
  { id: 'pop250', reward: 5, progress: (eco) => atLeast(totalPop(eco), 250) },
  {
    id: 'granary', reward: 3,
    progress: (eco) => flag(eco.provinces.some(({ slots }) => slots.some((slot) =>
      slot?.building === 'granary' && slot.monthsLeft === 0))),
  },
  { id: 'feastDone', reward: 3, progress: (eco) => flag((eco.lastFeastMonth ?? -1) >= 0) },
  { id: 'secondVillage', reward: 5, progress: (eco) => atLeast(eco.provinces.length, 4) },
  { id: 'firstFind', reward: 3, progress: (eco) => atLeast(eco.knownFinds.length, 1) },
  { id: 'ownFind', reward: 5, progress: (eco, world) => flag(ownedFinds(eco, world).length > 0) },
  { id: 'pop400', reward: 8, progress: (eco) => atLeast(totalPop(eco), 400) },
  { id: 'fiveProvinces', reward: 8, progress: (eco) => atLeast(eco.provinces.length, 5) },
  {
    id: 'allWays', reward: 6,
    progress: (eco) => atLeast(new Set(eco.provinces.flatMap(({ way }) => way === null ? [] : [way])).size, 3),
  },
  { id: 'eightProvinces', reward: 12, progress: (eco) => atLeast(eco.provinces.length, 8) },
  { id: 'pop1000', reward: 10, progress: (eco) => atLeast(totalPop(eco), 1000) },
  { id: 'twelveProvinces', reward: 8, progress: (eco) => atLeast(eco.provinces.length, 12) },
  { id: 'threeFinds', reward: 8, progress: (eco, world) => atLeast(ownedFinds(eco, world).length, 3) },
  { id: 'bigVillage', reward: 6, progress: (eco) => atLeast(Math.max(0, ...eco.provinces.map(({ pop }) => pop)), 100) },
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

/** The first three goals not done yet, in list order. */
export function activeGoals(eco: Economy): GoalId[] {
  return GOALS.filter(({ id }) => !eco.goalsDone.includes(id)).slice(0, ACTIVE_GOALS).map(({ id }) => id);
}

/** Marks every newly reached goal (any goal, not only active ones) done once and pays its reward. */
export function checkGoals(eco: Economy, world: World, tick: number): { eco: Economy; events: GameEvent[] } {
  const reached = GOALS.filter(({ id, progress }) => {
    if (eco.goalsDone.includes(id)) return false;
    const { value, target } = progress(eco, world);
    return value >= target;
  });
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
