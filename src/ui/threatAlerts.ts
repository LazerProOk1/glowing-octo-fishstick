import { OCCUPY_DAYS, buildWarCheck, type Army } from '../game/armies';
import { dateOfTick } from '../game/calendar';
import type { Clock } from '../game/clock';
import type { Economy } from '../game/economy';
import { controlOf, governance } from '../game/governance';
import { foodOutlook, playerFoodPayments } from '../game/foodOutlook';
import { otherMilitaryPeople } from '../game/manpower';
import { provinceName } from '../game/names';
import { armyWarriorsByOwner } from '../game/strength';
import type { Tribe } from '../game/tribes';
import { isSeenNow } from '../game/visibility';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { el } from './dom';
import { FOOD_WARNING_MONTHS, outlookLine, winterOutlookLine } from './wayModel';
import './armyPanel.css';

export interface ThreatState {
  eco: Economy;
  armies: readonly Army[];
  tribes: readonly Tribe[];
  vis: Uint8Array;
}

/** Use only ongoing progress in currently visible player land, never an enemy's future route. */
export function invasionDays({ armies, eco, tribes, vis }: ThreatState): Map<number, number> {
  const active = new Map<number, number>();
  const own = new Set(eco.provinces.map(({ id }) => id));
  const blocked = new Set(armies.filter((a) => a.owner === 1 || a.battle !== null).map((a) => a.province));
  const atWar = buildWarCheck(tribes);
  for (const a of armies) {
    if (a.owner === 1 || a.occupyDays <= 0 || a.occupyDays >= OCCUPY_DAYS || a.warriors <= 0
      || (a.gatherDays ?? 0) > 0 || a.path.length > 0 || blocked.has(a.province)
      || !own.has(a.province) || !isSeenNow(vis, a.province) || !atWar(a.owner, 1)) continue;
    const remaining = OCCUPY_DAYS - a.occupyDays;
    active.set(a.province, Math.min(active.get(a.province) ?? remaining, remaining));
  }
  return active;
}

export class ThreatMonitor {
  private invasions = new Map<number, number>();
  private food: string | null = null;
  private imminentFoodRisk = false;
  private lastFood: { eco: Economy; month: number; warriors: number } | null = null;
  pauseInvasion = true;
  pauseFood = false;
  pauseReady = false;
  private lastReadyTick = -1;
  pauseControl = true;
  private lowControl = new Set<number>();
  governanceWarning: string | null = null;

  check(state: ThreatState, world: World, tick: number): boolean {
    const active = invasionDays(state);
    const newInvasion = [...active.keys()].some((p) => !this.invasions.has(p));
    this.invasions = active;
    const { eco } = state;
    const month = dateOfTick(tick).month;
    const warriors = armyWarriorsByOwner(state.armies).get(1) ?? 0;
    const previous = this.lastFood;
    let newFoodRisk = false;
    const low = new Set(eco.provinces.filter(p => controlOf(p) < 20).map(p => p.id));
    const newLow = [...low].some(id => !this.lowControl.has(id));
    this.lowControl = low;
    if (eco !== previous?.eco) {
      const g = governance(eco, world);
      this.governanceWarning = [
        ...(g.overload > 0 ? [t('governance.overload').replace('{burden}', String(g.burden)).replace('{capacity}', String(g.capacity))] : []),
        ...(low.size > 0 ? [t('governance.low').replace('{n}', String(low.size))] : []),
      ].join(' · ') || null;
    }
    if (eco !== previous?.eco || month !== previous.month || warriors !== previous.warriors) {
      const payments = playerFoodPayments(state.tribes, eco.monthsRun);
      const forecast = foodOutlook(eco, world, tick, warriors, payments);
      const risk = eco.provinces.length > 0 && forecast.monthsUntilEmpty !== null && forecast.monthsUntilEmpty <= FOOD_WARNING_MONTHS;
      const winterRisk = eco.provinces.length > 0 && forecast.winterMinimum?.stock === 0;
      // An early winter warning must not consume the optional pause when a shortage becomes imminent.
      newFoodRisk = risk && !this.imminentFoodRisk;
      this.imminentFoodRisk = risk;
      this.food = risk || winterRisk ? [
        t('threat.food').replace('{forecast}', eco.food <= 0 ? t('outlook.none') : outlookLine(forecast)),
        winterOutlookLine(forecast), t('outlook.helpShort'),
        ...(warriors + otherMilitaryPeople(eco) > 0 ? [t('outlook.helpShortArmy')] : []),
        ...(payments ? [t('outlook.helpShortTribute')] : []),
      ].join(' · ') : null;
      this.lastFood = { eco, month, warriors };
    }
    const ready = tick !== this.lastReadyTick && eco.events.some(e => e.kind === 'armyReady' && e.tick === tick);
    if (ready) this.lastReadyTick = tick;
    return (newInvasion && this.pauseInvasion) || (newFoodRisk && this.pauseFood) || (ready && this.pauseReady)
      || (newLow && this.pauseControl);
  }

  invasionRows(seed: string): { province: number; text: string }[] {
    return [...this.invasions].map(([province, days]) => ({
      province, text: t('threat.invasion').replace('{name}', provinceName(seed, province)).replace('{days}', String(days)),
    }));
  }

  get foodWarning(): string | null { return this.food; }

  reset(): void {
    this.invasions.clear();
    this.lowControl.clear();
    this.governanceWarning = null;
    this.food = null;
    this.imminentFoodRisk = false;
    this.lastFood = null;
    this.lastReadyTick = -1;
  }
}

export class ThreatAlerts {
  readonly monitor = new ThreatMonitor();
  readonly element = el('div', 'threat-alerts ui-panel');
  private readonly rows = el('div', 'threat-alerts__rows');
  private readonly food = el('p', 'threat-alerts__food');
  private readonly governance = el('p', 'threat-alerts__food');
  private readonly buttons = new Map<number, HTMLButtonElement>();
  /** Pause preferences; mounted by the owner (the army panel), not in the floating strip. */
  readonly settings = el('details', 'threat-alerts__settings');
  /** HUD is on; the strip itself shows only while there is an alert. */
  private shown = false;
  private resizeObserver: ResizeObserver | undefined;
  private resizeListener: (() => void) | undefined;

  constructor(parent: HTMLElement, above: readonly HTMLElement[], private readonly onProvince: (id: number) => void) {
    this.element.hidden = true;
    this.food.hidden = true;
    this.governance.hidden = true;
    this.governance.setAttribute('role', 'status');
    this.food.setAttribute('role', 'status');
    const settings = this.settings;
    settings.append(el('summary', undefined, t('threat.preferences')));
    for (const [key, label] of [
      ['pauseInvasion', 'threat.pauseInvasion'], ['pauseFood', 'threat.pauseFood'],
      ['pauseReady', 'military.pauseReady'], ['pauseControl', 'governance.pause'],
    ] as const) {
      const field = el('input');
      field.type = 'checkbox';
      field.checked = this.monitor[key];
      field.addEventListener('change', () => { this.monitor[key] = field.checked; });
      const row = el('label');
      row.append(field, t(label));
      settings.append(row);
    }
    this.element.append(this.rows, this.food, this.governance);
    parent.append(this.element);

    const align = (): void => {
      const bottom = Math.max(...above.map((bar) => bar.getBoundingClientRect().bottom));
      this.element.style.top = `${Math.ceil(bottom) + 4}px`;
    };
    this.resizeListener = align;
    this.resizeObserver = new ResizeObserver(align);
    for (const bar of above) this.resizeObserver.observe(bar);
    window.addEventListener('resize', align);
  }

  update(seed: string): void {
    const rows = this.monitor.invasionRows(seed);
    const active = new Set(rows.map(({ province }) => province));
    for (const [province, button] of this.buttons) {
      if (active.has(province)) continue;
      button.remove();
      this.buttons.delete(province);
    }
    for (const { province, text } of rows) {
      let button = this.buttons.get(province);
      if (!button) {
        button = el('button', 'ui-button');
        button.type = 'button';
        button.addEventListener('click', () => this.onProvince(province));
        this.buttons.set(province, button);
        this.rows.append(button);
      }
      if (button.textContent !== text) button.textContent = text;
    }
    const warning = this.monitor.foodWarning;
    if (this.food.textContent !== (warning ?? '')) this.food.textContent = warning ?? '';
    this.food.hidden = warning === null;
    this.food.title = warning === null ? '' : t('outlook.conditional');
    const governance = this.monitor.governanceWarning;
    if (this.governance.textContent !== (governance ?? '')) this.governance.textContent = governance ?? '';
    this.governance.hidden = governance === null;
    this.element.hidden = !this.shown || (this.buttons.size === 0 && warning === null && governance === null);
  }

  setVisible(on: boolean): void {
    this.shown = on;
    this.element.hidden = !on || (this.buttons.size === 0 && this.monitor.foodWarning === null && this.monitor.governanceWarning === null);
  }

  sync(state: ThreatState, world: World, clock: Clock): Clock {
    const warn = this.monitor.check(state, world, clock.tick);
    this.update(state.eco.seed);
    return warn && !clock.paused ? { ...clock, paused: true, carryMs: 0 } : clock;
  }

  reset(): void {
    this.monitor.reset();
    this.update('');
  }

  /** Disconnects the ResizeObserver and removes the window resize listener. */
  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    if (this.resizeListener) window.removeEventListener('resize', this.resizeListener);
    this.resizeListener = undefined;
  }
}
