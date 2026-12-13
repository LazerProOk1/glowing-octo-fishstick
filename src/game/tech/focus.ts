import type { DirectionId } from '../../content/technologies';
import { MILESTONES, MILESTONE_DIRECTION, satisfiedMilestones, type MilestoneInputs, type ResearchState } from './state';

export const FOCUS_PERCENT = 25;
export const FOCUS_DURATION = 6;
export const OPPORTUNITY_DURATION = 12;

export function availableFocusOpportunity(state: ResearchState, direction: DirectionId, month: number) {
  const eligible = state.focusOpportunities.filter(o => o.expires > month);
  return eligible.find(o => MILESTONE_DIRECTION[o.source] === direction)
    ?? eligible.find(o => MILESTONE_DIRECTION[o.source] === 'flexible');
}

/** Month is the most recently processed boundary (0 at game creation). */
export function activateResearchFocus(state: ResearchState, direction: DirectionId, month: number): ResearchState | null {
  if ((state.focusUntil[direction] ?? 0) > month + 1) return null;
  const eligible = state.focusOpportunities.filter((o) => o.expires > month);
  const opportunity = availableFocusOpportunity(state, direction, month);
  if (!opportunity) return null;
  return {
    ...state, focusUntil: { ...state.focusUntil, [direction]: month + 1 + FOCUS_DURATION },
    focusOpportunities: eligible.filter((o) => o !== opportunity),
  };
}

/** stepMonth is the upcoming boundary number, not the last processed month. */
export function focusPercent(state: ResearchState, direction: DirectionId, stepMonth: number): number {
  return stepMonth < (state.focusUntil[direction] ?? 0) ? FOCUS_PERCENT : 0;
}

export function awardFocus(state: ResearchState, inputs: MilestoneInputs, month: number): ResearchState {
  const claimed = new Set(state.claimedMilestones);
  let opportunities = state.focusOpportunities.filter((o) => o.expires > month);
  for (const source of satisfiedMilestones(state.completed, inputs)) {
    if (claimed.has(source)) continue;
    claimed.add(source);
    const kind = MILESTONE_DIRECTION[source];
    opportunities = opportunities.filter((o) => MILESTONE_DIRECTION[o.source] !== kind);
    opportunities.push({ source, expires: month + OPPORTUNITY_DURATION });
  }
  return {
    ...state, claimedMilestones: MILESTONES.filter((id) => claimed.has(id)),
    focusOpportunities: opportunities.sort((a, b) => MILESTONES.indexOf(a.source) - MILESTONES.indexOf(b.source)),
  };
}
