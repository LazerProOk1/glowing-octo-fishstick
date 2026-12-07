import type { Way } from '../content/biomes/types';
import type { Army } from '../game/armies';
import type { Battle } from '../game/battles';
import type { BuildingId } from '../game/buildings';
import { winterness } from '../game/calendar';
import { advanceClock, faster, newClock, setSpeed, slower, SPEEDS, togglePause, type Clock } from '../game/clock';
import { newEconomy, setWay, startBuilding, type Economy } from '../game/economy';
import { holdFeast } from '../game/feast';
import { discoverFinds } from '../game/finds';
import { hireScout, newScouts, orderScout, setScoutAuto } from '../game/scouts';
import { canSendSettlers, type Settlers } from '../game/settlers';
import type { GameSave, GameSnapshot } from '../game/save';
import { pickStartGroup } from '../game/start';
import { spawnTribes, type Tribe } from '../game/tribes';
import { sameVisibility, startVisibility } from '../game/visibility';
import type { MapView } from '../render/MapView';
import type { World } from '../sim/world/types';
import { ChoiceModal } from './choiceModal';
import { el } from './dom';
import { findMarkers, knownFindNames } from './findModel';
import { loadSave, onPageLeave, persistSnapshot, saveVisibility } from './saveControl';
import { ProvincePanel, provincePanelModel } from './provincePanel';
import { Hud } from './hud';
import type { MenuId } from './menuModel';
import { hideRichTooltip } from './richTooltip';
import { dayFraction, provinceCenter, ScoutPreview, scoutHireError } from './scoutControl';
import { stepDays } from './sessionStep';
import { drawSessionUnits, resetUnitOverlays, trySendSettlers, type Order } from './sessionUnits';
import { SidePanels } from './sidePanels';
import { SettleMode, SettlePreview, settleHint } from './settlerControl';
import { TopBar } from './topBar';
import type { ProvinceTooltip } from './tooltip';
import { sameProvinceIds, syncTribeView, warOwnerIds } from './tribeRender';
import { performChoice, restoreTribes, tribeDiplomacyHandlers } from './tribeSession';
import { TribeWindow } from './tribeWindow';

// Author 2026-11-21: no flight to the start, the camera is there at once (0 = jump on the first frame).
const FLIGHT_MS = 0;
const PROVINCE_FLIGHT_MS = 600;

export interface FlyTarget {
  flyToProvinces?(ids: readonly number[]): void;
}

/** Per-world game state on the main thread; reset drops it before a new world. */
export class GameSession {
  private readonly bar: TopBar;
  private readonly hud: Hud;
  private readonly panel: ProvincePanel;
  private readonly side: SidePanels;
  private readonly choiceModal: ChoiceModal;
  private readonly tribeWindow: TribeWindow;
  private readonly preview = new ScoutPreview();
  private readonly settlePreview = new SettlePreview();
  private readonly settleHint = el('div', 'settle-hint ui-panel');
  private readonly settleMode = new SettleMode(this.settleHint);
  private clock: Clock | null = null;
  private world: World | null = null;
  private worldKey: string | null = null;
  private eco: Economy | null = null;
  private vis: Uint8Array | null = null;
  private selection: number | null = null;
  private fogOff = false;
  private scouts = newScouts();
  private settlers: Settlers[] = [];
  private tribes: Tribe[] = [];
  private armies: Army[] = [];
  private battles: Battle[] = [];
  private mapOwners: Int16Array | null = null;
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
      openTribe: this.openTribe,
      openNeighbours: () => this.side.show('neighbours'),
    });
    this.settleHint.hidden = true;
    this.settleHint.setAttribute('role', 'status');
    this.bar.element.append(this.settleHint);
    this.hud = new Hud(parent, () => this.side.show('chronicle'));
    this.choiceModal = new ChoiceModal(parent, this.pick);
    const diplomacy = tribeDiplomacyHandlers(
      (run) => {
        const result = this.eco && this.world && this.clock ? run(this.eco, this.tribes, this.world, this.clock.tick) : null;
        if (result) this.commitDiplomacy(result);
      },
      this.openTribe,
    );
    this.tribeWindow = new TribeWindow(parent, diplomacy);
    this.panel = new ProvincePanel(parent, () => {
      if (this.order?.kind === 'settlers') this.setOrder(null);
      this.selectProvince(null);
    }, this.build, this.hire, this.beginSettling, this.changeWay, diplomacy);
    this.side = new SidePanels(parent, this.hud.bars, {
      onProvince: this.flyToProvince, onLead: this.lead, onAuto: this.toggleScoutAuto,
      onFeast: this.feast, ...diplomacy, onShowTribe: this.flyToTribe, onOpen: () => this.selectProvince(null),
    });
    onPageLeave(this.autosave);
    this.view.onProvinceClick(this.onProvinceClick);
    this.view.onScoutClick(this.lead);
    this.view.onHover((id) => { this.hovered = id; if (this.order !== null) this.drawUnits(); });
    parent.addEventListener('contextmenu', (e) => { if (this.order !== null) { e.preventDefault(); this.setOrder(null); } });
  }

  /** After view.setWorld, returns the restored tick or null for a fresh start. Starts paused. */
  start(world: World, worldKey: string, fresh = false): number | null {
    const save = fresh ? null : loadSave(worldKey);
    this.worldKey = worldKey;
    this.clearUnits();
    this.world = world;
    this.selectProvince(null);
    this.side.clear();
    this.bar.setVisible(true);
    this.hud.setVisible(true);
    this.side.setVisible(true);
    if (save && this.restore(save)) return save.clock.tick;
    const group = pickStartGroup(world);
    this.tribes = spawnTribes(world, group);
    const vis = startVisibility(world, group);
    this.clock = newClock();
    const eco = discoverFinds(newEconomy(world, group), world, vis, 0);
    this.mountWorld(group, vis, eco, 0, group);
    return null;
  }

  /** The state to store, or null before the game has started. */
  snapshot(): GameSnapshot | null {
    const { worldKey, clock, eco, vis, scouts, settlers, tribes, armies, battles } = this;
    if (worldKey === null || !clock || !eco || !vis) return null;
    return { worldKey, clock: { tick: clock.tick, speed: clock.speed }, eco, vis, scouts, settlers, tribes, armies, battles };
  }

  /** Puts a saved game in place (paused); false when it does not fit the current world. */
  restore(save: GameSave): boolean {
    const { world } = this;
    const vis = world ? saveVisibility(save, world) : null;
    if (!world || !vis) return false;
    const ids = save.eco.provinces.map(({ id }) => id);
    const tribes = restoreTribes(save, world, ids);
    if (tribes === null) return false;
    this.scouts = save.scouts;
    this.settlers = save.settlers;
    this.tribes = tribes;
    this.armies = save.armies;
    this.battles = save.battles;
    const speed = Math.min(Math.max(save.clock.speed, 0), SPEEDS.length - 1);
    this.clock = { ...newClock(), tick: save.clock.tick, speed };
    this.mountWorld(ids, vis, save.eco, save.clock.tick, ids.slice(0, 1));
    this.refreshScoutPanel();
    this.drawUnits();
    return true;
  }

  private mountWorld(ids: readonly number[], vis: Uint8Array, eco: Economy, tick: number, focus: readonly number[]): void {
    this.vis = vis;
    this.view.setOwnProvinces(ids);
    this.view.setVisibility(vis);
    this.setFogOff(false);
    const to = this.view.startView(focus);
    if (to) this.view.flyTo(to.cell, to.zoom, FLIGHT_MS);
    this.view.setWinter(winterness(tick));
    if (this.clock) this.bar.update(this.clock);
    if (this.world) {
      this.mapOwners = syncTribeView(this.view, eco, this.tribes, vis, this.world.params.seed, true, this.tooltip);
    }
    this.refreshEconomy(eco);
  }

  private autosave = (): void => { const s = this.snapshot(); if (s) persistSnapshot(s); };

  /** A new world is being built: the old game is gone. */
  reset(): void {
    this.worldKey = null;
    this.clock = null;
    this.world = null;
    this.eco = null;
    this.view.setTowns([]);
    this.hud.reset();
    this.choiceModal.clear();
    this.tribeWindow.close();
    this.shownFinds = null;
    this.view.setFinds([]);
    this.view.setTribeLabels([]);
    this.view.setWarOwners([]);
    this.tooltip.setFinds(new Map());
    this.tooltip.setTribes([]);
    this.vis = null;
    this.clearUnits();
    this.bar.setVisible(false);
    this.hud.setVisible(false);
    this.side.setVisible(false);
    this.selectProvince(null);
  }

  tick(dtMs: number): void {
    const { clock, world, eco, vis, scouts: before, settlers: beforeSettlers, tribes } = this;
    if (!clock || !world || !eco || !vis) return;
    const next = advanceClock(clock, dtMs);
    this.clock = next.clock;
    this.bar.update(next.clock);
    this.view.setWinter(winterness(next.clock.tick));

    const day = stepDays(
      { eco, vis, scouts: before, settlers: beforeSettlers, tribes, armies: this.armies, battles: this.battles },
      world, clock.tick, next.ticks,
    );
    const { eco: updated, vis: visibility } = day;
    this.scouts = day.scouts;
    this.settlers = day.settlers;
    this.tribes = day.tribes;
    this.armies = day.armies;
    this.battles = day.battles;
    const ownChanged = !sameProvinceIds(eco.provinces, updated.provinces);
    if (ownChanged) this.view.setOwnProvinces(updated.provinces.map(({ id }) => id));
    const visibilityChanged = !sameVisibility(vis, visibility);
    if (visibilityChanged) {
      this.vis = visibility;
      this.view.setVisibility(visibility);
      if (!this.fogOff) this.tooltip.setVisibility(visibility);
    }
    const tribesChanged = this.tribes !== tribes;
    if (ownChanged || visibilityChanged || tribesChanged) {
      this.mapOwners = syncTribeView(this.view, updated, this.tribes, visibility, world.params.seed, this.tribes.length !== tribes.length, this.tooltip);
    }
    if (updated !== eco) this.refreshEconomy(updated);
    else if (tribesChanged) {
      this.side.updateTribes(this.tribes);
      this.bar.updateWars(this.tribes, updated.monthsRun, world.params.seed);
      this.tribeWindow.update(updated, this.tribes, world);
      if (this.selection !== null) this.selectProvince(this.selection);
    }
    const scoutsChanged = this.scouts.list.some((scout, index) => scout !== before.list[index]);
    const moving = next.clock.carryMs !== clock.carryMs
      && (this.settlers.length > 0 || this.scouts.list.some((scout) => scout.next !== null));
    if (scoutsChanged) this.refreshScoutPanel();
    const previewChanged = (visibilityChanged || tribesChanged) && this.order?.kind === 'settlers' && updated === eco;
    if (scoutsChanged || this.settlers !== beforeSettlers || moving || previewChanged) this.drawUnits();
    if (updated.monthsRun !== eco.monthsRun) {
      this.hud.watchScouts(this.scouts, next.clock.tick);
      this.autosave();
    }
  }

  private build = (province: number, slot: number, building: BuildingId): void => {
    if (this.world && this.eco) this.applyEco(startBuilding(this.eco, this.world, province, slot, building));
  };
  private feast = (): void => { if (this.eco) this.applyEco(holdFeast(this.eco)); };
  private changeWay = (province: number, way: Way): void => {
    if (this.world && this.eco) this.applyEco(setWay(this.eco, this.world, province, way));
  };
  private applyEco(result: Economy | string): void { if (typeof result !== 'string') this.refreshEconomy(result); }
  private commitDiplomacy(result: { eco: Economy; tribes: Tribe[] }): void {
    this.tribes = result.tribes;
    this.tooltip.setTribes(this.tribes);
    this.view.setWarOwners(warOwnerIds(this.tribes));
    this.refreshEconomy(result.eco);
    this.autosave();
  }
  private readonly openTribe = (id: number): void => { if (this.eco && this.world) this.tribeWindow.open(id, this.eco, this.tribes, this.world); };

  /** Escape first cancels a pending order, leaving the province panel unchanged. */
  closePanel = (): void => {
    if (this.order !== null) this.setOrder(null);
    else if (this.tribeWindow.close()) return;
    else if (!this.side.close()) this.selectProvince(null);
  };
  toggleMenu = (id: MenuId): void => this.side.toggle(id);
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

  toggleFog(): void { this.setFogOff(!this.fogOff); }

  private refreshEconomy(eco: Economy): void {
    if (!this.world) return;
    this.eco = eco;
    this.view.setTowns(eco.provinces.map(({ id, pop }) => ({ province: id, pop })));
    this.hud.update(eco, this.world, this.clock?.tick ?? 0, this.tribes);
    this.bar.updateWars(this.tribes, eco.monthsRun, this.world.params.seed);
    this.side.updateEconomy(eco, this.world, this.settlers, this.tribes);
    this.tribeWindow.update(eco, this.tribes, this.world);
    if (eco.knownFinds !== this.shownFinds) {
      this.shownFinds = eco.knownFinds;
      this.view.setFinds(findMarkers(this.world, eco));
      this.tooltip.setFinds(knownFindNames(this.world, eco));
    }
    this.choiceModal.update(eco, this.world, this.clock?.tick ?? 0, this.tribes);
    if (eco.pending !== null && this.clock && !this.clock.paused) {
      this.clock = { ...this.clock, paused: true };
      this.bar.update(this.clock);
    }
    if (this.selection !== null) this.selectProvince(this.selection);
    if (this.order?.kind === 'settlers') this.drawUnits();
  }

  private readonly pick = (index: number): void => {
    const { world, eco, clock } = this;
    if (!world || !eco || !clock) return;
    const result = performChoice(eco, this.tribes, world, clock.tick, index);
    if (result) this.commitDiplomacy(result);
  };

  private selectProvince(id: number | null): void {
    if (id !== null) this.side.close(); // the panels and the card share the left column
    const { world, eco, vis } = this;
    const model = id !== null && world && eco && vis
      ? provincePanelModel(world, eco, vis, id, scoutHireError(eco, this.scouts, id), this.clock?.tick ?? 0, this.tribes)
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
    // Author playtest: never zoom on selection; pan only when the province is off screen or under the card.
    this.tooltip.hide();
    hideRichTooltip();
    this.view.reveal(provinceCenter(world, id), PROVINCE_FLIGHT_MS, this.panel.coverRight());
  };

  private readonly flyToTribe = (ids: readonly number[]): void => {
    if (ids.length === 0) return;
    this.setOrder(null);
    this.tooltip.hide();
    hideRichTooltip();
    (this.view as FlyTarget).flyToProvinces?.(ids);
  };

  private readonly hire = (province: number): void => {
    const { clock, eco } = this;
    if (!clock || !eco) return;
    const result = hireScout(eco, this.scouts, province, clock.tick);
    if (typeof result === 'string') return;
    // Author playtest: a new scout explores on its own at once; the player can take the lead in the scout panel.
    this.scouts = setScoutAuto(result.scouts, result.scouts.nextId - 1, true);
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
    const { world, order, eco, vis, clock, tribes } = this;
    if (order === null) {
      this.selectProvince(id);
      return;
    }
    if (!world || id === null) return;
    if (order.kind === 'settlers') {
      if (!eco || !vis || !clock) return;
      const result = trySendSettlers(eco, world, vis, this.settlers, tribes, order.home, id, clock.tick, this.settleMode);
      if (!result) return;
      this.settlers = result.groups;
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
    if (!this.world) return;
    this.side.updateScouts(this.world, this.scouts, this.order?.kind === 'scout' ? this.order.id : null);
    this.hud.watchScouts(this.scouts, this.clock?.tick ?? 0);
  }

  private clearUnits(): void {
    this.scouts = newScouts();
    this.settlers = [];
    this.tribes = [];
    this.armies = [];
    this.battles = [];
    this.mapOwners = null;
    this.order = null;
    this.hovered = null;
    resetUnitOverlays(this.settleHint, this.preview, this.settlePreview, this.view, this.tooltip);
  }

  private drawUnits(): void {
    const { clock, world, order, hovered, eco, vis, settlers } = this;
    if (!clock || !world) return;
    drawSessionUnits({
      clock, world, eco, vis, scouts: this.scouts, settlers, tribes: this.tribes,
      order, hovered, owners: this.mapOwners, preview: this.preview,
      settlePreview: this.settlePreview, settleMode: this.settleMode, view: this.view, tooltip: this.tooltip,
    });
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
