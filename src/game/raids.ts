import { createRng, type Rng } from '../sim/rng';
import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { civilianChoiceReady } from './choices';
import { canStartExpansionWar } from './aiRecovery';
import type { DiplomacyState } from './diplomacy';
import { foodCap, pushEvents, type Economy } from './economy';
import { beginWar, PEACE_MIN_MONTHS, relationOf, type PeaceKind, type RelationEvent } from './relations';
import { combatReady } from './militia';
import { aiPeaceKind, canDemandPlayerTribute, tributeRaidPressure } from './relationsPolicy';
import { readyWarriorsByOwner, strength } from './strength';
import type { Tribe } from './tribes';
import { hasReleasePact } from './territoryRelease';

const PLAYER = 1;
const MAX_RAIDS = 3;
const WAR_EXHAUSTION = 50;
const OFFER_COOLDOWN = 12;

interface Border {
  a: number;
  b: number;
  edges: [number, number][];
}

function bordersOf(economies: ReadonlyMap<number, Economy>, world: World): Border[] {
  const owners = new Map<number, number>();
  for (const [owner, eco] of economies) {
    for (const { id } of eco.provinces) owners.set(id, owner);
  }
  const borders = new Map<string, Border>();
  for (const [from, a] of owners) {
    for (const to of world.provinces[from]?.neighbors ?? []) {
      const b = owners.get(to);
      if (b === undefined || a >= b) continue;
      const key = `${a}:${b}`;
      const border = borders.get(key);
      if (border) border.edges.push([from, to]);
      else borders.set(key, { a, b, edges: [[from, to]] });
    }
  }
  return [...borders.values()].sort((left, right) => left.a - right.a || left.b - right.b);
}

function receiveFood(eco: Economy, food: number): Economy {
  return { ...eco, food: Math.max(eco.food, Math.min(foodCap(eco), eco.food + food)) };
}

function changePop(eco: Economy, province: number, delta: number): Economy {
  if (delta === 0) return eco;
  return { ...eco, provinces: eco.provinces.map((p) => p.id === province ? { ...p, pop: p.pop + delta } : p) };
}

function expireAgreements(
  tribe: Tribe, tribes: ReadonlyMap<number, Tribe>, month: number, tick: number, events: RelationEvent[],
): Tribe {
  let next = tribe;
  if (tribe.pactUntil !== undefined && tribe.pactUntil <= month) {
    next = { ...next };
    delete next.pactUntil;
  }
  if (tribe.relation === 'truce' && relationOf(tribe, month) === 'peace') {
    next = { ...next, relation: 'peace' };
    delete next.truceUntil;
  }
  if (tribe.tribute && tribe.tribute.until <= month) {
    next = { ...next };
    delete next.tribute;
    events.push({ kind: 'tributeEnds', tick, tribe: tribe.id, payer: tribe.tribute.payer });
  }
  for (const enemy of tribe.wars ?? []) {
    const end = tribe.warEnds?.[enemy];
    if (end === undefined || end > month) continue;
    const warEnds = { ...next.warEnds };
    delete warEnds[enemy];
    next = { ...next, wars: next.wars?.filter((id) => id !== enemy), warEnds };
    if (tribe.id < enemy && tribe.met && tribes.get(enemy)?.met) {
      events.push({ kind: 'tribeWar', tick, tribe: tribe.id, other: enemy, atWar: false });
    }
  }
  return next;
}

function payTribute(
  tribes: readonly Tribe[], before: ReadonlyMap<number, Tribe>, economies: Map<number, Economy>, month: number,
): Set<number> {
  const paidToPlayer = new Set<number>();
  for (const tribe of tribes) {
    // The agreement is signed after a monthly step, and its last payment clears it on the expiry step.
    const final = before.get(tribe.id)?.tribute;
    const tribute = tribe.tribute ?? (final?.until === month ? final : undefined);
    if (!tribute) continue;
    const from = tribute.payer === 'tribe' ? tribe.id : PLAYER;
    const to = from === PLAYER ? tribe.id : PLAYER;
    const payer = economies.get(from)!;
    const receiver = economies.get(to)!;
    const paid = Math.min(payer.food, tribute.food);
    if (paid === 0) continue;
    economies.set(from, { ...payer, food: payer.food - paid });
    economies.set(to, receiveFood(receiver, paid));
    if (tribute.payer === 'tribe') paidToPlayer.add(tribe.id);
  }
  return paidToPlayer;
}

function formAlliances(tribes: Map<number, Tribe>, powers: ReadonlyMap<number, number>, tick: number, events: RelationEvent[]): void {
  const met = [...tribes.values()].filter((tribe) => tribe.met).map(({ id }) => id);
  const player = powers.get(PLAYER)!;
  if (player === 0 || met.some((id) => player * 10 < powers.get(id)! * 20)) return;
  for (const a of met) {
    for (const b of met) {
      if (a >= b) continue;
      const first = tribes.get(a)!;
      const second = tribes.get(b)!;
      if (first.attitude >= 0 || second.attitude >= 0 || first.allies?.includes(b) || first.wars?.includes(b)) continue;
      tribes.set(a, { ...first, allies: [...(first.allies ?? []), b] });
      tribes.set(b, { ...second, allies: [...(second.allies ?? []), a] });
      events.push({ kind: 'allianceFormed', tick, tribe: a, other: b });
    }
  }
}

function declareTribeWars(
  tribes: Map<number, Tribe>, before: ReadonlyMap<number, Tribe>, borders: readonly Border[], powers: ReadonlyMap<number, number>,
  rng: Rng, month: number, tick: number, events: RelationEvent[], canExpand: (tribe: Tribe) => boolean,
): void {
  for (const { a, b } of borders) {
    if (a === PLAYER) continue;
    const first = tribes.get(a)!;
    const second = tribes.get(b)!;
    const key = `${a}:${b}`;
    if (before.get(a)?.wars?.includes(b) || before.get(b)?.wars?.includes(a)) continue;
    if (first.allies?.includes(b) || second.allies?.includes(a) || hasReleasePact(first, second, month)) continue;
    const strengthA = powers.get(a)!;
    const strengthB = powers.get(b)!;
    const stronger = Math.max(strengthA, strengthB);
    if (stronger === 0 || stronger * 10 < Math.min(strengthA, strengthB) * 13) continue;
    // Seeded rivals are more likely to fight, but other borders can still flare up.
    const hostility = rng.fork(`rivalry:${key}`).int(0, 100);
    if (rng.fork(`war:${month}:${key}`).int(0, 100) >= 2 + Math.floor(hostility / 25)) continue;
    if (!canExpand(strengthA >= strengthB ? first : second)) continue;
    const end = month + rng.fork(`length:${month}:${key}`).int(12, 37);
    tribes.set(a, { ...first, wars: [...(first.wars ?? []), b], warEnds: { ...first.warEnds, [b]: end } });
    tribes.set(b, { ...second, wars: [...(second.wars ?? []), a], warEnds: { ...second.warEnds, [a]: end } });
    if (first.met && second.met) events.push({ kind: 'tribeWar', tick, tribe: a, other: b, atWar: true });
  }
}

function raid(
  economies: Map<number, Economy>, attacker: number, defender: number, from: number, to: number,
): { people: number; food: number } {
  const target = economies.get(defender)!;
  const source = economies.get(attacker)!;
  const pop = target.provinces.find(({ id }) => id === to)?.pop ?? 0;
  const people = Math.min(10, Math.floor(pop * 5 / 100));
  const food = Math.floor(target.food * 8 / 100);
  economies.set(defender, { ...changePop(target, to, -people), food: target.food - food });
  economies.set(attacker, receiveFood(changePop(source, from, Math.floor(people / 2)), Math.floor(food / 2)));
  return { people, food };
}

interface RaidZones {
  covered: Map<number, Set<number>>;
  guarded: Map<number, Set<number>>;
  battles: Set<number>;
}

function armyNearbyZones(
  armies: readonly Army[] | undefined, world: World, economies: ReadonlyMap<number, Economy>,
): RaidZones {
  const covered = new Map<number, Set<number>>();
  const guarded = new Map<number, Set<number>>();
  const battles = new Set<number>();
  const own = new Map([...economies].map(([owner, eco]) => [owner, new Set(eco.provinces.map(p => p.id))]));
  const add = (zones: Map<number, Set<number>>, owner: number, area: ReadonlySet<number>) => {
    let set = zones.get(owner);
    if (!set) { set = new Set(); zones.set(owner, set); }
    for (const id of area) set.add(id);
  };
  for (const army of armies ?? []) {
    if (!combatReady(army)) continue;
    if (army.battle !== null) battles.add(army.province);
    const area = new Set<number>([army.province]);
    // Militia defends only its own settlement, not neighbouring borders.
    if (army.kind !== 'militia') {
      let frontier = [army.province];
      for (let step = 0; step < 2; step++) {
        const next: number[] = [];
        for (const id of frontier) {
          for (const n of world.provinces[id]?.neighbors ?? []) {
            if (!world.provinces[n]?.isLand || area.has(n)) continue;
            area.add(n);
            next.push(n);
          }
        }
        frontier = next;
      }
    }
    add(covered, army.owner, area);
    // Home guards prevent abstract raids on their frontier in either direction.
    // Expeditionary forces can conduct outgoing raids; they must not suppress themselves.
    if (army.kind !== 'militia' && army.task !== 'march' && own.get(army.owner)?.has(army.province)) {
      add(guarded, army.owner, area);
    }
  }
  return { covered, guarded, battles };
}

function resolveRaids(
  borders: readonly Border[], tribes: ReadonlyMap<number, Tribe>,
  economies: Map<number, Economy>, powers: ReadonlyMap<number, number>, rng: Rng, tick: number, events: RelationEvent[],
  armyZones: RaidZones,
): void {
  const attempts = new Map<number, number>();
  for (const { a, b, edges } of borders) {
    if (a === PLAYER ? tribes.get(b)?.relation !== 'war' : !tribes.get(a)?.wars?.includes(b)) continue;
    for (const [attacker, defender] of [[a, b], [b, a]] as const) {
      const defenderZone = armyZones.covered.get(defender);
      const homeGuard = armyZones.guarded.get(attacker);
      const power = powers.get(attacker)!;
      if (power <= 0 || (attempts.get(attacker) ?? 0) >= MAX_RAIDS) continue;
      const defense = powers.get(defender)!;
      const pressure = defender === PLAYER && tributeRaidPressure(tribes.get(attacker), defense, power);
      const chance = (defense > 0 ? Math.max(5, Math.min(60, 30 * power / defense)) : 60) / 2;
      // Stable variation spreads attempts over the whole frontier instead of always targeting the first provinces.
      const order = edges.map(([first, second]) => {
        const draw = rng.fork(`raid:${attacker}:${first}:${second}`);
        return { from: attacker === a ? first : second, to: attacker === a ? second : first, draw, priority: draw.next() };
      })
        .sort((left, right) => left.priority - right.priority || left.from - right.from || left.to - right.to);
      let count = 0;
      let people = 0;
      let food = 0;
      for (const { from, to, draw } of order) {
        if (defenderZone?.has(from) || defenderZone?.has(to) || (!pressure && (homeGuard?.has(from) || homeGuard?.has(to)))
          || armyZones.battles.has(from) || armyZones.battles.has(to)) continue;
        const used = attempts.get(attacker) ?? 0;
        if (used >= MAX_RAIDS) break;
        attempts.set(attacker, used + 1);
        if (draw.next() * 100 >= chance && !(pressure && count === 0)) continue;
        const losses = raid(economies, attacker, defender, from, to);
        count++;
        people += losses.people;
        food += losses.food;
      }
      if (count > 0 && a === PLAYER) events.push({
        kind: 'raid', tick, tribe: b, by: attacker === PLAYER ? 'player' : 'tribe', raids: count, people, food,
      });
    }
  }
}

function safeFromWar(tribe: Tribe, month: number): boolean {
  return relationOf(tribe, month) !== 'peace' || (tribe.pactUntil ?? 0) > month;
}

function offerChoice(
  eco: Economy, tribes: Map<number, Tribe>, powers: ReadonlyMap<number, number>, tick: number,
  bordering: ReadonlySet<number>, canExpand: (tribe: Tribe) => boolean,
): Economy {
  if (eco.pending !== null || ((eco.pendingContacts?.length ?? 0) > 0 && civilianChoiceReady(eco))) return eco;
  const month = eco.monthsRun;
  const player = powers.get(PLAYER)!;
  const peace: { tribe: number; peaceKind: PeaceKind }[] = [];
  for (const tribe of tribes.values()) {
    const { id, met, lastOfferMonth, relation, warSince, tribute, attitude } = tribe;
    if (!met || (lastOfferMonth !== undefined && month - lastOfferMonth < OFFER_COOLDOWN)) continue;
    const power = powers.get(id)!;
    const warMonths = month - (warSince ?? month);
    if (relation === 'war' && warMonths >= PEACE_MIN_MONTHS) {
      const peaceKind = aiPeaceKind(tribe, warMonths, player, power);
      if (!peaceKind) continue;
      tribes.set(id, { ...tribe, lastOfferMonth: month });
      peace.push({ tribe: id, peaceKind });
      continue;
    }
    if (peace.length === 0 && !safeFromWar(tribe, month) && !tribute && attitude < 0
      && bordering.has(id) && canDemandPlayerTribute(player, power) && canExpand(tribe)) {
      tribes.set(id, { ...tribe, lastOfferMonth: month });
      return { ...eco, pending: { id: 'tributeDemand', province: null, tick, tribe: id, month } };
    }
  }
  const [first, ...rest] = peace;
  if (first) {
    return {
      ...eco,
      pending: {
        id: 'peaceOffer', province: null, tick, tribe: first.tribe, month, peaceKind: first.peaceKind,
        ...(rest.length > 0 ? { alsoPeace: rest } : {}),
      },
    };
  }
  return eco;
}

function warsAgainstPlayer(state: DiplomacyState, bordering: ReadonlySet<number>, powers: ReadonlyMap<number, number>,
  canExpand: (tribe: Tribe) => boolean): DiplomacyState {
  let next = state;
  const player = powers.get(PLAYER)!;
  const declare = (id: number): void => { next = beginWar(next, id, 'tribe'); };
  const canAttack = (tribe: Tribe): boolean => tribe.met && !safeFromWar(tribe, state.eco.monthsRun)
    && !(next.eco.pending?.id === 'tributeDemand' && next.eco.pending.tribe === tribe.id);
  for (const tribe of next.tribes) {
    const power = powers.get(tribe.id)!;
    if (canAttack(tribe) && bordering.has(tribe.id) && tribe.attitude <= -50 && power > 0 && power * 5 >= player * 6 && canExpand(tribe)) {
      declare(tribe.id);
    }
  }
  // Repeat until every connected ally who is free to join has had the chance to do so.
  for (;;) {
    const warring = new Set(next.tribes.filter(({ relation }) => relation === 'war').map(({ id }) => id));
    const before = next;
    for (const tribe of next.tribes) {
      if (canAttack(tribe) && tribe.allies?.some((ally) => warring.has(ally))) declare(tribe.id);
    }
    if (before === next) return next;
  }
}

/** Runs after the monthly economy and contact steps, before ordinary choices are rolled. */
export function stepRelations(state: DiplomacyState, world: World): { eco: Economy; tribes: Tribe[] } {
  const { monthsRun: month, seed } = state.eco;
  const tick = state.tick ?? 0;
  if (state.tribes.length === 0) return { eco: state.eco, tribes: state.tribes };
  const events: RelationEvent[] = [];
  const before = new Map(state.tribes.map((tribe) => [tribe.id, tribe]));
  const tribes = new Map(state.tribes.map((tribe) => [tribe.id, expireAgreements(tribe, before, month, tick, events)]));
  const economies = new Map<number, Economy>([[PLAYER, state.eco]]);
  for (const { id, eco } of tribes.values()) economies.set(id, eco);
  const warriorsByOwner = state.armies && state.armies.length > 0 ? readyWarriorsByOwner(state.armies) : undefined;
  const powers = new Map([...economies].map(([id, eco]) => [id, Math.round(strength(eco, warriorsByOwner?.get(id) ?? 0) * 100)]));
  const borders = bordersOf(economies, world);
  const rng = createRng(`${seed}#relations`);
  // Evaluate only likely aggressors, once per owner in this monthly relation step.
  const expansion = new Map<number, boolean>();
  const canExpand = (tribe: Tribe): boolean => {
    const known = expansion.get(tribe.id);
    if (known !== undefined) return known;
    const allowed = canStartExpansionWar(tribe.eco, world);
    expansion.set(tribe.id, allowed);
    return allowed;
  };
  formAlliances(tribes, powers, tick, events);
  declareTribeWars(tribes, before, borders, powers, rng, month, tick, events, canExpand);
  const bordering = new Set(borders.filter(({ a }) => a === PLAYER).map(({ b }) => b));
  const player = offerChoice(state.eco, tribes, powers, tick, bordering, canExpand);
  const afterDeclarations = warsAgainstPlayer(
    { eco: player, tribes: [...tribes.values()], tick },
    bordering, powers, canExpand,
  );
  economies.set(PLAYER, afterDeclarations.eco);
  for (const tribe of afterDeclarations.tribes) tribes.set(tribe.id, tribe);
  const paidToPlayer = payTribute(afterDeclarations.tribes, before, economies, month);
  resolveRaids(borders, tribes, economies, powers, rng.fork(String(month)), tick, events, armyNearbyZones(state.armies, world, economies));
  let eco = economies.get(PLAYER)!;
  if (afterDeclarations.tribes.some(({ relation }) => relation === 'war')) {
    eco = { ...eco, authority: Math.max(0, eco.authority - WAR_EXHAUSTION) };
  }
  return {
    eco: pushEvents(eco, events),
    tribes: afterDeclarations.tribes.map((tribe) => {
      const next = economies.get(tribe.id)!;
      const paid = paidToPlayer.has(tribe.id);
      if (next === tribe.eco && !paid) return tribe;
      return {
        ...tribe,
        eco: next,
        ...(paid ? { tributeMonths: (tribe.tributeMonths ?? 0) + 1 } : {}),
      };
    }),
  };
}
