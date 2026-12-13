import type { EraId, TechId } from '../../content/technologies';
import { chooseAiResearch, type ResearchAiInputs } from './ai';
import { continueResearch } from './continuation';
import { diffuseResearch, refreshResearchIntel, type ResearchContact } from './diffusion';
import { stepResearch, type ResearchInputs } from './speed';
import type { ResearchState } from './state';

interface OwnerBase { id: number; state: ResearchState }
export type ResearchWorldOwner = OwnerBase & (
  { kind: 'player'; inputs: ResearchInputs } | { kind: 'ai'; inputs: ResearchAiInputs }
);
export interface ResearchWorldResult {
  owners: ResearchWorldOwner[];
  discoveries: { ownerId: number; technology: TechId; tick: number }[];
  eraChanges: { ownerId: number; era: EraId; tick: number }[];
}

/** Pure monthly pass. The caller supplies living owners, frozen counts and legitimate contact channels. */
export function stepResearchWorld(
  owners: readonly ResearchWorldOwner[], contacts: readonly ResearchContact[], month: number, tick: number,
): ResearchWorldResult {
  const byId = new Map(owners.map((owner) => [owner.id, owner]));
  const discounted = diffuseResearch(owners, contacts, month);
  const discoveries: ResearchWorldResult['discoveries'] = [];
  const eraChanges: ResearchWorldResult['eraChanges'] = [];
  const advanced = discounted.map(({ id, state }) => {
    const owner = byId.get(id)!;
    const result = stepResearch(state, owner.inputs, month, tick);
    for (const technology of result.completed) discoveries.push({ ownerId: id, technology, tick });
    if (result.eraAdvanced !== null) eraChanges.push({ ownerId: id, era: result.eraAdvanced, tick });
    return { id, state: result.state };
  });
  const observed = refreshResearchIntel(advanced, contacts, month);
  const next = observed.map(({ id, state }): ResearchWorldOwner => {
    const owner = byId.get(id)!;
    if (owner.kind === 'ai') return { ...owner, state: chooseAiResearch(state, owner.inputs, month) };
    return { ...owner, state: continueResearch(state, discoveries.filter(d => d.ownerId === id).map(d => d.technology)) };
  });
  return { owners: next, discoveries, eraChanges };
}
