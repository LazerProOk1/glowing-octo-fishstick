import type { World } from '../sim/world/types';
import { slotCount } from './buildings';
import { isNeighbourChoiceId, type PendingChoice } from './choices';
import type { Economy } from './economy';
import { ARMY_EVENT_KINDS, validArmiesForWorld } from './occupation';
import { relocationEventFits, validRelocationsForWorld } from './relocationSave';
import { validConstructionForWorld, validMilitaryReturnsForWorld } from './saveConstruction';
import type { RelationChoiceId, RelationEvent } from './relations';
import type { GameSave } from './save';
import { SETTLER_POP, settlerDays, type Settlers } from './settlers';
import type { Tribe } from './tribes';
import { defaultWay } from './ways';

/** Save checks that need the regenerated world; split from save.ts to keep it small. */

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

export const RELATION_EVENT_KINDS: readonly string[] = [
  'warDeclared', 'tributeRefused', 'raid', 'peaceMade', 'pactSigned', 'tributeStarts', 'tributeEnds', 'allianceFormed', 'tribeWar',
] satisfies RelationEvent['kind'][];
export const isRelationChoice = (id: unknown): id is RelationChoiceId => id === 'peaceOffer' || id === 'tributeDemand';

// Owner ids are stored in one byte on the map, with 0 unclaimed and 1 the player.
export function validTribeId(v: unknown): v is number {
  return isInt(v) && v >= 2 && v <= 255;
}

function validTribeRoute(group: Settlers, world: World): boolean {
  const { province, next, path, target, progress } = group;
  if (!world.provinces[province]?.isLand || next === null || !world.provinces[next]?.isLand
    || !isInt(progress) || progress < 0 || progress >= settlerDays(world, next)) return false;
  let previous = province;
  for (const id of [next, ...path]) {
    if (previous === target || !world.provinces[id]?.isLand || !world.provinces[previous]?.neighbors.includes(id)) return false;
    previous = id;
  }
  return previous === target;
}

/** Check province references, competing ownership and AI routes against the regenerated world. */
export function validTribesForWorld(tribes: readonly Tribe[], world: World, playerIds: readonly number[]): boolean {
  const claims = new Set(playerIds);
  const land = (id: number): boolean => world.provinces[id]?.isLand === true;
  if (claims.size !== playerIds.length || !playerIds.every(land)) return false;
  return tribes.every(({ eco, settlers, origin, reservations }) => {
    if (origin !== undefined && !land(origin)) return false;
    if (!Object.keys(reservations ?? {}).every((id) => land(Number(id)))) return false;
    for (const { id } of eco.provinces) {
      if (!land(id) || claims.has(id)) return false;
      claims.add(id);
    }
    return eco.knownFinds.every(land) && (eco.pending?.province == null || land(eco.pending.province))
      && settlers.every((group) => eco.provinces.some(({ id }) => id === group.home) && validTribeRoute(group, world));
  });
}

function validSavedDispute(pending: PendingChoice, save: GameSave, world: World, tribe: Tribe): boolean {
  const { province } = pending;
  if (province === null) return false;
  const site = world.provinces[province];
  const productive = world.biomes.some(({ id, economy }) => id === site?.biome && (economy?.capacity ?? 0) > 0);
  if (!site?.isLand || !productive) return false;
  if (save.eco.provinces.some(({ id }) => id === province)
    || !save.eco.provinces.some(({ id }) => site.neighbors.includes(id))
    || !tribe.eco.provinces.some(({ id }) => site.neighbors.includes(id))) return false;
  if (save.settlers.some(({ target }) => target === province) || save.tribes?.some(({ eco, settlers, reservations }) =>
    eco.provinces.some(({ id }) => id === province) || settlers.some(({ target }) => target === province)
    || (reservations?.[province] ?? 0) > save.eco.monthsRun)) return false;
  return pending.settleWay === defaultWay(world, province) && pending.settleSlots === slotCount(site.cellCount, SETTLER_POP);
}

/** Verify the new diplomacy, army and battle references against the regenerated world and restored tribes. */
export function validSaveNeighboursForWorld(save: GameSave, world: World): boolean {
  const tribes = save.tribes ?? [];
  const byId = new Map(tribes.map((tribe) => [tribe.id, tribe]));
  const fallenIds = new Set((save.eco.fallenTribes ?? []).map(({ id }) => id));
  const known = (id: number): boolean => byId.has(id) || fallenIds.has(id);
  const land = (id: number): boolean => world.provinces[id]?.isLand === true;
  const fits = ({ pending, events, provinces, monthsRun }: Economy): boolean => {
    if (pending && isRelationChoice(pending.id)) {
      const tribe = pending.tribe === undefined ? undefined : byId.get(pending.tribe);
      if (!tribe?.met || pending.month !== monthsRun) return false;
      if (pending.id === 'peaceOffer' && tribe.relation !== 'war') return false;
      if (pending.alsoPeace?.some((o) => byId.get(o.tribe)?.met !== true)) return false;
      if (pending.id === 'tributeDemand' && (tribe.relation === 'war' || tribe.relation === 'truce' || tribe.tribute)) return false;
    }
    if (pending && isNeighbourChoiceId(pending.id)) {
      const tribe = pending.tribe === undefined ? undefined : byId.get(pending.tribe);
      const { province } = pending;
      if (!tribe?.met || pending.month !== monthsRun || (province !== null && !land(province))) return false;
      if (pending.id === 'defectors' && !provinces.some(({ id }) => id === province)) return false;
      if (pending.id === 'borderDispute' && !validSavedDispute(pending, save, world, tribe)) return false;
    }
    return events.every((event) => {
      const relocation = relocationEventFits(event, world, known, save.clock.tick);
      if (relocation !== undefined) return relocation;
      if (event.kind === 'controlWarning') return land(event.province);
      if (event.kind === 'choiceMade') return event.tribe === undefined || known(event.tribe);
      if (event.kind === 'neighbourChoice') return known(event.tribe) && (event.province === undefined || land(event.province));
      if (event.kind === 'tribeRumours') return known(event.tribe) && land(event.province);
      if (event.kind === 'knownTribeEraAdvanced') return known(event.tribe) && event.tick <= save.clock.tick;
      if (ARMY_EVENT_KINDS.includes(event.kind)) {
        if ('province' in event && !land(event.province)) return false;
        if ('enemy' in event && event.enemy !== 1 && !known(event.enemy)) return false;
        if ('from' in event && event.from !== 1 && !known(event.from)) return false;
        if ('by' in event && typeof event.by === 'number' && event.by !== 1 && !known(event.by)) return false;
        return !('tribe' in event) || known(event.tribe);
      }
      if (!RELATION_EVENT_KINDS.includes(event.kind)) return true;
      return 'tribe' in event && known(event.tribe) && (!('other' in event) || (validTribeId(event.other) && known(event.other)));
    });
  };
  const playerIds = save.eco.provinces.map(p => p.id);
  return playerIds.every(land) && new Set(playerIds).size === playerIds.length
    && save.settlers.every(g => playerIds.includes(g.home) && validTribeRoute(g, world))
    && validArmiesForWorld(save.armies, save.battles, world, byId) && fits(save.eco)
    && validMilitaryReturnsForWorld(save.eco, world) && validConstructionForWorld(save.eco, world) && validRelocationsForWorld(save.eco, world, save.clock.tick)
    && tribes.every(({ eco, wars, allies, warEnds }) =>
      fits(eco) && validMilitaryReturnsForWorld(eco, world) && validConstructionForWorld(eco, world) && validRelocationsForWorld(eco, world, save.clock.tick) && [...(wars ?? []), ...(allies ?? []), ...Object.keys(warEnds ?? {}).map(Number)].every((id) => byId.has(id)));
}
