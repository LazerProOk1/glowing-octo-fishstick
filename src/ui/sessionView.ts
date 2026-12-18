import type { Army } from '../game/armies';
import type { Clock } from '../game/clock';
import { winterness } from '../game/calendar';
import type { Economy } from '../game/economy';
import { eraOf } from '../game/tech/state';
import { ownersArray } from '../game/owners';
import type { Settlers } from '../game/settlers';
import { armyWarriorsByOwner } from '../game/strength';
import type { Tribe } from '../game/tribes';
import { sameVisibility, updateVisibility } from '../game/visibility';
import { scoutEyes, type Scouts } from '../game/scouts';
import type { MapView } from '../render/MapView';
import type { World } from '../sim/world/types';
import type { BattleModal } from './battleModal';
import type { ChoiceModal } from './choiceModal';
import { findMarkers, knownFindNames } from './findModel';
import type { Hud } from './hud';
import type { SidePanels } from './sidePanels';
import { stampSessionEvents } from './sessionHistory';
import type { TopBar } from './topBar';
import type { ProvinceTooltip } from './tooltip';
import { sameProvinceIds, syncTribeView } from './tribeRender';
import type { TribeWindow } from './tribeWindow';

export function setSessionVisible(bar: TopBar, hud: Hud, side: SidePanels, on: boolean): void {
  bar.setVisible(on);
  hud.setVisible(on);
  side.setVisible(on);
}

export function resetSessionViews(
  view: MapView, tooltip: ProvinceTooltip, hud: Hud, choiceModal: ChoiceModal, battleModal: BattleModal, tribeWindow: TribeWindow,
): void {
  hud.reset();
  choiceModal.clear();
  battleModal.close();
  tribeWindow.close();
  view.setTowns([]);
  view.setFinds([]);
  view.setTribeLabels([]);
  view.setWarOwners([]);
  tooltip.setFinds(new Map());
  tooltip.setTribes([]);
}

/** Initial and restored map setup, in the same order as the session's previous mount method. */
export function mountSessionMap(
  view: MapView, tooltip: ProvinceTooltip, bar: TopBar,
  state: {
    ids: readonly number[]; vis: Uint8Array; eco: Economy; tick: number; focus: readonly number[];
    clock: Clock | null; world: World | null; tribes: readonly Tribe[]; owners: Int16Array | null;
  },
  resetFog: () => void,
): Int16Array | null {
  const { ids, vis, eco, tick, focus, clock, world, tribes, owners } = state;
  view.setOwnProvinces(ids); view.setVisibility(vis);
  resetFog();
  const to = view.startView(focus);
  if (to) view.flyTo(to.cell, to.zoom, 0);
  view.setWinter(winterness(tick));
  if (clock) bar.update(clock);
  return world ? syncTribeView(view, eco, tribes, vis, world.params.seed, true, tooltip) : owners;
}

export function syncWorldOverlays(
  view: MapView,
  tooltip: ProvinceTooltip,
  world: World,
  eco: Economy,
  updated: Economy,
  tribes: readonly Tribe[],
  beforeTribes: readonly Tribe[],
  vis: Uint8Array,
  nextVis: Uint8Array,
  fogOff: boolean,
  owners: Int16Array | null,
): { owners: Int16Array | null; visChanged: boolean; tribesChanged: boolean } {
  const ownChanged = !sameProvinceIds(eco.provinces, updated.provinces);
  if (ownChanged) view.setOwnProvinces(updated.provinces.map(({ id }) => id));
  const visChanged = !sameVisibility(vis, nextVis);
  if (visChanged) {
    view.setVisibility(nextVis);
    if (!fogOff) tooltip.setVisibility(nextVis);
  }
  const tribesChanged = tribes !== beforeTribes;
  const nextOwners = (ownChanged || visChanged || tribesChanged)
    ? syncTribeView(view, updated, tribes, nextVis, world.params.seed, tribes.length !== beforeTribes.length, tooltip)
    : owners;
  return { owners: nextOwners, visChanged, tribesChanged };
}

/** Refresh territory and visibility after a diplomacy command. */
export function syncDiplomacyMap(
  view: MapView, tooltip: ProvinceTooltip,
  state: {
    eco: Economy | null; world: World | null; vis: Uint8Array | null; scouts: Scouts;
    tribes: readonly Tribe[]; before: readonly Tribe[]; fogOff: boolean; owners: Int16Array | null;
  },
  updated: Economy,
): { owners: Int16Array | null; vis: Uint8Array | null } {
  const { eco, world, vis, scouts, tribes, before, fogOff, owners } = state;
  if (!eco || !world || !vis) return { owners, vis };
  const nextVis = sameProvinceIds(eco.provinces, updated.provinces)
    ? vis : updateVisibility(world, vis, updated.provinces.map(p => p.id), scoutEyes(scouts));
  return { owners: syncWorldOverlays(view, tooltip, world, eco, updated, tribes, before, vis, nextVis, fogOff, owners).owners, vis: nextVis };
}

export interface EconomyViewTargets {
  view: MapView;
  hud: Hud;
  bar: TopBar;
  side: SidePanels;
  tribeWindow: TribeWindow;
  choiceModal: ChoiceModal;
  tooltip: ProvinceTooltip;
  alertVisibility?: Uint8Array | null;
}

export function syncEconomyViews(
  targets: EconomyViewTargets,
  eco: Economy,
  world: World,
  clock: Clock | null,
  settlers: readonly Settlers[],
  tribes: readonly Tribe[],
  shownFinds: readonly number[] | null,
  armies?: readonly Army[],
): { shownFinds: readonly number[] | null; clock: Clock | null } {
  if (clock?.history) clock = { ...clock, history: stampSessionEvents(clock.history, eco, tribes) };
  const tick = clock?.tick ?? 0;
  const armyWarriors = armyWarriorsByOwner(armies ?? []).get(1) ?? 0;
  targets.view.setTowns(eco.provinces.map(({ id, pop }) => ({ province: id, pop })));
  const territory = targets.alertVisibility ?? new Uint8Array(world.provinces.length);
  const owners = ownersArray({ eco, tribes, vis: territory });
  targets.hud.update(eco, world, tick, tribes, armyWarriors, owners, settlers, clock?.history);
  targets.bar.updateEra(eraOf(eco.research?.completed ?? {}));
  targets.bar.updateWars(tribes, eco.monthsRun, world.params.seed);
  targets.side.updateEconomy(eco, world, settlers, tribes, owners, clock?.history, tick, armies);
  targets.tribeWindow.update(eco, tribes, world, armies, tick);
  let nextShown = shownFinds;
  if (eco.knownFinds !== shownFinds) {
    nextShown = eco.knownFinds;
    targets.view.setFinds(findMarkers(world, eco));
    targets.tooltip.setFinds(knownFindNames(world, eco));
  }
  targets.choiceModal.update(eco, world, tick, tribes, armyWarriors, armies);
  let nextClock = clock;
  if (eco.pending !== null && clock && !clock.paused) {
    nextClock = { ...clock, paused: true };
  }
  const vis = targets.alertVisibility;
  if (nextClock && vis) nextClock = targets.hud.threats.sync({ eco, vis, tribes, armies: armies ?? [] }, world, nextClock);
  if (nextClock && nextClock !== clock) targets.bar.update(nextClock);
  return { shownFinds: nextShown, clock: nextClock };
}
