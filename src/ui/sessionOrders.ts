import type { MapView } from '../render/MapView';
import type { ProvinceTooltip } from './tooltip';
import { t } from '../i18n/ru';
import { recruitmentMarks, recruitSite, musterStatus } from './recruitmentModel';
import { ScoutPreview } from './scoutControl';
import { SettleMode, SettlePreview } from './settlerControl';
import {
  drawSessionUnits, orderHintText, resetUnitOverlays, resolveOrderClick, toggleScoutOrder,
  type DrawUnitsInput, type Order, type OrderClickOutcome,
} from './sessionUnits';

type OrderState = Omit<DrawUnitsInput, 'world' | 'clock' | 'order' | 'hovered' | 'preview'
  | 'settlePreview' | 'settleMode' | 'view' | 'tooltip' | 'armies'> & {
  world: DrawUnitsInput['world'] | null;
  clock: DrawUnitsInput['clock'] | null;
  armies: NonNullable<DrawUnitsInput['armies']>;
};

interface OrderHost {
  state(): OrderState;
  clearArmyHint(): void;
  refresh(): void;
  armyHint(text: string): void;
  drawArmy(): void;
  departureError(text: string | null): void;
  selectMuster?(id: number): boolean;
  buildInfo?(id: number | null): string | null;
  commit(outcome: Extract<OrderClickOutcome, { kind: 'done' }>): void;
}

/** Owns transient map orders, their previews and their shared hint lifecycle. */
export class SessionOrders {
  order: Order | null = null;
  hovered: number | null = null;
  private landsRoute: readonly number[] = [];
  private travelDrawn: { settlers: DrawUnitsInput['settlers']; groups: NonNullable<DrawUnitsInput['eco']>['relocationGroups'] } | null = null;
  private administrativeMarks: Uint8Array | null = null;
  setLandsMarks(marks: Uint8Array | null): void {
    if (marks && !this.administrativeMarks && this.order !== null) this.set(null);
    const hadMarks = this.administrativeMarks !== null;
    this.administrativeMarks = marks;
    if (this.order === null && (marks || hadMarks)) this.view.setSettleMarks(marks);
  }
  setLandsRoute(ids: readonly number[]): void {
    if (ids.length === this.landsRoute.length && ids.every((id, i) => id === this.landsRoute[i])) return;
    this.landsRoute = [...ids]; this.draw();
  }
  private readonly preview = new ScoutPreview();
  private readonly settlePreview = new SettlePreview();
  private readonly settleMode: SettleMode;

  constructor(
    private readonly hint: HTMLElement, private readonly view: MapView,
    private readonly tooltip: ProvinceTooltip, private readonly host: OrderHost,
  ) {
    this.settleMode = new SettleMode(hint);
  }

  lead(id: number): void {
    this.set(toggleScoutOrder(this.order, id));
  }

  set(order: Order | null): void {
    if (this.order === order) return;
    if (this.order === null && order !== null && this.administrativeMarks) this.view.setSettleMarks(null);
    this.settleMode.clearTimer();
    if (this.order?.kind === 'recruit') this.view.setSettleMarks(null);
    this.order = order;
    this.host.clearArmyHint();
    this.view.setOrdering(order !== null, order?.kind === 'settlers' || order?.kind === 'army' || order?.kind === 'recruit');
    if (order?.kind !== 'scout') this.preview.clear();
    if (order?.kind !== 'settlers') this.settlePreview.clear();
    const text = orderHintText(order, this.host.state().scouts);
    this.hint.textContent = text;
    this.hint.hidden = text === null;
    this.host.refresh();
    this.draw();
    if (order === null && this.administrativeMarks) this.view.setSettleMarks(this.administrativeMarks);
    this.host.drawArmy();
  }

  issue(order: Order, target: number, source: 'map' | 'departure' = 'map'): void {
    const { world, ...state } = this.host.state();
    if (!world) return;
    if (order.kind === 'recruit') {
      if (this.host.selectMuster?.(target)) this.set(null);
      return;
    }
    const outcome = resolveOrderClick({ ...state, world, order, target });
    if (outcome.kind === 'ignore') return;
    if (outcome.kind === 'hint') {
      this.showHint(outcome.text, order.kind === 'army');
      return;
    }
    if (outcome.kind === 'settleReject') {
      if (source === 'departure') this.host.departureError(outcome.text);
      else this.settleMode.rejectText(outcome.text);
      return;
    }
    this.host.departureError(null);
    this.host.commit(outcome);
    if (source === 'departure') this.draw();
  }

  /** Reconcile against the last rendered groups, not a previous simulation frame. */
  syncTravel(): void {
    const { settlers, eco } = this.host.state();
    if (!this.travelDrawn || this.travelDrawn.settlers !== settlers || this.travelDrawn.groups !== eco?.relocationGroups) this.draw();
  }

  draw(): void {
    const { world, clock, ...state } = this.host.state();
    if (!world || !clock) return;
    const hint = drawSessionUnits({
      ...state, world, clock, landsRoute: this.landsRoute, order: this.order, hovered: this.hovered, preview: this.preview,
      settlePreview: this.settlePreview, settleMode: this.settleMode, view: this.view, tooltip: this.tooltip,
    });
    this.travelDrawn = { settlers: state.settlers, groups: state.eco?.relocationGroups };
    if (this.order?.kind === 'recruit' && state.eco) {
      const armyState = { eco: state.eco, world, armies: state.armies, tribes: state.tribes };
      this.view.setSettleMarks(recruitmentMarks(armyState));
      const id = this.hovered;
      const site = id === null ? null : recruitSite(armyState, id);
      const order = state.eco.musterOrders?.find(o => o.province === id);
      const info = order ? musterStatus(armyState, order) : null;
      this.tooltip.setOrderInfo(id, order ? (info?.blocker ?? t('army.musterProgress').replace('{n}', String(order.gathered)).replace('{total}', String(order.requested)))
        : site ? site.blocker ?? t('military.mapLimit').replace('{n}', String(site.max)) : null);
    }
    if (this.order === null && this.administrativeMarks && this.host.buildInfo) this.tooltip.setOrderInfo(this.hovered, this.host.buildInfo(this.hovered));
    if (this.order?.kind === 'army') this.showHint(hint ?? orderHintText(this.order) ?? '', true);
  }

  reset(): void {
    if (this.order?.kind === 'recruit') this.view.setSettleMarks(null);
    this.order = null;
    this.hovered = null;
    this.landsRoute = [];
    this.travelDrawn = null;
    if (this.administrativeMarks) this.view.setSettleMarks(null);
    this.administrativeMarks = null;
    this.settleMode.clearTimer();
    resetUnitOverlays(this.hint, this.preview, this.settlePreview, this.view, this.tooltip);
  }

  private showHint(text: string, army: boolean): void {
    this.hint.textContent = text;
    this.hint.hidden = false;
    if (army) this.host.armyHint(text);
  }
}
