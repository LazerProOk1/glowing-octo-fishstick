import type { World } from '../../sim/world/types';
import type { Army } from '../armies';
import { foodForecast, pushEvents, totalPop, type Economy } from '../economy';
import type { GameEvent } from '../events';
import { findsOf, ownedFinds } from '../finds';
import type { Tribe } from '../tribes';
import { TECH_IDS, techDef, type TechId } from '../../content/technologies';
import { chooseAiResearch, type ResearchAiInputs } from './ai';
import type { ResearchContact } from './diffusion';
import { forgetResearchOwner, refreshResearchIntel } from './diffusion';
import { newResearch, type ResearchState } from './state';
import type { PracticeCounts, ResearchInputs } from './speed';
import { stepResearchWorld, type ResearchWorldOwner } from './world';

export const researchOf = (eco: Economy): ResearchState => eco.research ?? newResearch();

export function riverBorder(world: World, id: number): boolean {
  return (world.edgesOf?.[id] ?? []).some((index) => {
    const edge = world.adjacency?.[index];
    return edge !== undefined && edge.length > 0 && !edge.strait && edge.riverLength > 0;
  });
}

/** Read only completed buildings and the owner's actual knowledge. */
export function researchInputs(
  eco: Economy, world: World, armies: readonly Army[], owner: number, contacts: number,
): ResearchInputs {
  const counts: PracticeCounts = { provinces: eco.provinces.length, contacts };
  let operationalHouses = 0;
  const add = (key: keyof PracticeCounts, n = 1): void => { counts[key] = (counts[key] ?? 0) + n; };
  for (const province of eco.provinces) {
    const land = world.provinces[province.id];
    if (!land) continue;
    if (province.way === 'fish' && land.coastal) add('coastalFishing');
    if (province.way === 'herds') {
      add('herding');
      if (land.biome === 'steppe' || land.biome === 'plains') add('steppeHerding');
    }
    for (const slot of province.slots) {
      if (slot?.monthsLeft !== 0) continue;
      const building: string = slot.building;
      switch (building) {
        case 'farm':
          add('farm');
          if (province.way === 'fields' && riverBorder(world, province.id)) add('riverFarm');
          break;
        case 'granary': case 'quarry': case 'sawmill': case 'housing': case 'shrine':
          add(building); break;
        case 'knowledge_house':
          add('knowledgeHouse');
          if (province.pop >= 60) operationalHouses++;
          break;
      }
    }
  }
  for (const { find } of ownedFinds(eco, world)) {
    if (find === 'amber' || find === 'obsidian') add('amberOrObsidian');
    else add(find);
  }
  counts.readyWarriors = armies.reduce((sum, army) => sum
    + (army.owner === owner && (army.gatherDays ?? 0) === 0 ? army.warriors : 0), 0);
  return { population: totalPop(eco), operationalHouses, famine: eco.famineStreak > 0, unrest: eco.unrest === true, counts };
}

function applicability(eco: Economy, world: World, counts: PracticeCounts): TechId[] {
  return TECH_IDS.filter((id) => {
    switch (id) {
      case 'S04': return eco.provinces.some((p) => p.way === 'fields');
      case 'S05': return eco.provinces.some((p) => p.way === 'fields' && riverBorder(world, p.id));
      case 'S07': return (counts.coastalFishing ?? 0) > 0;
      case 'S08': case 'B11': return (counts.copper ?? 0) > 0;
      case 'B08': return (counts.salt ?? 0) > 0;
      case 'B09': return (counts.amberOrObsidian ?? 0) > 0;
      case 'S02': return (counts.granary ?? 0) > 0;
      default: return true;
    }
  });
}

function aiInputs(
  tribe: Tribe, world: World, armies: readonly Army[], contacts: number, tick: number, previous?: Tribe,
  immediateThreat = false,
): ResearchAiInputs {
  const eco = tribe.eco;
  const base = researchInputs(eco, world, armies, tribe.id, contacts);
  const atWar = tribe.relation === 'war' || (tribe.wars?.length ?? 0) > 0;
  const warriors = armies.reduce((sum, a) => sum + (a.owner === tribe.id ? a.warriors : 0), 0);
  return {
    ...base, foodForecastMonths: foodForecast(eco, world, tick, warriors),
    authorityBalance: eco.lastMonth.authority, atWar, immediateThreat,
    recentPopulationLosses: previous !== undefined && totalPop(previous.eco) > base.population,
    newSevereCrisis: previous !== undefined && (
      (base.famine && previous.eco.famineStreak === 0) || (base.unrest && !previous.eco.unrest)
      || (atWar && previous.relation !== 'war' && (previous.wars?.length ?? 0) === 0)
    ),
    applicable: applicability(eco, world, base.counts),
  };
}

function discoverOwned(eco: Economy, world: World): Economy {
  const known = new Set(eco.knownFinds);
  const finds = findsOf(world);
  for (const { id } of eco.provinces) if (finds.has(id)) known.add(id);
  return known.size === eco.knownFinds.length ? eco : { ...eco, knownFinds: [...known].sort((a, b) => a - b) };
}

export function researchContacts(
  eco: Economy, tribes: readonly Tribe[], world: World, previous: readonly Tribe[],
): ResearchContact[] {
  const owners = new Map<number, number>();
  for (const { id } of eco.provinces) owners.set(id, 1);
  for (const tribe of tribes) for (const { id } of tribe.eco.provinces) owners.set(id, tribe.id);
  const borders = new Set<string>();
  const key = (a: number, b: number): string => Math.min(a, b) + ':' + Math.max(a, b);
  for (const edge of world.adjacency ?? []) {
    if (edge.strait || edge.length <= 0) continue;
    const a = owners.get(edge.a), b = owners.get(edge.b);
    if (a !== undefined && b !== undefined && a !== b) borders.add(key(a, b));
  }
  const contacts: ResearchContact[] = [];
  for (const tribe of tribes) {
    if (tribe.met) contacts.push({
      a: 1, b: tribe.id, met: true, landBorder: borders.has(key(1, tribe.id)),
      friendly: tribe.attitude >= 30, relation: tribe.relation ?? 'peace', lastTradeMonth: tribe.lastTradeMonth,
      firstContact: !previous.find((t) => t.id === tribe.id)?.met,
    });
  }
  for (let i = 0; i < tribes.length; i++) for (let j = i + 1; j < tribes.length; j++) {
    const a = tribes[i]!, b = tribes[j]!;
    if (!borders.has(key(a.id, b.id))) continue;
    contacts.push({
      a: a.id, b: b.id, met: true, landBorder: true,
      friendly: a.allies?.includes(b.id) === true || b.allies?.includes(a.id) === true,
      relation: a.wars?.includes(b.id) || b.wars?.includes(a.id) ? 'war' : 'peace',
    });
  }
  return contacts;
}

export function initializeTribeResearch(tribe: Tribe, world: World, tick: number): Tribe {
  const eco = discoverOwned(tribe.eco, world);
  const updated = { ...tribe, eco };
  return { ...updated, eco: { ...eco, research: chooseAiResearch(researchOf(eco), aiInputs(updated, world, [], 0, tick), eco.monthsRun) } };
}

/** Remove destroyed identities on every day, including days before a reused ID can appear. */
export function clearLostResearchContacts(eco: Economy, tribes: Tribe[], previous: readonly Tribe[]): { eco: Economy; tribes: Tribe[] } {
  const living = new Set(tribes.map((t) => t.id));
  const lost = previous.filter((old) => !living.has(old.id)).map((t) => t.id);
  if (lost.length === 0) return { eco, tribes };
  const clean = (e: Economy): Economy => e.research
    ? { ...e, research: lost.reduce((state, id) => forgetResearchOwner(state, id), e.research) }
    : e;
  return { eco: clean(eco), tribes: tribes.map((t) => ({ ...t, eco: clean(t.eco) })) };
}

export function stepEconomyResearch(
  eco: Economy, tribes: readonly Tribe[], world: World, armies: readonly Army[], previous: readonly Tribe[], tick: number,
): { eco: Economy; tribes: Tribe[] } {
  const living = tribes.filter((t) => totalPop(t.eco) > 0)
    .map((t) => ({ ...t, eco: discoverOwned(t.eco, world) }));
  if (totalPop(eco) <= 0) return { eco, tribes: [...tribes] };
  const contacts = researchContacts(eco, living, world, previous);
  const count = (id: number): number => contacts.filter((c) => c.a === id || c.b === id).length;
  const threat = (t: Tribe): boolean => {
    const near = new Set(t.eco.provinces.flatMap(({ id }) => [id, ...(world.provinces[id]?.neighbors ?? [])]));
    const foes = new Set(contacts.filter((c) => c.relation === 'war' && (c.a === t.id || c.b === t.id))
      .map((c) => c.a === t.id ? c.b : c.a));
    return armies.some((a) => foes.has(a.owner) && near.has(a.province) && (a.gatherDays ?? 0) === 0);
  };
  const owners: ResearchWorldOwner[] = [
    { id: 1, kind: 'player', state: researchOf(eco), inputs: researchInputs(eco, world, armies, 1, count(1)) },
    ...living.map((t): ResearchWorldOwner => ({
      id: t.id, kind: 'ai', state: researchOf(t.eco),
      inputs: aiInputs(t, world, armies, count(t.id), tick, previous.find((p) => p.id === t.id), threat(t)),
    })),
  ];
  const result = stepResearchWorld(owners, contacts, eco.monthsRun, tick);
  const states = new Map(result.owners.map((o) => [o.id, o.state]));
  const state = states.get(1)!;
  const events: GameEvent[] = [];
  for (const discovery of result.discoveries) {
    if (discovery.ownerId !== 1) continue;
    const gateway = techDef(discovery.technology).eraGate;
    events.push(gateway
      ? { kind: 'eraAdvanced', tick, era: techDef(discovery.technology).era, technology: discovery.technology }
      : { kind: 'technologyCompleted', tick, technology: discovery.technology });
  }
  for (const intel of state.intelligence) {
    const before = eco.research?.intelligence.find((i) => i.ownerId === intel.ownerId);
    if (before && before.era !== intel.era) events.push({ kind: 'knownTribeEraAdvanced', tick, tribe: intel.ownerId, era: intel.era });
  }
  for (const source of state.claimedMilestones) {
    if (!eco.research?.claimedMilestones.includes(source)) events.push({ kind: 'researchFocusAvailable', tick, source });
  }
  return {
    eco: pushEvents({ ...eco, research: state }, events),
    tribes: tribes.map((t) => {
      const research = states.get(t.id);
      const updated = living.find((l) => l.id === t.id);
      return research && updated ? { ...updated, eco: { ...updated.eco, research } } : t;
    }),
  };
}

/** First contact on an ordinary day reveals achievements, but never grants a monthly discount. */
export function observeNewResearchContacts(
  eco: Economy, tribes: Tribe[], world: World, previous: readonly Tribe[],
): { eco: Economy; tribes: Tribe[] } {
  if (!tribes.some((t) => t.met && !previous.find((p) => p.id === t.id)?.met)) return { eco, tribes };
  const contacts = researchContacts(eco, tribes, world, previous).filter((c) => c.firstContact);
  const owners = refreshResearchIntel([
    { id: 1, state: researchOf(eco) },
    ...tribes.map((t) => ({ id: t.id, state: researchOf(t.eco) })),
  ], contacts, eco.monthsRun);
  const states = new Map(owners.map((o) => [o.id, o.state]));
  return {
    eco: { ...eco, research: states.get(1)! },
    tribes: tribes.map((t) => ({ ...t, eco: { ...t.eco, research: states.get(t.id)! } })),
  };
}
