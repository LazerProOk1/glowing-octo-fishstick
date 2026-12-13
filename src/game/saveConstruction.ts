import type { World } from '../sim/world/types';
import { BUILDINGS, buildingDef, type BuildingId } from './buildings';
import type { BuildOrder } from './construction';
import type { Economy } from './economy';

type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const building = (v: unknown): v is BuildingId => BUILDINGS.some(b => b.id === v);

/** Validate optional queue and its one-to-one relationship with reserved slots. */
export function validConstructionQueue(eco: Obj): boolean {
  const provinces = eco.provinces;
  if (!Array.isArray(provinces)) return false;
  const reservations = new Map<string, Obj>();
  for (const p of provinces as unknown[]) {
    if (!obj(p) || !integer(p.id) || !Array.isArray(p.slots)) return false;
    for (const [index, raw] of (p.slots as unknown[]).entries()) {
      if (raw === null) continue;
      if (!obj(raw) || !building(raw.building) || !integer(raw.monthsLeft) || raw.monthsLeft > buildingDef(raw.building).months) return false;
      if (raw.monthsLeft > 0) reservations.set(`${p.id}:${index}`, raw);
    }
  }
  const queue = eco.constructionQueue;
  if (queue === undefined) return true;
  if (!Array.isArray(queue) || queue.length !== reservations.size) return false;
  // Old saves can contain more than 50 paid projects; preserve them, but new placements are capped.
  const ids = new Set<number>();
  for (const raw of queue as unknown[]) {
    if (!obj(raw) || !integer(raw.id) || raw.id < 1 || ids.has(raw.id)
      || !integer(raw.province) || !integer(raw.slot) || !building(raw.building)
      || !integer(raw.totalDays) || !integer(raw.doneDays) || raw.doneDays >= raw.totalDays
      || !integer(raw.paidWood) || !integer(raw.paidStone)) return false;
    const def = buildingDef(raw.building);
    if (raw.totalDays !== def.months * 30 || raw.paidWood > def.wood * 100 || raw.paidStone !== def.stone * 100) return false;
    const key = `${raw.province}:${raw.slot}`;
    const slot = reservations.get(key);
    if (!slot || slot.building !== raw.building || slot.monthsLeft !== Math.ceil((raw.totalDays - raw.doneDays) / 30)) return false;
    ids.add(raw.id);
    reservations.delete(key);
  }
  return reservations.size === 0;
}

/** Called only after shape validation, on freshly parsed objects. No charge on migration.
 * The old command charged catalogue prices, irrespective of research.
 */
export function migrateConstruction(eco: Economy): void {
  if (eco.constructionQueue !== undefined) return;
  const queue: BuildOrder[] = [];
  for (const p of eco.provinces) {
    for (const [index, slot] of p.slots.entries()) {
      if (!slot || slot.monthsLeft === 0) continue;
      const def = buildingDef(slot.building);
      queue.push({ id: queue.length + 1, province: p.id, slot: index, building: slot.building,
        totalDays: def.months * 30, doneDays: (def.months - slot.monthsLeft) * 30,
        paidWood: def.wood * 100, paidStone: def.stone * 100 });
    }
  }
  if (queue.length) eco.constructionQueue = queue;
}

export function validConstructionForWorld(eco: Economy, world: World): boolean {
  return (eco.constructionQueue ?? []).every(o => {
    const land = world.provinces[o.province];
    return land?.isLand === true && (o.building !== 'quarry'
      || (world.biomes?.find(b => b.id === land.biome)?.economy?.stone ?? 0) > 0);
  });
}

export function validMilitaryReturnsForWorld(eco: Economy, world: World): boolean {
  const land = (id: number): boolean => world.provinces[id]?.isLand === true;
  return (eco.returningWarriors ?? []).every(r => {
    if (!land(r.province) || !land(r.current ?? r.province)) return false;
    let prev = r.current ?? r.province;
    for (const id of r.path ?? []) {
      if (!land(id) || !world.provinces[prev]?.neighbors.includes(id)) return false;
      prev = id;
    }
    return !r.path?.length || prev === r.province;
  });
}
