import type { BuildingId } from '../game/buildings';
import { winterness } from '../game/calendar';
import { advanceClock, faster, newClock, setSpeed, slower, togglePause, type Clock } from '../game/clock';
import { newEconomy, startBuilding, stepEconomy, type Economy } from '../game/economy';
import { pickStartGroup } from '../game/start';
import { startVisibility } from '../game/visibility';
import type { MapView } from '../render/MapView';
import type { World } from '../sim/world/types';
import { EventFeed } from './eventFeed';
import { ProvincePanel, provincePanelModel } from './provincePanel';
import { ResourceBar } from './resourceBar';
import { TopBar } from './topBar';
import { stackBarsWhenCrowded } from './barLayout';
import type { ProvinceTooltip } from './tooltip';

// Author 2026-11-21: no flight to the start, the camera is there at once (0 = jump on the first frame).
const FLIGHT_MS = 0;

/**
 * Per-world game state on the main thread: clock, start group, fog, economy and selection.
 * start() builds all of it from scratch, reset() drops it — nothing survives a new world.
 */
export class GameSession {
  private readonly bar: TopBar;
  private readonly resources: ResourceBar;
  private readonly events: EventFeed;
  private readonly panel: ProvincePanel;
  private clock: Clock | null = null;
  private world: World | null = null;
  private eco: Economy | null = null;
  private vis: Uint8Array | null = null;
  private selection: number | null = null;
  private fogOff = false;

  constructor(
    parent: HTMLElement,
    private readonly view: MapView,
    private readonly tooltip: ProvinceTooltip,
    private readonly onFogOff: (off: boolean) => void,
  ) {
    this.bar = new TopBar(parent, {
      setSpeed: (i) => this.setSpeed(i),
      togglePause: () => this.togglePause(),
    });
    this.resources = new ResourceBar(parent);
    stackBarsWhenCrowded(this.bar.element, [this.resources.element]);
    this.events = new EventFeed(parent);
    this.panel = new ProvincePanel(parent, this.closePanel, this.build);
    this.view.onProvinceClick((id) => this.selectProvince(id));
  }

  /** Call right after view.setWorld(world): 3-province start group, fog from zero, camera flight, paused clock. */
  start(world: World): void {
    const group = pickStartGroup(world);
    this.world = world;
    this.vis = startVisibility(world, group);
    this.closePanel();
    this.view.setOwnProvinces(group);
    this.view.setVisibility(this.vis);
    this.setFogOff(false);
    const to = this.view.startView(group);
    if (to) this.view.flyTo(to.cell, to.zoom, FLIGHT_MS);
    this.clock = newClock();
    this.view.setWinter(winterness(0));
    this.bar.update(this.clock);
    this.bar.setVisible(true);
    this.refreshEconomy(newEconomy(world, group));
    this.resources.setVisible(true);
  }

  /** A new world is being built: the old game is gone. */
  reset(): void {
    this.clock = null;
    this.world = null;
    this.eco = null;
    this.view.setTowns([]);
    this.events.update([], '');
    this.vis = null;
    this.bar.setVisible(false);
    this.resources.setVisible(false);
    this.closePanel();
  }

  /** Per frame, real milliseconds. */
  tick(dtMs: number): void {
    const { clock, world, eco } = this;
    if (!clock || !world || !eco) return;
    const next = advanceClock(clock, dtMs);
    this.clock = next.clock;
    this.bar.update(next.clock);
    this.view.setWinter(winterness(next.clock.tick));

    let updated = eco;
    for (let i = 1; i <= next.ticks; i++) updated = stepEconomy(updated, world, clock.tick + i);
    if (updated !== eco) this.refreshEconomy(updated);
  }

  private build = (province: number, slot: number, building: BuildingId): void => {
    const { world, eco } = this;
    if (!world || !eco) return;
    const updated = startBuilding(eco, world, province, slot, building);
    if (typeof updated !== 'string') this.refreshEconomy(updated);
  };

  closePanel = (): void => this.selectProvince(null);
  togglePause = (): void => this.change(togglePause);
  // Choosing a speed also starts the time (spec 8.1: time runs after Space or a speed button).
  setSpeed = (i: number): void => this.change((c) => ({ ...setSpeed(c, i), paused: false }));
  faster = (): void => this.change((c) => ({ ...faster(c), paused: false }));
  slower = (): void => this.change((c) => ({ ...slower(c), paused: false }));

  /** "No fog": shows the whole world, game visibility is untouched. */
  setFogOff(off: boolean): void {
    this.fogOff = off;
    this.view.setFogEnabled(!off);
    this.tooltip.setVisibility(off ? null : this.vis);
    this.onFogOff(off);
  }

  toggleFog(): void {
    this.setFogOff(!this.fogOff);
  }

  private refreshEconomy(eco: Economy): void {
    this.eco = eco;
    this.view.setTowns(eco.provinces.map(({ id, pop }) => ({ province: id, pop })));
    this.resources.update(eco);
    this.events.update(eco.events, eco.seed);
    if (this.selection !== null) this.selectProvince(this.selection);
  }

  private selectProvince(id: number | null): void {
    const { world, eco, vis } = this;
    const model = id !== null && world && eco && vis ? provincePanelModel(world, eco, vis, id) : null;
    this.selection = model === null ? null : id;
    this.panel.update(model);
  }

  private change(f: (c: Clock) => Clock): void {
    if (!this.clock) return;
    this.clock = f(this.clock);
    this.bar.update(this.clock);
  }
}
