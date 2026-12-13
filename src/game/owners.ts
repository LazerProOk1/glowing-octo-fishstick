import type { Economy } from './economy';

type Territory = Pick<Economy, 'provinces'>;

/** Territorial ownership is independent of whether the player can see a province. */
export function ownersArray({ eco, tribes, vis }: {
  eco: Territory;
  tribes: readonly { id: number; eco: Territory }[];
  vis: Uint8Array;
}): Int16Array {
  const owners = new Int16Array(vis.length);
  for (const tribe of tribes) {
    for (const { id } of tribe.eco.provinces) owners[id] = tribe.id;
  }
  for (const { id } of eco.provinces) owners[id] = 1;
  return owners;
}

/** 0 for unclaimed/out of bounds, 1 for the player, or the id of a tribe. */
export function ownerOf(owners: Int16Array, provinceId: number): number {
  return owners[provinceId] ?? 0;
}

export interface Ownership {
  /** Shared between calls with the same province lists: read only. */
  owners: Int16Array;
  /** No province appears in two owners' lists, so `owners` names every holder exactly. */
  exclusive: boolean;
}

// Single-entry cache: within a day several steps rebuild ownership from the same (immutable) province lists.
let lastOwnership: { count: number; player: Territory['provinces']; ids: number[]; lists: Territory['provinces'][]; result: Ownership } | null = null;

export function provinceOwnership(
  eco: Territory,
  tribes: readonly { id: number; eco: Territory }[],
  provinceCount: number,
): Ownership {
  const last = lastOwnership;
  if (last && last.count === provinceCount && last.player === eco.provinces && last.lists.length === tribes.length
    && tribes.every((t, i) => last.ids[i] === t.id && last.lists[i] === t.eco.provinces)) return last.result;
  const owners = new Int16Array(provinceCount);
  let exclusive = true;
  for (const tribe of tribes) {
    for (const { id } of tribe.eco.provinces) {
      if (owners[id] !== 0) exclusive = false;
      owners[id] = tribe.id;
    }
  }
  for (const { id } of eco.provinces) {
    if (owners[id] !== 0) exclusive = false;
    owners[id] = 1;
  }
  const result = { owners, exclusive };
  lastOwnership = {
    count: provinceCount, player: eco.provinces, ids: tribes.map(t => t.id), lists: tribes.map(t => t.eco.provinces), result,
  };
  return result;
}
