import { stepTribes } from '../game/ai';
import { buildWarCheck, type Army } from '../game/armies';
import { dateOfTick } from '../game/calendar';
import { stepArmyAi } from '../game/armyAi';
import type { Battle } from '../game/battles';
import { rollChoice } from '../game/choices';
import { advanceClock, type Clock } from '../game/clock';
import { checkContacts, nextQueuedContact, revealTribeRumours, RUMOUR_MONTHS, stepAttitude } from '../game/diplomacy';
import { pushEvents, stepEconomy, type Economy } from '../game/economy';
import type { GameEvent } from '../game/events';
import { discoverFinds } from '../game/finds';
import { rollNeighbourChoice } from '../game/neighbourEvents';
import { ownersArray } from '../game/owners';
import { gameOutcome, type GameOutcome } from '../game/outcome';
import { lostRelocations, stepWorldRelocations } from '../game/relocationWorld';
import { stepRelations } from '../game/raids';
import { scoutEyes, stepScouts, type Scouts } from '../game/scouts';
import { stepSecession } from '../game/secession';
import { stepSettlers, type Settlers } from '../game/settlers';
import { newStats, tributeReceivedFromStep, updateStats, type GameStats } from '../game/stats';
import { armyWarriorsByOwner } from '../game/strength';
import type { Tribe } from '../game/tribes';
import { clearLostResearchContacts, observeNewResearchContacts, stepEconomyResearch } from '../game/tech/integration';
import { sameVisibility, updateVisibility } from '../game/visibility';
import type { World } from '../sim/world/types';
import { stepArmyDay } from './armySession';
import { stepSessionHistory } from './sessionHistory';
import { reconcileMusters, stepMusters } from '../game/recruitment';

export interface DayState {
  eco: Economy;
  vis: Uint8Array;
  scouts: Scouts;
  settlers: Settlers[];
  /** Simulations that only exercise the player may omit neighbours. */
  tribes?: Tribe[];
  armies?: Army[];
  battles?: Battle[];
  stats?: GameStats;
  outcome?: GameOutcome | null;
}

export type SteppedDayState = DayState & {
  tribes: Tribe[];
  armies: Army[];
  battles: Battle[];
  stats: GameStats;
  outcome: GameOutcome | null;
};

/** One game day: process the player first, then advance the neighbours. */
export function stepDay(
  state: DayState, world: World, tick: number,
): SteppedDayState {
  let { eco, vis, scouts, settlers, tribes = [], armies = [], battles = [] } = state;
  let stats = state.stats ?? newStats(eco, Math.max(0, tick - 1));
  let outcome: GameOutcome | null = state.outcome ?? null;
  const prevEvents = eco.events;
  if (tick > 0) {
    ({ eco, armies } = stepMusters(eco, 1, { armies, tribes }, tick));
    if (tribes.some(t => t.eco.musterOrders?.length)) tribes = tribes.map(tribe => {
      if (!tribe.eco.musterOrders?.length) return tribe;
      const next = stepMusters(tribe.eco, tribe.id, { armies, tribes }, tick);
      armies = next.armies;
      return { ...tribe, eco: next.eco };
    });
  }
  const previousTribes = tribes;
  ({ eco, tribes } = stepWorldRelocations(eco, tribes, armies, battles, world, tick));
  const month = eco.monthsRun;
  let playerWarriors = 0;
  for (const a of armies) if (a.owner === 1) playerWarriors += a.warriors;
  // Control needs hostile armies monthly; construction needs them daily while the queue is not empty.
  const needsContested = tick > 0 && armies.length > 0 && (dateOfTick(tick).day === 1 || (eco.constructionQueue?.length ?? 0) > 0);
  const atWar = needsContested ? buildWarCheck(tribes) : null;
  const contested = atWar ? new Set(armies.filter(a => a.warriors > 0 && atWar(a.owner, 1)).map(a => a.province)) : undefined;
  eco = stepEconomy(eco, world, tick, true, playerWarriors, 0, contested);
  const newMonth = eco.monthsRun !== month;
  if (newMonth) eco = nextQueuedContact(eco, tick);
  const count = eco.provinces.length;
  if (settlers.length > 0) {
    const owners = tribes.length > 0 ? ownersArray({ eco, tribes, vis }) : undefined;
    const settled = stepSettlers(eco, world, vis, settlers, tick, owners);
    eco = settled.eco;
    settlers = settled.groups;
  }
  if (scouts.list.length > 0) {
    const stepped = stepScouts(scouts, world, vis, tick);
    scouts = stepped.scouts;
    eco = pushEvents(eco, stepped.events);
  }
  if (scouts.list.length > 0 || eco.provinces.length !== count) {
    const seen = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), scoutEyes(scouts));
    if (!sameVisibility(vis, seen)) eco = discoverFinds(eco, world, seen, tick);
    vis = seen;
  }
  if (tribes.length > 0) {
    tribes = stepTribes(tribes, world, eco, vis, settlers, tick, armies, battles);
    if (newMonth) tribes = stepAttitude(tribes, world, eco, ownersArray({ eco, tribes, vis }));
  }
  if (newMonth && state.tribes !== undefined) {
    const beforeProvinces = eco.provinces.length;
    const seceded = stepSecession(eco, tribes, world, tick, armies, settlers);
    settlers = seceded.settlers ?? settlers;
    eco = reconcileMusters(seceded.eco);
    tribes = seceded.tribes;
    if (eco.provinces.length !== beforeProvinces) {
      const own = new Set(eco.provinces.map(({ id }) => id));
      settlers = settlers.filter((group) => own.has(group.home));
      vis = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), scoutEyes(scouts));
    }
  }
  if (tribes.length > 0) {
    const contacted = checkContacts(eco, tribes, vis, tick, world, previousTribes);
    eco = contacted.eco;
    tribes = contacted.tribes;
    if (contacted.vis !== vis) eco = discoverFinds(eco, world, contacted.vis, tick);
    vis = contacted.vis;
  }
  if (newMonth && tribes.length > 0 && eco.monthsRun - (eco.lastContactMonth ?? 0) >= RUMOUR_MONTHS) {
    const rumours = revealTribeRumours(eco, tribes, vis, world, tick);
    eco = rumours.eco;
    if (rumours.vis !== vis) {
      eco = discoverFinds(eco, world, rumours.vis, tick);
      vis = rumours.vis;
    }
  }
  let tributesReceived = 0;
  if (newMonth) {
    if (tribes.length > 0) {
      const beforeRelations = tribes;
      ({ eco, tribes } = stepRelations({ eco, tribes, tick, armies }, world));
      tributesReceived = tributeReceivedFromStep(beforeRelations, tribes, eco.monthsRun);
    }
    eco = rollNeighbourChoice(eco, tribes, world, tick, settlers.map(({ target }) => target));
    const playerWarriors = armyWarriorsByOwner(armies).get(1) ?? 0;
    eco = rollChoice(eco, { world, tick, scouts: scouts.list.length, armyWarriors: playerWarriors });
  }
  if (tick > 0 && (armies.length > 0 || battles.length > 0 || (eco.returningWarriors?.length ?? 0) > 0 || tribes.some(t => (t.eco.returningWarriors?.length ?? 0) > 0))) {
    const beforeProvinces = eco.provinces.length;
    const beforeArmyEvents = eco.events;
    const beforeArmyTribes = tribes;
    ({ eco, tribes, armies, battles } = stepArmyDay({ eco, tribes, armies, battles, world, tick, newMonth }));
    if (tribes.length < beforeArmyTribes.length) ({ eco, tribes } = lostRelocations(eco, beforeArmyTribes, tribes, armies, battles, world, tick));
    if (eco.provinces.length !== beforeProvinces) {
      const own = new Set(eco.provinces.map(({ id }) => id));
      settlers = settlers.filter((group) => own.has(group.home));
      const seen = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), scoutEyes(scouts));
      if (!sameVisibility(vis, seen)) eco = discoverFinds(eco, world, seen, tick);
      vis = seen;
    }
    const playerConquest = (e: GameEvent): boolean => e.kind === 'tribeDestroyed' && e.by === 1;
    // Build the lookup only when some player conquest is listed at all.
    let destroyedByPlayer = eco.events.some(playerConquest);
    if (destroyedByPlayer) {
      const before = new Set(beforeArmyEvents);
      destroyedByPlayer = eco.events.some((e) => !before.has(e) && playerConquest(e));
    }
    if (destroyedByPlayer && tribes.length > 0) {
      const rumours = revealTribeRumours(eco, tribes, vis, world, tick);
      eco = rumours.eco;
      if (rumours.vis !== vis) {
        eco = discoverFinds(eco, world, rumours.vis, tick);
        vis = rumours.vis;
      }
    }
  }
  const warDeclaredNow = !newMonth && tribes.length > 0
    && eco.events.some((e) => e.kind === 'warDeclared' && e.tick >= tick - 1 && e.tick <= tick);
  if ((newMonth || warDeclaredNow) && tribes.length > 0) {
    ({ tribes, armies } = stepArmyAi({ eco, tribes, armies, world, tick }));
  }
  eco = reconcileMusters(eco);
  if (tribes.some(t => t.eco.musterOrders?.length)) tribes = tribes.map(t => { const reconciled = reconcileMusters(t.eco); return reconciled === t.eco ? t : { ...t, eco: reconciled }; });
  if (tribes !== previousTribes) ({ eco, tribes } = clearLostResearchContacts(eco, tribes, previousTribes));
  if (newMonth) ({ eco, tribes } = stepEconomyResearch(eco, tribes, world, armies, previousTribes, tick));
  else if (tribes !== previousTribes) ({ eco, tribes } = observeNewResearchContacts(eco, tribes, world, previousTribes));
  stats = updateStats(stats, prevEvents, eco, { tributesReceived });
  if (newMonth && outcome === null) {
    const decided = gameOutcome({ eco, tribes, world });
    if (decided !== null) {
      outcome = decided;
      const event: GameEvent = decided.kind === 'victory'
        ? { kind: 'victory', tick, reason: decided.reason }
        : { kind: 'defeat', tick, reason: decided.reason };
      eco = pushEvents(eco, [event]);
    }
  }
  return { eco, vis, scouts, settlers, tribes, armies, battles, stats, outcome };
}

export function stepDays(
  state: DayState, world: World, startTick: number, ticks: number,
  interrupt?: (day: SteppedDayState, tick: number) => boolean,
): SteppedDayState {
  let day: SteppedDayState = {
    ...state,
    tribes: state.tribes ?? [],
    armies: state.armies ?? [],
    battles: state.battles ?? [],
    stats: state.stats ?? newStats(state.eco, startTick),
    outcome: state.outcome ?? null,
  };
  for (let i = 1; i <= ticks; i++) {
    const tick = startTick + i;
    day = stepDay(day, world, tick);
    if (interrupt?.(day, tick)) break;
  }
  return day;
}

/** Use the day actually played, not the end of the frame's intended batch. */
export function stepSessionClock(
  state: DayState, world: World, clock: Clock, dtMs: number,
  warn: (day: SteppedDayState, tick: number) => boolean,
): { day: SteppedDayState; clock: Clock } {
  const next = advanceClock(clock, dtMs);
  let actual = next.clock;
  let history = clock.history;
  const day = stepDays(state, world, clock.tick, next.ticks, (updated, tick) => {
    if (history) history = stepSessionHistory(history, updated);
    if (!warn(updated, tick)) return false;
    actual = { ...actual, tick, paused: true, carryMs: 0 };
    return true;
  });
  return { day, clock: history ? { ...actual, history } : actual };
}
