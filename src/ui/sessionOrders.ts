import type { MapView } from '../render/MapView';
import type { ProvinceTooltip } from './tooltip';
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
  commit(outcome: Extract<OrderClickOutcome, { kind: 'done' }>): void;
}

/** Owns transient map orders, their previews and their shared hint lifecycle. */
export class SessionOrders {
  order: Order | null = null;
  hovered: number | null = null;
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
    this.settleMode.clearTimer();
    this.order = order;
    this.host.clearArmyHint();
    this.view.setOrdering(order !== null, order?.kind === 'settlers' || order?.kind === 'army');
    if (order?.kind !== 'scout') this.preview.clear();
    if (order?.kind !== 'settlers') this.settlePreview.clear();
    const text = orderHintText(order, this.host.state().scouts);
    this.hint.textContent = text;
    this.hint.hidden = text === null;
    this.host.refresh();
    this.draw();
    this.host.drawArmy();
  }

  issue(order: Order, target: number, source: 'map' | 'departure' = 'map'): void {
    const { world, ...state } = this.host.state();
    if (!world) return;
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

  draw(): void {
    const { world, clock, ...state } = this.host.state();
    if (!world || !clock) return;
    const hint = drawSessionUnits({
      ...state, world, clock, order: this.order, hovered: this.hovered, preview: this.preview,
      settlePreview: this.settlePreview, settleMode: this.settleMode, view: this.view, tooltip: this.tooltip,
    });
    if (this.order?.kind === 'army') this.showHint(hint ?? orderHintText(this.order) ?? '', true);
  }

  reset(): void {
    this.order = null;
    this.hovered = null;
    this.settleMode.clearTimer();
    resetUnitOverlays(this.hint, this.preview, this.settlePreview, this.view, this.tooltip);
  }

  private showHint(text: string, army: boolean): void {
    this.hint.textContent = text;
    this.hint.hidden = false;
    if (army) this.host.armyHint(text);
  }
}
