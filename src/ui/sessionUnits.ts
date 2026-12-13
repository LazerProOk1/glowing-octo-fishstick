import { GATHER_DAYS, marchArmy, mergeArmies, type Army, type ArmyState } from '../game/armies';
import type { Clock } from '../game/clock';
import type { Economy } from '../game/economy';
import { cancelMuster } from '../game/recruitment';
import { recruitmentPreview } from './recruitmentModel';
import { ownersArray } from '../game/owners';
import { orderScout, type Scouts } from '../game/scouts';
import { sendSettlers, settlerDays, type SettleTargetError, type Settlers } from '../game/settlers';
import type { Tribe } from '../game/tribes';
import { isVisible } from '../game/visibility';
import { t } from '../i18n/ru';
import type { MapView } from '../render/MapView';
import type { ScoutPath } from '../render/scoutLayer';
import type { World } from '../sim/world/types';
import { armyMarchTarget, marchErrorText } from './armyControl';
import type { ArmyRender } from './armyRender';
import { disbandPlayerArmy, recruitPlayerArmy, taskPlayerArmy } from './armySession';
import { dayFraction, provinceCenter, ScoutPreview, scoutOrderHint, scoutTokens } from './scoutControl';
import { settleHint, SettleMode, SettlePreview, settlerMarker } from './settlerControl';
import type { SidePanels } from './sidePanels';
import type { ProvinceTooltip } from './tooltip';
import { isKnownTribeLand, tribeNameById } from './tribeSession';

export type Order = { kind: 'scout'; id: number } | { kind: 'settlers'; home: number } | { kind: 'army'; id: number } | { kind: 'recruit' };

/** Clicking the active manual-order button again cancels it; another scout replaces the order. */
export function toggleScoutOrder(order: Order | null, id: number): Order | null {
  return order?.kind === 'scout' && order.id === id ? null : { kind: 'scout', id };
}

export function orderHintText(order: Order | null, scouts?: Scouts): string | null {
  if (order?.kind === 'settlers') return settleHint(order.home);
  if (order?.kind === 'army') return t('army.marchHint');
  if (order?.kind === 'recruit') return t('military.mapHint');
  if (order?.kind === 'scout') {
    const scout = scouts?.list.find(({ id }) => id === order.id);
    return scoutOrderHint(scout?.auto);
  }
  return null;
}

export function tryMarchArmy(
  state: ArmyState,
  armyId: number,
  target: number,
): { armies: Army[] } | { error: string } {
  const res = marchArmy(state, armyId, target);
  return typeof res === 'string' ? { error: marchErrorText(res) } : { armies: res.armies as Army[] };
}

export interface OrderClickInput {
  order: Order;
  target: number;
  world: World;
  eco: Economy | null;
  vis: Uint8Array | null;
  clock: Clock | null;
  scouts: Scouts;
  settlers: readonly Settlers[];
  tribes: readonly Tribe[];
  armies: readonly Army[];
  settleMode?: SettleMode;
}

export type OrderClickOutcome =
  | { kind: 'ignore' }
  | { kind: 'hint'; text: string }
  | { kind: 'done'; eco?: Economy; scouts?: Scouts; settlers?: Settlers[]; armies?: Army[] }
  | { kind: 'settleReject'; error: SettleTargetError; text: string };

export function resolveOrderClick(input: OrderClickInput): OrderClickOutcome {
  const { order, target, world, eco, vis, clock, scouts, settlers, tribes, armies, settleMode } = input;
  if (order.kind === 'settlers') {
    if (!eco || !vis || !clock) return { kind: 'ignore' };
    const result = trySendSettlers(eco, world, vis, settlers, tribes, order.home, target, clock.tick);
    if (!result) return { kind: 'ignore' };
    if ('kind' in result) {
      const { error } = result;
      const text = error === 'taken'
        ? isVisible(vis, target)
          ? t('settle.taken').replace('{tribe}', tribeNameById(tribes, ownersArray({ eco, tribes, vis })[target] ?? 0, eco.seed))
          : t('settle.unknown')
        : t(`settle.${error}`);
      settleMode?.rejectText(text);
      return { kind: 'settleReject', error, text };
    }
    return { kind: 'done', eco: result.eco, settlers: result.groups };
  }
  if (order.kind === 'army') {
    if (!eco) return { kind: 'ignore' };
    const res = tryMarchArmy({ eco, tribes, armies, world }, order.id, target);
    return 'error' in res ? { kind: 'hint', text: res.error } : { kind: 'done', armies: res.armies };
  }
  if (order.kind === 'recruit' || !vis) return { kind: 'ignore' };
  const nextScouts = orderScout(scouts, world, order.id, target, vis);
  return nextScouts ? { kind: 'done', scouts: nextScouts } : { kind: 'hint', text: t('scout.noKnownRoute') };
}

export function armyOrderHover(
  state: ArmyState,
  armyId: number,
  hovered: number | null,
): { hintText: string | null; tooltipInfo: string | null } {
  if (hovered === null) return { hintText: null, tooltipInfo: null };
  const target = armyMarchTarget(state, armyId, hovered);
  if (target.kind === 'here') return { hintText: null, tooltipInfo: t('army.marchHere') };
  if (target.kind === 'valid') {
    return { hintText: null, tooltipInfo: t('army.marchDays').replace('{n}', String(target.days)) };
  }
  return { hintText: target.text, tooltipInfo: target.text };
}

export function trySendSettlers(
  eco: Economy,
  world: World,
  vis: Uint8Array,
  settlers: readonly Settlers[],
  tribes: readonly Tribe[],
  home: number,
  target: number,
  tick: number,
): { eco: Economy; groups: Settlers[] } | { kind: 'settleReject'; error: SettleTargetError } | null {
  const owners = ownersArray({ eco, tribes, vis });
  const result = sendSettlers(eco, world, vis, settlers, home, target, tick, owners);
  if (typeof result !== 'string') return result;
  return { kind: 'settleReject', error: result };
}

export function resetUnitOverlays(
  settleHintEl: HTMLElement,
  preview: ScoutPreview,
  settlePreview: SettlePreview,
  view: MapView,
  tooltip: ProvinceTooltip,
): void {
  preview.clear();
  settlePreview.clear();
  settleHintEl.textContent = '';
  settleHintEl.hidden = true;
  tooltip.setOrderInfo(null, null);
  view.setOrdering(false);
  view.setScouts([]);
  view.setScoutPaths([]);
}

export function syncOrderOverlays(
  order: Order | null, hint: HTMLElement, scouts: Scouts, preview: ScoutPreview, settlePreview: SettlePreview, view: MapView,
): void {
  view.setOrdering(order !== null, order !== null);
  if (order?.kind !== 'scout') preview.clear();
  if (order?.kind !== 'settlers') settlePreview.clear();
  hint.textContent = orderHintText(order, scouts);
  hint.hidden = hint.textContent === '' || hint.textContent === null;
}

export interface DrawUnitsInput {
  landsRoute?: readonly number[];
  clock: Clock;
  world: World;
  eco: Economy | null;
  vis: Uint8Array | null;
  scouts: Scouts;
  settlers: readonly Settlers[];
  tribes: readonly Tribe[];
  armies?: readonly Army[];
  order: Order | null;
  hovered: number | null;
  owners: Int16Array | null;
  preview: ScoutPreview;
  settlePreview: SettlePreview;
  settleMode: SettleMode;
  view: MapView;
  tooltip: ProvinceTooltip;
}

export function drawSessionUnits({
  clock, world, eco, vis, scouts, settlers, tribes, armies = [], order, hovered, owners,
  preview, settlePreview, settleMode, view, tooltip, landsRoute = [],
}: DrawUnitsInput): string | null {
  const fraction = dayFraction(clock);
  const paths: ScoutPath[] = [];
  if (landsRoute.length > 1) paths.push({ points: landsRoute.map(id => provinceCenter(world, id)), preview: true });
  const selected = order?.kind === 'scout' ? order.id : null;
  const tokens = scoutTokens(world, eco, scouts, { fraction, selected, hovered, vis }, preview, paths);
  if (eco) {
    for (const muster of eco.musterOrders ?? []) {
      tokens.push({ ...provinceCenter(world, muster.province), id: -1 - world.provinces.length - muster.province,
        kind: 'muster', selected: false, lift: 1.8,
        progress: muster.phase === 'training' ? 1 - muster.trainingDaysLeft / GATHER_DAYS : muster.gathered / muster.requested });
    }
    for (const group of eco.relocationGroups ?? []) {
      const progress = group.next === null ? 0 : settlerDays(world, group.next) - group.daysLeft;
      const { token, path } = settlerMarker(world, eco, { ...group, progress }, fraction);
      tokens.push({ ...token, id: -1 - 2 * world.provinces.length - group.home, lift: (token.lift ?? 0) + 0.8 });
      if (path) paths.push(path);
    }
    for (const group of settlers) {
      const { token, path } = settlerMarker(world, eco, group, fraction);
      tokens.push(token);
      if (path) paths.push(path);
    }
  }
  const target = order?.kind === 'settlers' && eco && vis && hovered !== null && !isKnownTribeLand(tribes, vis, hovered)
    ? settlePreview.target(world, eco, vis, settlers, order.home, hovered) : null;
  if (target && 'points' in target) paths.push({ points: target.points, preview: true });
  const home = order?.kind === 'settlers' ? order.home : null;
  const settleInfo = settleMode.update(view, world, eco, vis, home, hovered, target, owners ?? undefined);
  let armyHint: string | null = null;
  if (order?.kind === 'army' && eco) {
    const hover = armyOrderHover({ eco, tribes, armies, world }, order.id, hovered);
    armyHint = hover.hintText;
    tooltip.setOrderInfo(hovered, hover.tooltipInfo);
  } else {
    tooltip.setOrderInfo(target ? hovered : null, settleInfo);
  }
  view.setScouts(tokens);
  view.setScoutPaths(paths);
  return armyHint;
}

export interface ArmyHost {
  getContext(): { eco: Economy; tribes: Tribe[]; armies: Army[]; world: World } | null;
  getDraw(): { clock: Clock; world: World; armies: Army[]; vis: Uint8Array | null; tribes: Tribe[]; fogOff: boolean } | null;
  getOrder(): Order | null;
  setOrder(order: Order | null): void;
  setArmies(armies: Army[], eco?: Economy): void;
  armyRender: ArmyRender;
  side: SidePanels;
}

export class ArmyController {
  marchHint: string | null = null;

  constructor(private readonly host: ArmyHost) {}

  select = (id: number): void => {
    const ctx = this.host.getContext();
    if (!ctx?.armies.some((army) => army.id === id && army.owner === 1)) return;
    this.host.armyRender.selectArmy(id);
    this.host.side.show('armies');
    this.refresh();
    this.draw();
  };

  recruit = (province: number, size: number, confirmed = false): void => {
    const ctx = this.host.getContext();
    if (!ctx) return;
    const preview = recruitmentPreview(ctx, province, size, this.host.getDraw()?.clock.tick ?? 0);
    if (!preview || (preview.firstShortage !== null && !confirmed && !window.confirm(t('military.confirmDialog')))) return;
    const res = recruitPlayerArmy(ctx, province, size);
    if (!res) return;
    this.host.setArmies(res.armies, res.eco);
    this.refresh();
    this.draw();
  };

  cancelMuster = (id: number): void => {
    const ctx = this.host.getContext();
    if (!ctx) return;
    const eco = cancelMuster(ctx.eco, id);
    if (eco !== ctx.eco) { this.host.setArmies(ctx.armies, eco); this.refresh(); this.draw(); }
  };

  setTask(id: number, task: 'defend' | 'home'): void {
    const ctx = this.host.getContext();
    if (!ctx) return;
    this.host.setArmies(taskPlayerArmy(ctx, id, task));
    const order = this.host.getOrder();
    if (order?.kind === 'army' && order.id === id) this.host.setOrder(null);
    else { this.refresh(); this.draw(); }
  }

  march = (id: number): void => {
    const order = this.host.getOrder();
    if (order?.kind === 'army' && order.id === id) { this.host.setOrder(null); return; }
    const ctx = this.host.getContext();
    if (!ctx?.armies.some((army) => army.id === id && army.owner === 1 && army.kind !== 'militia' && army.battle === null && (army.gatherDays ?? 0) === 0)) return;
    this.host.armyRender.selectArmy(id);
    this.host.setOrder({ kind: 'army', id });
  };

  merge = (province: number): void => {
    const ctx = this.host.getContext();
    if (!ctx) return;
    const res = mergeArmies(ctx, province);
    if (typeof res === 'string') return;
    const selected = this.host.armyRender.selectedArmy;
    if (selected !== null && !res.armies.some((army) => army.id === selected)) this.host.armyRender.selectArmy(null);
    this.host.setArmies(res.armies as Army[]);
    this.refresh();
    this.draw();
  };

  disband = (id: number): void => {
    const ctx = this.host.getContext();
    const res = ctx ? disbandPlayerArmy(ctx, id) : null;
    if (!res) return;
    if (this.host.armyRender.selectedArmy === id) this.host.armyRender.selectArmy(null);
    const order = this.host.getOrder();
    this.host.setArmies(res.armies, res.eco);
    if (order?.kind === 'army' && order.id === id) this.host.setOrder(null);
    else { this.refresh(); this.draw(); }
  };

  refresh(): void {
    const ctx = this.host.getContext();
    const order = this.host.getOrder();
    this.host.side.updateArmies(
      ctx?.armies ?? [],
      order?.kind === 'army' ? order.id : null,
      this.host.armyRender.selectedArmy,
      this.marchHint,
    );
  }

  draw(): void {
    const d = this.host.getDraw();
    if (d) this.host.armyRender.draw(d.world, d.clock, d.armies, d.vis, d.tribes, d.fogOff);
  }
}
