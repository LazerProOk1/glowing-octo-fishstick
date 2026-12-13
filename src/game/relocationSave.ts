import type { World } from '../sim/world/types';
import type { Economy } from './economy';
import type { GameEvent } from './events';
import { DISPLACED_LIMIT, MAX_RELOCATIONS, type RelocationGroup } from './relocation';
import { settlerDays } from './settlers';

type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const positive = (v: unknown): v is number => int(v) && v > 0;
const MAX_PEOPLE = Math.floor(Number.MAX_SAFE_INTEGER / 1000);

function validGroup(v: unknown): v is RelocationGroup {
  if (!obj(v) || !positive(v.id) || !int(v.home) || !int(v.province) || !int(v.target)
    || !Array.isArray(v.path) || !v.path.every(int) || !int(v.daysLeft)
    || !positive(v.people) || !positive(v.initialPeople) || v.people > v.initialPeople || v.initialPeople > MAX_PEOPLE
    || !int(v.foodRemaining) || !int(v.foodCarry) || v.foodCarry >= 30
    || !int(v.attritionCarry) || v.attritionCarry >= 1000
    || !int(v.elapsedDays) || !int(v.displacedDays) || v.displacedDays >= DISPLACED_LIMIT || v.displacedDays > v.elapsedDays) return false;
  if (v.next === null) return v.path.length === 0 && v.daysLeft === 0 && (v.displacedDays > 0 || v.target === v.province);
  if (!int(v.next) || v.daysLeft === 0 || v.displacedDays !== 0) return false;
  const route = [v.province, v.next, ...v.path];
  return route.at(-1) === v.target && new Set(route).size === route.length;
}

/** Missing fields are the empty legacy state. Do not materialize them on load. */
export function validRelocations(eco: Obj): boolean {
  const groups = eco.relocationGroups;
  const next = eco.nextRelocationId;
  if (next !== undefined && !positive(next)) return false;
  if (groups === undefined) return true;
  if (!Array.isArray(groups) || groups.length > MAX_RELOCATIONS || !groups.every(validGroup)) return false;
  if (groups.length === 0) return true;
  return positive(next) && groups.every(g => g.id < next)
    && new Set(groups.map(g => g.id)).size === groups.length
    && new Set(groups.map(g => g.home)).size === groups.length;
}

/** Ownership can change just before saving; the next step replans, not the parser.
 * Land/adjacency and actual movement progress must nevertheless be valid.
 */
export function validRelocationsForWorld(eco: Economy, world: World, tick: number): boolean {
  const land = (id: number) => world.provinces[id]?.isLand === true;
  return (eco.relocationGroups ?? []).every(g => {
    if (!land(g.home) || !land(g.target) || !land(g.province) || g.elapsedDays > tick) return false;
    if (g.next === null) return true;
    if (!land(g.next) || g.daysLeft > settlerDays(world, g.next)) return false;
    let previous = g.province;
    for (const id of [g.next, ...g.path]) {
      if (!land(id) || !world.provinces[previous]?.neighbors.includes(id)) return false;
      previous = id;
    }
    return previous === g.target;
  });
}

export function validRelocationEvent(v: Obj): boolean | undefined {
  const fields = (...names: string[]) => Object.keys(v).every(k => ['kind', 'tick', 'province', ...names].includes(k))
    && int(v.tick) && int(v.province);
  const tribe = () => int(v.tribe) && v.tribe >= 2 && v.tribe <= 255;
  switch (v.kind) {
    case 'relocationStarted':
    case 'relocationRedirected': return fields('target', 'people') && int(v.target) && positive(v.people);
    case 'relocationArrived': return fields('people', 'deaths') && positive(v.people) && int(v.deaths);
    case 'relocationLost': return fields('deaths') && positive(v.deaths);
    case 'relocationRefuge': return fields('tribe', 'people', 'deaths') && tribe() && positive(v.people) && int(v.deaths);
    case 'provinceAbandoned': return fields();
    case 'provinceReleased': return fields('tribe') && tribe();
    default: return undefined;
  }
}
export function relocationEventFits(event: GameEvent, world: World, known: (id: number) => boolean, tick: number): boolean | undefined {
  const land = (id: number) => world.provinces[id]?.isLand === true;
  switch (event.kind) {
    case 'relocationStarted': case 'relocationRedirected':
      return event.tick <= tick && land(event.province) && land(event.target);
    case 'relocationArrived': case 'relocationLost': case 'provinceAbandoned':
      return event.tick <= tick && land(event.province);
    case 'relocationRefuge': case 'provinceReleased':
      return event.tick <= tick && land(event.province) && known(event.tribe);
    default: return undefined;
  }
}
