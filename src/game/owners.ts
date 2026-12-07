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
