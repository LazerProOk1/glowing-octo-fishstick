import type { World } from '../sim/world/types';

export const UNKNOWN = 0, EXPLORED = 1, VISIBLE = 2;

function reveal(world: World, vis: Uint8Array, sources: readonly number[]): void {
  for (const id of sources) {
    vis[id] = VISIBLE;
    for (const neighbour of world.provinces[id]?.neighbors ?? []) vis[neighbour] = VISIBLE;
  }
}

/** At the start, the group and all its neighbours are visible. */
export function startVisibility(world: World, group: readonly number[]): Uint8Array {
  const vis = new Uint8Array(world.provinces.length);
  reveal(world, vis, group);
  return vis;
}

/** Both explored and currently visible provinces are known. */
export function isVisible(vis: Uint8Array, id: number): boolean {
  return (vis[id] ?? UNKNOWN) !== UNKNOWN;
}

export function isSeenNow(vis: Uint8Array, id: number): boolean {
  return vis[id] === VISIBLE;
}

/** New array; never returns UNKNOWN for anything previously known. */
/** Scouts on hills or mountains see one ring further. */
function seesFar(world: World, id: number): boolean {
  const biome = world.biomes.find((b) => b.id === world.provinces[id]?.biome);
  return biome?.tags?.some((tag) => tag === 'hill' || tag === 'mountain') ?? false;
}

export function updateVisibility(world: World, prev: Uint8Array, own: readonly number[], eyes: readonly number[]): Uint8Array {
  const next = startVisibility(world, own);
  reveal(world, next, eyes);
  for (const eye of eyes) {
    if (seesFar(world, eye)) reveal(world, next, world.provinces[eye]?.neighbors ?? []);
  }
  for (let id = 0; id < next.length; id++) {
    if (next[id] === UNKNOWN && isVisible(prev, id)) next[id] = EXPLORED;
  }
  return next;
}

export function sameVisibility(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let id = 0; id < a.length; id++) {
    if (a[id] !== b[id]) return false;
  }
  return true;
}
