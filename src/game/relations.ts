import type { World } from '../sim/world/types';
import { createRng } from '../sim/rng';
import type { Army } from './armies';
import type { DiplomacyState } from './diplomacy';
import { pushEvents, report, type Economy } from './economy';
import { armyWarriorsByOwner, readyWarriorsByOwner, strengthHundredths } from './strength';
import { canDemandPlayerTribute, tributePressure } from './relationsPolicy';
import { changeAttitude, type Relation, type Tribe, type Tribute } from './tribes';

export type PeaceKind = 'white' | 'tribute';
export type RelationChoiceId = 'peaceOffer' | 'tributeDemand';
type Side = Tribute['payer'];
type TribeEvent = { tick: number; tribe: number };

export type RelationEvent = TribeEvent & (
  | { kind: 'warDeclared'; by: Side }
  | { kind: 'tributeRefused' }
  | { kind: 'raid'; by: Side; raids: number; people: number; food: number }
  | { kind: 'peaceMade'; peaceKind: PeaceKind }
  | { kind: 'pactSigned'; until: number }
  | ({ kind: 'tributeStarts' } & Tribute)
  | { kind: 'tributeEnds'; payer: Side }
  | { kind: 'allianceFormed'; other: number }
  | { kind: 'tribeWar'; other: number; atWar: boolean }
);

export type RelationError = 'notMet' | 'atWar' | 'notAtWar' | 'pact' | 'truce' | 'noAuthority'
  | 'notFriendly' | 'tooSoon' | 'refused' | 'alreadyTribute';

export interface RelationState extends DiplomacyState {
  world: World;
}

export const WAR_COST = 1000;
export const PACT_COST = 1500;
export const PEACE_MIN_MONTHS = 6;
export const TRIBUTE_PERCENT = 10;
export const TRIBUTE_MIN_FOOD = 100;
export const SUBDUE_TRIBUTE_MONTHS = 24;
const TRUCE_MONTHS = 24;
const PACT_MONTHS = 120;
const PEACE_TRIBUTE_MONTHS = 36;
const PEACE_TRIBUTE_PERCENT = 5;
const DEMAND_TRIBUTE_MONTHS = 24;

export function relationOf(tribe: Tribe, month: number): Relation {
  if (tribe.relation === 'war') return 'war';
  return (tribe.truceUntil ?? 0) > month ? 'truce' : 'peace';
}

export function tributeFood(
  eco: Economy, world: World, percent = TRIBUTE_PERCENT, minimum = TRIBUTE_MIN_FOOD,
): number {
  const production = eco.provinces.reduce((sum, province) =>
    sum + report(world, province, eco.season, 0, false, eco.unrest).produce.food, 0);
  // Food is stored in hundredths (100 = 1 unit). 10% = percent/100, so multiply by percent and divide by 100.
  // Round to whole food units (multiples of 100 hundredths).
  const whole = Math.round(production * percent / 10000) * 100;
  return Math.max(minimum, whole);
}

function metTribe(state: DiplomacyState, id: number): Tribe | undefined {
  return state.tribes.find((tribe) => tribe.id === id && tribe.met);
}

function peaceActionError(tribe: Tribe, month: number): RelationError | null {
  const relation = relationOf(tribe, month);
  if (relation === 'war') return 'atWar';
  if (relation === 'truce') return 'truce';
  return null;
}

function declarationError(tribe: Tribe, month: number): RelationError | null {
  return (tribe.pactUntil ?? 0) > month ? 'pact' : peaceActionError(tribe, month);
}

function update<T extends DiplomacyState>(state: T, tribe: Tribe, events: RelationEvent[]): T {
  return {
    ...state,
    eco: pushEvents(state.eco, events),
    tribes: state.tribes.map((entry) => entry.id === tribe.id ? tribe : entry),
  };
}

export function warError(state: DiplomacyState, id: number): RelationError | null {
  const tribe = metTribe(state, id);
  if (!tribe) return 'notMet';
  return declarationError(tribe, state.eco.monthsRun) ?? (state.eco.authority < WAR_COST ? 'noAuthority' : null);
}

export function declareWar<T extends DiplomacyState>(state: T, id: number): T | RelationError {
  return warError(state, id) ?? beginWar(state, id, 'player');
}

/** Shared transition: an AI declaration does not spend the player's authority. */
export function beginWar<T extends DiplomacyState>(state: T, id: number, by: Side): T {
  const tribe = metTribe(state, id);
  const { eco, tick = 0 } = state;
  const month = eco.monthsRun;
  if (!tribe || declarationError(tribe, month) !== null || (by === 'player' && eco.authority < WAR_COST)) return state;
  const next: Tribe = {
    ...changeAttitude(tribe, Math.min(0, -60 - tribe.attitude), 'war', month),
    grudge: (tribe.grudge ?? 0) + 20, relation: 'war', warSince: month,
  };
  delete next.truceUntil;
  delete next.pactUntil;
  delete next.tribute;
  delete next.tributeMonths;
  delete next.lastOfferMonth;
  delete next.refusedTributeFood;
  const events: RelationEvent[] = [{ kind: 'warDeclared', tick, tribe: id, by }];
  if (tribe.tribute && tribe.tribute.until > month) {
    events.push({ kind: 'tributeEnds', tick, tribe: id, payer: tribe.tribute.payer });
  }
  const result = update(state, next, events);
  if (by === 'tribe') return result;
  return {
    ...result,
    eco: { ...result.eco, authority: eco.authority - WAR_COST },
    tribes: result.tribes.map((entry) => entry.id !== id && entry.met
      ? changeAttitude(entry, -5, 'aggressor', month) : entry),
  };
}

function warMonths(tribe: Tribe, month: number): number {
  return month - (tribe.warSince ?? month);
}

export function firstPeaceMonth(tribe: Tribe, month: number): number {
  return (tribe.warSince ?? month) + PEACE_MIN_MONTHS;
}

// Compare integer hundredths to keep the exact ratio boundaries inclusive.
function powerPair(eco: Economy, tribe: Tribe, armies?: readonly Army[]): [number, number] {
  const warriorsByOwner = armies && armies.length > 0 ? armyWarriorsByOwner(armies) : undefined;
  return [
    strengthHundredths(eco, warriorsByOwner?.get(1) ?? 0),
    strengthHundredths(tribe.eco, warriorsByOwner?.get(tribe.id) ?? 0),
  ];
}

/**
 * Which side pays tribute in a peace deal, or null when the offer would be refused.
 * Negotiation strength includes every army warrior, gathering ones too: the UI and the
 * actual deal must agree.
 */
function tributePayer(
  eco: Economy, tribe: Tribe, armies: readonly Army[] | undefined, opponentLimit: 7 | 8,
): Side | null {
  const [own, other] = powerPair(eco, tribe, armies);
  if (own === other) return null;
  if (own * 5 <= other * 4) return 'player';
  return other * 10 <= own * opponentLimit ? 'tribe' : null;
}

export function peaceTributePayer(
  eco: Economy, tribe: Tribe, armies?: readonly Army[],
): Side | null {
  return tributePayer(eco, tribe, armies, 7);
}

export function peaceError(state: DiplomacyState, id: number, kind: PeaceKind): RelationError | null {
  const tribe = metTribe(state, id);
  if (!tribe) return 'notMet';
  if (tribe.relation !== 'war') return 'notAtWar';
  const months = warMonths(tribe, state.eco.monthsRun);
  if (state.eco.monthsRun < firstPeaceMonth(tribe, state.eco.monthsRun)) return 'tooSoon';
  if (kind === 'white') {
    const [own, other] = powerPair(state.eco, tribe, state.armies);
    if (tributePressure(tribe, own, other)) return 'refused';
    return months >= 12 || other < own ? null : 'refused';
  }
  if (kind !== 'tribute') return 'refused';
  return peaceTributePayer(state.eco, tribe, state.armies) === null ? 'refused' : null;
}

function makePeace<T extends RelationState>(state: T, tribe: Tribe, kind: PeaceKind, payer?: Side): T {
  const { eco, tick = 0, world } = state;
  const month = eco.monthsRun;
  const next: Tribe = {
    ...changeAttitude(tribe, 10, 'peace', month), relation: 'truce', truceUntil: month + TRUCE_MONTHS,
  };
  delete next.warSince;
  delete next.lastOfferMonth;
  delete next.refusedTributeFood;
  const events: RelationEvent[] = [{ kind: 'peaceMade', tick, tribe: tribe.id, peaceKind: kind }];
  if (payer) {
    next.tribute = {
      payer, food: Math.max(payer === 'player' ? tribe.refusedTributeFood ?? 0 : 0,
        tributeFood(payer === 'player' ? eco : tribe.eco, world, PEACE_TRIBUTE_PERCENT, TRIBUTE_MIN_FOOD)),
      until: month + PEACE_TRIBUTE_MONTHS,
    };
    if (payer === 'player') delete next.tributeMonths;
    events.push({ kind: 'tributeStarts', tick, tribe: tribe.id, ...next.tribute });
  }
  return update(state, next, events);
}

export function offerPeace<T extends RelationState>(state: T, id: number, kind: PeaceKind): T | RelationError {
  const error = peaceError(state, id, kind);
  if (error) return error;
  const tribe = metTribe(state, id)!;
  const payer = kind === 'tribute' ? peaceTributePayer(state.eco, tribe, state.armies) ?? undefined : undefined;
  return makePeace(state, tribe, kind, payer);
}

export function pactError(state: DiplomacyState, id: number): RelationError | null {
  const tribe = metTribe(state, id);
  if (!tribe) return 'notMet';
  if (tribe.relation === 'war') return 'atWar';
  if ((tribe.pactUntil ?? 0) > state.eco.monthsRun) return 'pact';
  if (tribe.attitude < 20) return 'notFriendly';
  return state.eco.authority < PACT_COST ? 'noAuthority' : null;
}

export function proposePact<T extends DiplomacyState>(state: T, id: number): T | RelationError {
  const error = pactError(state, id);
  if (error) return error;
  const tribe = metTribe(state, id)!;
  const { eco, tick = 0 } = state;
  const until = eco.monthsRun + PACT_MONTHS;
  const next = { ...changeAttitude(tribe, 5, 'pact', eco.monthsRun), pactUntil: until };
  return update({ ...state, eco: { ...eco, authority: eco.authority - PACT_COST } }, next,
    [{ kind: 'pactSigned', tick, tribe: id, until }]);
}

function demandError(tribe: Tribe, month: number): RelationError | null {
  return declarationError(tribe, month) ?? ((tribe.tribute?.until ?? 0) > month ? 'alreadyTribute' : null);
}

export function tributeError(state: DiplomacyState, id: number): RelationError | null {
  const tribe = metTribe(state, id);
  if (!tribe) return 'notMet';
  return demandError(tribe, state.eco.monthsRun)
    ?? (state.eco.authority < WAR_COST && tributeDecision(state, tribe).war ? 'noAuthority' : null);
}

function imposeTribute<T extends RelationState>(state: T, tribe: Tribe, payer: Side): T {
  const { eco, tick = 0, world } = state;
  const tribute: Tribute = {
    payer, food: tributeFood(payer === 'player' ? eco : tribe.eco, world, TRIBUTE_PERCENT, TRIBUTE_MIN_FOOD),
    until: eco.monthsRun + DEMAND_TRIBUTE_MONTHS,
  };
  const next: Tribe = { ...changeAttitude(tribe, payer === 'tribe' ? -25 : 0, 'tribute', eco.monthsRun), tribute };
  if (payer === 'player') delete next.tributeMonths;
  return update(state, next, [{ kind: 'tributeStarts', tick, tribe: tribe.id, ...tribute }]);
}

export type TributeOutlook = 'accept' | 'mayRefuse' | 'refuse';

/** Deterministic outcome of a demand made this month: the action uses the very same draws. */
function tributeDecision(state: DiplomacyState, tribe: Tribe): { accept: boolean; war: boolean } {
  const { eco } = state;
  const [own, other] = powerPair(eco, tribe, state.armies);
  if (own > 0 && own * 2 >= other * 3
    && createRng(`${eco.seed}:tribute-accept:${eco.monthsRun}:${tribe.id}`).int(0, 100) < 60) {
    return { accept: true, war: false };
  }
  return { accept: false, war: createRng(`${eco.seed}:tribute-refusal:${eco.monthsRun}:${tribe.id}`).int(0, 1) === 0 };
}

/** accept: they pay; refuse: they refuse and war follows; mayRefuse: they refuse but no war follows. */
export function tributeOutlook(state: DiplomacyState, id: number): TributeOutlook {
  const tribe = metTribe(state, id);
  if (!tribe) return 'refuse';
  const { accept, war } = tributeDecision(state, tribe);
  return accept ? 'accept' : war ? 'refuse' : 'mayRefuse';
}

export function demandTribute<T extends RelationState>(state: T, id: number): T | RelationError {
  const error = tributeError(state, id);
  if (error) return error;
  const tribe = metTribe(state, id)!;
  const { eco, tick = 0 } = state;
  const { accept, war } = tributeDecision(state, tribe);
  if (accept) return imposeTribute(state, tribe, 'tribe');
  const next = update(state, changeAttitude(tribe, -15, 'tribute', eco.monthsRun),
    [{ kind: 'tributeRefused', tick, tribe: id }]);
  // The target still declares the war; the player pays for knowingly provoking it.
  return war ? beginWar({ ...next, eco: { ...next.eco, authority: eco.authority - WAR_COST } }, id, 'tribe') : next;
}

/** Resolve against the live offer, never a stale dialog for another tribe. */
export function resolveRelationChoice<T extends RelationState>(
  state: T, id: RelationChoiceId, tribeId: number, index: number,
): T {
  const { eco } = state;
  const pending = eco.pending;
  const extras = id === 'peaceOffer' ? pending?.alsoPeace ?? [] : [];
  if (pending?.id !== id || pending.tribe !== tribeId || !Number.isInteger(index) || index < 0 || index > 1 + extras.length) {
    return state;
  }
  const next = { ...state, eco: { ...eco, pending: null } };
  const tribe = metTribe(state, tribeId);
  if (!tribe) return next;
  if (id === 'peaceOffer') {
    if (index === 1) return next;
    const extra = index >= 2 ? extras[index - 2] : undefined;
    const target = extra ? metTribe(state, extra.tribe) : tribe;
    if (!target || target.relation !== 'war' || warMonths(target, eco.monthsRun) < PEACE_MIN_MONTHS) return next;
    const kind = extra ? extra.peaceKind : pending.peaceKind ?? 'white';
    // An incoming offer retains its original, symmetric 80% acceptance threshold.
    const payer = kind === 'tribute' ? tributePayer(eco, target, state.armies, 8) ?? undefined : undefined;
    if (kind === 'white' && target.refusedTributeFood !== undefined) {
      const [own, other] = powerPair(eco, target, state.armies);
      if (tributePressure(target, own, other)) return next;
    }
    return kind === 'white' || payer ? makePeace(next, target, kind, payer) : next;
  }
  if (demandError(tribe, eco.monthsRun)) return next;
  // A stale offer must not force a payment or war once the creditor has lost its advantage.
  const ready = state.armies?.length ? readyWarriorsByOwner(state.armies) : undefined;
  const own = strengthHundredths(eco, ready?.get(1) ?? 0);
  const other = strengthHundredths(tribe.eco, ready?.get(tribeId) ?? 0);
  if (!canDemandPlayerTribute(own, other)) return next;
  if (index === 0) return imposeTribute(next, tribe, 'player');
  const food = tributeFood(eco, state.world);
  const war = beginWar(next, tribeId, 'tribe');
  return { ...war, tribes: war.tribes.map(t => t.id === tribeId && t.relation === 'war'
    ? { ...t, refusedTributeFood: food } : t) };
}
