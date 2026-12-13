import { DIRECTIONS, TECH_IDS, techDef, type DirectionId, type PracticeSource, type TechId } from '../../content/technologies';
import { awardFocus, focusPercent } from './focus';
import { eraOf, type Effort, type ResearchState } from './state';

/** Counts are completed, owned and known sources only. All counts are nonnegative integers. */
export type PracticeCounts = Partial<Record<Exclude<PracticeSource, 'shrineOrHouse'>, number>>;
export interface ResearchInputs {
  population: number;
  operationalHouses: number;
  famine: boolean;
  unrest: boolean;
  counts: PracticeCounts;
}

export function practicePercent(id: TechId, counts: PracticeCounts): number {
  let total = 0;
  for (const rule of techDef(id).practiceRules) {
    // Limit counts before multiplying; the largest relevant threshold is 20.
    const count = rule.source === 'shrineOrHouse'
      ? Math.min(20, counts.shrine ?? 0) + Math.min(20, counts.knowledgeHouse ?? 0)
      : Math.min(20, counts[rule.source] ?? 0);
    total += rule.threshold === undefined
      ? Math.min(rule.cap, count * rule.percent)
      : count >= rule.threshold ? rule.percent : 0;
  }
  return Math.min(30, total);
}

export interface CapacityBreakdown {
  populationBonus: number;
  scholarlyGroups: number;
  literacyBonus: number;
  base: number;
  crisisPercent: number;
  capacity: number;
}

/** All RP values are in hundredths, except crisisPercent and scholarlyGroups. */
export function researchCapacity(state: ResearchState, inputs: ResearchInputs): CapacityBreakdown {
  const groups = Math.floor(inputs.population / 75);
  const populationBonus = Math.min(4, groups) * 100;
  const scholarlyGroups = Math.min(2, inputs.operationalHouses, groups);
  const literacyBonus = (Number(state.completed.S10 !== undefined) + Number(state.completed.B12 !== undefined)) * 50;
  const base = 600 + populationBonus + scholarlyGroups * 100 + literacyBonus;
  const crisisPercent = 100 - (inputs.famine ? 25 : 0) - (inputs.unrest ? 20 : 0);
  return {
    populationBonus, scholarlyGroups, literacyBonus, base, crisisPercent,
    capacity: inputs.population > 0 ? Math.floor(base * crisisPercent / 100) : 0,
  };
}

export function effectiveWeights(state: ResearchState): Effort {
  return {
    economy: state.active.economy === null ? 0 : state.effort.economy,
    society: state.active.society === null ? 0 : state.effort.society,
    warfare: state.active.warfare === null ? 0 : state.effort.warfare,
  };
}

/** Largest remainder; ties are broken by the canonical direction order. */
export function allocateCapacity(capacity: number, weights: Effort): Effort {
  const sum = DIRECTIONS.reduce((n, d) => n + weights[d], 0);
  const allocation: Effort = { economy: 0, society: 0, warfare: 0 };
  if (sum === 0) return allocation;
  for (const d of DIRECTIONS) allocation[d] = Math.floor(capacity * weights[d] / sum);
  const remainder = capacity - DIRECTIONS.reduce((n, d) => n + allocation[d], 0);
  const order = DIRECTIONS.filter((d) => weights[d] > 0).sort((a, b) =>
    (capacity * weights[b] % sum) - (capacity * weights[a] % sum) || DIRECTIONS.indexOf(a) - DIRECTIONS.indexOf(b));
  for (const d of order.slice(0, remainder)) allocation[d]++;
  return allocation;
}

export function effectiveCost(state: ResearchState, id: TechId): number {
  return techDef(id).baseCost * (100 - (state.diffusion[id] ?? 0));
}

export interface ResearchForecast {
  id: TechId;
  allocated: number;
  practice: number;
  focus: number;
  speed: number;
  cost: number;
  progress: number;
  /** Constant-current-rate estimate, not a prediction of future bonuses or diffusion. */
  months: number | null;
}

export function researchForecasts(
  state: ResearchState, inputs: ResearchInputs, stepMonth: number,
): Record<DirectionId, ResearchForecast | null> {
  const allocation = allocateCapacity(researchCapacity(state, inputs).capacity, effectiveWeights(state));
  const result: Record<DirectionId, ResearchForecast | null> = { economy: null, society: null, warfare: null };
  for (const d of DIRECTIONS) {
    const id = state.active[d];
    if (id === null) continue;
    const allocated = allocation[d];
    const practice = practicePercent(id, inputs.counts);
    const focus = focusPercent(state, d, stepMonth);
    const speed = Math.floor(allocated * (100 + practice + focus) / 100);
    const cost = effectiveCost(state, id);
    const progress = state.progress[id] ?? 0;
    result[d] = {
      id, allocated, practice, focus, speed, cost, progress,
      months: speed === 0 ? null : Math.max(1, Math.ceil((cost - progress) / speed)),
    };
  }
  return result;
}

export interface ResearchStepResult {
  state: ResearchState;
  completed: TechId[];
  eraAdvanced: ReturnType<typeof eraOf> | null;
}

/** One economic boundary. The caller must invoke exactly once, with frozen inputs and diffusion. */
export function stepResearch(state: ResearchState, inputs: ResearchInputs, stepMonth: number, tick: number): ResearchStepResult {
  const milestones = {
    farms: inputs.counts.farm ?? 0, shrines: inputs.counts.shrine ?? 0,
    readyWarriors: inputs.counts.readyWarriors ?? 0,
  };
  const awarded = awardFocus(state, milestones, stepMonth);
  const next: ResearchState = {
    ...awarded, completed: { ...state.completed }, progress: { ...state.progress },
    active: { ...state.active }, focusUntil: { ...state.focusUntil },
  };
  const discoveries: TechId[] = [];
  const forecasts = researchForecasts(state, inputs, stepMonth);
  for (const d of DIRECTIONS) {
    const forecast = forecasts[d];
    if (forecast === null || forecast.speed === 0) continue;
    const { id, cost, progress, speed } = forecast;
    if (progress + speed >= cost) {
      next.completed[id] = tick;
      delete next.progress[id];
      next.active[d] = null;
      discoveries.push(id);
    } else {
      next.progress[id] = progress + speed;
    }
  }
  // Focus expiry is exclusive; discard bonuses that cannot affect the following step.
  for (const d of DIRECTIONS) if ((next.focusUntil[d] ?? 0) <= stepMonth + 1) delete next.focusUntil[d];
  const era = eraOf(next.completed);
  return {
    state: awardFocus(next, milestones, stepMonth),
    completed: TECH_IDS.filter((id) => discoveries.includes(id)),
    eraAdvanced: era !== eraOf(state.completed) ? era : null,
  };
}
