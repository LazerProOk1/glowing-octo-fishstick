import { DIRECTIONS, TECHNOLOGIES, techDef, type TechId, type DirectionId } from '../content/technologies';
import { allocateCapacity } from '../game/tech/speed';
import { nextResearchCandidate } from '../game/tech/continuation';
import { availableFocusOpportunity } from '../game/tech/focus';
import { MILESTONES, MILESTONE_DIRECTION, type Effort, type ResearchState, type ResearchMilestoneId } from '../game/tech/state';
import { researchRu as r, researchMilestoneRu, techDirectionRu, techRu } from '../i18n/techRu';

/** Adjust in five-percent units, using proportional redistribution and stable ties. */
export function adjustResearchEffort(effort: Effort, direction: DirectionId, delta: number): Effort {
  const target = Math.max(0, Math.min(100, effort[direction] + delta));
  const others = DIRECTIONS.filter((d) => d !== direction);
  const weights: Effort = { ...effort, [direction]: 0 };
  if (others.every((d) => weights[d] === 0)) for (const d of others) weights[d] = 1;
  const allocation = allocateCapacity((100 - target) / 5, weights);
  return { economy: allocation.economy * 5, society: allocation.society * 5, warfare: allocation.warfare * 5, [direction]: target };
}

export function idleResearchDirections(state: ResearchState): DirectionId[] {
  return DIRECTIONS.filter(d => state.active[d] === null && state.effort[d] > 0 && nextResearchCandidate(state, d) !== null);
}

export function idleResearchText(state: ResearchState, direction: DirectionId): string {
  if (nextResearchCandidate(state, direction)) return r.idle;
  if (state.autoWaiting?.includes(direction)) return r.waiting;
  return TECHNOLOGIES.every(t => t.direction !== direction || state.completed[t.id] !== undefined) ? r.allDone : r.noAvailable;
}

/** The notice and its action use the same target. Prefer a just-freed direction. */
export function researchNoticeTarget(state: ResearchState, completed: readonly TechId[]): TechId | null {
  const directions = completed.map(id => techDef(id).direction);
  for (const d of directions) {
    if (state.active[d] === null) {
      const candidate = nextResearchCandidate(state, d);
      if (candidate) return candidate;
    }
  }
  for (const d of idleResearchDirections(state)) {
    const candidate = nextResearchCandidate(state, d);
    if (candidate) return candidate;
  }
  for (const d of directions) {
    if (state.active[d] !== null) return state.active[d];
  }
  return null;
}

export function latestResearchCompletions(state: ResearchState): TechId[] {
  let latest = -1;
  for (const def of TECHNOLOGIES) latest = Math.max(latest, state.completed[def.id] ?? -1);
  return latest < 0 ? [] : TECHNOLOGIES.filter(t => state.completed[t.id] === latest).map(t => t.id);
}

export function researchNoticeText(state: ResearchState, completed: readonly TechId[], includeIdle = true): string {
  const idle = idleResearchDirections(state);
  const lines: string[] = [];
  if (completed.length) {
    lines.push(r.finished.replace('{tech}', completed.map(id => techRu[id].name).join(', ')));
    const next = completed.map(id => state.active[techDef(id).direction]).filter((id): id is TechId => id !== null);
    if (next.length) lines.push(r.continuing.replace('{tech}', next.map(id => techRu[id].name).join(', ')));
  }
  if (includeIdle && idle.length) lines.push(r.idleNotice.replace('{directions}', idle.map(d => techDirectionRu[d]).join(', ')));
  return lines.join(' ');
}

const focusGoals: Record<ResearchMilestoneId, string> = {
  farms: r.focusGoalFarms, shrines: r.focusGoalShrines, warriors: r.focusGoalWarriors,
  bronze: r.focusGoalBronze, iron: r.focusGoalIron,
};

export function researchFocusHint(state: ResearchState, direction: DirectionId, month: number): string {
  const remaining = (state.focusUntil[direction] ?? 0) - month - 1;
  if (remaining > 0) return r.focusAlready.replace('{n}', String(remaining));
  const opportunity = availableFocusOpportunity(state, direction, month);
  if (opportunity) return r.focusAvailable.replace('{source}', researchMilestoneRu[opportunity.source])
    .replace('{n}', String(opportunity.expires - month));
  const goals = MILESTONES.filter(id => (MILESTONE_DIRECTION[id] === direction || MILESTONE_DIRECTION[id] === 'flexible')
    && !state.claimedMilestones.includes(id));
  return goals.length ? r.focusNeed.replace('{goals}', goals.map(id => focusGoals[id]).join('; '))
    : r.focusUsed;
}
