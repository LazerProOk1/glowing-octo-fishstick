import { MARK_LAND_HIGH, MARK_LAND_MEDIUM, MARK_LAND_LOW, MARK_LAND_DISCONNECTED } from '../render/provinceState';
import type { LandRow } from './landsModel';

/** The administrative overlay never marks neutral or foreign land. */
export function landsMarks(count: number, rows: readonly Pick<LandRow, 'id' | 'control' | 'distance'>[]): Uint8Array {
  const marks = new Uint8Array(count);
  for (const p of rows) marks[p.id] = (p.control >= 70 ? MARK_LAND_HIGH : p.control >= 40 ? MARK_LAND_MEDIUM : MARK_LAND_LOW)
    + (p.distance === null ? MARK_LAND_DISCONNECTED : 0);
  return marks;
}
