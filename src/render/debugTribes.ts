// Dev-only (import.meta.env.DEV): fake tribes around the camera to check the political wash and
// tribe names before the game model drives them. window.__debugTribes(revealFog?) in the console.
import type { World } from '../sim/world/types';
import type { MapView } from './MapView';
import type { TribeLabel } from './tribeLabelLayer';
import { TRIBE_COLOURS } from './tribeColours';

const NAMES = ['Velgory', 'Suveki', 'Tarkhany', 'Mer'];

/** 4 tribes of 3–9 connected land provinces near (cx, cy), avoiding `own`; owner ids 2..5. */
export function fakeTribes(world: World, cx: number, cy: number, own: ReadonlySet<number>): { owners: Uint8Array; labels: TribeLabel[] } {
  const owners = new Uint8Array(world.provinces.length);
  for (const id of own) owners[id] = 1;
  const land = world.provinces.filter((p) => p.isLand && !own.has(p.id));
  const dist = (p: { center: { x: number; y: number } }): number => Math.hypot(p.center.x - cx, p.center.y - cy);
  land.sort((a, b) => dist(a) - dist(b));
  const labels: TribeLabel[] = [];
  for (let t = 0; t < NAMES.length; t++) {
    const seed = land.find((p) => owners[p.id] === 0 && p.neighbors.every((n) => owners[n] === 0) && dist(p) > 12 + 10 * t);
    if (!seed) break;
    const owner = t + 2;
    const size = 3 + ((t * 5) % 7);
    const got = [seed.id];
    owners[seed.id] = owner;
    for (let i = 0; i < got.length && got.length < size; i++) {
      for (const n of world.provinces[got[i]!]?.neighbors ?? []) {
        const q = world.provinces[n];
        if (got.length >= size || !q?.isLand || owners[n] !== 0) continue;
        owners[n] = owner;
        got.push(n);
      }
    }
    labels.push({ name: NAMES[t]!, provinces: got, colour: TRIBE_COLOURS[t]! });
  }
  return { owners, labels };
}

/** Installs window.__debugTribes(reveal = true): fake tribes around the camera; reveal turns the fog off. */
export function installTribeDebug(view: MapView, world: () => World | null, own: () => readonly number[]): void {
  Object.assign(window, {
    __debugTribes: (reveal = true): unknown => {
      const w = world();
      if (!w) return null;
      const { owners, labels } = fakeTribes(w, view.camera.x, view.camera.y, new Set(own()));
      view.setOwnerColours([0, 0, ...TRIBE_COLOURS]);
      view.setProvinceOwners(owners);
      view.setWarOwners([2]);
      view.setTribeLabels(labels);
      view.setTribeTowns(labels.flatMap((l) => l.provinces.map((province, i) => ({ province, pop: [100, 250, 500][i % 3]!, colour: l.colour }))));
      if (reveal) view.setFogEnabled(false);
      return { zoom: view.camera.zoom, full: 90 / Math.sqrt((w.w * w.h) / w.provinces.length), labels: labels.map((l) => l.provinces.length) };
    },
  });
}
