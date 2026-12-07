import type { BuildingId } from '../game/buildings';
import { winterness } from '../game/calendar';
import { advanceClock, faster, newClock, setSpeed, slower, SPEEDS, togglePause, type Clock } from '../game/clock';
import { newEconomy, pushEvents, startBuilding, stepEconomy, type Economy } from '../game/economy';
import { hireScout, newScouts, orderScout, scoutEyes, setScoutAuto, stepScouts } from '../game/scouts';
import { pickStartGroup } from '../game/start';
import { sameVisibility, startVisibility, updateVisibility } from '../game/visibility';
import type { MapView } from '../render/MapView';
import type { World } from '../sim/world/types';
import { EventFeed } from './eventFeed';
import { ProvincePanel, provincePanelModel } from './provincePanel';
import { ResourceBar } from './resourceBar';
import { dayFraction, provinceCenter, ScoutPreview, scoutHireError, scoutLift, scoutPosition } from './scoutControl';
import { ScoutPanel } from './scoutPanel';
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
  private readonly scoutPanel: ScoutPanel;
  private readonly preview = new ScoutPreview();
  private clock: Clock | null = null;
  private world: World | null = null;
  private eco: Economy | null = null;
  private vis: Uint8Array | null = null;
  private selection: number | null = null;
  private fogOff = false;
  private scouts = newScouts();
  private ordering: number | null = null;
  private hovered: number | null = null;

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
    this.panel = new ProvincePanel(parent, () => this.selectProvince(null), this.build, this.hire);
    this.scoutPanel = new ScoutPanel(parent, this.lead, this.toggleScoutAuto);
    this.view.onProvinceClick(this.onProvinceClick);
    this.view.onScoutClick(this.lead);
    this.view.onHover((id) => {
      this.hovered = id;
      if (this.ordering !== null) this.drawScouts();
    });
    parent.addEventListener('contextmenu', (event) => {
      if (this.ordering === null) return;
      event.preventDefault();
      this.setOrdering(null);
    });
  }

  /** Call right after view.setWorld(world): 3-province start group, fog from zero, camera flight, paused clock. */
  start(world: World): void {
    const group = pickStartGroup(world);
    this.clearScouts();
    this.world = world;
    this.vis = startVisibility(world, group);
    this.selectProvince(null);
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
    this.clearScouts();
    this.bar.setVisible(false);
    this.resources.setVisible(false);
    this.closePanel();
  }

  /** Per frame, real milliseconds. */
  tick(dtMs: number): void {
    const { clock, world, eco, vis, scouts: before } = this;
    if (!clock || !world || !eco || !vis) return;
    const next = advanceClock(clock, dtMs);
    this.clock = next.clock;
    this.bar.update(next.clock);
    this.view.setWinter(winterness(next.clock.tick));

    let updated = eco;
    let visibility = vis;
    for (let i = 1; i <= next.ticks; i++) {
      const tick = clock.tick + i;
      updated = stepEconomy(updated, world, tick);
      if (this.scouts.list.length === 0) continue;
      const { scouts, events } = stepScouts(this.scouts, world, visibility, tick);
      this.scouts = scouts;
      updated = pushEvents(updated, events);
      visibility = updateVisibility(world, visibility, updated.provinces.map(({ id }) => id), scoutEyes(scouts));
    }
    if (!sameVisibility(vis, visibility)) {
      this.vis = visibility;
      this.view.setVisibility(visibility);
      if (!this.fogOff) this.tooltip.setVisibility(visibility);
    }
    if (updated !== eco) this.refreshEconomy(updated);
    if (this.scouts.list.length > 0) {
      const changed = this.scouts.list.some((scout, index) => scout !== before.list[index]);
      const moving = next.clock.carryMs !== clock.carryMs && this.scouts.list.some((scout) => scout.next !== null);
      if (changed) this.refreshScoutPanel();
      if (changed || moving) this.drawScouts();
    }
  }

  private build = (province: number, slot: number, building: BuildingId): void => {
    const { world, eco } = this;
    if (!world || !eco) return;
    const updated = startBuilding(eco, world, province, slot, building);
    if (typeof updated !== 'string') this.refreshEconomy(updated);
  };

  /** Escape first cancels a pending order, leaving the province panel unchanged. */
  closePanel = (): void => {
    if (this.ordering !== null) this.setOrdering(null);
    else this.selectProvince(null);
  };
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
    const model = id !== null && world && eco && vis
      ? provincePanelModel(world, eco, vis, id, scoutHireError(eco, this.scouts, id))
      : null;
    this.selection = model === null ? null : id;
    this.panel.update(model);
  }

  private readonly hire = (province: number): void => {
    const { clock, eco } = this;
    if (!clock || !eco) return;
    const result = hireScout(eco, this.scouts, province, clock.tick);
    if (typeof result === 'string') return;
    this.scouts = result.scouts;
    this.refreshEconomy(result.eco);
    this.refreshScoutPanel();
    this.drawScouts();
  };

  private readonly lead = (id: number): void => {
    if (this.scouts.list.some((scout) => scout.id === id)) this.setOrdering(id);
  };

  private readonly toggleScoutAuto = (id: number): void => {
    const scout = this.scouts.list.find((entry) => entry.id === id);
    if (!scout) return;
    this.scouts = setScoutAuto(this.scouts, scout.id, !scout.auto);
    if (this.ordering === id) this.setOrdering(null);
    else {
      this.refreshScoutPanel();
      this.drawScouts();
    }
  };

  private readonly onProvinceClick = (id: number | null): void => {
    const { world, ordering } = this;
    if (ordering === null) {
      this.selectProvince(id);
      return;
    }
    if (!world || id === null || !world.provinces[id]?.isLand) return;
    const scouts = orderScout(this.scouts, world, ordering, id);
    if (scouts) this.scouts = scouts;
    this.setOrdering(null);
  };

  private setOrdering(id: number | null): void {
    if (this.ordering === id) return;
    this.ordering = id;
    this.view.setOrdering(id !== null);
    if (id === null) this.preview.clear();
    this.refreshScoutPanel();
    this.drawScouts();
  }

  private refreshScoutPanel(): void {
    if (this.world) this.scoutPanel.update(this.world, this.scouts, this.ordering);
  }

  private clearScouts(): void {
    this.scouts = newScouts();
    this.ordering = null;
    this.hovered = null;
    this.preview.clear();
    this.scoutPanel.clear();
    this.view.setOrdering(false);
    this.view.setScouts([]);
    this.view.setScoutPaths([]);
  }

  private drawScouts(): void {
    const { clock, world, ordering, hovered } = this;
    if (!clock || !world) return;
    const fraction = dayFraction(clock);
    const paths: { points: { x: number; y: number }[]; preview: boolean }[] = [];
    const tokens = this.scouts.list.map((scout) => {
      const position = scoutPosition(world, scout, fraction);
      const selected = ordering === scout.id;
      if (scout.next !== null) {
        const route = [scout.next, ...scout.path].map((id) => provinceCenter(world, id));
        paths.push({ points: [position, ...route], preview: false });
      }
      if (selected && hovered !== null) {
        const route = this.preview.route(world, scout.province, hovered);
        if (route?.length) paths.push({ points: [position, ...route], preview: true });
      }
      const lift = this.eco ? scoutLift(world, this.eco, scout, fraction) : 0;
      return { id: scout.id, ...position, selected, lift };
    });
    this.view.setScouts(tokens);
    this.view.setScoutPaths(paths);
  }

  private change(f: (c: Clock) => Clock): void {
    if (!this.clock) return;
    const clock = this.clock;
    const next = f(clock);
    const speed = SPEEDS[next.speed] ?? SPEEDS[2];
    this.clock = clock.speed === next.speed ? next : { ...next, carryMs: dayFraction(clock) * 1000 / speed };
    this.bar.update(this.clock);
  }
}
