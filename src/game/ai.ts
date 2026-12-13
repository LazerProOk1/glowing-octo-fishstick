import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { buildWarCheck } from './armyPath';
import { capitalOf, controlOf, governance, projectedSettlementLoad, strengthenControl } from './governance';
import { buildingDef, type BuildingId } from './buildings';
import { queueBuilding, stepConstruction } from './construction';
import { dateOfTick } from './calendar';
import { FOOD_PER_PERSON, WATER_CAPACITY, authorityCap, stepEconomy, totalPop, type Economy } from './economy';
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
  const plan = governance(eco, world);
  const shrines = eco.provinces.reduce((n, p) => n + (controlOf(p) >= 70
    ? p.slots.filter(s => s?.building === 'shrine' && s.monthsLeft === 0).length : 0), 0);
  const constrained = plan.burden + 1 >= plan.capacity && shrines < 3 && eco.food >= totalPop(eco) * FOOD_PER_PERSON * 2;
  const order: readonly BuildingId[] = constrained
    ? eco.stone < buildingDef('shrine').stone * 100 ? ['quarry', 'shrine', ...BUILD_ORDER] : ['shrine', ...BUILD_ORDER]
    : BUILD_ORDER;
  for (const building of order) {
    for (const p of eco.provinces) {
      const { id, slots } = p;
      if (building === 'shrine' && controlOf(p) < 70) continue;
      if (slots.some((slot) => slot?.building === building)) continue;
      const slot = slots.indexOf(null);
      if (slot === -1) continue;
      const result = queueBuilding(eco, world, id, slot, building);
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
  const pending = settlers.map(g => g.target);
  const checked = new Map<number, ReturnType<typeof projectedSettlementLoad>>();
  let best: { home: number; target: number; score: number; burden: number } | undefined;
  for (const p of eco.provinces) {
    const { id, pop } = p;
    if (controlOf(p) < 70 || pop < MIN_SETTLER_HOME_POP || canSendSettlers(eco, settlers, id) !== null) continue;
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

/** Runs after the player's actions. A claim is recorded before another tribe can found the same province. */
export function stepTribes(
  tribes: Tribe[], world: World, eco: Economy, vis: Uint8Array, settlers: Settlers[], tick: number,
  armies?: readonly Army[],
): Tribe[] {
  if (tick <= 0 || tribes.length === 0) return tribes;
  const monthly = dateOfTick(tick).day === 1;
  let warCheck: ((a: number, b: number) => boolean) | undefined;
  const hostile = (owner: number): Set<number> => {
    if (!armies?.length) return new Set();
    const atWar = warCheck ??= buildWarCheck(tribes);
    return new Set(armies.filter(a => a.warriors > 0 && atWar(a.owner, owner)).map(a => a.province));
  };
  // Production is monthly; construction advances daily for AI as for the player.
  const daily = (tribe: Tribe): Economy => tribe.eco.constructionQueue?.length
    ? stepConstruction(tribe.eco, tick, false, hostile(tribe.id)) : tribe.eco;
  if (!monthly && !tribes.some((tribe) => tribe.settlers.length > 0)) {
    if (!tribes.some(tribe => tribe.eco.constructionQueue?.length)) return tribes;
    return tribes.map(tribe => {
      const next = daily(tribe);
      return next === tribe.eco ? tribe : { ...tribe, eco: next };
    });
  }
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
  const moved = tribes.map((tribe) => {
    // Returning warriors are stepped daily by armySession for every owner.
    const economy = monthly
      ? stepEconomy(tribe.eco, world, tick, false, warriorsByOwner?.get(tribe.id) ?? 0, tribe.growthBonus ?? 0, hostile(tribe.id))
      : daily(tribe);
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
    const contested = hostile(tribe.id);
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
