import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { buildWarCheck } from './armyPath';
import { stepReturningWarriors } from './occupation';
import { capitalOf, controlOf, governance, projectedSettlement, strengthenControl } from './governance';
import { startBuilding, type BuildingId } from './buildings';
import { dateOfTick } from './calendar';
import { WATER_CAPACITY, authorityCap, stepEconomy, type Economy } from './economy';
import { holdFeast } from './feast';
import { ownersArray } from './owners';
import { canSendSettlers, sendSettlers, stepTribeSettlers, type Settlers } from './settlers';
import { armyWarriorsByOwner } from './strength';
import { landWithin, type Tribe } from './tribes';
import { startVisibility } from './visibility';

const BUILD_ORDER: readonly BuildingId[] = ['granary', 'farm', 'shrine'];
const MIN_SETTLER_HOME_POP = 40;
const MIN_SETTLER_AUTHORITY = 1500;
const CAPITAL_PRESSURE_RADIUS = 8;
const CAPITAL_PRESSURE_BONUS = 30;

function build(eco: Economy, world: World): Economy {
  if (eco.provinces.some(({ slots }) => slots.some((slot) => (slot?.monthsLeft ?? 0) > 0))) return eco;
  for (const building of BUILD_ORDER) {
    for (const { id, slots } of eco.provinces) {
      if (slots.some((slot) => slot?.building === building)) continue;
      const slot = slots.indexOf(null);
      if (slot === -1) continue;
      const result = startBuilding(eco, world, id, slot, building);
      if (typeof result !== 'string') return result;
    }
  }
  return eco;
}

function depart(
  tribe: Tribe, world: World, owners: Int16Array, reserved: Set<number>, nearCapital: ReadonlySet<number>, tick: number,
): Tribe {
  const { eco, settlers } = tribe;
  if (eco.authority < MIN_SETTLER_AUTHORITY || eco.unrest) return tribe;
  const plan = governance(eco, world);
  if (plan.overload > 0) return tribe;
  const pending = settlers.map(g => g.target);
  const checked = new Map<string, boolean>();
  let best: { home: number; target: number; score: number } | undefined;
  for (const p of eco.provinces) {
    const { id, pop } = p;
    if (controlOf(p) < 70 || pop < MIN_SETTLER_HOME_POP || canSendSettlers(eco, settlers, id) !== null) continue;
    for (const target of world.provinces[id]!.neighbors) {
      if (owners[target] !== 0 || reserved.has(target)) continue;
      const province = world.provinces[target];
      if (!province?.isLand) continue;
      const base = world.biomes.find(({ id }) => id === province.biome)?.economy?.capacity ?? 0;
      if (base <= 0) continue;
      const key = String(target); // All eligible homes contribute equally to loyal population.
      let fits = checked.get(key);
      if (fits === undefined) {
        const projected = projectedSettlement(eco, world, [...pending, target], id);
        fits = projected.burden <= projected.capacity + 1;
        checked.set(key, fits);
      }
      if (!fits) continue;
      const capacity = base + (province.coastal || province.lakeside ? WATER_CAPACITY : 0);
      const score = capacity + (nearCapital.has(target) ? CAPITAL_PRESSURE_BONUS : 0);
      if (!best || score > best.score || (score === best.score && target < best.target)) {
        best = { home: id, target, score };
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

/** Runs after the player's actions. A claim is recorded before another tribe can found the same province. */
export function stepTribes(
  tribes: Tribe[], world: World, eco: Economy, vis: Uint8Array, settlers: Settlers[], tick: number,
  armies?: readonly Army[],
): Tribe[] {
  if (tick <= 0 || tribes.length === 0) return tribes;
  const monthly = dateOfTick(tick).day === 1;
  if (!monthly && !tribes.some((tribe) => tribe.settlers.length > 0 || (tribe.eco.returningWarriors?.length ?? 0) > 0)) return tribes;
  const warriorsByOwner = monthly && armies && armies.length > 0 ? armyWarriorsByOwner(armies) : undefined;
  const owners = ownersArray({ eco, tribes, vis });
  // Treat active reservations as player claims in this local AI map, including arrivals already underway.
  for (const { reservations } of tribes) {
    if (!reservations) continue;
    for (const [key, expiry] of Object.entries(reservations)) {
      const id = Number(key);
      if (expiry > eco.monthsRun && owners[id] === 0) owners[id] = 1;
    }
  }
  const atWar = buildWarCheck(tribes);
  const moved = tribes.map((tribe) => {
    const returned = stepReturningWarriors(tribe.eco, tick);
    const economy = monthly
      ? stepEconomy(returned, world, tick, false, warriorsByOwner?.get(tribe.id) ?? 0, tribe.growthBonus ?? 0, new Set((armies ?? []).filter(a => a.warriors > 0 && atWar(a.owner, tribe.id)).map(a => a.province)))
      : returned;
    if (tribe.settlers.length === 0) return economy !== tribe.eco ? { ...tribe, eco: economy } : tribe;
    const known = startVisibility(world, economy.provinces.map(({ id }) => id));
    const result = stepTribeSettlers(economy, world, known, tribe.settlers, tick, owners);
    for (let i = economy.provinces.length; i < result.eco.provinces.length; i++) {
      owners[result.eco.provinces[i]!.id] = tribe.id;
    }
    return { ...tribe, eco: result.eco, settlers: result.groups };
  });
  if (!monthly) return moved;

  const reserved = new Set(settlers.map(({ target }) => target));
  for (const tribe of moved) for (const { target } of tribe.settlers) reserved.add(target);
  const nearCapital = new Set<number>();
  const capital = capitalOf(eco);
  if (capital !== undefined) landWithin(world, [capital], CAPITAL_PRESSURE_RADIUS, (id) => nearCapital.add(id));
  return moved.map((tribe) => {
    let economy = build(tribe.eco, world);
    const contested = new Set((armies ?? []).filter(a => a.warriors > 0 && atWar(a.owner, tribe.id)).map(a => a.province));
    const troubled = [...economy.provinces].sort((a, b) => controlOf(a) - controlOf(b) || a.id - b.id);
    for (const p of troubled) {
      if (controlOf(p) >= 70 || economy.authority < MIN_SETTLER_AUTHORITY) break;
      const improved = strengthenControl(economy, world, p.id, tick, contested);
      if (improved) { economy = improved; break; }
    }
    if (economy.authority * 5 < authorityCap(economy) * 2) {
      const feast = holdFeast(economy);
      if (typeof feast !== 'string') economy = feast;
    }
    return depart({ ...tribe, eco: economy }, world, owners, reserved, nearCapital, tick);
  });
}
