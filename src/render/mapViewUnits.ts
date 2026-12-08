import type { Container } from 'pixi.js';
import type { World } from '../sim/world/types';
import type { Camera } from './camera';
import { ArmyLayer, type ArmyViewLike } from './armyLayer';
import { FindLayer } from './findLayer';
import { ScoutLayer } from './scoutLayer';
import { TownLayer } from './townLayer';
import { TribeLabelLayer } from './tribeLabelLayer';
import { TribeTownLayer, type TribeTown } from './tribeTownLayer';

export type { ArmyViewLike } from './armyLayer';
export type { FindMarker } from './findLayer';
export type { ScoutPath, ScoutToken } from './scoutLayer';
export type { TribeLabel } from './tribeLabelLayer';
export type { TribeTown } from './tribeTownLayer';

/** Towns, tribe names, finds, scouts and armies over the map: MapView owns one and forwards calls. */
export class MapUnits {
  readonly towns = new TownLayer();
  readonly tribeTowns = new TribeTownLayer();
  readonly tribeLabels = new TribeLabelLayer();
  readonly finds = new FindLayer();
  readonly scouts = new ScoutLayer();
  readonly armies = new ArmyLayer();
  private readonly armyClicks = new Set<(id: number) => void>();
  private readonly scoutClicks = new Set<(id: number) => void>();
  private world: World | null = null;
  /** The player's provinces (kept for the dev debug hooks). */
  ownIds: readonly number[] = [];
  private lastTowns: readonly { province: number; pop: number }[] = [];
  private lastTribeTowns: readonly TribeTown[] = [];

  /** Adds the layers to `root` in draw order, with the province labels between towns and markers. */
  mount(root: Container, labels: Container): void {
    root.addChild(this.tribeTowns.container, this.towns.container, this.tribeLabels.container, labels,
      this.finds.container, this.armies.container, this.scouts.container);
  }

  setWorld(world: World): void {
    this.world = world;
    this.lastTowns = [];
    this.lastTribeTowns = [];
    this.towns.setTowns(null, []);
    this.tribeTowns.setTowns(null, []);
    this.tribeLabels.setWorld(world);
    this.scouts.clear();
    this.armies.clear();
  }

  setOwnProvinces(own: readonly number[]): void {
    this.tribeLabels.setOwnProvinces(own);
    this.ownIds = own;
    this.resyncTowns();
  }

  /** Ownership changed (capture): icons follow at once, without waiting for the next economy / tribe sync. */
  private resyncTowns(): void {
    const own = new Set(this.ownIds);
    const known = new Set(this.lastTowns.map((t) => t.province));
    const pop = new Map(this.lastTribeTowns.map((t) => [t.province, t.pop]));
    const towns = [
      ...this.lastTowns.filter((t) => own.has(t.province)),
      ...this.ownIds.filter((id) => !known.has(id)).map((id) => ({ province: id, pop: pop.get(id) ?? 0 })),
    ];
    this.setTowns(towns);
    this.setTribeTowns(this.lastTribeTowns.filter((t) => !own.has(t.province)));
  }

  armyAt(p: { x: number; y: number }, zoom: number): number | null { return this.armies.hit(p.x, p.y, zoom); }

  setTowns(towns: readonly { province: number; pop: number }[]): void {
    this.lastTowns = towns;
    this.towns.setTowns(this.world, towns);
  }

  setTribeTowns(towns: readonly TribeTown[]): void {
    this.lastTribeTowns = towns;
    this.tribeTowns.setTowns(this.world, towns);
  }

  /**
   * Army figures in owner ink (`colours(owner)` = 0xRRGGBB). Fog: the caller passes AI armies only on
   * provinces VISIBLE right now (see src/ui/armyRender.ts).
   */
  setArmies(views: readonly ArmyViewLike[], colours: (owner: number) => number, selectedId: number | null): void {
    if (this.world) this.armies.set(this.world, views, colours, selectedId);
  }

  setArmyPath(path: readonly number[] | null): void {
    if (this.world) this.armies.setPath(this.world, path);
  }

  onArmyClick(cb: (id: number) => void): () => void {
    this.armyClicks.add(cb);
    return () => this.armyClicks.delete(cb);
  }

  onScoutClick(cb: (id: number) => void): () => void {
    this.scoutClicks.add(cb);
    return () => this.scoutClicks.delete(cb);
  }

  /** Routes a click at a world point to an army or scout; false when none is hit. */
  click(p: { x: number; y: number }, zoom: number): boolean {
    const army = this.armies.hit(p.x, p.y, zoom);
    if (army !== null && this.armyClicks.size > 0) {
      for (const cb of this.armyClicks) cb(army);
      return true;
    }
    const scout = this.scouts.hit(p.x, p.y, zoom);
    if (scout === null) return false;
    for (const cb of this.scoutClicks) cb(scout);
    return true;
  }

  tick(dtMs: number): void { this.armies.tick(dtMs); }

  sync(cam: Camera, width: number, height: number): void {
    const { x, y, zoom } = cam;
    for (const layer of [this.towns, this.tribeTowns, this.finds, this.armies, this.scouts]) {
      layer.container.scale.set(zoom);
      layer.container.position.set(width / 2 - x * zoom, height / 2 - y * zoom);
      layer.update(zoom);
    }
    this.tribeLabels.sync(cam, width, height);
  }

  destroy(): void {
    this.armyClicks.clear();
    this.scoutClicks.clear();
    this.towns.destroy();
    this.tribeTowns.destroy();
    this.tribeLabels.destroy();
    this.scouts.destroy();
    this.armies.destroy();
    this.finds.destroy();
    this.world = null;
  }
}
