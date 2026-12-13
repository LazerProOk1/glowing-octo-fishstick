import { DIRECTIONS, ERAS, TECH_IDS, techDef, type DirectionId, type EraId, type TechId } from '../../content/technologies';

export type TechNumbers = Partial<Record<TechId, number>>;
export type Effort = Record<DirectionId, number>;
export const MILESTONES = ['farms', 'shrines', 'warriors', 'bronze', 'iron'] as const;
export type ResearchMilestoneId = typeof MILESTONES[number];
export const MILESTONE_DIRECTION: Record<ResearchMilestoneId, DirectionId | 'flexible'> = {
  farms: 'economy', shrines: 'society', warriors: 'warfare', bronze: 'flexible', iron: 'flexible',
};
export interface FocusOpportunity {
  source: ResearchMilestoneId;
  expires: number;
}
export interface ResearchIntel {
  ownerId: number;
  month: number;
  era: EraId;
  completed: TechId[];
}
export interface ResearchState {
  completed: TechNumbers;
  progress: TechNumbers;
  active: Record<DirectionId, TechId | null>;
  effort: Effort;
  diffusion: TechNumbers;
  focusUntil: Partial<Record<DirectionId, number>>;
  focusOpportunities: FocusOpportunity[];
  claimedMilestones: ResearchMilestoneId[];
  intelligence: ResearchIntel[];
  /** Optional for existing saves; continue completed player orders by default. */
  autoContinue?: boolean;
  /** Completed directions waiting for a later prerequisite, never explicitly paused orders. */
  autoWaiting?: DirectionId[];
}

export const EFFORT_PRESETS = {
  balanced: { economy: 40, society: 35, warfare: 25 },
  economic: { economy: 70, society: 15, warfare: 15 },
  social: { economy: 15, society: 70, warfare: 15 },
  military: { economy: 15, society: 15, warfare: 70 },
  equal: { economy: 35, society: 35, warfare: 30 },
} as const satisfies Record<string, Effort>;

/** Empty slots are intentional; the caller can initialize AI orders immediately. */
export function newResearch(): ResearchState {
  return {
    completed: {}, progress: {}, active: { economy: null, society: null, warfare: null },
    effort: { ...EFFORT_PRESETS.balanced }, diffusion: {}, focusUntil: {},
    focusOpportunities: [], claimedMilestones: [], intelligence: [],
  };
}

export function eraOf(completed: TechNumbers): EraId {
  return completed.I01 !== undefined ? 'iron' : completed.B01 !== undefined ? 'bronze' : 'stone';
}

export function completedCount(completed: TechNumbers, era: EraId): number {
  return TECH_IDS.filter((id) => techDef(id).era === era && completed[id] !== undefined).length;
}

/** Does not require the target to be incomplete; also used by save validation. */
export function requirementsMet(completed: TechNumbers, id: TechId): boolean {
  const def = techDef(id);
  if (!def.prerequisites.every((p) => completed[p] !== undefined)) return false;
  const gate = def.eraGate;
  if (gate) {
    return completed[gate.requiredTechnology] !== undefined
      && completedCount(completed, gate.previousEra) >= gate.requiredCount;
  }
  return ERAS.indexOf(eraOf(completed)) >= ERAS.indexOf(def.era);
}

export function canResearch(state: ResearchState, id: TechId): boolean {
  return state.completed[id] === undefined && requirementsMet(state.completed, id);
}

function clearAutoWaiting(state: ResearchState, direction?: DirectionId): ResearchState {
  if (state.autoWaiting === undefined) return state;
  const next = { ...state };
  const waiting = direction === undefined ? [] : state.autoWaiting.filter(d => d !== direction);
  if (waiting.length) next.autoWaiting = waiting;
  else delete next.autoWaiting;
  return next;
}

export function setAutoContinuation(state: ResearchState, enabled: boolean): ResearchState {
  return { ...(enabled ? state : clearAutoWaiting(state)), autoContinue: enabled };
}

export function selectResearch(state: ResearchState, direction: DirectionId, id: TechId): ResearchState | null {
  if (techDef(id).direction !== direction || !canResearch(state, id)) return null;
  return { ...clearAutoWaiting(state, direction), active: { ...state.active, [direction]: id } };
}

export function pauseResearch(state: ResearchState, direction: DirectionId): ResearchState {
  return { ...clearAutoWaiting(state, direction), active: { ...state.active, [direction]: null } };
}

export function validEffort(effort: Effort): boolean {
  return DIRECTIONS.every((d) => Number.isInteger(effort[d]) && effort[d] >= 0 && effort[d] <= 100 && effort[d] % 5 === 0)
    && DIRECTIONS.reduce((sum, d) => sum + effort[d], 0) === 100;
}

export function setResearchEffort(state: ResearchState, effort: Effort): ResearchState | null {
  return validEffort(effort) ? { ...state, effort: { ...effort } } : null;
}

export interface MilestoneInputs { farms: number; shrines: number; readyWarriors: number }
export function satisfiedMilestones(completed: TechNumbers, inputs: MilestoneInputs): ResearchMilestoneId[] {
  return MILESTONES.filter((id) => {
    switch (id) {
      case 'farms': return inputs.farms >= 2;
      case 'shrines': return inputs.shrines >= 2;
      case 'warriors': return inputs.readyWarriors >= 20;
      case 'bronze': return completed.B01 !== undefined;
      case 'iron': return completed.I01 !== undefined;
    }
  });
}

/** Seceded peoples inherit discoveries, but not research orders or unspent rewards. */
export function inheritResearch(parent: ResearchState, inputs: MilestoneInputs): ResearchState {
  return {
    ...newResearch(), completed: { ...parent.completed },
    claimedMilestones: satisfiedMilestones(parent.completed, inputs),
  };
}
