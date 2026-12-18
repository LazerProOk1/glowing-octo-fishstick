import type { Way } from '../content/biomes/types';
import type { Army } from '../game/armies';
import type { Battle } from '../game/battles';
import type { BuildingId } from '../game/buildings';
import { winterness } from '../game/calendar';
import { faster, setSpeed, slower, togglePause, type Clock } from '../game/clock';
import { setWay, startBuilding, type Economy } from '../game/economy';
import { holdFeast } from '../game/feast';
import { newScouts, setScoutAuto } from '../game/scouts';
import { canSendSettlers, type Settlers } from '../game/settlers';
import type { GameSave, GameSnapshot } from '../game/save';
import { armyWarriorsByOwner } from '../game/strength';
import type { Tribe } from '../game/tribes';
import type { MapView } from '../render/MapView';
import type { World } from '../sim/world/types';
import type { BattleEndedEvent } from './armyControl';
import { ArmyRender } from './armyRender';
import type { GranaryGuide } from './buildMenu';
import { CampaignSetup } from './campaignSetup';
import type { CampaignProfile, LateCalendar } from '../game/historyPacing';
import { BattleAuto } from './battleAuto';
import { BattleModal } from './battleModal';
import { ChoiceModal } from './choiceModal';
import { el } from './dom';
import { Hud } from './hud';
import type { MenuId } from './menuModel';
import { ProvincePanel, provincePanelModel } from './provincePanel';
import { hideRichTooltip } from './richTooltip';
import { loadSave, onPageLeave, persistSnapshot } from './saveControl';
import { clearSave, protectRejectedSave } from './saveStore';
import { changeClock, hireAutoScout, provinceCenter, scoutHireError } from './scoutControl';
import { SessionOutcome } from './sessionOutcome';
import { endedVictoryContinuation } from './outcomeModel';
import { createCampaign } from './sessionStart';
import { restoreSessionState } from './sessionRestore';
import { stepSessionClock } from './sessionStep';
import { ArmyController, type OrderClickOutcome } from './sessionUnits';
import { applyLandsCommand, type LandsHost } from './sessionLands';
import { bindBuildHost } from './sessionBuild';
import { SessionOrders } from './sessionOrders';
import { mountSessionMap, resetSessionViews, setSessionVisible, syncDiplomacyMap, syncEconomyViews, syncWorldOverlays } from './sessionView';
import { SettlePreview } from './settlerControl';
import { SidePanels } from './sidePanels';
import { TopBar } from './topBar';
import type { ProvinceTooltip } from './tooltip';
import { warOwnerIds } from './tribeRender';
import { performChoice, tribeDiplomacyHandlers } from './tribeSession';
import { TribeWindow } from './tribeWindow';
const PROVINCE_FLIGHT_MS = 600;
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
  private readonly campaign: CampaignSetup;
  readonly armyRender = new ArmyRender(() => this.view);
  private readonly armyCtrl: ArmyController;
  private readonly orders: SessionOrders;
  private readonly departurePreview = new SettlePreview();
  private readonly settleHint = el('div', 'settle-hint ui-panel');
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
  private shownFinds: readonly number[] | null = null;
  constructor(
    parent: HTMLElement, private readonly view: MapView,
    private readonly tooltip: ProvinceTooltip, private readonly onFogOff: (off: boolean) => void,
  ) {
    this.bar = new TopBar(parent, {
      setSpeed: (i) => this.setSpeed(i), togglePause: () => this.togglePause(),
      openTribe: this.openTribe, openNeighbours: () => this.side.show('neighbours'), openResearch: () => this.side.show('technologies'),
    });
    this.settleHint.hidden = true;
    this.settleHint.setAttribute('role', 'status');
    this.bar.element.append(this.settleHint);
    this.hud = new Hud(parent, () => this.side.show('chronicle'), this.openBattle, this.flyToProvince, this.showGranary);
    this.choiceModal = new ChoiceModal(parent, this.pick);
    this.battleModal = new BattleModal(parent);
    const diplomacy = tribeDiplomacyHandlers((run) => {
      const res = this.eco && this.world && this.clock ? run(this.eco, this.tribes, this.world, this.clock.tick, this.armies) : null;
      if (res) this.commitDiplomacy(res);
    }, this.openTribe);
    this.tribeWindow = new TribeWindow(parent, diplomacy);
    this.campaign = new CampaignSetup(parent);
    this.outcomes = new SessionOutcome(parent, {
      context: () => this.eco && this.world && this.clock ? { eco: this.eco, tribes: this.tribes, world: this.world, tick: this.clock.tick, history: this.clock.history } : null,
      pause: () => { if (this.clock) { this.clock = { ...this.clock, paused: true }; this.bar.update(this.clock); } },
      resume: () => this.change((c) => ({ ...c, paused: false })),
      newGame: () => { if (this.world && this.worldKey) this.start(this.world, this.worldKey, true); },
    });
    this.side = new SidePanels(parent, this.hud.bars, {
      onProvince: this.flyToProvince, onHireSite: this.showHire, onLead: this.lead, onAuto: this.toggleScoutAuto,
      lands: this.landsHandlers(), construction: bindBuildHost({
        state: () => this.eco && this.world ? { eco: this.eco, world: this.world, armies: this.armies, tribes: this.tribes } : null,
        selectedProvince: () => this.selection, updateInfo: () => { if (this.orders.order === null) this.tooltip.setOrderInfo(this.orders.hovered, this.side.buildMapInfo(this.orders.hovered)); },
        marks: marks => { this.orders.setLandsMarks(marks); if (this.orders.order === null) this.view.setOrdering(marks !== null, marks !== null); if (!marks) this.tooltip.setOrderInfo(null, null); },
        hover: id => this.view.setHoveredProvince(id), locate: id => { if (this.world) this.view.reveal(provinceCenter(this.world, id), PROVINCE_FLIGHT_MS, this.side.coverRight()); },
      }, eco => { this.refreshEconomy(eco); this.autosave(); }),
      onArmyDefend: (id) => this.armyCtrl.setTask(id, 'defend'), onArmyMarch: (id) => this.armyCtrl.march(id),
      onArmyHome: (id) => this.armyCtrl.setTask(id, 'home'), onArmyDisband: (id) => this.armyCtrl.disband(id),
      onArmyMerge: (province) => this.armyCtrl.merge(province), armySettings: this.hud.threats.settings,
      onArmyShow: this.flyToArmy, onArmyRecruit: (...args) => { this.armyCtrl.recruit(...args); this.autosave(); },
      onArmyCancel: (id) => { this.armyCtrl.cancelMuster(id); this.autosave(); },
      onMusterMap: (on) => { if (on || this.orders.order?.kind === 'recruit') this.orders.set(on ? { kind: 'recruit' } : null); },
      onBattle: this.openBattle, onFeast: this.feast, ...diplomacy,
      onResearch: (research) => { if (this.eco) { this.refreshEconomy({ ...this.eco, research }); this.autosave(); } },
      onShowTribe: this.flyToTribe, onOpen: () => { this.selectProvince(null); },
    });
    this.armyCtrl = new ArmyController({
      getContext: () => this.eco && this.world ? { eco: this.eco, tribes: this.tribes, armies: this.armies, world: this.world } : null,
      getDraw: () => this.clock && this.world ? { clock: this.clock, world: this.world, armies: this.armies, vis: this.vis, tribes: this.tribes, fogOff: this.fogOff } : null,
      getOrder: () => this.orders.order,
      setOrder: (order) => this.orders.set(order),
      setArmies: this.setArmies,
      armyRender: this.armyRender,
      side: this.side,
    });
    this.orders = new SessionOrders(this.settleHint, view, tooltip, {
      state: () => ({ world: this.world, clock: this.clock, eco: this.eco, vis: this.vis, scouts: this.scouts,
        settlers: this.settlers, tribes: this.tribes, armies: this.armies, owners: this.mapOwners }),
      clearArmyHint: () => { this.armyCtrl.marchHint = null; },
      refresh: () => { this.refreshScoutPanel(); this.armyCtrl.refresh(); },
      armyHint: (text) => { this.armyCtrl.marchHint = text; this.armyCtrl.refresh(); },
      drawArmy: () => this.armyCtrl.draw(),
      departureError: (text) => this.panel.showDepartureError(text),
      commit: this.commitOrder, selectMuster: (id) => this.side.selectMusterProvince(id), buildInfo: id => this.side.buildMapInfo(id),
    });
    this.panel = new ProvincePanel(parent, () => {
      if (this.orders.order?.kind === 'settlers') this.orders.set(null); this.selectProvince(null);
    }, this.build, this.hire, this.beginSettling, this.changeWay, diplomacy, this.armyCtrl.recruit,
    (home, target) => {
      if (target === this.selection) this.orders.issue({ kind: 'settlers', home }, target, 'departure');
    });
    onPageLeave(this.autosave);
    this.view.onProvinceClick(this.onProvinceClick);
    this.view.onScoutClick(this.lead);
    this.view.onArmyClick(this.armyCtrl.select);
    this.view.onHover((id) => { this.orders.hovered = id; if (this.orders.order !== null) this.orders.draw(); else if (this.side.open === 'construction') this.tooltip.setOrderInfo(id, this.side.buildMapInfo(id)); });
    this.tooltip.setResolver((x, y) => this.view.provinceAtClient(x, y));
    parent.addEventListener('contextmenu', (e) => { if (this.orders.order !== null) { e.preventDefault(); this.orders.set(null); } });
  }
  /** After view.setWorld, returns the restored tick or null for a fresh start. Starts paused. */
  start(world: World, worldKey: string, fresh = false): number | null {
    // Ignore a restart notice left over from a different world.
    if (fresh && (this.world !== world || this.worldKey !== worldKey)) return null;
    const save = fresh ? null : loadSave(worldKey);
    if (save) {
      this.prepareStart(world, worldKey);
      if (this.restore(save)) return save.clock.tick;
      setSessionVisible(this.bar, this.hud, this.side, false);
    }
    const rejected = fresh ? null : protectRejectedSave(worldKey);
    this.campaign.open((profile, late) => {
      if (fresh) clearSave(worldKey);
      this.beginCampaign(world, worldKey, profile, late);
    }, fresh, rejected);
    return null;
  }
  private prepareStart(world: World, worldKey: string): void {
    this.worldKey = worldKey; this.world = world;
    this.clearUnits(); this.selectProvince(null); this.side.clear();
    setSessionVisible(this.bar, this.hud, this.side, true);
  }
  private beginCampaign(world: World, worldKey: string, profile: CampaignProfile, late: LateCalendar): void {
    this.prepareStart(world, worldKey);
    const { group, tribes, vis, clock, eco } = createCampaign(world, profile, late);
    this.tribes = tribes; this.clock = clock;
    this.outcomes.begin(eco, 0);
    this.mountWorld(group, vis, eco, 0, group);
    this.hud.spring.show(eco, world, this.showHire, this.showGranary);
    this.autosave();
  }
  /** The state to store, or null before the game has started. */
  snapshot(): GameSnapshot | null {
    const { worldKey, clock, eco, vis, scouts, settlers, tribes, armies, battles } = this;
    if (worldKey === null || !clock || !eco || !vis) return null;
    const clockState = { tick: clock.tick, speed: clock.speed };
    return { worldKey, clock: clockState, history: clock.history, eco, vis, scouts, settlers, tribes, armies, battles, ...this.outcomes.state() };
  }
  /** Puts a saved game in place (paused); false when it does not fit the current world. */
  restore(save: GameSave): boolean {
    const restored = this.world ? restoreSessionState(save, this.world) : null;
    if (!restored) return false;
    const { day, clock } = restored;
    const ids = day.eco.provinces.map(p => p.id);
    this.scouts = day.scouts; this.settlers = day.settlers;
    this.tribes = day.tribes; this.armies = day.armies; this.battles = day.battles;
    this.battleAuto.markSeen(day.eco.events);
    this.clock = clock;
    this.outcomes.begin(save.eco, clock.tick, save);
    this.mountWorld(ids, day.vis, day.eco, clock.tick, ids.slice(0, 1));
    this.refreshScoutPanel();
    this.armyCtrl.refresh();
    this.orders.draw();
    this.outcomes.showFinishedCampaign();
    return true;
  }
  private mountWorld(ids: readonly number[], vis: Uint8Array, eco: Economy, tick: number, focus: readonly number[]): void {
    this.vis = vis;
    this.mapOwners = mountSessionMap(this.view, this.tooltip, this.bar, {
      ids, vis, eco, tick, focus, clock: this.clock, world: this.world, tribes: this.tribes, owners: this.mapOwners,
    }, () => this.setFogOff(false));
    this.refreshEconomy(eco);
  }
  private autosave = (): void => { const s = this.snapshot(); if (s) persistSnapshot(s); };
  /** A new world is being built: the old game is gone. */
  reset(): void {
    // Changing only the URL hash does not emit pagehide; preserve the outgoing world first.
    this.autosave();
    this.campaign.clear();
    this.worldKey = null; this.clock = null; this.world = null; this.eco = null;
    this.shownFinds = null; this.vis = null;
    this.outcomes.reset();
    resetSessionViews(this.view, this.tooltip, this.hud, this.choiceModal, this.battleModal, this.tribeWindow);
    this.clearUnits();
    setSessionVisible(this.bar, this.hud, this.side, false);
    this.selectProvince(null);
  }
  tick(dtMs: number): void {
    if (this.campaign.isOpen) return;
    const { clock, world, eco, vis, scouts: before, settlers: beforeSettlers, tribes, armies: beforeArmies } = this;
    if (!clock || !world || !eco || !vis) return;
    const monitor = this.hud.threats.monitor;
    const lostAfterVictory = (homeCount: number): boolean =>
      eco.provinces.length > 0 && endedVictoryContinuation(this.outcomes.outcome, homeCount);
    const { day, clock: stepped } = stepSessionClock(
      { eco, vis, scouts: before, settlers: beforeSettlers, tribes, armies: beforeArmies, battles: this.battles, ...this.outcomes.state() },
      world, clock, dtMs, (state, tick) => monitor.check(state, world, tick) || state.eco.pending !== null
        || (this.outcomes.outcome === null && state.outcome !== null) || lostAfterVictory(state.eco.provinces.length),
    );
    this.clock = stepped;
    this.bar.update(stepped); this.side.updateHistory(stepped.history);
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
      this.hud.updateGoals(updated, world, this.mapOwners ?? undefined, this.settlers);
      this.side.updateTribes(this.tribes, this.mapOwners ?? undefined, this.settlers);
      this.bar.updateWars(this.tribes, updated.monthsRun, world.params.seed);
      this.tribeWindow.update(updated, this.tribes, world, this.armies, this.clock?.tick ?? 0);
      if (this.selection !== null) this.selectProvince(this.selection);
    }
    if (updated === eco && stepped.tick !== clock.tick) { this.hud.threats.update(updated.seed); this.side.updateLands(); }
    const scoutsChanged = this.scouts.list.length !== before.list.length || this.scouts.list.some((scout, index) => scout !== before.list[index]);
    const armiesChanged = this.armies !== beforeArmies;
    const moving = stepped.carryMs !== clock.carryMs
      && (this.settlers.length > 0 || this.scouts.list.some((scout) => scout.next !== null) || updated.relocationGroups?.some(group => group.next !== null));
    if (scoutsChanged) this.refreshScoutPanel();
    if (armiesChanged) {
      this.armyCtrl.refresh();
      if (updated === eco) {
        const warriors = armyWarriorsByOwner(this.armies).get(1) ?? 0;
        if (warriors !== (armyWarriorsByOwner(beforeArmies).get(1) ?? 0)) {
          this.hud.updateStocks(updated, world, stepped.tick, warriors, this.settlers);
          if (this.selection !== null) this.selectProvince(this.selection);
        }
        if (!synced.tribesChanged) this.tribeWindow.update(updated, this.tribes, world, this.armies, this.clock?.tick ?? 0);
      }
    }
    const previewChanged = (synced.visChanged || synced.tribesChanged) && this.orders.order?.kind === 'settlers' && updated === eco;
    if (scoutsChanged || moving || previewChanged) this.orders.draw(); else this.orders.syncTravel();
    this.armyCtrl.draw();
    this.outcomes.update(day.stats, day.outcome);
    if (lostAfterVictory(updated.provinces.length)) this.outcomes.showFinishedCampaign();
    this.battleAuto.update(eco.events, updated.events, (battle) => { if (!this.outcomes.isOpen) this.openBattle(battle); });
    if (updated.monthsRun !== eco.monthsRun) { this.hud.watchScouts(this.scouts, stepped.tick, stepped.history); this.autosave(); }
  }
  private build = (province: number, slot: number, building: BuildingId): void => {
    if (this.world && this.eco) this.applyEco(startBuilding(this.eco, this.world, province, slot, building));
  };
  private feast = (): void => { if (this.eco) this.applyEco(holdFeast(this.eco)); };
  private changeWay = (province: number, way: Way): void => {
    if (this.world && this.eco) this.applyEco(setWay(this.eco, this.world, province, way));
  };
  private applyEco(result: Economy | string): void { if (typeof result !== 'string') this.refreshEconomy(result); }
  private landsHandlers(): LandsHost {
    const state = () => this.eco && this.world && this.clock ? { eco: this.eco, world: this.world, tick: this.clock.tick, tribes: this.tribes, settlers: this.settlers, armies: this.armies, battles: this.battles } : null;
    return { state, command: action => { const current = state(); if (!current) return null;
      const result = applyLandsCommand(current, action); if (typeof result === 'string') return result;
      this.settlers = [...result.settlers]; this.commitDiplomacy(result); this.orders.draw(); return null; }, route: ids => this.orders.setLandsRoute(ids), marks: marks => this.orders.setLandsMarks(marks), pause: () => this.change(c => ({ ...c, paused: true })) };
  }
  private commitDiplomacy(result: { eco: Economy; tribes: Tribe[] }): void {
    const before = this.tribes; this.tribes = result.tribes;
    ({ owners: this.mapOwners, vis: this.vis } = syncDiplomacyMap(this.view, this.tooltip, {
      eco: this.eco, world: this.world, vis: this.vis, scouts: this.scouts, tribes: this.tribes, before, fogOff: this.fogOff, owners: this.mapOwners,
    }, result.eco));
    this.tooltip.setTribes(this.tribes); this.view.setWarOwners(warOwnerIds(this.tribes));
    this.refreshEconomy(result.eco);
    this.autosave();
  }
  private readonly openTribe = (id: number): void => {
    if (this.eco && this.world) this.tribeWindow.open(id, this.eco, this.tribes, this.world, this.armies, this.clock?.tick ?? 0);
  };
  private readonly openBattle = (event: BattleEndedEvent): void => {
    if (this.eco) this.battleModal.open(event, this.eco.seed, this.tribes, this.eco.fallenTribes, this.clock?.history);
  };
  /** Escape first cancels a pending order, leaving the province panel unchanged. */
  closePanel = (): void => {
    if (this.orders.order !== null) this.orders.set(null);
    else if (this.battleModal.close()) return;
    else if (this.tribeWindow.close()) return;
    else if (this.side.closeLandsDialog() || this.side.closeBuildConfirm()) return;
    else if (!this.side.close(true)) this.selectProvince(null);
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
    const musterChanged = this.eco?.musterOrders !== eco.musterOrders;
    this.eco = eco;
    const synced = syncEconomyViews(
      { view: this.view, hud: this.hud, bar: this.bar, side: this.side, tribeWindow: this.tribeWindow,
        choiceModal: this.choiceModal, tooltip: this.tooltip, alertVisibility: this.vis },
      eco, this.world, this.clock, this.settlers, this.tribes, this.shownFinds, this.armies,
    );
    this.shownFinds = synced.shownFinds;
    this.clock = synced.clock;
    if (this.selection !== null) this.selectProvince(this.selection);
    if (this.orders.order?.kind === 'settlers' || this.orders.order?.kind === 'recruit' || musterChanged) this.orders.draw();
  }
  private readonly pick = (index: number): void => {
    if (!this.world || !this.eco || !this.clock) return;
    const result = performChoice(this.eco, this.tribes, this.world, this.clock.tick, index, undefined, this.armies);
    if (result) this.commitDiplomacy(result);
  };
  private selectProvince(id: number | null): void {
    this.hud.spring.hide();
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
  private readonly showHire = (id: number): void => { this.flyToProvince(id); this.panel.focusHire(); };
  private readonly showGranary = (guide: GranaryGuide): void => {
    this.side.showGranary(guide.province, guide.kind === 'working');
    if (this.world) this.view.reveal(provinceCenter(this.world, guide.province), PROVINCE_FLIGHT_MS, this.side.coverRight());
  };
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
  private quietMap(): void { this.orders.set(null); this.tooltip.hide(); hideRichTooltip(); }
  private readonly hire = (province: number): void => {
    const result = this.clock && this.eco ? hireAutoScout(this.eco, this.scouts, province, this.clock.tick) : null;
    if (!result) return;
    this.scouts = result.scouts;
    this.refreshEconomy(result.eco);
    this.refreshScoutPanel();
    this.orders.draw();
  };
  private readonly lead = (id: number): void => {
    if (!this.scouts.list.some((scout) => scout.id === id)) return;
    if (this.side.open === 'construction') this.side.close(); this.orders.lead(id);
  };
  private readonly beginSettling = (home: number): void => {
    if (this.eco && canSendSettlers(this.eco, this.settlers, home) === null) this.orders.set({ kind: 'settlers', home });
  };
  private readonly toggleScoutAuto = (id: number): void => {
    const scout = this.scouts.list.find((entry) => entry.id === id);
    if (!scout) return;
    this.scouts = setScoutAuto(this.scouts, scout.id, !scout.auto);
    if (this.orders.order?.kind === 'scout' && this.orders.order.id === id) this.orders.set(null);
    else { this.refreshScoutPanel(); this.orders.draw(); }
  };
  private readonly onProvinceClick = (id: number | null): void => {
    if (this.side.open === 'construction' && this.orders.order === null) { if (id !== null) this.side.selectBuildProvince(id); return; }
    if (this.orders.order === null) this.selectProvince(id);
    else if (id !== null) this.orders.issue(this.orders.order, id);
  };
  private commitOrder = (outcome: Extract<OrderClickOutcome, { kind: 'done' }>): void => {
    if (outcome.scouts) this.scouts = outcome.scouts;
    if (outcome.settlers) this.settlers = outcome.settlers;
    if (outcome.armies) this.setArmies(outcome.armies);
    this.orders.set(null);
    if (outcome.eco) this.refreshEconomy(outcome.eco);
    this.orders.syncTravel();
  };
  private readonly setArmies = (armies: Army[], eco?: Economy): void => {
    this.armies = armies;
    if (eco) this.refreshEconomy(eco);
    else if (this.eco && this.world && this.vis && this.clock) {
      const state = { eco: this.eco, vis: this.vis, tribes: this.tribes, armies };
      const clock = this.hud.threats.sync(state, this.world, this.clock);
      if (clock !== this.clock) { this.clock = clock; this.bar.update(clock); }
    }
  };
  private refreshScoutPanel(): void {
    if (!this.world) return;
    this.side.updateScouts(this.world, this.scouts, this.orders.order?.kind === 'scout' ? this.orders.order.id : null);
    this.hud.watchScouts(this.scouts, this.clock?.tick ?? 0, this.clock?.history);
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
    this.mapOwners = null; this.orders.reset();
    this.armyRender.clear();
  }
  private change(f: (c: Clock) => Clock): void {
    if (!this.clock || this.eco?.pending || this.outcomes.isOpen) return;
    this.clock = changeClock(this.clock, f);
    if (!this.clock.paused) this.hud.spring.hide();
    this.bar.update(this.clock);
  }
}
