import type { Tribe } from './tribes';
import { migrateArmyEvent } from './occupation';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function relationDefaults(): Pick<Tribe, 'relation' | 'wars' | 'allies' | 'memory' | 'warEnds'> {
  return { relation: 'peace', wars: [], allies: [], memory: [], warEnds: {} };
}

export function migrateV2(eco: unknown): unknown {
  if (!isObj(eco) || !Array.isArray(eco.provinces)) return eco;
  const provinces = eco.provinces.map((p: unknown) => {
    if (!isObj(p)) return p;
    const migrated = { ...p };
    delete migrated.moved;
    return migrated;
  });
  return { ...eco, provinces, unrest: false, lastFeastMonth: -12 };
}
export const migrateToV6Eco = (eco: unknown): unknown => isObj(eco) ? { unrestMonths: 0, pendingContacts: [], ...eco } : eco;
export const migrateToV11Eco = (eco: unknown): unknown => isObj(eco) && Array.isArray(eco.events)
  ? { ...eco, events: eco.events.map(migrateArmyEvent) }
  : eco;
export const migrateToV6Tribe = (tribe: unknown): unknown => isObj(tribe) ? { lastTradeMonth: -99, ...tribe, eco: migrateToV6Eco(tribe.eco) } : tribe;
export const migrateToV8Tribe = (tribe: unknown): unknown => isObj(tribe) ? { ...relationDefaults(), grudge: 0, ...tribe } : tribe;

