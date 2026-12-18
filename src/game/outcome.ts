import { capitalOf } from './governance';
import type { World } from '../sim/world/types';
import type { Economy } from './economy';
import { totalPop } from './economy';
import { relocationPeople } from './manpower';
import { SUBDUE_TRIBUTE_MONTHS } from './relations';
import { pickStartGroup } from './start';
import { spawnTribes, type Tribe } from './tribes';

export type VictoryReason = 'land' | 'subdued';
export type DefeatReason = 'noLand' | 'scattered';
export type GameOutcome =
  | { kind: 'victory'; reason: VictoryReason }
  | { kind: 'defeat'; reason: DefeatReason };

export const VICTORY_LAND_TARGET = 500;
export const VICTORY_MIN_RIVALS = 2;
export const DEFEAT_MIN_POP = 20;

export interface VictoryProgress {
  /** Own land provinces ÷ all land provinces on the player's landmass, in ‰ (0..1000). */
  landShare: number;
  /** Target land share in ‰ (500 = 50 %). */
  landTarget: number;
  /** Own land provinces on the player's landmass. */
  ownLand: number;
  /** Total land provinces on the player's landmass. */
  totalLand: number;
  /** First own province id on the player's landmass, or null when the player owns no land. */
  landmassCore: number | null;
  /** Original rivals (active and fallen) on the player's landmass; no later splinters. */
  rivalsOnLandmass: number;
  /** Original rivals destroyed or credited with the required tribute payments. */
  rivalsSubdued: number;
}

export interface OutcomeState {
  eco: Economy;
  tribes?: readonly Tribe[];
  world: World;
}

// A landmass depends only on the world's land graph: memoised per world and start (read only).
const landmasses = new WeakMap<World, { provinces: World['provinces']; byStart: Map<number, ReadonlySet<number>> }>();

function landmassOf(world: World, startId: number): ReadonlySet<number> {
  let memo = landmasses.get(world);
  if (!memo || memo.provinces !== world.provinces) landmasses.set(world, memo = { provinces: world.provinces, byStart: new Map() });
  let known = memo.byStart.get(startId);
  if (!known) memo.byStart.set(startId, known = floodLand(world, startId));
  return known;
}

function floodLand(world: World, startId: number): Set<number> {
  const seen = new Set<number>();
  if (!world.provinces[startId]?.isLand) return seen;
  seen.add(startId);
  const queue = [startId];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    for (const neighbor of world.provinces[id]?.neighbors ?? []) {
      if (seen.has(neighbor) || !world.provinces[neighbor]?.isLand) continue;
      seen.add(neighbor);
      queue.push(neighbor);
    }
  }
  return seen;
}

/** Own provinces needed before the land share counts at all. */
export const MIN_OWN_LAND = 15;

export function victoryProgress(state: OutcomeState): VictoryProgress {
  const { eco, tribes = [], world } = state;
  const first = capitalOf(eco);
  if (first === undefined) {
    return {
      landShare: 0,
      landTarget: VICTORY_LAND_TARGET,
      ownLand: 0,
      totalLand: 0,
      landmassCore: null,
      rivalsOnLandmass: 0,
      rivalsSubdued: 0,
    };
  }
  const landmass = landmassOf(world, first);
  let ownLand = 0;
  for (const { id } of eco.provinces) {
    if (landmass.has(id)) ownLand += 1;
  }
  // Share of the landmass's settled land (own + every tribe's), so a huge continent stays winnable:
  // the player wins by holding as much as all rivals there combined, with a floor of MIN_OWN_LAND.
  let totalLand = ownLand;
  for (const tribe of tribes) {
    for (const { id } of tribe.eco.provinces) if (landmass.has(id)) totalLand += 1;
  }
  const landShare = totalLand > 0 ? Math.floor(ownLand * 1000 / totalLand) : 0;

  let rivalsOnLandmass = 0;
  let rivalsSubdued = 0;
  const activeIds = new Set<number>();
  for (const tribe of tribes) {
    activeIds.add(tribe.id);
    // Released/seceded tribes have a parent and no independent ethnonym. Marriage sets kin
    // on original named tribes too, so kin alone must never remove an original rival.
    if (tribe.parent != null || (tribe.kin && tribe.name === null)) continue;
    if (!tribe.eco.provinces.some(({ id }) => landmass.has(id))) continue;
    rivalsOnLandmass += 1;
    if (
      tribe.relation !== 'war'
      && tribe.tribute?.payer !== 'player'
      && (tribe.tributeMonths ?? 0) >= SUBDUE_TRIBUTE_MONTHS
    ) {
      rivalsSubdued += 1;
    }
  }

  let spawnedById: Map<number, Tribe> | null = null;
  for (const fallen of eco.fallenTribes ?? []) {
    // Occupation preserves the null ethnonym of splinters in fallenTribes; this also
    // works for old saves and avoids counting the same released land after conquest.
    if (activeIds.has(fallen.id) || fallen.name === null) continue;
    let onLandmass = false;
    if (fallen.origin !== undefined) {
      onLandmass = landmass.has(fallen.origin);
    } else {
      if (spawnedById === null) {
        const spawned = spawnTribes(world, pickStartGroup(world));
        spawnedById = new Map(spawned.map((tribe) => [tribe.id, tribe]));
      }
      const initial = spawnedById.get(fallen.id);
      onLandmass = initial ? initial.eco.provinces.some(({ id }) => landmass.has(id)) : false;
    }
    if (onLandmass) {
      rivalsOnLandmass += 1;
      rivalsSubdued += 1;
    }
  }

  return {
    landShare,
    landTarget: VICTORY_LAND_TARGET,
    ownLand,
    totalLand,
    landmassCore: first,
    rivalsOnLandmass,
    rivalsSubdued,
  };
}

export function gameOutcome(state: OutcomeState): GameOutcome | null {
  const { eco } = state;
  if (eco.provinces.length === 0) return { kind: 'defeat', reason: 'noLand' };
  if (totalPop(eco) + relocationPeople(eco) < DEFEAT_MIN_POP) return { kind: 'defeat', reason: 'scattered' };
  const progress = victoryProgress(state);
  if (progress.ownLand >= MIN_OWN_LAND && progress.landShare >= progress.landTarget) return { kind: 'victory', reason: 'land' };
  if (progress.rivalsOnLandmass >= VICTORY_MIN_RIVALS && progress.rivalsSubdued === progress.rivalsOnLandmass) {
    return { kind: 'victory', reason: 'subdued' };
  }
  return null;
}

const VICTORY_REASONS = ['land', 'subdued'] as const;
const DEFEAT_REASONS = ['noLand', 'scattered'] as const;

export function validOutcome(v: unknown): v is GameOutcome | null {
  if (v === null) return true;
  if (typeof v !== 'object' || Array.isArray(v)) return false;
  const obj = v as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== 2 || !keys.includes('kind') || !keys.includes('reason')) return false;
  if (obj.kind === 'victory') return typeof obj.reason === 'string' && (VICTORY_REASONS as readonly string[]).includes(obj.reason);
  if (obj.kind === 'defeat') return typeof obj.reason === 'string' && (DEFEAT_REASONS as readonly string[]).includes(obj.reason);
  return false;
}

export function validOutcomeEvent(v: Record<string, unknown>): boolean {
  const keys = Object.keys(v);
  if (keys.length !== 3 || !keys.includes('kind') || !keys.includes('tick') || !keys.includes('reason')) return false;
  if (typeof v.tick !== 'number' || !Number.isSafeInteger(v.tick) || v.tick < 0) return false;
  if (v.kind === 'victory') return typeof v.reason === 'string' && (VICTORY_REASONS as readonly string[]).includes(v.reason);
  if (v.kind === 'defeat') return typeof v.reason === 'string' && (DEFEAT_REASONS as readonly string[]).includes(v.reason);
  return false;
}
