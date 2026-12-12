import type { Way } from '../content/biomes/types';
import type { Army } from '../game/armies';
import type { Battle } from '../game/battles';
import type { BuildingId } from '../game/buildings';
import { winterness } from '../game/calendar';
import { faster, newClock, setSpeed, slower, SPEEDS, togglePause, type Clock } from '../game/clock';
import { newEconomy, setWay, startBuilding, type Economy } from '../game/economy';
import { holdFeast } from '../game/feast';
import { discoverFinds } from '../game/finds';
import { newScouts, setScoutAuto } from '../game/scouts';
import { canSendSettlers, type Settlers } from '../game/settlers';
import type { GameSave, GameSnapshot } from '../game/save';
import { pickStartGroup } from '../game/start';
import { armyWarriorsByOwner } from '../game/strength';
import { spawnTribes, type Tribe } from '../game/tribes';
import { startVisibility } from '../game/visibility';
import type { MapView } from '../render/MapView';
import type { World } from '../sim/world/types';
import type { BattleEndedEvent } from './armyControl';
import { ArmyRender } from './armyRender';
import { BattleAuto } from './battleAuto';
import { BattleModal } from './battleModal';
import { ChoiceModal } from './choiceModal';
import { el } from './dom';
import { Hud } from './hud';
import type { MenuId } from './menuModel';
import { ProvincePanel, provincePanelModel } from './provincePanel';
import { hideRichTooltip } from './richTooltip';
import { loadSave, onPageLeave, persistSnapshot, saveVisibility } from './saveControl';
import { clearSave } from './saveStore';
import { changeClock, hireAutoScout, provinceCenter, ScoutPreview, scoutHireError } from './scoutControl';
import { SessionOutcome } from './sessionOutcome';
import { stepSessionClock } from './sessionStep';
import {
  ArmyController, drawSessionUnits, orderHintText, resetUnitOverlays, resolveOrderClick, toggleScoutOrder, type Order,
} from './sessionUnits';
import { resetSessionViews, setSessionVisible, syncEconomyViews, syncWorldOverlays } from './sessionView';
import { SettleMode, SettlePreview } from './settlerControl';
import { SidePanels } from './sidePanels';
import { TopBar } from './topBar';
import type { ProvinceTooltip } from './tooltip';
import { syncTribeView, warOwnerIds } from './tribeRender';
import { performChoice, restoreTribes, tribeDiplomacyHandlers } from './tribeSession';
import { TribeWindow } from './tribeWindow';

const FLIGHT_MS = 0, PROVINCE_FLIGHT_MS = 600;

export interface FlyTarget { flyToProvinces?(ids: readonly number[]): void; }

/** Per-world game state on the main thread; reset drops it before a new world. */
export class GameSession {
  private readonly bar: TopBar;
  private readonly hud: Hud;
  private readonly panel: ProvincePanel;
  private readonly side: SidePanels;
  private readonly choiceModal: ChoiceModal;
  private readonly battleModal: BattleModal;
  private readonly battleAuto = new BattleAuto();
  private readonly tribeWindow: TribeWindow;
  private readonly outcomes: SessionOutcome;
  private readonly preview = new ScoutPreview();
  readonly armyRender = new ArmyRender(() => this.view);
  private readonly armyCtrl: ArmyController;
  private readonly settlePreview = new SettlePreview();
  private readonly departurePreview = new SettlePreview();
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
    parent: HTMLElement, private readonly view: MapView,
    private readonly tooltip: ProvinceTooltip, private readonly onFogOff: (off: boolean) => void,
  ) {
    this.bar = new TopBar(parent, {
      setSpeed: (i) => this.setSpeed(i), togglePause: () => this.togglePause(),
      openTribe: this.openTribe, openNeighbours: () => this.side.show('neighbours'),
    });
    this.settleHint.hidden = true;
    this.settleHint.setAttribute('role', 'status');
    this.bar.element.append(this.settleHint);
    this.hud = new Hud(parent, () => this.side.show('chronicle'), this.openBattle, this.flyToProvince, (guide) => {
      this.flyToProvince(guide.province);
      this.panel.showGranary(guide);
    });
    this.choiceModal = new ChoiceModal(parent, this.pick);
    this.battleModal = new BattleModal(parent);
    const diplomacy = tribeDiplomacyHandlers((run) => {
      const res = this.eco && this.world && this.clock ? run(this.eco, this.tribes, this.world, this.clock.tick, this.armies) : null;
      if (res) this.commitDiplomacy(res);
    }, this.openTribe);
    this.tribeWindow = new TribeWindow(parent, diplomacy);
    this.outcomes = new SessionOutcome(parent, {
      context: () => this.eco && this.world && this.clock ? { eco: this.eco, tribes: this.tribes, world: this.world, tick: this.clock.tick } : null,
      pause: () => { if (this.clock) { this.clock = { ...this.clock, paused: true }; this.bar.update(this.clock); } },
      resume: () => this.change((c) => ({ ...c, paused: false })),
      newGame: () => { if (this.world && this.worldKey) { clearSave(this.worldKey); this.start(this.world, this.worldKey, true); } },
    });
    this.side = new SidePanels(parent, this.hud.bars, {
      onProvince: this.flyToProvince, onLead: this.lead, onAuto: this.toggleScoutAuto,
      onArmyDefend: (id) => this.armyCtrl.setTask(id, 'defend'), onArmyMarch: (id) => this.armyCtrl.march(id),
      onArmyHome: (id) => this.armyCtrl.setTask(id, 'home'), onArmyDisband: (id) => this.armyCtrl.disband(id),
      onArmyMerge: (province) => this.armyCtrl.merge(province),
      onArmyShow: this.flyToArmy,
      onBattle: this.openBattle, onFeast: this.feast, ...diplomacy,
      onShowTribe: this.flyToTribe, onOpen: () => this.selectProvince(null),
    });
    this.armyCtrl = new ArmyController({
      getContext: () => this.eco && this.world ? { eco: this.eco, tribes: this.tribes, armies: this.armies, world: this.world } : null,
      getDraw: () => this.clock && this.world ? { clock: this.clock, world: this.world, armies: this.armies, vis: this.vis, tribes: this.tribes, fogOff: this.fogOff } : null,
      getOrder: () => this.order,
      setOrder: (order) => this.setOrder(order),
      setArmies: this.setArmies,
      armyRender: this.armyRender,
      side: this.side,
    });
    this.panel = new ProvincePanel(parent, () => {
      if (this.order?.kind === 'settlers') this.setOrder(null); this.selectProvince(null);
    }, this.build, this.hire, this.beginSettling, this.changeWay, diplomacy, this.armyCtrl.recruit,
    (home, target) => {
      if (target === this.selection) this.issueOrder({ kind: 'settlers', home }, target);
    });
    onPageLeave(this.autosave);
    this.view.onProvinceClick(this.onProvinceClick);
    this.view.onScoutClick(this.lead);
    this.view.onArmyClick(this.armyCtrl.select);
    this.view.onHover((id) => { this.hovered = id; if (this.order !== null) this.drawUnits(); });
    this.tooltip.setResolver((x, y) => this.view.provinceAtClient(x, y));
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
    setSessionVisible(this.bar, this.hud, this.side, true);
    if (save && this.restore(save)) return save.clock.tick;
    const group = pickStartGroup(world);
    this.tribes = spawnTribes(world, group);
    const vis = startVisibility(world, group); this.clock = newClock();
    const eco = discoverFinds(newEconomy(world, group), world, vis, 0);
    this.outcomes.begin(eco, 0);
    this.mountWorld(group, vis, eco, 0, group);
    return null;
  }

  /** The state to store, or null before the game has started. */
  snapshot(): GameSnapshot | null {
    const { worldKey, clock, eco, vis, scouts, settlers, tribes, armies, battles } = this;
    if (worldKey === null || !clock || !eco || !vis) return null;
    const clockState = { tick: clock.tick, speed: clock.speed };
    return { worldKey, clock: clockState, eco, vis, scouts, settlers, tribes, armies, battles, ...this.outcomes.state() };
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
    this.battleAuto.markSeen(save.eco.events);
    const speed = Math.min(Math.max(save.clock.speed, 0), SPEEDS.length - 1);
    this.clock = { ...newClock(), tick: save.clock.tick, speed };
    this.outcomes.begin(save.eco, save.clock.tick, save);
    this.mountWorld(ids, vis, save.eco, save.clock.tick, ids.slice(0, 1));
    this.refreshScoutPanel();
    this.armyCtrl.refresh();
    this.drawUnits();
    return true;
  }

  private mountWorld(ids: readonly number[], vis: Uint8Array, eco: Economy, tick: number, focus: readonly number[]): void {
    this.vis = vis;
    this.view.setOwnProvinces(ids); this.view.setVisibility(vis);
    this.setFogOff(false);
    const to = this.view.startView(focus);
    if (to) this.view.flyTo(to.cell, to.zoom, FLIGHT_MS);
    this.view.setWinter(winterness(tick));
    if (this.clock) this.bar.update(this.clock);
    if (this.world) this.mapOwners = syncTribeView(this.view, eco, this.tribes, vis, this.world.params.seed, true, this.tooltip);
    this.refreshEconomy(eco);
  }

  private autosave = (): void => { const s = this.snapshot(); if (s) persistSnapshot(s); };

  /** A new world is being built: the old game is gone. */
  reset(): void {
    this.worldKey = null; this.clock = null; this.world = null; this.eco = null;
    this.shownFinds = null; this.vis = null;
    this.outcomes.reset();
    resetSessionViews(this.view, this.tooltip, this.hud, this.choiceModal, this.battleModal, this.tribeWindow);
    this.clearUnits();
    setSessionVisible(this.bar, this.hud, this.side, false);
    this.selectProvince(null);
  }

  tick(dtMs: number): void {
    const { clock, world, eco, vis, scouts: before, settlers: beforeSettlers, tribes, armies: beforeArmies } = this;
    if (!clock || !world || !eco || !vis) return;
    const monitor = this.hud.threats.monitor;
    const { day, clock: stepped } = stepSessionClock(
      { eco, vis, scouts: before, settlers: beforeSettlers, tribes, armies: beforeArmies, battles: this.battles, ...this.outcomes.state() },
      world, clock, dtMs, (state, tick) => monitor.check(state, world, tick) || state.eco.pending !== null
        || (this.outcomes.outcome === null && state.outcome !== null),
    );
    this.clock = stepped;
    this.bar.update(stepped);
    this.view.setWinter(winterness(stepped.tick));
    const { eco: updated, vis: visibility } = day;
    this.scouts = day.scouts;
    this.settlers = day.settlers;
    this.tribes = day.tribes;
    this.armies = day.armies;
    this.battles = day.battles;
    const synced = syncWorldOverlays(
      this.view, this.tooltip, world, eco, updated, this.tribes, tribes, vis, visibility, this.fogOff, this.mapOwners,
    );
    this.mapOwners = synced.owners;
    if (synced.visChanged) this.vis = visibility;
    if (updated !== eco) this.refreshEconomy(updated);
    else if (synced.tribesChanged) {
      this.side.updateTribes(this.tribes);
      this.bar.updateWars(this.tribes, updated.monthsRun, world.params.seed);
      this.tribeWindow.update(updated, this.tribes, world, this.armies);
      if (this.selection !== null) this.selectProvince(this.selection);
    }
    if (updated === eco && stepped.tick !== clock.tick) this.hud.threats.update(updated.seed);
    const scoutsChanged = this.scouts.list.some((scout, index) => scout !== before.list[index]);
    const armiesChanged = this.armies !== beforeArmies;
    const moving = stepped.carryMs !== clock.carryMs
      && (this.settlers.length > 0 || this.scouts.list.some((scout) => scout.next !== null));
    if (scoutsChanged) this.refreshScoutPanel();
    if (armiesChanged) {
      this.armyCtrl.refresh();
      if (updated === eco) {
        const warriors = armyWarriorsByOwner(this.armies).get(1) ?? 0;
        if (warriors !== (armyWarriorsByOwner(beforeArmies).get(1) ?? 0)) {
          this.hud.updateStocks(updated, world, stepped.tick, warriors);
          if (this.selection !== null) this.selectProvince(this.selection);
        }
        if (!synced.tribesChanged) this.tribeWindow.update(updated, this.tribes, world, this.armies);
      }
    }
    const previewChanged = (synced.visChanged || synced.tribesChanged) && this.order?.kind === 'settlers' && updated === eco;
    if (scoutsChanged || this.settlers !== beforeSettlers || moving || previewChanged) this.drawUnits();
    this.armyCtrl.draw();
    this.outcomes.update(day.stats, day.outcome);
    this.battleAuto.update(eco.events, updated.events, (battle) => { if (!this.outcomes.isOpen) this.openBattle(battle); });
    if (updated.monthsRun !== eco.monthsRun) { this.hud.watchScouts(this.scouts, stepped.tick); this.autosave(); }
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
  private readonly openTribe = (id: number): void => {
    if (this.eco && this.world) this.tribeWindow.open(id, this.eco, this.tribes, this.world, this.armies);
  };
  private readonly openBattle = (event: BattleEndedEvent): void => {
    if (this.eco) this.battleModal.open(event, this.eco.seed, this.tribes, this.eco.fallenTribes);
  };

  /** Escape first cancels a pending order, leaving the province panel unchanged. */
  closePanel = (): void => {
    if (this.order !== null) this.setOrder(null);
    else if (this.battleModal.close()) return;
    else if (this.tribeWindow.close()) return;
    else if (!this.side.close()) this.selectProvince(null);
  };
  toggleMenu = (id: MenuId): void => this.side.toggle(id);
  togglePause = (): void => this.change(togglePause);
  setSpeed = (i: number): void => this.change((c) => ({ ...setSpeed(c, i), paused: false }));
  faster = (): void => this.change((c) => ({ ...faster(c), paused: false }));
  slower = (): void => this.change((c) => ({ ...slower(c), paused: false }));

  setFogOff(off: boolean): void {
    this.fogOff = off; this.view.setFogEnabled(!off);
    this.tooltip.setVisibility(off ? null : this.vis);
    this.onFogOff(off);
  }
  toggleFog(): void { this.setFogOff(!this.fogOff); }

  private refreshEconomy(eco: Economy): void {
    if (!this.world) return;
    this.eco = eco;
    const synced = syncEconomyViews(
      { view: this.view, hud: this.hud, bar: this.bar, side: this.side, tribeWindow: this.tribeWindow,
        choiceModal: this.choiceModal, tooltip: this.tooltip, alertVisibility: this.vis },
      eco, this.world, this.clock, this.settlers, this.tribes, this.shownFinds, this.armies,
    );
    this.shownFinds = synced.shownFinds;
    this.clock = synced.clock;
    if (this.selection !== null) this.selectProvince(this.selection);
    if (this.order?.kind === 'settlers') this.drawUnits();
  }

  private readonly pick = (index: number): void => {
    if (!this.world || !this.eco || !this.clock) return;
    const result = performChoice(this.eco, this.tribes, this.world, this.clock.tick, index, undefined, this.armies);
    if (result) this.commitDiplomacy(result);
  };

  private selectProvince(id: number | null): void {
    if (id !== null) this.side.close();
    const { world, eco, vis } = this;
    const model = id !== null && world && eco && vis
      ? provincePanelModel(world, eco, vis, id, scoutHireError(eco, this.scouts, id), this.clock?.tick ?? 0,
        this.tribes, this.armies, this.settlers, this.departurePreview)
      : null;
    this.selection = model === null ? null : id;
    this.panel.update(model);
    const home = model?.owned ? this.selection : null;
    this.panel.setSettlerAction(home, home !== null && eco ? canSendSettlers(eco, this.settlers, home) : null);
  }

  selectArmy = (id: number): void => this.armyCtrl.select(id);

  private readonly flyToProvince = (id: number): void => {
    if (!this.world?.provinces[id]) return;
    this.quietMap();
    this.selectProvince(id);
    this.view.reveal(provinceCenter(this.world, id), PROVINCE_FLIGHT_MS, this.panel.coverRight());
  };
  private readonly flyToArmy = (id: number): void => {
    const army = this.armies.find((entry) => entry.owner === 1 && entry.id === id);
    if (army && this.world) { this.quietMap(); this.view.reveal(provinceCenter(this.world, army.province), PROVINCE_FLIGHT_MS, this.panel.coverRight()); }
  };
  private readonly flyToTribe = (ids: readonly number[]): void => {
    if (ids.length > 0) { this.quietMap(); (this.view as FlyTarget).flyToProvinces?.(ids); }
  };
  private quietMap(): void { this.setOrder(null); this.tooltip.hide(); hideRichTooltip(); }

  private readonly hire = (province: number): void => {
    const result = this.clock && this.eco ? hireAutoScout(this.eco, this.scouts, province, this.clock.tick) : null;
    if (!result) return;
    this.scouts = result.scouts;
    this.refreshEconomy(result.eco);
    this.refreshScoutPanel();
    this.drawUnits();
  };

  private readonly lead = (id: number): void => {
    if (!this.scouts.list.some((scout) => scout.id === id)) return;
    this.setOrder(toggleScoutOrder(this.order, id));
  };

  private readonly beginSettling = (home: number): void => {
    if (this.eco && canSendSettlers(this.eco, this.settlers, home) === null) this.setOrder({ kind: 'settlers', home });
  };

  private readonly toggleScoutAuto = (id: number): void => {
    const scout = this.scouts.list.find((entry) => entry.id === id);
    if (!scout) return;
    this.scouts = setScoutAuto(this.scouts, scout.id, !scout.auto);
    if (this.order?.kind === 'scout' && this.order.id === id) this.setOrder(null);
    else { this.refreshScoutPanel(); this.drawUnits(); }
  };

  private readonly onProvinceClick = (id: number | null): void => {
    if (this.order === null) this.selectProvince(id);
    else if (id !== null) this.issueOrder(this.order, id);
  };

  private issueOrder(order: Order, target: number): void {
    const { world, eco, vis, clock, tribes } = this;
    if (!world) return;
    const outcome = resolveOrderClick({
      order, target, world, eco, vis, clock, scouts: this.scouts,
      settlers: this.settlers, tribes, armies: this.armies, settleMode: this.settleMode,
    });
    if (outcome.kind === 'ignore') return;
    if (outcome.kind === 'hint') { this.applyArmyHint(outcome.text); return; }
    if (outcome.kind === 'settleReject') {
      this.panel.showDepartureError(outcome.text);
      return;
    }
    this.panel.showDepartureError(null);
    if (outcome.scouts) this.scouts = outcome.scouts;
    if (outcome.settlers) this.settlers = outcome.settlers;
    if (outcome.armies) this.setArmies(outcome.armies);
    this.setOrder(null);
    if (outcome.eco) this.refreshEconomy(outcome.eco);
  }

  private applyArmyHint(text: string): void {
    this.armyCtrl.marchHint = text;
    this.settleHint.textContent = text;
    this.settleHint.hidden = false;
    this.armyCtrl.refresh();
  }

  private readonly setArmies = (armies: Army[], eco?: Economy): void => {
    this.armies = armies;
    if (eco) this.refreshEconomy(eco);
    else if (this.eco && this.world && this.vis && this.clock) {
      const state = { eco: this.eco, vis: this.vis, tribes: this.tribes, armies };
      const clock = this.hud.threats.sync(state, this.world, this.clock);
      if (clock !== this.clock) { this.clock = clock; this.bar.update(clock); }
    }
  };

  private setOrder(order: Order | null): void {
    if (this.order === order) return;
    this.settleMode.clearTimer();
    this.order = order;
    this.armyCtrl.marchHint = null;
    this.view.setOrdering(order !== null, order?.kind === 'settlers' || order?.kind === 'army');
    if (order?.kind !== 'scout') this.preview.clear();
    if (order?.kind !== 'settlers') this.settlePreview.clear();
    const hint = orderHintText(order, this.scouts);
    this.settleHint.textContent = hint;
    this.settleHint.hidden = hint === null;
    this.refreshScoutPanel();
    this.armyCtrl.refresh();
    this.drawUnits();
    this.armyCtrl.draw();
  }

  private refreshScoutPanel(): void {
    if (!this.world) return;
    this.side.updateScouts(this.world, this.scouts, this.order?.kind === 'scout' ? this.order.id : null);
    this.hud.watchScouts(this.scouts, this.clock?.tick ?? 0);
  }

  private clearUnits(): void {
    this.hud.threats.reset();
    this.departurePreview.clear();
    this.scouts = newScouts();
    this.settlers = [];
    this.tribes = [];
    this.armies = [];
    this.battles = [];
    this.armyCtrl.marchHint = null;
    this.battleAuto.reset();
    this.mapOwners = null;
    this.order = null;
    this.hovered = null;
    this.settleMode.clearTimer();
    resetUnitOverlays(this.settleHint, this.preview, this.settlePreview, this.view, this.tooltip);
    this.armyRender.clear();
  }

  private drawUnits(): void {
    const { clock, world, order, hovered, eco, vis, settlers } = this;
    if (!clock || !world) return;
    const hint = drawSessionUnits({
      clock, world, eco, vis, scouts: this.scouts, settlers, tribes: this.tribes, armies: this.armies,
      order, hovered, owners: this.mapOwners, preview: this.preview,
      settlePreview: this.settlePreview, settleMode: this.settleMode, view: this.view, tooltip: this.tooltip,
    });
    if (order?.kind === 'army') this.applyArmyHint(hint ?? orderHintText(order) ?? '');
  }

  private change(f: (c: Clock) => Clock): void {
    if (!this.clock || this.eco?.pending || this.outcomes.isOpen) return;
    this.clock = changeClock(this.clock, f);
    this.bar.update(this.clock);
  }
}
