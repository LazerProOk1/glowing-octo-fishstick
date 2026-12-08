// Dev-only (import.meta.env.DEV): fake armies around the camera to check figures, badges, the order
// arrow, a battle marker and an occupation ring. window.__debugArmies() in the console.
import type { World } from '../sim/world/types';
import type { ArmyViewLike } from './armyLayer';
import { installTribeDebug } from './debugTribes';
import type { MapView } from './MapView';
import { MAP_COLORS, hexColor } from './palette';
import { TRIBE_COLOURS } from './tribeColours';
import { tribeTownInk } from './tribeTownLayer';

/** Ink per owner as the session passes it: player colour, tribes darkened like their towns. */
export function debugArmyInk(owner: number): number {
  return owner === 1 ? hexColor(MAP_COLORS.player) : tribeTownInk(TRIBE_COLOURS[(owner - 2) % TRIBE_COLOURS.length] ?? 0x808080);
}

/** Six armies on the land provinces nearest (cx, cy): marching, battle (2 vs 1), occupying, a stack of two. */
export function fakeArmies(world: World, cx: number, cy: number): { views: ArmyViewLike[]; path: number[] } {
  const land = world.provinces.filter((p) => p.isLand);
  land.sort((a, b) => Math.hypot(a.center.x - cx, a.center.y - cy) - Math.hypot(b.center.x - cx, b.center.y - cy));
  const [a, b, c, d] = land.map((p) => p.id);
  if (a === undefined || b === undefined || c === undefined || d === undefined) return { views: [], path: [] };
  const far = land[Math.min(land.length - 1, 12)]?.id ?? d;
  const army = (id: number, owner: number, province: number, warriors: number, extra: Partial<ArmyViewLike> = {}): ArmyViewLike => ({
    id, owner, province, warriors, path: [], progress: 0, battle: null, occupyProgress: 0, ...extra,
  });
  const path = [b, far];
  return {
    views: [
      army(1, 1, a, 30, { path, progress: 0.45 }),
      army(2, 1, c, 20, { battle: 1 }),
      army(3, 2, c, 25, { battle: 1 }),
      army(4, 3, d, 10, { occupyProgress: 0.6 }),
      army(5, 1, b, 10),
      army(6, 4, b, 120),
    ],
    path,
  };
}

/** Installs window.__debugTribes (see debugTribes.ts) and window.__debugArmies(): fake armies, army 1 selected. */
export function installMapDebug(view: MapView, world: () => World | null, own: () => readonly number[]): void {
  installTribeDebug(view, world, own);
  Object.assign(window, {
    __debugArmies: (): unknown => {
      const w = world();
      if (!w) return null;
      const { views, path } = fakeArmies(w, view.camera.x, view.camera.y);
      view.setArmies(views, debugArmyInk, 1);
      view.setArmyPath(path);
      return views.map(({ id, province }) => ({ id, province }));
    },
  });
}
