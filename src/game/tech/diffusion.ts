import { TECH_IDS } from '../../content/technologies';
import { eraOf, type ResearchIntel, type ResearchState } from './state';

export interface ResearchOwner { id: number; state: ResearchState }
export interface ResearchContact {
  a: number;
  b: number;
  /** Actual contact, not rumours. AI land neighbours establish contact in the caller. */
  met: boolean;
  landBorder: boolean;
  relation: 'peace' | 'war' | 'truce';
  friendly: boolean;
  /** Authoritative month of last successful exchange, shared by both participants. */
  lastTradeMonth?: number;
  /** Actual first contact this boundary, even if not yet a shared border. */
  firstContact?: boolean;
}

/** One pair per unordered owner pair; duplicates are rejected, not counted twice. */
export function diffuseResearch(
  owners: readonly ResearchOwner[], contacts: readonly ResearchContact[], month: number,
): ResearchOwner[] {
  const snapshot = new Map(owners.map((owner) => [owner.id, owner.state]));
  if (snapshot.size !== owners.length) throw new RangeError('Duplicate research owner');
  const seen = new Set<string>();
  const byOwner = new Map<number, { other: number; rate: number; observe: boolean }[]>();
  for (const contact of contacts) {
    const { a, b, met, landBorder, relation, friendly, lastTradeMonth } = contact;
    if (a === b || !snapshot.has(a) || !snapshot.has(b)) throw new RangeError('Invalid contact owner');
    const key = Math.min(a, b) + ':' + Math.max(a, b);
    if (seen.has(key)) throw new RangeError('Duplicate research contact');
    seen.add(key);
    if (!met || relation === 'war') continue;
    const trade = lastTradeMonth === month - 1 && lastTradeMonth >= 0;
    const rate = (landBorder ? relation === 'peace' && friendly ? 2 : 1 : 0) + (trade ? 4 : 0);
    const observe = landBorder || trade || contact.firstContact === true;
    if (!observe) continue;
    for (const [owner, other] of [[a, b], [b, a]] as const) {
      const entries = byOwner.get(owner) ?? [];
      entries.push({ other, rate, observe });
      byOwner.set(owner, entries);
    }
  }
  return [...owners].sort((a, b) => a.id - b.id).map(({ id, state }) => {
    const diffusion = { ...state.diffusion };
    const intelligence = new Map<number, ResearchIntel>();
    for (const entry of state.intelligence) {
      if (entry.ownerId !== id && snapshot.has(entry.ownerId)) intelligence.set(entry.ownerId, entry);
    }
    const neighbours = byOwner.get(id) ?? [];
    for (const tech of TECH_IDS) {
      if (state.completed[tech] !== undefined) continue;
      const rate = neighbours.reduce((sum, n) =>
        sum + (snapshot.get(n.other)?.completed[tech] !== undefined ? n.rate : 0), 0);
      if (rate > 0) diffusion[tech] = Math.min(40, (diffusion[tech] ?? 0) + Math.min(4, rate));
    }
    for (const { other, observe } of neighbours) {
      if (!observe) continue;
      const foreign = snapshot.get(other)!;
      intelligence.set(other, {
        ownerId: other, month, era: eraOf(foreign.completed),
        completed: TECH_IDS.filter((tech) => foreign.completed[tech] !== undefined),
      });
    }
    return {
      id, state: { ...state, diffusion, intelligence: [...intelligence.values()].sort((a, b) => a.ownerId - b.ownerId) },
    };
  });
}

/** Call when an identity is destroyed, before an owner ID can be recycled. */
export function forgetResearchOwner(state: ResearchState, ownerId: number): ResearchState {
  return { ...state, intelligence: state.intelligence.filter((entry) => entry.ownerId !== ownerId) };
}
