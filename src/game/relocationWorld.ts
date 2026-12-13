import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { buildWarCheck } from './armyPath';
import type { Battle } from './battles';
import { slotCount } from './buildings';
import { newEconomy, pushEvents, type Economy } from './economy';
import type { GameEvent } from './events';
import { cancelRelocation, orderRelocation, previewRelocation, stepRelocations, type RelocationError, type RelocationPreview, type RelocationRequest, type RelocationGroup } from './relocation';
import { inheritResearch } from './tech/state';
import { usedTerritoryIds } from './territoryRelease';
import type { Tribe } from './tribes';

export interface RelocationWorldState {
  eco: Economy;
  tribes: Tribe[];
  armies: readonly Army[];
  battles: readonly Battle[];
}
type OwnerCommandResult = { eco: Economy; tribes: Tribe[] } | RelocationError;

function contestedLand(state: Pick<RelocationWorldState, 'tribes' | 'armies' | 'battles'>, owner: number): Set<number> {
  const atWar = buildWarCheck(state.tribes);
  return new Set([
    ...state.armies.filter(a => a.warriors > 0 && atWar(owner, a.owner)).map(a => a.province),
    ...state.battles.map(b => b.province),
  ]);
}
const ownerEconomy = (state: RelocationWorldState, owner: number): Economy | undefined =>
  owner === 1 ? state.eco : state.tribes.find(t => t.id === owner)?.eco;
function replaceOwner(state: RelocationWorldState, owner: number, next: Economy | RelocationError): OwnerCommandResult {
  if (typeof next === 'string') return next;
  return owner === 1 ? { eco: next, tribes: state.tribes } :
    { eco: state.eco, tribes: state.tribes.map(t => t.id === owner ? { ...t, eco: next } : t) };
}
/** Commands for the lands interface and AI: derive danger from actual armies, not the UI preview. */
export function previewWorldRelocation(state: RelocationWorldState, world: World, owner: number, request: RelocationRequest): RelocationPreview | RelocationError {
  const eco = ownerEconomy(state, owner);
  return eco ? previewRelocation(eco, world, request, contestedLand(state, owner)) : 'notOwn';
}
export function orderWorldRelocation(state: RelocationWorldState, world: World, owner: number, request: RelocationRequest, tick: number): OwnerCommandResult {
  const eco = ownerEconomy(state, owner);
  return eco ? replaceOwner(state, owner, orderRelocation(eco, world, request, tick, contestedLand(state, owner))) : 'notOwn';
}
export function cancelWorldRelocation(state: RelocationWorldState, world: World, owner: number, id: number): OwnerCommandResult {
  const eco = ownerEconomy(state, owner);
  return eco ? replaceOwner(state, owner, cancelRelocation(eco, world, id, contestedLand(state, owner))) : 'notOwn';
}

interface RefugeResolver {
  settle: (source: Economy, owner: number, group: RelocationGroup) => GameEvent;
  children: Tribe[];
}
/** Refuge may create only productive, unclaimed land at the group's actual position. */
function refugeResolver(player: Economy, tribes: readonly Tribe[], armies: readonly Army[], battles: readonly Battle[], world: World, tick: number): RefugeResolver {
  const used = usedTerritoryIds(player, tribes);
  const claimed = new Set([player, ...tribes.map(t => t.eco)].flatMap(e => e.provinces.map(p => p.id)));
  const colours = new Set(tribes.map(t => t.colour));
  const children: Tribe[] = [];
  return { children, settle: (e, owner, g) => {
    used.add(owner);
    let id = 2;
    while (used.has(id)) id++;
    const site = world.provinces[g.province];
    const productive = world.biomes.some(b => b.id === site?.biome && (b.economy?.capacity ?? 0) > 0);
    if (id > 255 || claimed.has(g.province) || !site?.isLand || !productive
      || armies.some(a => a.province === g.province && a.warriors > 0) || battles.some(b => b.province === g.province)) return loss(g, tick);
    used.add(id);
    claimed.add(g.province);
    let colour = 0;
    while (colours.has(colour)) colour++;
    colours.add(colour);
    const base = newEconomy(world, [g.province]);
    const research = e.research && inheritResearch(e.research, { farms: 0, shrines: 0, readyWarriors: 0 });
    children.push({ id, name: null, origin: g.province, colour, kin: true, parent: owner, attitude: 0, met: owner === 1,
      lastGiftMonth: -99, lastTradeMonth: -99, settlers: [],
      ...(owner === 1 ? { relation: 'peace', pactUntil: e.monthsRun + 24 } : { releasePactUntil: e.monthsRun + 24 }),
      eco: { ...base, provinces: [{ ...base.provinces[0]!, pop: g.people, control: 75,
        slots: Array.from({ length: slotCount(site.cellCount, g.people) }, () => null) }],
        seed: `${e.seed}:tribe:${id}`, food: g.foodRemaining, wood: 0, stone: 0, authority: 0,
        monthsRun: e.monthsRun, season: e.season, ...(research ? { research } : {}) } });
    return { kind: 'relocationRefuge', tick, province: g.province, tribe: id, people: g.people, deaths: g.initialPeople - g.people };
  } };
}

/** Shared owner step. The expensive refugee lookup is built only when a group needs refuge. */
export function stepWorldRelocations(eco: Economy, input: Tribe[], armies: readonly Army[], battles: readonly Battle[],
  world: World, tick: number): { eco: Economy; tribes: Tribe[] } {
  if (tick <= 0 || (!eco.relocationGroups?.length && !input.some(t => t.eco.relocationGroups?.length))) return { eco, tribes: input };
  let resolver: RefugeResolver | undefined;
  const tribes: Tribe[] = [];
  const move = (e: Economy, owner: number): Economy => {
    if (!e.relocationGroups?.length) return e;
    const result = stepRelocations(e, world, tick, contestedLand({ tribes: input, armies, battles }, owner));
    if (result.refugees.length === 0) return result.eco;
    resolver ??= refugeResolver(eco, input, armies, battles, world, tick);
    return pushEvents(result.eco, result.refugees.map(({ group }) => resolver!.settle(e, owner, group)));
  };
  eco = move(eco, 1);
  for (const tribe of input) {
    const next = move(tribe.eco, tribe.id);
    tribes.push(next === tribe.eco ? tribe : { ...tribe, eco: next });
  }
  const children = resolver?.children ?? [];
  return { eco, tribes: children.length === 0 && tribes.every((t, i) => t === input[i]) ? input : [...tribes, ...children] };
}

/** A destroyed owner cannot keep a travelling container. Offer local refuge if legally possible,
 * otherwise record the losses; never silently drop people or claim enemy land.
 */
export function lostRelocations(eco: Economy, before: readonly Tribe[], after: Tribe[], armies: readonly Army[],
  battles: readonly Battle[], world: World, tick: number): { eco: Economy; tribes: Tribe[] } {
  const living = new Set(after.map(t => t.id));
  const lost = before.filter(t => !living.has(t.id) && t.eco.relocationGroups?.length);
  if (!lost.length) return { eco, tribes: after };
  const resolver = refugeResolver(eco, after, armies, battles, world, tick);
  const events = lost.flatMap(t => t.eco.relocationGroups!.map(g => resolver.settle(t.eco, t.id, g)));
  return { eco: pushEvents(eco, events), tribes: [...after, ...resolver.children] };
}
function loss(g: RelocationGroup, tick: number): GameEvent {
  return { kind: 'relocationLost', tick, province: g.province, deaths: g.initialPeople };
}
