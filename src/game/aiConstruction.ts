import type { World } from '../sim/world/types';
import { buildingDef, type BuildingId } from './buildings';
import { constructionCrews, constructionPrice, MIN_BUILD_POP, queueBuilding } from './construction';
import { FOOD_PER_PERSON, foodCap, foodProjection, report, totalPop, type Economy } from './economy';
import { controlOf, type GovernanceReport } from './governance';
import { projectMusters } from './recruitment';
import { canSendSettlers, settlerCosts } from './settlers';

interface Candidate { province: number; slot: number; building: BuildingId; score: number }

/** Monthly priority, not an alternative construction system. All orders use the public command. */
export function planConstruction(eco: Economy, world: World, plan: Pick<GovernanceReport, 'capacity' | 'burden'>, contested: ReadonlySet<number>,
  tick: number, field: number): Economy {
  if (eco.wood < 1000) return eco; // Even the cheapest researched building costs more.
  const queued = eco.constructionQueue?.length ?? 0;
  const crews = constructionCrews(eco, contested);
  if (queued >= crews + 2) return eco;
  const eligible = eco.provinces.filter(p => p.pop > 0 && controlOf(p) >= 70 && !contested.has(p.id)
    && p.slots.includes(null) && !p.slots.some(s => (s?.monthsLeft ?? 0) > 0));
  if (!eligible.length) return eco;
  const population = totalPop(eco);
  const mouths = (population + field) * FOOD_PER_PERSON;
  const shrines = eco.provinces.reduce((n, p) => n + (controlOf(p) >= 70
    ? p.slots.filter(s => s?.building === 'shrine').length : 0), 0);
  const constrained = plan.burden + 1 >= plan.capacity && shrines < 3;
  const cap = foodCap(eco);
  // Only an imminent shortage warrants a separate forecast here. Research and recruitment
  // already evaluate the whole year; construction needs to decide what to start now.
  let shortage = eco.food <= 0 || eco.famineStreak > 0;
  let storagePressure = eco.food * 4 >= cap * 3 || eco.lastMonth.spoiled >= population * 10;
  if (!shortage && (eco.food < mouths * 2 || eco.food + 3 * eco.lastMonth.food <= 0)) {
    const projected = projectMusters(eco, field);
    const forecast = foodProjection(projected.eco, world, tick, 3, projected.warriors);
    shortage = forecast.some(stock => stock <= 0);
    storagePressure ||= forecast.some(stock => stock * 4 >= cap * 3);
  }
  // Do not fill waiting places with routine projects: idle orders cost wood, block slots,
  // and add daily queue work. Use the extra places only during a genuine crisis.
  if (queued > 0 && !shortage && plan.burden <= plan.capacity) return eco;
  const needsStone = constrained && eco.stone < buildingDef('shrine').stone * 100;
  // A young independent nation must not spend its last settler wood on routine buildings.
  const reserveWood = eco.provinces.length <= 2 && !shortage && plan.burden < plan.capacity
    && eco.provinces.some(p => controlOf(p) >= 70 && canSendSettlers(eco, [], p.id) === null)
    ? settlerCosts(eco).wood : 0;
  const candidates: Candidate[] = [];
  for (const p of eligible) {
    const slot = p.slots.indexOf(null);
    const local = report(world, p, eco.season);
    const count = (id: BuildingId) => p.slots.filter(s => s?.building === id).length;
    const add = (building: BuildingId, score: number) => {
      if (count(building) < buildingDef(building).maxPerProvince) candidates.push({ province: p.id, slot, building, score: score - (p.pop < MIN_BUILD_POP ? 15 : 0) });
    };
    // Below the shared construction labour threshold ordinary projects would stall indefinitely.
    // A constrained larger nation may still reserve a shrine for a growing settlement.
    if (p.pop < MIN_BUILD_POP && !constrained) continue;
    if (shortage && p.way !== null) add('farm', 100);
    if (constrained && eco.food >= population * FOOD_PER_PERSON * 2) add('shrine', 90);
    if (needsStone) add('quarry', 95);
    if (local.cap > 0 && p.pop * 100 >= local.cap * 85) add('housing', 80);
    if (queued >= crews) continue; // Only urgent recovery projects can fill the two waiting places.
    if (!count('granary')) add('granary', storagePressure ? 75 : 65);
    if (!count('farm') && p.way !== null) add('farm', 60);
    if (!count('shrine')) add('shrine', 40);
    if (!count('sawmill') && eco.wood < 5000 && local.produce.wood > 0) add('sawmill', 30);
  }
  candidates.sort((a, b) => b.score - a.score || a.province - b.province);
  for (const c of candidates) {
    if (reserveWood && eco.wood - constructionPrice(eco, c.building).wood < reserveWood) continue;
    const next = queueBuilding(eco, world, c.province, c.slot, c.building);
    if (typeof next !== 'string') return next;
  }
  return eco;
}
