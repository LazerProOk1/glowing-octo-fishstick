import type { Way } from '../content/biomes/types';
import type { BuildingId } from '../game/buildings';
import { winterness } from '../game/calendar';
import { advanceClock, faster, newClock, setSpeed, slower, SPEEDS, togglePause, type Clock } from '../game/clock';
import { resolveChoice, rollChoice } from '../game/choices';
import { newEconomy, pushEvents, setWay, startBuilding, stepEconomy, type Economy } from '../game/economy';
import { discoverFinds } from '../game/finds';
import { hireScout, newScouts, orderScout, scoutEyes, setScoutAuto, stepScouts } from '../game/scouts';
import { canSendSettlers, sendSettlers, stepSettlers, type Settlers } from '../game/settlers';
import type { GameSave, GameSnapshot } from '../game/save';
import { pickStartGroup } from '../game/start';
import { sameVisibility, startVisibility, updateVisibility } from '../game/visibility';
import type { MapView } from '../render/MapView';
import type { ScoutPath, ScoutToken } from '../render/scoutLayer';
import type { World } from '../sim/world/types';
import { ChoiceModal } from './choiceModal';
import { el } from './dom';
import { EventFeed } from './eventFeed';
import { findMarkers, knownFindNames } from './findModel';
import { GoalsCard } from './goalsCard';
import { loadSave, onPageLeave, persistSnapshot, saveVisibility } from './saveControl';
import { ProvincePanel, provincePanelModel } from './provincePanel';
import { ResourceBar } from './resourceBar';
import { dayFraction, provinceCenter, ScoutPreview, scoutHireError, scoutLift, scoutPosition } from './scoutControl';
import { ScoutPanel } from './scoutPanel';
import { SettlePreview, settleHint, settleTooltip, settlerMarker } from './settlerControl';
import { TopBar } from './topBar';
import { lowerWhenCrowded, stackBarsWhenCrowded } from './barLayout';
import type { ProvinceTooltip } from './tooltip';

// Author 2026-11-21: no flight to the start, the camera is there at once (0 = jump on the first frame).
const FLIGHT_MS = 0;
const PROVINCE_FLIGHT_MS = 600;
type Order = { kind: 'scout'; id: number } | { kind: 'settlers'; home: number };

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
  private readonly goals: GoalsCard;
  private readonly choiceModal: ChoiceModal;
  private readonly preview = new ScoutPreview();
  private readonly settlePreview = new SettlePreview();
  private readonly settleHint = el('div', 'settle-hint ui-panel');
  private clock: Clock | null = null;
  private world: World | null = null;
  private worldKey: string | null = null;
  private eco: Economy | null = null;
  private vis: Uint8Array | null = null;
  private selection: number | null = null;
  private fogOff = false;
  private scouts = newScouts();
  private settlers: Settlers | null = null;
  private order: Order | null = null;
  private hovered: number | null = null;
  private shownFinds: readonly number[] | null = null;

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
    this.settleHint.hidden = true;
    this.settleHint.setAttribute('role', 'status');
    this.bar.element.append(this.settleHint);
    this.resources = new ResourceBar(parent, this.flyToProvince, () => this.selectProvince(null));
    stackBarsWhenCrowded(this.bar.element, [this.resources.element]);
    this.events = new EventFeed(parent);
    this.goals = new GoalsCard(parent);
    lowerWhenCrowded(this.goals.element, this.bar.element);
    this.choiceModal = new ChoiceModal(parent, this.pick);
    this.panel = new ProvincePanel(parent, () => {
      if (this.order?.kind === 'settlers') this.setOrder(null);
      this.selectProvince(null);
    }, this.build, this.hire, this.beginSettling, this.changeWay);
    this.scoutPanel = new ScoutPanel(parent, this.lead, this.toggleScoutAuto);
    onPageLeave(this.autosave);
    this.view.onProvinceClick(this.onProvinceClick);
    this.view.onScoutClick(this.lead);
    this.view.onHover((id) => {
      this.hovered = id;
      if (this.order !== null) this.drawUnits();
    });
    parent.addEventListener('contextmenu', (event) => {
      if (this.order === null) return;
      event.preventDefault();
      this.setOrder(null);
    });
  }

  /**
   * Call right after view.setWorld(world): restores the stored save of this world key (paused), else a
   * 3-province start group, fog from zero, paused clock. Returns the restored tick, null if fresh.
   */
  start(world: World, worldKey: string, fresh = false): number | null {
    const save = fresh ? null : loadSave(worldKey);
    this.worldKey = worldKey;
    this.clearUnits();
    this.world = world;
    this.selectProvince(null);
    this.bar.setVisible(true);
    this.resources.setVisible(true);
    if (save && this.restore(save)) return save.clock.tick;
    const group = pickStartGroup(world);
    this.vis = startVisibility(world, group);
    this.view.setOwnProvinces(group);
    this.view.setVisibility(this.vis);
    this.setFogOff(false);
    const to = this.view.startView(group);
    if (to) this.view.flyTo(to.cell, to.zoom, FLIGHT_MS);
    this.clock = newClock();
    this.view.setWinter(winterness(0));
    this.bar.update(this.clock);
    this.refreshEconomy(discoverFinds(newEconomy(world, group), world, this.vis, 0));
    return null;
  }

  /** The state to store, or null before the game has started. */
  snapshot(): GameSnapshot | null {
    const { worldKey, clock, eco, vis, scouts, settlers } = this;
    if (worldKey === null || !clock || !eco || !vis) return null;
    return { worldKey, clock: { tick: clock.tick, speed: clock.speed }, eco, vis, scouts, settlers };
  }

  /** Puts a saved game in place (paused); false when it does not fit the current world. */
  restore(save: GameSave): boolean {
    const { world } = this;
    const vis = world ? saveVisibility(save, world) : null;
    if (!world || !vis) return false;
    this.vis = vis;
    this.scouts = save.scouts;
    this.settlers = save.settlers;
    const ids = save.eco.provinces.map(({ id }) => id);
    this.view.setOwnProvinces(ids);
    this.view.setVisibility(vis);
    this.setFogOff(false);
    const to = this.view.startView(ids.slice(0, 1));
    if (to) this.view.flyTo(to.cell, to.zoom, FLIGHT_MS);
    const speed = Math.min(Math.max(save.clock.speed, 0), SPEEDS.length - 1);
    this.clock = { ...newClock(), tick: save.clock.tick, speed };
    this.view.setWinter(winterness(save.clock.tick));
    this.bar.update(this.clock);
    this.refreshEconomy(save.eco);
    this.refreshScoutPanel();
    this.drawUnits();
    return true;
  }

  private autosave = (): void => {
    const snapshot = this.snapshot();
    if (snapshot) persistSnapshot(snapshot);
  };

  /** A new world is being built: the old game is gone. */
  reset(): void {
    this.worldKey = null;
    this.clock = null;
    this.world = null;
    this.eco = null;
    this.view.setTowns([]);
    this.events.update([], '');
    this.goals.clear();
    this.choiceModal.clear();
    this.shownFinds = null;
    this.view.setFinds([]);
    this.tooltip.setFinds(new Map());
    this.vis = null;
    this.clearUnits();
    this.bar.setVisible(false);
    this.resources.setVisible(false);
    this.selectProvince(null);
  }

  /** Per frame, real milliseconds. */
  tick(dtMs: number): void {
    const { clock, world, eco, vis, scouts: before, settlers: beforeSettlers } = this;
    if (!clock || !world || !eco || !vis) return;
    const next = advanceClock(clock, dtMs);
    this.clock = next.clock;
    this.bar.update(next.clock);
    this.view.setWinter(winterness(next.clock.tick));

    let updated = eco;
    let visibility = vis;
    for (let i = 1; i <= next.ticks; i++) {
      const tick = clock.tick + i;
      const month = updated.monthsRun;
      updated = stepEconomy(updated, world, tick);
      const count = updated.provinces.length;
      if (this.settlers !== null) {
        const settled = stepSettlers(updated, world, visibility, this.settlers, tick);
        updated = settled.eco;
        this.settlers = settled.group;
      }
      if (this.scouts.list.length > 0) {
        const { scouts, events } = stepScouts(this.scouts, world, visibility, tick);
        this.scouts = scouts;
        updated = pushEvents(updated, events);
      }
      if (this.scouts.list.length > 0 || updated.provinces.length !== count) {
        const seen = updateVisibility(world, visibility, updated.provinces.map(({ id }) => id), scoutEyes(this.scouts));
        if (!sameVisibility(visibility, seen)) updated = discoverFinds(updated, world, seen, tick);
        visibility = seen;
      }
      if (updated.monthsRun !== month) {
        updated = rollChoice(updated, { world, tick, scouts: this.scouts.list.length });
      }
    }
    if (updated.provinces.length !== eco.provinces.length) {
      this.view.setOwnProvinces(updated.provinces.map(({ id }) => id));
    }
    const visibilityChanged = !sameVisibility(vis, visibility);
    if (visibilityChanged) {
      this.vis = visibility;
      this.view.setVisibility(visibility);
      if (!this.fogOff) this.tooltip.setVisibility(visibility);
    }
    if (updated !== eco) this.refreshEconomy(updated);
    const scoutsChanged = this.scouts.list.some((scout, index) => scout !== before.list[index]);
    const moving = next.clock.carryMs !== clock.carryMs
      && (this.settlers !== null || this.scouts.list.some((scout) => scout.next !== null));
    if (scoutsChanged) this.refreshScoutPanel();
    const previewChanged = visibilityChanged && this.order?.kind === 'settlers' && updated === eco;
    if (scoutsChanged || this.settlers !== beforeSettlers || moving || previewChanged) {
      this.drawUnits();
    }
    if (updated.monthsRun !== eco.monthsRun) this.autosave();
  }

  private build = (province: number, slot: number, building: BuildingId): void => {
    const { world, eco } = this;
    if (!world || !eco) return;
    const updated = startBuilding(eco, world, province, slot, building);
    if (typeof updated !== 'string') this.refreshEconomy(updated);
  };

  private changeWay = (province: number, way: Way): void => {
    const { world, eco } = this;
    if (!world || !eco) return;
    const updated = setWay(eco, world, province, way);
    if (typeof updated !== 'string') this.refreshEconomy(updated);
  };

  /** Escape first cancels a pending order, leaving the province panel unchanged. */
  closePanel = (): void => {
    if (this.order !== null) this.setOrder(null);
    else if (!this.resources.closeList()) this.selectProvince(null);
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
    if (!this.world) return;
    this.eco = eco;
    this.view.setTowns(eco.provinces.map(({ id, pop }) => ({ province: id, pop })));
    this.resources.update(eco, this.world, this.clock?.tick ?? 0);
    this.events.update(eco.events, eco.seed);
    this.goals.update(eco, this.world);
    this.syncFinds(eco, this.world);
    this.choiceModal.update(eco, this.world, this.clock?.tick ?? 0);
    if (eco.pending !== null && this.clock && !this.clock.paused) {
      this.clock = { ...this.clock, paused: true };
      this.bar.update(this.clock);
    }
    if (this.selection !== null) this.selectProvince(this.selection);
    if (this.order?.kind === 'settlers') this.drawUnits();
  }

  private syncFinds(eco: Economy, world: World): void {
    if (eco.knownFinds === this.shownFinds) return;
    this.shownFinds = eco.knownFinds;
    this.view.setFinds(findMarkers(world, eco));
    this.tooltip.setFinds(knownFindNames(world, eco));
  }

  private readonly pick = (index: number): void => {
    const { world, eco, clock } = this;
    if (!world || !eco || !clock) return;
    const result = resolveChoice(eco, world, index, clock.tick);
    if (typeof result === 'string') return;
    this.refreshEconomy(result);
    this.autosave();
  };

  private selectProvince(id: number | null): void {
    if (id !== null) this.resources.closeList(); // the list and the card share the left column
    const { world, eco, vis } = this;
    const model = id !== null && world && eco && vis
      ? provincePanelModel(world, eco, vis, id, scoutHireError(eco, this.scouts, id), this.clock?.tick ?? 0)
      : null;
    this.selection = model === null ? null : id;
    this.panel.update(model);
    const home = model?.owned ? this.selection : null;
    this.panel.setSettlerAction(home, home !== null && eco ? canSendSettlers(eco, this.settlers, home) : null);
  }

  private readonly flyToProvince = (id: number): void => {
    const { world } = this;
    if (!world?.provinces[id]) return;
    this.setOrder(null);
    this.selectProvince(id);
    const destination = this.view.startView([id]);
    if (destination) this.view.flyTo(provinceCenter(world, id), destination.zoom, PROVINCE_FLIGHT_MS);
  };

  private readonly hire = (province: number): void => {
    const { clock, eco } = this;
    if (!clock || !eco) return;
    const result = hireScout(eco, this.scouts, province, clock.tick);
    if (typeof result === 'string') return;
    this.scouts = result.scouts;
    this.refreshEconomy(result.eco);
    this.refreshScoutPanel();
    this.drawUnits();
  };

  private readonly lead = (id: number): void => {
    if (this.scouts.list.some((scout) => scout.id === id)) this.setOrder({ kind: 'scout', id });
  };

  private readonly beginSettling = (home: number): void => {
    if (this.eco && canSendSettlers(this.eco, this.settlers, home) === null) this.setOrder({ kind: 'settlers', home });
  };

  private readonly toggleScoutAuto = (id: number): void => {
    const scout = this.scouts.list.find((entry) => entry.id === id);
    if (!scout) return;
    this.scouts = setScoutAuto(this.scouts, scout.id, !scout.auto);
    if (this.order?.kind === 'scout' && this.order.id === id) this.setOrder(null);
    else {
      this.refreshScoutPanel();
      this.drawUnits();
    }
  };

  private readonly onProvinceClick = (id: number | null): void => {
    const { world, order, eco, vis, clock } = this;
    if (order === null) {
      this.selectProvince(id);
      return;
    }
    if (!world || id === null) return;
    if (order.kind === 'settlers') {
      if (!eco || !vis || !clock) return;
      const result = sendSettlers(eco, world, vis, this.settlers, order.home, id, clock.tick);
      if (typeof result === 'string') return;
      this.settlers = result.group;
      this.setOrder(null);
      this.refreshEconomy(result.eco);
      return;
    }
    if (!world.provinces[id]?.isLand) return;
    const scouts = orderScout(this.scouts, world, order.id, id);
    if (scouts) this.scouts = scouts;
    this.setOrder(null);
  };

  private setOrder(order: Order | null): void {
    if (this.order === order) return;
    this.order = order;
    this.view.setOrdering(order !== null, order?.kind === 'settlers');
    if (order?.kind !== 'scout') this.preview.clear();
    if (order?.kind !== 'settlers') this.settlePreview.clear();
    const hint = settleHint(order?.kind === 'settlers' ? order.home : null);
    this.settleHint.textContent = hint;
    this.settleHint.hidden = hint === null;
    this.refreshScoutPanel();
    this.drawUnits();
  }

  private refreshScoutPanel(): void {
    if (this.world) this.scoutPanel.update(this.world, this.scouts, this.order?.kind === 'scout' ? this.order.id : null);
  }

  private clearUnits(): void {
    this.scouts = newScouts();
    this.settlers = null;
    this.order = null;
    this.hovered = null;
    this.preview.clear();
    this.settlePreview.clear();
    this.settleHint.textContent = '';
    this.settleHint.hidden = true;
    this.tooltip.setOrderInfo(null, null);
    this.scoutPanel.clear();
    this.view.setOrdering(false);
    this.view.setScouts([]);
    this.view.setScoutPaths([]);
  }

  private drawUnits(): void {
    const { clock, world, order, hovered, eco, vis, settlers } = this;
    if (!clock || !world) return;
    const fraction = dayFraction(clock);
    const paths: ScoutPath[] = [];
    const tokens: ScoutToken[] = this.scouts.list.map((scout) => {
      const position = scoutPosition(world, scout, fraction);
      const selected = order?.kind === 'scout' && order.id === scout.id;
      if (scout.next !== null) {
        const route = [scout.next, ...scout.path].map((id) => provinceCenter(world, id));
        paths.push({ points: [position, ...route], preview: false });
      }
      if (selected && hovered !== null) {
        const route = this.preview.route(world, scout.province, hovered);
        if (route?.length) paths.push({ points: [position, ...route], preview: true });
      }
      const lift = eco ? scoutLift(world, eco, scout, fraction) : 0;
      return { id: scout.id, ...position, selected, lift };
    });
    if (eco && settlers) {
      const { token, path } = settlerMarker(world, eco, settlers, fraction);
      tokens.push(token);
      if (path) paths.push(path);
    }
    const target = order?.kind === 'settlers' && eco && vis && hovered !== null
      ? this.settlePreview.target(world, eco, vis, settlers, order.home, hovered) : null;
    if (target && 'points' in target) paths.push({ points: target.points, preview: true });
    this.tooltip.setOrderInfo(target ? hovered : null, settleTooltip(target));
    this.view.setScouts(tokens);
    this.view.setScoutPaths(paths);
  }

  private change(f: (c: Clock) => Clock): void {
    if (!this.clock || this.eco?.pending) return;
    const clock = this.clock;
    const next = f(clock);
    const speed = SPEEDS[next.speed] ?? SPEEDS[2];
    this.clock = clock.speed === next.speed ? next : { ...next, carryMs: dayFraction(clock) * 1000 / speed };
    this.bar.update(this.clock);
  }
}
