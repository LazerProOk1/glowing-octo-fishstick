import { WAY_NAMES } from '../content/biomes/types';
import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { decodeBase64, encodeBase64 } from './saveBase64';
import type { HistoryState } from './history';
import { historyForSave, parseHistory, validHistoryTick } from './saveHistory';
export { decodeBase64, encodeBase64 } from './saveBase64';
import type { Battle } from './battles';
import { BUILDINGS, slotCount } from './buildings';
import { CHOICES, FIRST_CONTACT_CHOICE, choiceDef, isNeighbourChoiceId, type PendingChoice } from './choices';
import type { Clock } from './clock';
import type { Economy } from './economy';
import type { GameEvent } from './events';
import { GOALS } from './goals';
import {
  ARMY_EVENT_KINDS, migrateArmyEvent, validArmiesForWorld, validArmyEvent, validArmyRecord,
  validBattleRecord, validFallenTribe, validReturningWarriors,
} from './occupation';
import { validOutcome, validOutcomeEvent, type GameOutcome } from './outcome';
import type { PeaceKind, RelationChoiceId, RelationEvent } from './relations';
import type { Scouts } from './scouts';
import { SETTLER_POP, settlerDays, type Settlers } from './settlers';
import { newStats, validStats, type GameStats } from './stats';
import { MAX_ATTITUDE_MEMORY, MEMORY_REASONS, type Tribe } from './tribes';
import { defaultWay } from './ways';
import { deserializeResearch, serializeResearch } from './tech/save';
import { ERAS, isTechId, techDef } from '../content/technologies';
import { MILESTONES } from './tech/state';

// 2: `lastChoiceMonth` per-choice; 3: unrest, feast, migration; 4: `settlers` list; 5: tribes;
// 6: unrestMonths, pendingContacts, origin, trade cooldown; 7: neighbour choices, grudge, reservations;
// 8: war, treaties, tribute, AI relations, memory; 9: armies, battles, fallenTribes; 10: stats, outcome;
// 11: battle reasons {ours, theirs}, per-side attrition, gathering/returning warriors, growthBonus, tributeMonths, tribeRumours.
// 12: independent historical calendar.
// 13: optional research state, validated whenever present.
export const SAVE_VERSION = 13;

function relationDefaults(): Pick<Tribe, 'relation' | 'wars' | 'allies' | 'memory' | 'warEnds'> {
  return { relation: 'peace', wars: [], allies: [], memory: [], warEnds: {} };
}

/** The game state of one world; the world itself is regenerated from its params (`worldKey`). */
export interface GameSave {
  version: number;
  worldKey: string;
  clock: Pick<Clock, 'tick' | 'speed'>;
  history?: HistoryState;
  eco: Economy;
  /** Base64 of the visibility Uint8Array. */
  vis: string;
  scouts: Scouts;
  settlers: Settlers[];
  /** Null only when parsed from a save made before tribes existed. */
  tribes: Tribe[] | null;
  armies: Army[];
  battles: Battle[];
  stats: GameStats;
  outcome: GameOutcome | null;
}

/** What the session hands to serializeGame (the clock is reduced to tick and speed). */
export interface GameSnapshot {
  worldKey: string;
  clock: Pick<Clock, 'tick' | 'speed'>;
  history?: HistoryState;
  eco: Economy;
  vis: Uint8Array;
  scouts: Scouts;
  settlers: Settlers[];
  tribes: Tribe[];
  armies?: Army[];
  battles?: Battle[];
  stats?: GameStats;
  outcome?: GameOutcome | null;
}

function economyForSave(eco: Economy): Economy {
  const { unrest = false, unrestMonths = 0, lastFeastMonth = -12, pendingContacts = [] } = eco;
  return { ...eco, unrest, unrestMonths, lastFeastMonth, pendingContacts,
    ...(eco.research ? { research: serializeResearch(eco.research) } : {}) };
}

function tribeForSave(tribe: Tribe): Tribe {
  const { lastTradeMonth = -99, grudge = 0, relation = 'peace', wars = [], allies = [], memory = [], warEnds = {} } = tribe;
  return { ...tribe, lastTradeMonth, grudge, relation, wars, allies, memory, warEnds, eco: economyForSave(tribe.eco) };
}

export function serializeGame(state: GameSnapshot): string {
  const save: GameSave = {
    ...state, history: historyForSave(state.history, state.clock.tick, state.tribes), version: SAVE_VERSION, eco: economyForSave(state.eco), vis: encodeBase64(state.vis),
    tribes: state.tribes.map(tribeForSave), armies: state.armies ?? [], battles: state.battles ?? [],
    stats: state.stats ?? newStats(state.eco, 0), outcome: state.outcome ?? null,
  };
  return JSON.stringify(save);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
const isNonnegativeInt = (v: unknown): v is number => isInt(v) && Number.isSafeInteger(v) && v >= 0;
const isStr = (v: unknown): v is string => typeof v === 'string';
const isIntList = (v: unknown): v is number[] => Array.isArray(v) && v.every(isInt);
const oneOf = (list: readonly string[], v: unknown): boolean => isStr(v) && list.includes(v);
const optInt = (v: unknown): boolean => v === undefined || isInt(v);
const optMonth = (v: unknown): boolean => v === undefined || isNonnegativeInt(v);
const onlyKeys = (v: Obj, keys: readonly string[]): boolean => Object.keys(v).every((key) => keys.includes(key));

const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
const BUILDING_IDS = BUILDINGS.map(({ id }) => id as string);
const CHOICE_IDS = CHOICES.map(({ id }) => id as string);
const GOAL_IDS = GOALS.map(({ id }) => id as string);

function validSlot(v: unknown): boolean {
  return v === null || (isObj(v) && oneOf(BUILDING_IDS, v.building) && isInt(v.monthsLeft));
}

function validProvince(v: unknown): boolean {
  return isObj(v) && isInt(v.id) && isNum(v.pop) && isNum(v.carry)
    && Array.isArray(v.slots) && v.slots.every(validSlot)
    && (v.way === null || oneOf(WAY_NAMES, v.way)) && optInt(v.retrain) && optInt(v.settling) && optInt(v.moved)
    && (v.prevWay === undefined || v.prevWay === null || oneOf(WAY_NAMES, v.prevWay));
}

const RELATION_EVENT_KINDS: readonly string[] = [
  'warDeclared', 'tributeRefused', 'raid', 'peaceMade', 'pactSigned', 'tributeStarts', 'tributeEnds', 'allianceFormed', 'tribeWar',
] satisfies RelationEvent['kind'][];
const SIDES = ['player', 'tribe'];
const PEACE_KINDS = ['white', 'tribute'] satisfies PeaceKind[];
const isRelationChoice = (id: unknown): id is RelationChoiceId => id === 'peaceOffer' || id === 'tributeDemand';

function validRelationEvent(v: Obj): boolean {
  if (!validTribeId(v.tribe) || !isNonnegativeInt(v.tick)) return false;
  const fields = (...keys: string[]) => onlyKeys(v, ['kind', 'tick', 'tribe', ...keys]);
  const other = (): boolean => validTribeId(v.other) && v.other !== v.tribe;
  switch (v.kind) {
    case 'warDeclared': return fields('by') && oneOf(SIDES, v.by);
    case 'tributeRefused': return fields();
    case 'raid': return fields('by', 'raids', 'people', 'food') && oneOf(SIDES, v.by)
      && isNonnegativeInt(v.raids) && v.raids >= 1 && v.raids <= 3 && isNonnegativeInt(v.people) && isNonnegativeInt(v.food);
    case 'peaceMade': return fields('peaceKind') && oneOf(PEACE_KINDS, v.peaceKind);
    case 'pactSigned': return fields('until') && isNonnegativeInt(v.until);
    case 'tributeStarts': return fields('payer', 'food', 'until') && oneOf(SIDES, v.payer)
      && isNonnegativeInt(v.food) && isNonnegativeInt(v.until);
    case 'tributeEnds': return fields('payer') && oneOf(SIDES, v.payer);
    case 'allianceFormed': return fields('other') && other();
    case 'tribeWar': return fields('other', 'atWar') && other() && typeof v.atWar === 'boolean';
    default: return false;
  }
}

function validEvent(v: unknown): v is GameEvent {
  if (!isObj(v) || !isStr(v.kind) || !isInt(v.tick)) return false;
  if (v.kind === 'technologyCompleted') return isNonnegativeInt(v.tick) && isTechId(v.technology) && onlyKeys(v, ['kind', 'tick', 'technology']);
  if (v.kind === 'eraAdvanced') return isNonnegativeInt(v.tick) && isTechId(v.technology) && techDef(v.technology).eraGate !== undefined
    && techDef(v.technology).era === v.era && onlyKeys(v, ['kind', 'tick', 'era', 'technology']);
  if (v.kind === 'knownTribeEraAdvanced') return isNonnegativeInt(v.tick) && validTribeId(v.tribe) && oneOf(ERAS, v.era) && onlyKeys(v, ['kind', 'tick', 'tribe', 'era']);
  if (v.kind === 'researchFocusAvailable') return isNonnegativeInt(v.tick) && oneOf(MILESTONES, v.source) && onlyKeys(v, ['kind', 'tick', 'source']);
  if (RELATION_EVENT_KINDS.includes(v.kind)) return validRelationEvent(v);
  if (ARMY_EVENT_KINDS.includes(v.kind)) return validArmyEvent(v);
  if (v.kind === 'tribeRumours') return onlyKeys(v, ['kind', 'tick', 'tribe', 'province']) && isNonnegativeInt(v.tick) && validTribeId(v.tribe) && isNonnegativeInt(v.province);
  if (v.kind === 'victory' || v.kind === 'defeat') return validOutcomeEvent(v);
  if (v.kind === 'choiceMade') {
    const def = v.choice === 'firstContact' ? FIRST_CONTACT_CHOICE : CHOICES.find(({ id }) => id === v.choice);
    return def !== undefined && onlyKeys(v, ['kind', 'tick', 'choice', 'option', 'tribe', 'tribeName']) && isNonnegativeInt(v.tick)
      && isNonnegativeInt(v.option) && v.option < def.options.length
      && (v.tribe === undefined ? v.tribeName === undefined : v.choice === 'firstContact' && validTribeId(v.tribe)
        && (v.tribeName === undefined || (isStr(v.tribeName) && v.tribeName.trim().length > 0)));
  }
  if (!Object.values(v).every((x) => isNum(x) || isStr(x))) return false;
  if (v.kind !== 'neighbourChoice') return true;
  if (!isNeighbourChoiceId(v.choice) || !validTribeId(v.tribe) || !isNonnegativeInt(v.tick)
    || !isNonnegativeInt(v.option) || v.option >= choiceDef(v.choice).options.length) return false;
  switch (v.choice) {
    case 'borderDispute': return isNonnegativeInt(v.province) && v.people === undefined;
    case 'defectors': return isNonnegativeInt(v.province) && validDefectorCount(v.people);
    default: return v.province === undefined && v.people === undefined;
  }
}

const validFlow = (v: unknown): boolean => isObj(v) && ['food', 'wood', 'stone', 'authority', 'spoiled'].every((k) => isNum(v[k]));
const validDefectorCount = (v: unknown): boolean => isInt(v) && v >= 8 && v <= 15;

function validPending(v: unknown): boolean {
  if (v === null) return true;
  if (!isObj(v) || (v.province !== null && !isInt(v.province)) || !isInt(v.tick)) return false;
  if (isRelationChoice(v.id)) return onlyKeys(v, ['id', 'province', 'tick', 'tribe', 'month', 'peaceKind', 'alsoPeace'])
    && v.province === null && validTribeId(v.tribe) && isNonnegativeInt(v.tick) && isNonnegativeInt(v.month)
    && (v.peaceKind === undefined || (v.id === 'peaceOffer' && oneOf(PEACE_KINDS, v.peaceKind)))
    && (v.alsoPeace === undefined || (v.id === 'peaceOffer' && Array.isArray(v.alsoPeace) && v.alsoPeace.length <= 16
      && v.alsoPeace.every((o) => isObj(o) && onlyKeys(o, ['tribe', 'peaceKind']) && validTribeId(o.tribe) && oneOf(PEACE_KINDS, o.peaceKind))));
  if (v.peaceKind !== undefined) return false;
  if (isNeighbourChoiceId(v.id)) {
    if (!validTribeId(v.tribe) || !isNonnegativeInt(v.tick) || !isNonnegativeInt(v.month)) return false;
    switch (v.id) {
      case 'borderDispute':
        return isNonnegativeInt(v.province) && (v.settleWay === null || oneOf(WAY_NAMES, v.settleWay))
          && isInt(v.settleSlots) && v.settleSlots >= 1 && v.settleSlots <= 6 && v.people === undefined;
      case 'defectors':
        return isNonnegativeInt(v.province) && validDefectorCount(v.people)
          && v.settleWay === undefined && v.settleSlots === undefined;
      default:
        return v.province === null && v.settleWay === undefined && v.settleSlots === undefined && v.people === undefined;
    }
  }
  if (v.settleWay !== undefined || v.settleSlots !== undefined || v.people !== undefined || v.month !== undefined) return false;
  if (v.id === 'firstContact') return validTribeId(v.tribe);
  return oneOf(CHOICE_IDS, v.id) && v.tribe === undefined;
}

const validChoiceMonths = (v: unknown): boolean => isObj(v) && Object.entries(v).every(([id, m]) => CHOICE_IDS.includes(id) && isInt(m));

function validEconomy(v: unknown): v is Economy {
  return isObj(v)
    && Array.isArray(v.provinces) && v.provinces.every(validProvince)
    && ['food', 'wood', 'stone', 'authority'].every((k) => isNum(v[k]))
    && typeof v.unrest === 'boolean' && isInt(v.unrestMonths) && v.unrestMonths >= 0 && isInt(v.lastFeastMonth)
    && validFlow(v.lastMonth) && isInt(v.monthsRun) && isStr(v.seed) && oneOf(SEASONS, v.season)
    && isInt(v.famineStreak) && Array.isArray(v.events) && v.events.every(validEvent)
    && isIntList(v.knownFinds) && Array.isArray(v.goalsDone) && v.goalsDone.every((g) => oneOf(GOAL_IDS, g))
    && validPending(v.pending) && Array.isArray(v.pendingContacts) && v.pendingContacts.every(validTribeId)
    && validChoiceMonths(v.lastChoiceMonth)
    && (v.fallenTribes === undefined || (Array.isArray(v.fallenTribes) && v.fallenTribes.every(validFallenTribe)))
    && (v.returningWarriors === undefined || (Array.isArray(v.returningWarriors) && v.returningWarriors.every(validReturningWarriors)))
    && (v.lastContactMonth === undefined || isNonnegativeInt(v.lastContactMonth));
}

function validScout(v: unknown): boolean {
  return isObj(v) && isInt(v.id) && isInt(v.province) && (v.next === null || isInt(v.next))
    && isNum(v.progress) && isIntList(v.path) && (v.target === null || isInt(v.target))
    && typeof v.auto === 'boolean' && (v.exhausted === undefined || typeof v.exhausted === 'boolean');
}

function validScouts(v: unknown): v is Scouts {
  return isObj(v) && isInt(v.nextId) && Array.isArray(v.list) && v.list.every(validScout);
}

function validSettlers(v: unknown): v is Settlers {
  return isObj(v) && isInt(v.home) && isInt(v.province) && (v.next === null || isInt(v.next))
    && isNum(v.progress) && isIntList(v.path) && isInt(v.target);
}

// Owner ids are stored in one byte on the map, with 0 unclaimed and 1 the player.
function validTribeId(v: unknown): v is number {
  return isInt(v) && v >= 2 && v <= 255;
}

function validNeighbourMonths(v: unknown): boolean {
  return v === undefined || (isObj(v) && Object.entries(v).every(([id, month]) =>
    isNeighbourChoiceId(id) && isNonnegativeInt(month)));
}

function validReservations(v: unknown): boolean {
  return v === undefined || (isObj(v) && Object.entries(v).every(([id, expiry]) =>
    Number.isSafeInteger(Number(id)) && Number(id) >= 0 && String(Number(id)) === id && isNonnegativeInt(expiry)));
}

function validRelations(v: Obj): boolean {
  const others = (list: unknown): boolean => Array.isArray(list)
    && list.every((id: unknown) => validTribeId(id) && id !== v.id) && new Set(list).size === list.length;
  const expiry = v.warEnds;
  const tribute = v.tribute;
  const memory = v.memory;
  return oneOf(['peace', 'war', 'truce'], v.relation)
    && optMonth(v.warSince) && optMonth(v.truceUntil) && optMonth(v.pactUntil) && optMonth(v.lastOfferMonth)
    && (v.relation !== 'war' || v.warSince !== undefined) && (v.relation !== 'truce' || v.truceUntil !== undefined)
    && (tribute === undefined || (isObj(tribute) && onlyKeys(tribute, ['payer', 'food', 'until'])
      && oneOf(SIDES, tribute.payer) && isNonnegativeInt(tribute.food) && isNonnegativeInt(tribute.until)))
    && others(v.wars) && others(v.allies)
    && isObj(expiry) && Object.entries(expiry).every(([key, month]) =>
      validTribeId(Number(key)) && String(Number(key)) === key && Number(key) !== v.id && isNonnegativeInt(month))
    && Array.isArray(memory) && memory.length <= MAX_ATTITUDE_MEMORY
    && memory.every((entry: unknown) => isObj(entry) && onlyKeys(entry, ['reason', 'value', 'month'])
      && oneOf(MEMORY_REASONS, entry.reason) && isInt(entry.value) && entry.value !== 0
      && Math.abs(entry.value) <= 200 && isNonnegativeInt(entry.month));
}

function validTribe(v: unknown): v is Tribe {
  if (!isObj(v)) return false;
  const validName = v.name === null
    ? isInt(v.origin) && v.origin >= 0
    : isStr(v.name) && v.name.trim().length > 0 && optInt(v.origin);
  return validTribeId(v.id) && validName
    && typeof v.colour === 'number' && Number.isSafeInteger(v.colour) && v.colour >= 0 && validEconomy(v.eco)
    && typeof v.kin === 'boolean' && (v.parent === null || v.parent === 1 || (validTribeId(v.parent) && v.parent !== v.id))
    && isInt(v.attitude) && v.attitude >= -100 && v.attitude <= 100
    && typeof v.met === 'boolean' && isInt(v.lastGiftMonth) && isInt(v.lastTradeMonth)
    && isNonnegativeInt(v.grudge) && validNeighbourMonths(v.neighbourMonths) && validReservations(v.reservations)
    && validRelations(v)
    && (v.growthBonus === undefined || (isInt(v.growthBonus) && v.growthBonus >= 0 && v.growthBonus <= 200))
    && (v.tributeMonths === undefined || isNonnegativeInt(v.tributeMonths))
    && Array.isArray(v.settlers)
    && v.settlers.every((group: unknown) => validSettlers(group) && isInt(group.progress) && group.progress >= 0);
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
  return validArmiesForWorld(save.armies, save.battles, world, byId) && fits(save.eco)
    && (!save.eco.returningWarriors || save.eco.returningWarriors.every((r) => land(r.province)))
    && tribes.every(({ eco, wars, allies, warEnds }) =>
      fits(eco) && [...(wars ?? []), ...(allies ?? []), ...Object.keys(warEnds ?? {}).map(Number)].every((id) => byId.has(id)));
}

function migrateV2(eco: unknown): unknown {
  if (!isObj(eco) || !Array.isArray(eco.provinces)) return eco;
  const provinces = eco.provinces.map((p: unknown) => {
    if (!isObj(p)) return p;
    const migrated = { ...p };
    delete migrated.moved;
    return migrated;
  });
  return { ...eco, provinces, unrest: false, lastFeastMonth: -12 };
}
const migrateToV6Eco = (eco: unknown): unknown => isObj(eco) ? { unrestMonths: 0, pendingContacts: [], ...eco } : eco;
const migrateToV11Eco = (eco: unknown): unknown => isObj(eco) && Array.isArray(eco.events)
  ? { ...eco, events: eco.events.map(migrateArmyEvent) }
  : eco;
const migrateToV6Tribe = (tribe: unknown): unknown => isObj(tribe) ? { lastTradeMonth: -99, ...tribe, eco: migrateToV6Eco(tribe.eco) } : tribe;
const migrateToV8Tribe = (tribe: unknown): unknown => isObj(tribe) ? { ...relationDefaults(), grudge: 0, ...tribe } : tribe;

/** Never throws: null for bad JSON, a wrong version or a wrong shape. */
export function parseGame(text: string): GameSave | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(raw)) return null;
  const { version, worldKey, clock, vis, scouts, settlers: rawSettlers, tribes: rawTribes } = raw;
  if (!isInt(version) || version < 2 || version > SAVE_VERSION || !isStr(worldKey)) return null;
  const baseEco = version === 2 ? migrateV2(raw.eco) : raw.eco;
  const v6Eco = version < 6 ? migrateToV6Eco(baseEco) : baseEco;
  const eco = version < 11 ? migrateToV11Eco(v6Eco) : v6Eco;
  if (!isObj(clock) || !validHistoryTick(clock.tick) || !isInt(clock.speed)) return null;
  if (!validEconomy(eco) || !validScouts(scouts) || !isStr(vis)) return null;
  let settlers: Settlers[];
  if (version >= 4) {
    if (!Array.isArray(rawSettlers) || !rawSettlers.every(validSettlers)) return null;
    settlers = rawSettlers;
  } else {
    if (rawSettlers !== null && !validSettlers(rawSettlers)) return null;
    settlers = rawSettlers === null ? [] : [rawSettlers];
  }
  let tribes: Tribe[] | null = null;
  if (version >= 5) {
    if (!Array.isArray(rawTribes)) return null;
    const migratedTribes = version >= 11 ? rawTribes : rawTribes.map((tribe: unknown) =>
      migrateToV8Tribe(version < 6 ? migrateToV6Tribe(tribe) : tribe));
    if (!migratedTribes.every(validTribe)) return null;
    if (new Set(migratedTribes.map(({ id }) => id)).size !== migratedTribes.length) return null;
    tribes = migratedTribes;
  }
  const livingOwnerIds = [1, ...(tribes ?? []).map(({ id }) => id)];
  const validateResearch = (e: Economy, ownerId: number): boolean => {
    if (e.research === undefined) return true;
    const research = deserializeResearch(e.research, { tick: clock.tick as number, month: eco.monthsRun, ownerId, livingOwnerIds });
    if (!research) return false;
    e.research = research;
    return true;
  };
  if (!validateResearch(eco, 1) || tribes?.some((tribe) => !validateResearch(tribe.eco, tribe.id))) return null;
  let armies: Army[] = [];
  let battles: Battle[] = [];
  if (version >= 9) {
    if (!Array.isArray(raw.armies) || !raw.armies.every(validArmyRecord)) return null;
    if (new Set(raw.armies.map(({ id }) => id)).size !== raw.armies.length) return null;
    if (!Array.isArray(raw.battles) || !raw.battles.every(validBattleRecord)) return null;
    if (new Set(raw.battles.map(({ id }) => id)).size !== raw.battles.length) return null;
    armies = raw.armies;
    battles = raw.battles;
  }
  if (decodeBase64(vis) === null) return null;
  const stats = version >= 10 ? (validStats(raw.stats) ? raw.stats : null) : newStats(eco, 0);
  const outcome = version >= 10 ? (validOutcome(raw.outcome) ? raw.outcome : undefined) : null;
  if (stats === null || outcome === undefined) return null;
  const history = parseHistory(version, raw.history, clock.tick, tribes);
  if (history === null) return null;
  return {
    version: SAVE_VERSION, worldKey, clock: { tick: clock.tick, speed: clock.speed },
    eco, vis, scouts, settlers, tribes, armies, battles, stats, outcome, history,
  };
}
