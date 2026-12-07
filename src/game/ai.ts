import type { World } from '../sim/world/types';
import { startBuilding, type BuildingId } from './buildings';
import { dateOfTick } from './calendar';
import { WATER_CAPACITY, authorityCap, stepEconomy, type Economy } from './economy';
import { holdFeast } from './feast';
import { ownersArray } from './owners';
import { canSendSettlers, sendSettlers, stepTribeSettlers, type Settlers } from './settlers';
import type { Tribe } from './tribes';
import { startVisibility } from './visibility';

const BUILD_ORDER: readonly BuildingId[] = ['granary', 'farm', 'shrine'];
const MIN_SETTLER_HOME_POP = 40;
const MIN_SETTLER_AUTHORITY = 1500;
const MAX_TRIBE_PROVINCES = 15;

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
  tribe: Tribe, world: World, owners: Int16Array, reserved: Set<number>, tick: number,
): Tribe {
  const { eco, settlers } = tribe;
  if (eco.authority < MIN_SETTLER_AUTHORITY || eco.unrest) return tribe;
  if (eco.provinces.length + settlers.length >= MAX_TRIBE_PROVINCES) return tribe;
  let best: { home: number; target: number; capacity: number } | undefined;
  for (const { id, pop } of eco.provinces) {
    if (pop < MIN_SETTLER_HOME_POP || canSendSettlers(eco, settlers, id) !== null) continue;
    for (const target of world.provinces[id]!.neighbors) {
      if (owners[target] !== 0 || reserved.has(target)) continue;
      const province = world.provinces[target];
      if (!province?.isLand) continue;
      const base = world.biomes.find(({ id }) => id === province.biome)?.economy?.capacity ?? 0;
      if (base <= 0) continue;
      const capacity = base + (province.coastal || province.lakeside ? WATER_CAPACITY : 0);
      if (!best || capacity > best.capacity || (capacity === best.capacity && target < best.target)) {
        best = { home: id, target, capacity };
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
): Tribe[] {
  if (tick <= 0 || tribes.length === 0) return tribes;
  const monthly = dateOfTick(tick).day === 1;
  if (!monthly && !tribes.some((tribe) => tribe.settlers.length > 0)) return tribes;
  const owners = ownersArray({ eco, tribes, vis });
  const moved = tribes.map((tribe) => {
    const economy = monthly ? stepEconomy(tribe.eco, world, tick, false) : tribe.eco;
    if (tribe.settlers.length === 0) return monthly ? { ...tribe, eco: economy } : tribe;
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
  return moved.map((tribe) => {
    let economy = build(tribe.eco, world);
    if (economy.authority * 5 < authorityCap(economy) * 2) {
      const feast = holdFeast(economy);
      if (typeof feast !== 'string') economy = feast;
    }
    return depart({ ...tribe, eco: economy }, world, owners, reserved, tick);
  });
}
