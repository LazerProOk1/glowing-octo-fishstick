import { ERAS, isTechId, techDef } from '../../content/technologies';
import { MILESTONES } from './state';

type Obj = Record<string, unknown>;
const isNonnegativeInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const onlyKeys = (v: Obj, keys: readonly string[]): boolean => Object.keys(v).every((key) => keys.includes(key));
const oneOf = (list: readonly string[], v: unknown): boolean => typeof v === 'string' && list.includes(v);
const validTribeId = (v: unknown): boolean => isNonnegativeInt(v) && v >= 2 && v <= 255;

/** Validates a research event from a save; `undefined` when `v` is not a research event. */
export function validResearchEvent(v: Obj): boolean | undefined {
  if (v.kind === 'technologyCompleted') return isNonnegativeInt(v.tick) && isTechId(v.technology) && onlyKeys(v, ['kind', 'tick', 'technology']);
  if (v.kind === 'eraAdvanced') return isNonnegativeInt(v.tick) && isTechId(v.technology) && techDef(v.technology).eraGate !== undefined
    && techDef(v.technology).era === v.era && onlyKeys(v, ['kind', 'tick', 'era', 'technology']);
  if (v.kind === 'knownTribeEraAdvanced') return isNonnegativeInt(v.tick) && validTribeId(v.tribe) && oneOf(ERAS, v.era) && onlyKeys(v, ['kind', 'tick', 'tribe', 'era']);
  if (v.kind === 'researchFocusAvailable') return isNonnegativeInt(v.tick) && oneOf(MILESTONES, v.source) && onlyKeys(v, ['kind', 'tick', 'source']);
  return undefined;
}
