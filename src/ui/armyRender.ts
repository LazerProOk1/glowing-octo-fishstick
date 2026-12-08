import { armyViews, type Army, type ArmyView } from '../game/armies';
import { armyStepDays } from '../game/armyPath';
import type { Clock } from '../game/clock';
import type { Tribe } from '../game/tribes';
import { isSeenNow } from '../game/visibility';
import { MAP_COLORS, hexColor } from '../render/palette';
import { tribeColour } from '../render/tribeColours';
import { tribeTownInk } from '../render/tribeTownLayer';
import type { World } from '../sim/world/types';
import { dayFraction } from './scoutControl';

export interface ArmyRenderTarget {
  setArmies(views: readonly ArmyView[], colours: (owner: number) => number, selectedId: number | null): void;
  setArmyPath(path: readonly number[] | null): void;
}

const PLAYER_INK = hexColor(MAP_COLORS.player);

/** Fog: the player's armies always; other armies only on provinces visible right now (not just explored). */
export function visibleArmyViews(views: readonly ArmyView[], vis: Uint8Array | null, fogOff = false): ArmyView[] {
  return views.filter((view) => view.owner === 1 || fogOff || (vis !== null && isSeenNow(vis, view.province)));
}

/** Adds the part of the current day already played to the marching progress, for smooth movement. */
export function smoothArmyViews(world: World, views: readonly ArmyView[], fraction: number): ArmyView[] {
  return views.map((view) => {
    const next = view.path[0];
    if (fraction <= 0 || next === undefined || view.battle !== null) return view;
    const step = armyStepDays(world, view.province, next);
    if (!(step > 0 && Number.isFinite(step))) return view;
    return { ...view, progress: Math.min(1, view.progress + fraction / step) };
  });
}

/** Ink per owner id: the player's colour, tribes darkened like their towns. */
export function armyInk(tribes: readonly Pick<Tribe, 'id' | 'colour'>[]): (owner: number) => number {
  const inks = new Map(tribes.map((tribe) => [tribe.id, tribeTownInk(tribeColour(tribe.colour))]));
  return (owner) => (owner === 1 ? PLAYER_INK : inks.get(owner) ?? 0x3a332a);
}

/** Draws the session's armies on the map each frame something moved or changed; owns the army selection. */
export class ArmyRender {
  private selected: number | null = null;
  private last: { armies: readonly Army[]; vis: Uint8Array | null; tribes: readonly Tribe[]; fogOff: boolean; selected: number | null } | null = null;

  constructor(private readonly view: () => ArmyRenderTarget) {}

  get selectedArmy(): number | null { return this.selected; }

  /** Selects a player army (its order arrow shows) or clears the selection with null. */
  selectArmy(id: number | null): void {
    this.selected = id;
    this.last = null;
  }

  draw(world: World, clock: Clock, armies: readonly Army[], vis: Uint8Array | null, tribes: readonly Tribe[], fogOff: boolean): void {
    const { last, selected } = this;
    const moving = clock.carryMs > 0 && armies.some((army) => army.path.length > 0 && army.battle === null);
    if (!moving && last && last.armies === armies && last.vis === vis && last.tribes === tribes && last.fogOff === fogOff && last.selected === selected) return;
    if (armies.length === 0 && last?.armies.length === 0 && last.selected === selected) return;
    this.last = { armies, vis, tribes, fogOff, selected };
    const views = smoothArmyViews(world, visibleArmyViews(armyViews({ armies: [...armies], world }), vis, fogOff), dayFraction(clock));
    const chosen = views.find((view) => view.id === selected && view.owner === 1);
    if (!chosen) this.selected = null;
    const view = this.view();
    view.setArmies(views, armyInk(tribes), this.selected);
    view.setArmyPath(chosen && chosen.path.length > 0 ? chosen.path : null);
  }

  clear(): void {
    this.selected = null;
    this.last = null;
    const view = this.view();
    view.setArmies([], () => 0, null);
    view.setArmyPath(null);
  }
}
