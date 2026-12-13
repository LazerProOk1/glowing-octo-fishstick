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

interface Channel { other: number; rate: number }

function contactChannels(
  snapshot: ReadonlyMap<number, ResearchState>, contacts: readonly ResearchContact[], month: number,
): Map<number, Channel[]> {
  const seen = new Set<string>();
  const byOwner = new Map<number, Channel[]>();
  for (const contact of contacts) {
    const { a, b, met, landBorder, relation, friendly, lastTradeMonth } = contact;
    if (a === b || !snapshot.has(a) || !snapshot.has(b)) throw new RangeError('Invalid contact owner');
    const key = Math.min(a, b) + ':' + Math.max(a, b);
    if (seen.has(key)) throw new RangeError('Duplicate research contact');
    seen.add(key);
    if (!met || relation === 'war') continue;
    const trade = lastTradeMonth === month - 1 && lastTradeMonth >= 0;
    const rate = (landBorder ? relation === 'peace' && friendly ? 2 : 1 : 0) + (trade ? 4 : 0);
    if (!landBorder && !trade && contact.firstContact !== true) continue;
    for (const [owner, other] of [[a, b], [b, a]] as const) {
      const entries = byOwner.get(owner) ?? [];
      entries.push({ other, rate });
      byOwner.set(owner, entries);
    }
  }
  return byOwner;
}

function researchSnapshot(owners: readonly ResearchOwner[]): Map<number, ResearchState> {
  const snapshot = new Map(owners.map((owner) => [owner.id, owner.state]));
  if (snapshot.size !== owners.length) throw new RangeError('Duplicate research owner');
  return snapshot;
}

function observations(
  ownerId: number, state: ResearchState, snapshot: ReadonlyMap<number, ResearchState>,
  neighbours: readonly Channel[], month: number,
): ResearchIntel[] {
  const intelligence = new Map<number, ResearchIntel>();
  for (const entry of state.intelligence) {
    if (entry.ownerId !== ownerId && snapshot.has(entry.ownerId)) intelligence.set(entry.ownerId, entry);
  }
  for (const { other } of neighbours) {
    const foreign = snapshot.get(other)!;
    intelligence.set(other, {
      ownerId: other, month, era: eraOf(foreign.completed),
      completed: TECH_IDS.filter((tech) => foreign.completed[tech] !== undefined),
    });
  }
  return [...intelligence.values()].sort((a, b) => a.ownerId - b.ownerId);
}

/** One pair per unordered owner pair; duplicates are rejected, not counted twice. */
export function diffuseResearch(
  owners: readonly ResearchOwner[], contacts: readonly ResearchContact[], month: number,
): ResearchOwner[] {
  const snapshot = researchSnapshot(owners);
  const byOwner = contactChannels(snapshot, contacts, month);
  return [...owners].sort((a, b) => a.id - b.id).map(({ id, state }) => {
    const diffusion = { ...state.diffusion };
    const neighbours = byOwner.get(id) ?? [];
    for (const tech of TECH_IDS) {
      if (state.completed[tech] !== undefined) continue;
      const rate = neighbours.reduce((sum, n) =>
        sum + (snapshot.get(n.other)?.completed[tech] !== undefined ? n.rate : 0), 0);
      if (rate > 0) diffusion[tech] = Math.min(40, (diffusion[tech] ?? 0) + Math.min(4, rate));
    }
    return {
      id, state: { ...state, diffusion, intelligence: observations(id, state, snapshot, neighbours, month) },
    };
  });
}

/** Refresh legitimate observations after all discoveries without granting a second discount. */
export function refreshResearchIntel(
  owners: readonly ResearchOwner[], contacts: readonly ResearchContact[], month: number,
): ResearchOwner[] {
  const snapshot = researchSnapshot(owners);
  const byOwner = contactChannels(snapshot, contacts, month);
  return [...owners].sort((a, b) => a.id - b.id).map(({ id, state }) => ({
    id, state: { ...state, intelligence: observations(id, state, snapshot, byOwner.get(id) ?? [], month) },
  }));
}

/** Call when an identity is destroyed, before an owner ID can be recycled. */
export function forgetResearchOwner(state: ResearchState, ownerId: number): ResearchState {
  return { ...state, intelligence: state.intelligence.filter((entry) => entry.ownerId !== ownerId) };
}
