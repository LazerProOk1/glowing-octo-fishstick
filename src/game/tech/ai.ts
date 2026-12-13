import { DIRECTIONS, TECHNOLOGIES, techDef, type DirectionId, type TechId } from '../../content/technologies';
import { activateResearchFocus } from './focus';
import { effectiveCost, practicePercent, type ResearchInputs } from './speed';
import { canResearch, completedCount, eraOf, EFFORT_PRESETS, selectResearch, type Effort, type ResearchState } from './state';

export interface ResearchAiInputs extends ResearchInputs {
  foodForecastMonths: number;
  authorityBalance: number;
  atWar: boolean;
  immediateThreat: boolean;
  recentPopulationLosses: boolean;
  /** A newly severe crisis, not a persistent condition that would cause monthly churn. */
  newSevereCrisis: boolean;
  /** Actual economy applicability, supplied by the caller (not global map or foreign knowledge). */
  applicable: readonly TechId[];
}

const FOOD = new Set<TechId>(['S02', 'S03', 'S04', 'S05', 'S07', 'B08']);
const AUTHORITY = new Set<TechId>(['S09', 'B04', 'B09', 'I04']);
const WEAPONS = new Set<TechId>(['S01', 'B06', 'B11', 'I03']);
const PRODUCTION_STORAGE = new Set<TechId>(['S01', 'S02', 'S03', 'S04', 'S05', 'S07', 'S08', 'B01', 'B08', 'I02']);
const LITERACY = new Set<TechId>(['S10', 'B12']);
export interface ResearchPriority { id: TechId; score: number; work: number; progress: number }

export function researchPriority(state: ResearchState, inputs: ResearchAiInputs, id: TechId): ResearchPriority {
  const def = techDef(id);
  const applicable = inputs.applicable.includes(id);
  let score = 20;
  if (FOOD.has(id) && applicable) score += inputs.foodForecastMonths <= 3 ? 60 : inputs.foodForecastMonths <= 6 ? 30 : 0;
  if (AUTHORITY.has(id) && applicable) {
    if (inputs.unrest) score += 55;
    if (inputs.authorityBalance < 0) score += 35;
  }
  if (WEAPONS.has(id) && applicable) {
    if (inputs.atWar) score += 60;
    if (inputs.immediateThreat) score += 35;
  }
  if (PRODUCTION_STORAGE.has(id) && applicable) score += 20;
  if (id === 'B07' && inputs.recentPopulationLosses) score += 20;
  const era = eraOf(state.completed);
  if (era !== 'iron') {
    const gateId = era === 'stone' ? 'B01' : 'I01';
    const gate = techDef(gateId).eraGate!;
    if (id === gate.requiredTechnology
      || (def.era === gate.previousEra && completedCount(state.completed, gate.previousEra) < gate.requiredCount)) score += 20;
    if (id === gateId && canResearch(state, id)) score += 45;
  }
  if (LITERACY.has(id) && !inputs.atWar && inputs.foodForecastMonths >= 9 && !inputs.famine) score += 15;
  score += practicePercent(id, inputs.counts);
  const cost = effectiveCost(state, id);
  const progress = state.progress[id] ?? 0;
  score += Math.min(30, Math.floor(30 * progress / cost));
  score += Math.floor((state.diffusion[id] ?? 0) / 2);
  return { id, score, work: Math.max(1, cost - progress), progress };
}

/** Negative means a is the preferred candidate. All products fit safely in integer range. */
export function compareResearchPriority(a: ResearchPriority, b: ResearchPriority): number {
  return b.score * a.work - a.score * b.work
    || b.progress - a.progress || techDef(a.id).baseCost - techDef(b.id).baseCost
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function aiResearchEffort(state: ResearchState, inputs: ResearchAiInputs): Effort {
  if (inputs.famine || inputs.foodForecastMonths <= 3) return { economy: 75, society: 15, warfare: 10 };
  if (inputs.atWar) return { economy: 30, society: 10, warfare: 60 };
  if (inputs.unrest || inputs.authorityBalance < 0) return { economy: 35, society: 50, warfare: 15 };
  const gateway = TECHNOLOGIES.find((def) => def.eraGate !== undefined && canResearch(state, def.id));
  if (gateway) return { economy: 20, society: 20, warfare: 20, [gateway.direction]: 60 };
  return { ...EFFORT_PRESETS.balanced };
}

function bestCandidate(state: ResearchState, inputs: ResearchAiInputs, direction: DirectionId): ResearchPriority | undefined {
  return TECHNOLOGIES.filter((def) => def.direction === direction && canResearch(state, def.id))
    .map((def) => researchPriority(state, inputs, def.id)).sort(compareResearchPriority)[0];
}

/** Select orders after the monthly pass (or at initialization), never grant progress. */
export function chooseAiResearch(state: ResearchState, inputs: ResearchAiInputs, month: number): ResearchState {
  let next: ResearchState = { ...state, effort: aiResearchEffort(state, inputs) };
  for (const direction of DIRECTIONS) {
    const best = bestCandidate(next, inputs, direction);
    if (!best) continue;
    const active = next.active[direction];
    if (active !== null && active !== best.id) {
      const current = researchPriority(next, inputs, active);
      if (!inputs.newSevereCrisis || best.score * 2 < current.score * 3
        || compareResearchPriority(best, current) >= 0) continue;
    }
    if (active !== best.id) next = selectResearch(next, direction, best.id) ?? next;
  }
  const funded = DIRECTIONS.filter((d) => next.active[d] !== null && next.effort[d] > 0);
  // Fixed opportunities take precedence inside the command; spend flexible ones on the strongest allocation.
  funded.sort((a, b) => next.effort[b] - next.effort[a] || DIRECTIONS.indexOf(a) - DIRECTIONS.indexOf(b));
  for (const direction of funded) next = activateResearchFocus(next, direction, month) ?? next;
  return next;
}
