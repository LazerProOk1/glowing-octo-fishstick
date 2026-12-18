import type { Army } from '../game/armies';
import type { GiftKind, TradeGet } from '../game/diplomacy';
import type { Economy } from '../game/economy';
import type { GameEvent } from '../game/events';
import { centuryMarkers, type HistoryState } from '../game/history';
import type { Scouts } from '../game/scouts';
import type { Settlers } from '../game/settlers';
import type { Tribe } from '../game/tribes';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import type { BattleEndedEvent } from './armyControl';
import type { ArmyPanelHandlers } from './armyPanel';
import { LandsWindow, type LandsHandlers } from './landsWindow';
import { MilitaryWindow } from './militaryWindow';
import { ConstructionWindow } from './constructionWindow';
import type { BuildHost } from './sessionBuild';
import { ChroniclePanel } from './chroniclePanel';
import { goalsSummary } from './chronicleModel';
import { el } from './dom';
import { JournalPanel } from './journalPanel';
import { MENU_ITEMS, menuBadges, unreadCount, type MenuId } from './menuModel';
import { unseenTribeCount } from './neighboursModel';
import { NeighboursPanel } from './neighboursPanel';
import { ProvinceListPanel } from './provinceListPanel';
import { hideRichTooltip } from './richTooltip';
import { ScoutPanel } from './scoutPanel';
import { ResearchPanel } from './researchPanel';
import { ResearchNotice } from './researchNotice';
import { researchOf } from '../game/tech/integration';
import type { ResearchState } from '../game/tech/state';
import { followBar, SideMenu } from './sideMenu';
import './sidePanels.css';

export interface SidePanelHandlers {
  onProvince(id: number): void;
  onHireSite?(id: number): void;
  lands?: Omit<LandsHandlers, 'close' | 'showMap'>;
  construction?: BuildHost;
  onLead(id: number): void;
  onAuto(id: number): void;
  /** Extra block shown at the bottom of the armies panel (threat pause preferences). */
  armySettings?: HTMLElement;
  onArmyRecruit?(province: number, size: number, confirmed: boolean): void;
  onArmyCancel?(id: number): void;
  onMusterMap?(on: boolean): void;
  onArmyDefend?(id: number): void;
  onArmyMarch?(id: number): void;
  onArmyHome?(id: number): void;
  onArmyDisband?(id: number): void;
  onArmyMerge?(province: number): void;
  onArmyShow?(id: number): void;
  onBattle?(event: BattleEndedEvent): void;
  onFeast(): void;
  onResearch?(state: ResearchState): void;
  onGift(tribeId: number, kind: GiftKind): void;
  onTrade(tribeId: number, get: TradeGet): void;
  onShowTribe?(ids: readonly number[]): void;
  onOpenTribe?(tribeId: number): void;
  /** A panel is about to open: the province card must give the slot up. */
  onOpen(): void;
}

/**
 * The left column: the menu buttons and the one panel slot they share (the province card uses the
 * same slot, see GameSession). Opening a panel closes the other; the same button toggles it.
 */
export class SidePanels {
  private readonly menu: SideMenu;
  private readonly root = el('section', 'side-panel ui-panel');
  private readonly title = el('h2', 'side-panel__title ui-title');
  private readonly sections = new Map<MenuId, HTMLElement>();
  private readonly list: ProvinceListPanel;
  private readonly scouts: ScoutPanel;
  private readonly armiesPanel: MilitaryWindow;
  private tick = 0;
  private readonly neighbours: NeighboursPanel;
  private readonly chronicle: ChroniclePanel;
  private readonly journal: JournalPanel;
  private readonly research: ResearchPanel;
  private readonly researchNotice: ResearchNotice;
  private readonly lands: LandsWindow;
  private readonly construction: ConstructionWindow;
  private opened: MenuId | null = null;
  private data: {
    eco: Economy;
    world: World;
    settlers: readonly Settlers[];
    owners?: Int16Array;
  } | null = null;
  private tribes: readonly Tribe[] = [];
  private history?: HistoryState;
  private armyList: readonly Army[] = [];
  private orderingArmyId: number | null = null;
  private selectedArmyId: number | null = null;
  private armyMarchHint: string | null = null;
  private scoutCount = 0;
  /** Last event the player has seen in the journal; undefined until the first update of a game. */
  private seen: GameEvent | null | undefined;
  /** Met tribe IDs the player has already seen; undefined until the first tribe update of a game. */
  private seenTribes: Set<number> | undefined;

  constructor(parent: HTMLElement, bars: readonly HTMLElement[], private readonly handlers: SidePanelHandlers) {
    this.menu = new SideMenu(parent, (id) => this.toggle(id));
    this.root.hidden = true;
    this.root.append(this.title);
    for (const { id } of MENU_ITEMS) {
      const section = el('div', 'side-panel__section');
      section.hidden = true;
      this.sections.set(id, section);
      this.root.append(section);
    }
    this.chronicle = new ChroniclePanel(handlers.onFeast);
    this.journal = new JournalPanel(handlers.onBattle);
    this.research = new ResearchPanel((state) => handlers.onResearch?.(state), () => this.close(true));
    this.section('technologies').append(this.research.element);
    this.researchNotice = new ResearchNotice(parent, () => { this.show('technologies'); this.research.chooseNext(); });
    this.lands = new LandsWindow(this.section('lands'), { state: () => handlers.lands?.state() ?? null,
      command: action => handlers.lands?.command(action) ?? null, route: ids => handlers.lands?.route(ids),
      close: () => this.close(true), showMap: handlers.onProvince, marks: marks => handlers.lands?.marks(marks), pause: () => handlers.lands?.pause?.() });
    this.construction = new ConstructionWindow(this.section('construction'), {
      state: () => handlers.construction?.state() ?? null, command: action => handlers.construction?.command(action) ?? null,
      marks: marks => handlers.construction?.marks(marks), hover: id => handlers.construction?.hover(id), locate: id => handlers.construction?.locate(id),
      updateInfo: () => handlers.construction?.updateInfo?.(),
    }, () => this.close(true));
    this.list = new ProvinceListPanel((id) => this.handlers.onProvince(id));
    this.scouts = new ScoutPanel(this.section('scouts'), handlers.onLead, handlers.onAuto, handlers.onHireSite);
    const armyHandlers: ArmyPanelHandlers = {
      onDefend: (id) => handlers.onArmyDefend?.(id),
      onMarch: (id) => handlers.onArmyMarch?.(id),
      onHome: (id) => handlers.onArmyHome?.(id),
      onDisband: (id) => handlers.onArmyDisband?.(id),
      onMerge: (province) => handlers.onArmyMerge?.(province),
      onShow: (id) => handlers.onArmyShow?.(id),
    };
    this.armiesPanel = new MilitaryWindow(this.section('armies'), { ...armyHandlers,
      onRecruit: (p, n, confirmed) => handlers.onArmyRecruit?.(p, n, confirmed),
      onCancel: (id) => handlers.onArmyCancel?.(id), onMapPick: () => handlers.onMusterMap?.(true), onClose: () => this.close(true),
    }, handlers.armySettings);
    this.neighbours = new NeighboursPanel({
      onGift: handlers.onGift,
      onTrade: handlers.onTrade,
      onShow: handlers.onShowTribe,
      onOpenTribe: handlers.onOpenTribe,
    });
    this.section('provinces').append(this.list.element);
    this.section('neighbours').append(this.neighbours.element);
    this.section('chronicle').append(this.chronicle.element);
    this.section('journal').append(el('p', 'side-panel__empty', t('menu.journal.hint')), this.journal.element);
    parent.append(this.root);
    followBar(parent, bars);
  }

  private section(id: MenuId): HTMLElement {
    return this.sections.get(id)!;
  }

  get open(): MenuId | null {
    return this.opened;
  }

  /** Opens the panel; unlike toggle, an open one stays open. */
  show(id: MenuId): void {
    if (this.opened !== id) this.toggle(id);
  }

  toggle(id: MenuId): void {
    if (this.opened === id) {
      this.close();
      return;
    }
    if (!this.data) return;
    if (this.opened === 'armies') this.handlers.onMusterMap?.(false);
    if (this.opened === 'lands') this.lands.hide();
    if (this.opened === 'construction') this.construction.hide();
    const preselected = id === 'construction' ? this.handlers.construction?.selectedProvince?.() : null;
    this.handlers.onOpen();
    this.opened = id;
    this.root.classList.toggle('side-panel--research', id === 'technologies');
    this.root.classList.toggle('side-panel--military', id === 'armies');
    this.root.classList.toggle('side-panel--lands', id === 'lands');
    this.root.classList.toggle('side-panel--construction', id === 'construction');
    const item = MENU_ITEMS.find((entry) => entry.id === id)!;
    this.title.textContent = t(item.name);
    for (const [key, section] of this.sections) section.hidden = key !== id;
    this.root.hidden = false;
    this.menu.setActive(id);
    this.root.scrollTop = 0;
    this.render();
    if (preselected != null) this.selectBuildProvince(preselected);
  }

  /** Closes the open panel; false when none was open. */
  close(returnFocus = false): boolean {
    if (this.opened === null) return false;
    const closed = this.opened;
    const military = closed === 'armies';
    if (this.opened === 'lands') this.lands.hide();
    if (this.opened === 'construction') this.construction.hide();
    this.opened = null;
    if (military) this.handlers.onMusterMap?.(false);
    this.root.hidden = true;
    this.menu.setActive(null);
    if (returnFocus) this.menu.focus(closed);
    this.refreshBadges();
    hideRichTooltip();
    return true;
  }

  updateEconomy(
    eco: Economy,
    world: World,
    settlers: readonly Settlers[] = [],
    tribes?: readonly Tribe[],
    owners?: Int16Array,
    history?: HistoryState,
    tick = this.tick, armies?: readonly Army[],
  ): void {
    this.tick = tick;
    if (armies !== undefined) this.armyList = armies;
    this.history = history;
    this.data = { eco, world, settlers, owners };
    this.scouts.updateOrigin(eco);
    if (tribes !== undefined) {
      this.tribes = tribes;
      if (this.seenTribes === undefined) {
        this.seenTribes = new Set(tribes.filter((tribe) => tribe.met).map((tribe) => tribe.id));
      }
    }
    this.render();
  }

  /** A century can pass on a day without any economic events. */
  updateHistory(history: HistoryState | undefined): void {
    const previous = this.history;
    this.history = history;
    if (!history || history === previous || this.opened !== 'chronicle') return;
    const oldMarker = previous ? centuryMarkers(previous).at(-1) : undefined;
    if (centuryMarkers(history).at(-1) !== oldMarker) this.render();
  }

  updateTribes(tribes: readonly Tribe[], owners?: Int16Array, settlers?: readonly Settlers[]): void {
    this.tribes = tribes;
    if (this.data) this.data = { ...this.data, owners: owners ?? this.data.owners, settlers: settlers ?? this.data.settlers };
    if (this.seenTribes === undefined) {
      this.seenTribes = new Set(tribes.filter((tribe) => tribe.met).map((tribe) => tribe.id));
    }
    this.render();
  }

  updateScouts(world: World, scouts: Scouts, ordering: number | null): void {
    this.scoutCount = scouts.list.length;
    this.scouts.update(world, scouts, ordering);
    this.refreshBadges();
  }

  updateArmies(
    armies: readonly Army[],
    orderingArmyId: number | null,
    selectedArmyId: number | null,
    marchHint: string | null = null,
  ): void {
    this.armyList = armies;
    this.orderingArmyId = orderingArmyId;
    this.selectedArmyId = selectedArmyId;
    this.armyMarchHint = marchHint;
    if (this.data && this.opened === 'armies') {
      this.armiesPanel.update(
        { eco: this.data.eco, tribes: this.tribes, armies: this.armyList, world: this.data.world, tick: this.tick },
        this.orderingArmyId,
        this.selectedArmyId,
        this.armyMarchHint,
      );
    } else if (this.opened === 'construction') this.construction.update();
    else if (this.data && this.opened === 'neighbours') {
      this.neighbours.update(this.data.eco, this.tribes, this.data.world, this.armyList);
    }
  }

  coverRight(): number { return this.root.getBoundingClientRect().right; }
  selectBuildProvince(id: number): boolean { return this.opened === 'construction' && this.construction.selectProvince(id); }
  showGranary(id: number, working = false): void { this.show('construction'); this.construction.selectBuilding('granary'); this.selectBuildProvince(id); if (working) this.construction.showQueue(); this.construction.focusGuide(); }
  buildMapInfo(id: number | null): string | null { return this.opened === 'construction' ? this.construction.mapInfo(id) : null; }
  closeBuildConfirm(): boolean { return this.opened === 'construction' && this.construction.closeConfirm(); }
  closeLandsDialog(): boolean { return this.opened === 'lands' && this.lands.closeDialog(); }
  updateLands(): void { if (this.opened === 'lands') this.lands.update(); else if (this.opened === 'construction') this.construction.update(); }

  selectMusterProvince(id: number): boolean { return this.opened === 'armies' && this.armiesPanel.selectProvince(id); }

  /** A new game or world: nothing is open, nothing is unread. */
  clear(): void {
    this.close();
    this.data = null;
    this.history = undefined;
    this.tribes = [];
    this.armyList = [];
    this.orderingArmyId = null;
    this.selectedArmyId = null;
    this.armyMarchHint = null;
    this.seen = undefined;
    this.seenTribes = undefined;
    this.scoutCount = 0;
    this.scouts.clear();
    this.armiesPanel.clear();
    this.neighbours.clear();
    this.research.clear();
    this.researchNotice.clear();
    this.lands.clear();
    this.construction.clear();
  }

  setVisible(on: boolean): void {
    if (!on) this.clear();
    this.menu.setVisible(on);
  }

  private render(): void {
    const { data, opened } = this;
    if (!data) return;
    const { eco, world, settlers, owners } = data;
    if (this.seen === undefined || opened === 'journal') this.seen = eco.events[eco.events.length - 1] ?? null;
    if (opened === 'neighbours' && this.seenTribes) {
      for (const tribe of this.tribes) {
        if (tribe.met) this.seenTribes.add(tribe.id);
      }
    }
    this.refreshBadges();
    if (opened === 'provinces') this.list.update(world, eco, settlers);
    else if (opened === 'armies') {
      this.armiesPanel.update(
        { eco, tribes: this.tribes, armies: this.armyList, world, tick: this.tick },
        this.orderingArmyId,
        this.selectedArmyId,
        this.armyMarchHint,
      );
    }
    else if (opened === 'neighbours') this.neighbours.update(eco, this.tribes, world, this.armyList);
    else if (opened === 'chronicle') this.chronicle.update(eco, world, this.tribes, owners, settlers, this.history);
    else if (opened === 'lands') this.lands.update();
    else if (opened === 'construction') this.construction.update();
    else if (opened === 'technologies') this.research.update(eco, world, this.tribes, this.armyList);
    else if (opened === 'journal') this.journal.update(eco.events, eco.seed, this.tribes, this.history);
  }

  private refreshBadges(): void {
    if (!this.data) return;
    const { eco } = this.data;
    const { done, total } = goalsSummary(eco);
    this.menu.setBadges(menuBadges({
      scouts: this.scoutCount,
      unread: unreadCount(eco.events, this.seen),
      goalsDone: done,
      goalsTotal: total,
      unseenTribes: unseenTribeCount(this.tribes, this.seenTribes),
      researchAttention: this.researchNotice.update(researchOf(eco), this.opened === 'technologies'),
    }));
  }
}
