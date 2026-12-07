import type { Economy } from '../game/economy';
import { ownersArray } from '../game/owners';
import type { Tribe } from '../game/tribes';
import { isVisible } from '../game/visibility';
import { tribeColour } from '../render/tribeColours';
import type { TribeLabel } from '../render/tribeLabelLayer';
import type { TribeTown } from '../render/tribeTownLayer';
import { tribeDisplayName } from './tribeSession';

export interface TribeRenderTarget {
  setOwnerColours(colours: readonly number[]): void;
  setProvinceOwners(owners: ArrayLike<number>): void;
  setTribeLabels(labels: readonly TribeLabel[]): void;
  setTribeTowns?(towns: readonly TribeTown[]): void;
  setWarOwners?(ownerIds: readonly number[]): void;
}

export interface TribeTooltipTarget {
  setTribes(tribes: readonly Tribe[]): void;
}

type Territory = Pick<Economy, 'provinces'>;

/** Owners array masked by exploration fog: unexplored tribe provinces stay 0 until seen. */
export function visibleOwners(
  eco: Territory,
  tribes: readonly { id: number; eco: Territory }[],
  vis: Uint8Array,
): Int16Array {
  const owners = ownersArray({ eco, tribes, vis });
  for (let id = 0; id < owners.length; id++) {
    if ((owners[id] ?? 0) >= 2 && !isVisible(vis, id)) owners[id] = 0;
  }
  return owners;
}

/** 0xRRGGBB palette colours indexed by owner id (0 and 1 unused, 2..255 by tribe.id). */
export function ownerColours(tribes: readonly Pick<Tribe, 'id' | 'colour'>[]): number[] {
  let maxId = 1;
  for (const tribe of tribes) {
    if (tribe.id > maxId && tribe.id < 256) maxId = tribe.id;
  }
  const colours = new Array<number>(maxId + 1).fill(0);
  for (const tribe of tribes) {
    if (tribe.id >= 2 && tribe.id < 256) colours[tribe.id] = tribeColour(tribe.colour);
  }
  return colours;
}

/** Map labels for met tribes only, centred on their explored provinces. */
export function metTribeLabels(
  tribes: readonly Tribe[],
  vis: Uint8Array,
  seed: string,
): TribeLabel[] {
  const labels: TribeLabel[] = [];
  for (const tribe of tribes) {
    if (!tribe.met) continue;
    const provinces = tribe.eco.provinces.map(({ id }) => id).filter((id) => isVisible(vis, id));
    if (provinces.length === 0) continue;
    labels.push({
      name: tribeDisplayName(tribe, seed),
      provinces,
      colour: tribeColour(tribe.colour),
    });
  }
  return labels;
}

export function tribeColourHex(colour: number): string {
  return `#${tribeColour(colour).toString(16).padStart(6, '0')}`;
}

export function sameProvinceIds(
  a: readonly { id: number }[],
  b: readonly { id: number }[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.id !== b[i]?.id) return false;
  }
  return true;
}

export function warOwnerIds(tribes: readonly Pick<Tribe, 'id' | 'relation'>[]): number[] {
  return tribes.filter((tribe) => tribe.relation === 'war').map(({ id }) => id);
}

export function syncTribeView(
  view: TribeRenderTarget,
  eco: Territory,
  tribes: readonly Tribe[],
  vis: Uint8Array,
  seed: string,
  syncColours: boolean,
  tooltip?: TribeTooltipTarget,
): Int16Array {
  const owners = visibleOwners(eco, tribes, vis);
  if (syncColours) view.setOwnerColours(ownerColours(tribes));
  view.setProvinceOwners(owners);
  view.setTribeLabels(metTribeLabels(tribes, vis, seed));
  view.setTribeTowns?.(tribes.flatMap((t) => t.eco.provinces.filter(({ id }) => isVisible(vis, id)).map(({ id, pop }) => ({ province: id, pop, colour: tribeColour(t.colour) }))));
  view.setWarOwners?.(warOwnerIds(tribes));
  tooltip?.setTribes(tribes);
  return owners;
}
