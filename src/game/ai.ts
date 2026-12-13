import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { buildWarCheck } from './armyPath';
import { capitalOf, controlOf, governance, governanceLoad, projectedSettlementLoad } from './governance';
import { planConstruction } from './aiConstruction';
import { recoverTerritory, recoveryNeeded } from './aiRecovery';
import type { Battle } from './battles';
import { stepConstruction } from './construction';
import { dateOfTick } from './calendar';
import { FOOD_PER_PERSON, WATER_CAPACITY, authorityCap, stepEconomy, totalPop, type Economy } from './economy';
import { holdFeast } from './feast';
import { ownersArray } from './owners';
import { canSendSettlers, sendSettlers, SETTLER_POP, settlerCosts, stepTribeSettlers, type Settlers } from './settlers';
import { armyWarriorsByOwner } from './strength';
import { landWithin, type Tribe } from './tribes';
import { startVisibility } from './visibility';

const MIN_SETTLER_HOME_POP = 40;
const MIN_SETTLER_AUTHORITY = 1500;
const CAPITAL_PRESSURE_RADIUS = 8;
const CAPITAL_PRESSURE_BONUS = 30;

function depart(
  tribe: Tribe, world: World, owners: Int16Array, reserved: Set<number>, nearCapital: ReadonlySet<number>, tick: number,
): Tribe {
  const { eco, settlers } = tribe;
  if (eco.authority < MIN_SETTLER_AUTHORITY || eco.unrest) return tribe;
  const minHome = eco.provinces.length <= 2 ? 2 * SETTLER_POP : MIN_SETTLER_HOME_POP;
  const pending = settlers.map(g => g.target);
  const checked = new Map<number, ReturnType<typeof projectedSettlementLoad>>();
  let best: { home: number; target: number; score: number; burden: number } | undefined;
  let costs: ReturnType<typeof settlerCosts> | undefined;
  for (const p of eco.provinces) {
    const { id, pop } = p;
    if (controlOf(p) < 70 || pop < minHome || canSendSettlers(eco, settlers, id, costs ??= settlerCosts(eco)) !== null) continue;
    for (const target of world.provinces[id]!.neighbors) {
      if (owners[target] !== 0 || reserved.has(target)) continue;
      const province = world.provinces[target];
      if (!province?.isLand) continue;
      const base = world.biomes.find(({ id }) => id === province.biome)?.economy?.capacity ?? 0;
      if (base <= 0) continue;
      // All eligible homes contribute equally to loyal population.
      let projected = checked.get(target);
      if (!projected) {
        projected = projectedSettlementLoad(eco, world, [...pending, target], id);
        checked.set(target, projected);
      }
      if (projected.burden > projected.capacity + 1) continue;
      const capacity = base + (province.coastal || province.lakeside ? WATER_CAPACITY : 0);
      const score = capacity + (nearCapital.has(target) ? CAPITAL_PRESSURE_BONUS : 0);
      // Compact land leaves more capacity for the next village; retain the existing target-quality tie-break.
      if (!best || projected.burden < best.burden || (projected.burden === best.burden
        && (score > best.score || (score === best.score && target < best.target)))) {
        best = { home: id, target, score, burden: projected.burden };
      }
    }
  }
  if (!best) return tribe;
  const known = startVisibility(world, eco.provinces.map(({ id }) => id));
  const order = sendSettlers(eco, world, known, settlers, best.home, best.target, tick, owners);
  if (typeof order === 'string') return tribe;
  reserved.add(best.target);
  return { ...tribe, eco: order.eco, settlers: order.groups };
}

/** Monthly peaceful policy, using the same public commands for a human-controlled bot.
 * Territory recovery, diplomacy and military planning are separate world decisions.
 */
export function planPeacefulOrders(
  tribe: Tribe, world: World, load: ReturnType<typeof governanceLoad>, contested: ReadonlySet<number>,
  field: number, owners: Int16Array, reserved: Set<number>, nearCapital: ReadonlySet<number>, tick: number,
): Tribe {
  let economy = planConstruction(tribe.eco, world, load, contested, tick, field);
  if (economy.authority * 5 < authorityCap(economy) * 2
    && economy.food >= totalPop(economy) * FOOD_PER_PERSON * 2 + 10_000) {
    const feast = holdFeast(economy);
    if (typeof feast !== 'string') economy = feast;
  }
  const next = { ...tribe, eco: economy };
  // A weak but connected province does not freeze all peaceful colonisation.
  // The existing projectedSettlementLoad check still limits every new departure.
  const crisis = economy.unrest || economy.famineStreak > 0 || load.burden > load.capacity + 1
    || (load.burden > load.capacity && recoveryNeeded(economy, load));
  return crisis || economy.provinces.some(p => contested.has(p.id))
    ? next : depart(next, world, owners, reserved, nearCapital, tick);
}

/** Runs after the player's actions. A claim is recorded before another tribe can found the same province. */
export function stepTribes(
  tribes: Tribe[], world: World, eco: Economy, vis: Uint8Array, settlers: Settlers[], tick: number,
  armies: readonly Army[] = [], battles: readonly Battle[] = [],
): Tribe[] {
  if (tick <= 0 || tribes.length === 0) return tribes;
  const monthly = dateOfTick(tick).day === 1;
  // Build positions once, lazily. Several active queues must not rescan all armies separately.
  let positions: Map<number, Set<number>> | undefined;
  let warCheck: ((a: number, b: number) => boolean) | undefined;
  const empty: ReadonlySet<number> = new Set();
  const hostile = (owner: number): ReadonlySet<number> => {
    if (!armies.length) return empty;
    if (!positions) {
      positions = new Map();
      for (const a of armies) {
        if (a.warriors <= 0) continue;
        let sites = positions.get(a.owner);
        if (!sites) { sites = new Set(); positions.set(a.owner, sites); }
        sites.add(a.province);
      }
    }
    const atWar = warCheck ??= buildWarCheck(tribes);
    const blocked = new Set<number>();
    for (const [other, sites] of positions) if (atWar(other, owner)) for (const id of sites) blocked.add(id);
    return blocked;
  };
  // Daily construction reads the hostile set only for the tribe's own provinces: test just those.
  let ownersAt: Map<number, number[]> | undefined;
  const hostileOwn = (tribe: Tribe): ReadonlySet<number> => {
    if (!armies.length) return empty;
    if (!ownersAt) {
      ownersAt = new Map();
      for (const a of armies) {
        if (a.warriors <= 0) continue;
        const list = ownersAt.get(a.province);
        if (list) list.push(a.owner);
        else ownersAt.set(a.province, [a.owner]);
      }
    }
    const atWar = warCheck ??= buildWarCheck(tribes);
    const blocked = new Set<number>();
    for (const { id } of tribe.eco.provinces) if (ownersAt.get(id)?.some(other => atWar(other, tribe.id))) blocked.add(id);
    return blocked;
  };
  // Production is monthly; construction advances daily for AI as for the player.
  const daily = (tribe: Tribe): Economy => tribe.eco.constructionQueue?.length
    ? stepConstruction(tribe.eco, tick, false, hostileOwn(tribe)) : tribe.eco;
  if (!monthly && !tribes.some((tribe) => tribe.settlers.length > 0)) {
    if (!tribes.some(tribe => tribe.eco.constructionQueue?.length)) return tribes;
    let changed = false;
    const advanced = tribes.map(tribe => {
      const next = daily(tribe);
      if (next === tribe.eco) return tribe;
      changed = true;
      return { ...tribe, eco: next };
    });
    return changed ? advanced : tribes;
  }
  const warriorsByOwner = monthly && armies && armies.length > 0 ? armyWarriorsByOwner(armies) : undefined;
  // Allocate the world-sized ownership snapshot only on an actual arrival or monthly decision.
  let ownerMap: Int16Array | undefined;
  const getOwners = (): Int16Array => {
    if (ownerMap) return ownerMap;
    const owners = ownersArray({ eco, tribes, vis });
    // Active reservations are treated as player claims in this local map.
    for (const { reservations } of tribes) {
      if (!reservations) continue;
      for (const [key, expiry] of Object.entries(reservations)) {
        const id = Number(key);
        if (expiry > eco.monthsRun && owners[id] === 0) owners[id] = 1;
      }
    }
    ownerMap = owners;
    return owners;
  };
  const moved = tribes.map((tribe) => {
    // Returning warriors are stepped daily by armySession for every owner.
    const economy = monthly
      ? stepEconomy(tribe.eco, world, tick, false, warriorsByOwner?.get(tribe.id) ?? 0, tribe.growthBonus ?? 0, hostile(tribe.id))
      : daily(tribe);
    if (tribe.settlers.length === 0) return economy !== tribe.eco ? { ...tribe, eco: economy } : tribe;
    const known = () => startVisibility(world, economy.provinces.map(({ id }) => id));
    const result = stepTribeSettlers(economy, world, known, tribe.settlers, tick, getOwners);
    for (let i = economy.provinces.length; i < result.eco.provinces.length; i++) {
      getOwners()[result.eco.provinces[i]!.id] = tribe.id;
    }
    return { ...tribe, eco: result.eco, settlers: result.groups };
  });
  if (!monthly) return moved;

  const owners = getOwners();
  const reserved = new Set(settlers.map(({ target }) => target));
  for (const tribe of moved) for (const { target } of tribe.settlers) reserved.add(target);
  const nearCapital = new Set<number>();
  const capital = capitalOf(eco);
  if (capital !== undefined) landWithin(world, [capital], CAPITAL_PRESSURE_RADIUS, (id) => nearCapital.add(id));
  // Sequential commands see all earlier releases; newborn tribes act next month, not this month.
  let planned = moved.slice();
  for (let i = 0; i < moved.length; i++) {
    let tribe = planned[i]!;
    if (tribe.eco.provinces.length === 0) continue;
    const threats = hostile(tribe.id);
    const contested = battles.length ? new Set([...threats, ...battles.map(b => b.province)]) : threats;
    // The full sorted allocation is needed only for a troubled nation. Healthy owners use the fast BFS.
    const troubled = tribe.eco.provinces.some(p => controlOf(p) < 70);
    const detail = troubled ? governance(tribe.eco, world) : null;
    let load = detail ?? governanceLoad(tribe.eco, world);
    const field = warriorsByOwner?.get(tribe.id) ?? 0;
    const recovered = detail
      ? recoverTerritory({ eco, tribes: planned, settlers, armies, battles }, tribe, world, detail, tick, contested)
      : null;
    if (recovered) {
      const before = tribe;
      planned = recovered;
      tribe = planned[i]!;
      if (tribe.eco.provinces.length !== before.eco.provinces.length) {
        const retained = new Set(tribe.eco.provinces.map(p => p.id));
        for (const p of before.eco.provinces) if (!retained.has(p.id)) {
          owners[p.id] = planned.find(t => t.eco.provinces.some(q => q.id === p.id))?.id ?? 0;
          reserved.add(p.id); // Do not recolonise an evacuated site in the same decision step.
        }
      }
      load = governanceLoad(tribe.eco, world);
    }
    planned[i] = planPeacefulOrders(tribe, world, load, contested, field, owners, reserved, nearCapital, tick);
  }
  return planned;
}
