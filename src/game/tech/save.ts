import {
  DIRECTIONS, ERAS, TECH_IDS, isTechId, techDef, type DirectionId, type TechId,
} from '../../content/technologies';
import {
  MILESTONES, MILESTONE_DIRECTION, canResearch, eraOf, requirementsMet, validEffort,
  type Effort, type FocusOpportunity, type ResearchIntel, type ResearchMilestoneId,
  type ResearchState, type TechNumbers,
} from './state';

type UnknownRecord = Record<string, unknown>;
function record(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function exactKeys(value: UnknownRecord, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}
function int(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
function milestone(value: unknown): value is ResearchMilestoneId {
  return MILESTONES.some((id) => id === value);
}
function techNumbers(value: unknown, max: (id: TechId) => number): TechNumbers | null {
  if (!record(value)) return null;
  const result: TechNumbers = {};
  for (const [id, n] of Object.entries(value)) {
    if (!isTechId(id) || !int(n, 0, max(id))) return null;
    result[id] = n;
  }
  return result;
}

function canonicalNumbers(values: TechNumbers): TechNumbers {
  const result: TechNumbers = {};
  for (const id of TECH_IDS) {
    const n = values[id];
    if (n !== undefined) result[id] = n;
  }
  return result;
}

/** Plain JSON-compatible deep copy. Stable order is independent of command and input order. */
export function serializeResearch(state: ResearchState): ResearchState {
  const focusUntil: ResearchState['focusUntil'] = {};
  for (const d of DIRECTIONS) {
    const expiry = state.focusUntil[d];
    if (expiry !== undefined) focusUntil[d] = expiry;
  }
  return {
    ...(state.autoContinue === undefined ? {} : { autoContinue: state.autoContinue }),
    ...(state.autoWaiting === undefined ? {} : { autoWaiting: DIRECTIONS.filter(d => state.autoWaiting?.includes(d)) }),
    completed: canonicalNumbers(state.completed), progress: canonicalNumbers(state.progress),
    active: { economy: state.active.economy, society: state.active.society, warfare: state.active.warfare },
    effort: { economy: state.effort.economy, society: state.effort.society, warfare: state.effort.warfare },
    diffusion: canonicalNumbers(state.diffusion), focusUntil,
    focusOpportunities: [...state.focusOpportunities]
      .sort((a, b) => MILESTONES.indexOf(a.source) - MILESTONES.indexOf(b.source))
      .map(({ source, expires }) => ({ source, expires })),
    claimedMilestones: MILESTONES.filter((id) => state.claimedMilestones.includes(id)),
    intelligence: [...state.intelligence].sort((a, b) => a.ownerId - b.ownerId)
      .map(({ ownerId, month, era, completed }) => ({
        ownerId, month, era, completed: TECH_IDS.filter((id) => completed.includes(id)),
      })),
  };
}

export interface ResearchSaveContext {
  tick: number;
  /** Most recently processed economic boundary. */
  month: number;
  ownerId: number;
  livingOwnerIds: readonly number[];
}

function completionHistoryValid(completed: TechNumbers): boolean {
  for (const id of TECH_IDS) {
    const tick = completed[id];
    if (tick === undefined) continue;
    const earlier: TechNumbers = {};
    for (const other of TECH_IDS) {
      const t = completed[other];
      if (t !== undefined && t < tick) earlier[other] = t;
    }
    if (!requirementsMet(earlier, id)) return false;
  }
  return true;
}

function parseEffort(value: unknown): Effort | null {
  if (!record(value) || !exactKeys(value, DIRECTIONS)) return null;
  const { economy, society, warfare } = value;
  if (!int(economy, 0, 100) || !int(society, 0, 100) || !int(warfare, 0, 100)) return null;
  const effort = { economy, society, warfare };
  return validEffort(effort) ? effort : null;
}

function parseFocus(
  raw: UnknownRecord, context: ResearchSaveContext, completed: TechNumbers,
): Pick<ResearchState, 'focusUntil' | 'focusOpportunities' | 'claimedMilestones'> | null {
  const { focusUntil: until, focusOpportunities: opportunities, claimedMilestones: claimed } = raw;
  if (!record(until) || !Array.isArray(opportunities) || !Array.isArray(claimed)) return null;
  const focusUntil: Partial<Record<DirectionId, number>> = {};
  for (const [direction, expiry] of Object.entries(until)) {
    const d = DIRECTIONS.find((candidate) => candidate === direction);
    if (d === undefined || !int(expiry, context.month + 2, context.month + 7)) return null;
    focusUntil[d] = expiry;
  }
  const claimedMilestones: ResearchMilestoneId[] = [];
  for (const id of claimed as unknown[]) {
    if (!milestone(id) || claimedMilestones.includes(id)) return null;
    claimedMilestones.push(id);
  }
  if (claimedMilestones.includes('bronze') !== (completed.B01 !== undefined)
    || claimedMilestones.includes('iron') !== (completed.I01 !== undefined)) return null;
  const focusOpportunities: FocusOpportunity[] = [];
  const kinds = new Set<DirectionId | 'flexible'>();
  for (const entry of opportunities as unknown[]) {
    if (!record(entry) || !exactKeys(entry, ['source', 'expires'])) return null;
    const { source, expires } = entry;
    if (!milestone(source) || !claimedMilestones.includes(source)
      || !int(expires, context.month + 1, context.month + 12)) return null;
    const kind = MILESTONE_DIRECTION[source];
    if (kinds.has(kind)) return null;
    kinds.add(kind);
    focusOpportunities.push({ source, expires });
  }
  // Each active bonus must be backed by a different consumed reward, not a pending one.
  const available = claimedMilestones.filter((id) => !focusOpportunities.some((o) => o.source === id));
  const activeDirections = DIRECTIONS.filter((d) => focusUntil[d] !== undefined);
  const assign = (index: number, used: ReadonlySet<ResearchMilestoneId>): boolean => {
    const direction = activeDirections[index];
    if (direction === undefined) return true;
    return available.some((id) => !used.has(id)
      && (MILESTONE_DIRECTION[id] === direction || MILESTONE_DIRECTION[id] === 'flexible')
      && assign(index + 1, new Set([...used, id])));
  };
  if (!assign(0, new Set())) return null;
  return { focusUntil, focusOpportunities, claimedMilestones };
}

function parseIntelligence(value: unknown, context: ResearchSaveContext): ResearchIntel[] | null {
  if (!Array.isArray(value)) return null;
  const result: ResearchIntel[] = [];
  for (const entry of value as unknown[]) {
    if (!record(entry) || !exactKeys(entry, ['ownerId', 'month', 'era', 'completed'])) return null;
    const { ownerId, month, era, completed } = entry;
    if (!int(ownerId, 1, Number.MAX_SAFE_INTEGER) || ownerId === context.ownerId
      || !context.livingOwnerIds.includes(ownerId) || result.some((intel) => intel.ownerId === ownerId)
      || !int(month, 0, context.month) || !Array.isArray(completed)) return null;
    const eraId = ERAS.find((id) => id === era);
    if (eraId === undefined) return null;
    const ids: TechId[] = [];
    const known: TechNumbers = {};
    for (const id of completed as unknown[]) {
      if (!isTechId(id) || ids.includes(id)) return null;
      ids.push(id);
      known[id] = 0;
    }
    if (eraOf(known) !== eraId || ids.some((id) => !requirementsMet(known, id))) return null;
    result.push({ ownerId, month, era: eraId, completed: ids });
  }
  return result;
}

/** Validate an already parsed research object. A bad new-version save is never silently repaired. */
export function deserializeResearch(raw: unknown, context: ResearchSaveContext): ResearchState | null {
  if (!int(context.tick, 0, Number.MAX_SAFE_INTEGER) || !int(context.month, 0, Number.MAX_SAFE_INTEGER - 12)
    || !record(raw) || !exactKeys(raw, [
      'completed', 'progress', 'active', 'effort', 'diffusion', 'focusUntil',
      'focusOpportunities', 'claimedMilestones', 'intelligence',
      ...(Object.hasOwn(raw, 'autoContinue') ? ['autoContinue'] : []),
      ...(Object.hasOwn(raw, 'autoWaiting') ? ['autoWaiting'] : []),
    ]) || (Object.hasOwn(raw, 'autoContinue') && typeof raw.autoContinue !== 'boolean')) return null;
  const completed = techNumbers(raw.completed, () => context.tick);
  const progress = techNumbers(raw.progress, (id) => techDef(id).baseCost * 100);
  const diffusion = techNumbers(raw.diffusion, () => 40);
  const effort = parseEffort(raw.effort);
  if (!completed || !progress || !diffusion || !effort || !completionHistoryValid(completed)) return null;
  const focus = parseFocus(raw, context, completed);
  const intelligence = parseIntelligence(raw.intelligence, context);
  if (!focus || !intelligence || !record(raw.active) || !exactKeys(raw.active, DIRECTIONS)) return null;
  const active: ResearchState['active'] = { economy: null, society: null, warfare: null };
  const state: ResearchState = { completed, progress, diffusion, effort, active, ...focus, intelligence,
    ...(typeof raw.autoContinue === 'boolean' ? { autoContinue: raw.autoContinue } : {}) };
  for (const d of DIRECTIONS) {
    const id = raw.active[d];
    if (id === null) continue;
    if (!isTechId(id) || techDef(id).direction !== d || !canResearch(state, id)) return null;
    active[d] = id;
  }
  for (const id of TECH_IDS) {
    if (progress[id] !== undefined && !canResearch(state, id)) return null;
  }
  if (Object.hasOwn(raw, 'autoWaiting')) {
    if (state.autoContinue === false || !Array.isArray(raw.autoWaiting) || !raw.autoWaiting.length) return null;
    const waiting: DirectionId[] = [];
    for (const value of raw.autoWaiting as unknown[]) {
      const d = DIRECTIONS.find(direction => direction === value);
      if (!d || waiting.includes(d) || active[d] !== null
        || !TECH_IDS.some(id => techDef(id).direction === d && completed[id] !== undefined)
        || !TECH_IDS.some(id => techDef(id).direction === d && completed[id] === undefined)) return null;
      waiting.push(d);
    }
    state.autoWaiting = waiting;
  }
  return serializeResearch(state);
}
