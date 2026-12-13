import { governance, projectedSettlement, upkeepForGovernance } from '../game/governance';
import { allowedWays, monthlyAuthority, report, type Economy } from '../game/economy';
import { provinceName } from '../game/names';
import { economyModifiers } from '../game/tech/economyEffects';
import { findPath } from '../game/scouts';
import {
  canSendSettlers, settleTargetError, settlerDays, settlerCosts, type SettleError, type Settlers,
} from '../game/settlers';
import { t } from '../i18n/ru';
import type { MapView } from '../render/MapView';
import { MARK_DIM, MARK_VALID } from '../render/provinceState';
import type { ScoutPath, ScoutToken } from '../render/scoutLayer';
import type { World } from '../sim/world/types';
import { renderChips, settleBlocker, settleChips, type Chip } from './actionChips';
import { el } from './dom';
import { renderCard, type CardRow, type TooltipCard } from './richTooltip';
import { yearlyPercent } from './wayModel';
import { provinceCenter, scoutLift, scoutPosition } from './scoutControl';

const REJECT_MS = 3500;
const authorityNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

interface SettleRoute { points: ScoutPath['points']; days: number }
export type SettleTarget = SettleRoute | { error: SettleError };

export function settleHint(home: number | null): string | null {
  return home === null ? null : t('settle.hint');
}

export function settleTooltip(target: SettleTarget | null): string | null {
  if (!target) return null;
  return 'error' in target ? t(`settle.${target.error}`) : t('settle.days').replace('{n}', String(target.days));
}

/** Recheck changing eligibility without recomputing land routes to the same target. */
export class SettlePreview {
  private cached: { world: World; to: number; routes: Map<number, SettleTarget> } | null = null;

  target(world: World, eco: Economy, vis: Uint8Array, groups: readonly Settlers[], home: number, to: number): SettleTarget {
    const error = canSendSettlers(eco, groups, home) ?? settleTargetError(eco, world, vis, to);
    if (error !== null) return { error };
    if (this.cached?.world !== world || this.cached.to !== to) this.cached = { world, to, routes: new Map() };
    const cached = this.cached.routes.get(home);
    if (cached) return cached;
    const path = findPath(world, home, to);
    const route: SettleTarget = path === null ? { error: 'unreachable' } : {
      points: [home, ...path].map((id) => provinceCenter(world, id)),
      days: path.reduce((days, id) => days + settlerDays(world, id), 0),
    };
    this.cached.routes.set(home, route);
    return route;
  }

  clear(): void {
    this.cached = null;
  }
}

export interface SettleDeparture {
  target: number;
  blocker: string | null;
  chips: Chip[];
  origins: { home: number; name: string; days: number | null; reason: string | null }[];
}

/** Target-first settlement; only the chosen origin is used when the player confirms. */
export function settleDepartureModel(
  world: World, eco: Economy, vis: Uint8Array, groups: readonly Settlers[], target: number,
  owners?: Int16Array, preview = new SettlePreview(),
): SettleDeparture | null {
  const blocker = settleTargetError(eco, world, vis, target, owners);
  if (blocker === 'owned' || blocker === 'taken' || blocker === 'unknown' || blocker === 'notLand') return null;
  if (blocker !== null) {
    return { target, blocker: t(blocker === 'notAdjacent' ? 'settleTarget.adjacent' : `settle.${blocker}`), chips: [], origins: [] };
  }
  const origins = eco.provinces.map(({ id: home }) => {
    const route = preview.target(world, eco, vis, groups, home, target);
    return {
      home,
      name: provinceName(world.params.seed, home),
      days: 'error' in route ? null : route.days,
      reason: 'error' in route ? settleBlocker(route.error) ?? t(`settle.${route.error}`) : null,
    };
  });
  // Nearest usable origins first; blocked ones retain the province order.
  origins.sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity));
  return { target, blocker: null, chips: settleChips(eco, origins[0]?.home ?? -1), origins };
}

export function renderSettleDeparture(
  model: SettleDeparture, selected: number | null, onSelect: (home: number) => void, onSend: (home: number) => void,
): HTMLElement {
  const section = el('div', 'province-panel__action');
  if (model.blocker !== null) {
    section.append(el('p', 'province-panel__secondary', model.blocker));
    return section;
  }
  const picker = el('fieldset', 'province-panel__settle-origins');
  picker.append(el('legend', undefined, t('settleTarget.choose')));
  const send = el('button', 'ui-button province-panel__action-button', t('settle.send'));
  send.type = 'button';
  send.setAttribute('data-settle-focus', 'send');
  let home = model.origins.find((origin) => origin.home === selected && origin.reason === null)?.home ?? null;
  send.disabled = home === null;
  for (const origin of model.origins) {
    const option = el('input');
    option.type = 'radio';
    option.name = 'settler-origin';
    option.value = String(origin.home);
    option.setAttribute('data-settle-focus', String(origin.home));
    option.disabled = origin.reason !== null;
    option.checked = origin.home === home;
    option.addEventListener('change', () => {
      if (!option.checked || option.disabled) return;
      home = origin.home;
      onSelect(home);
      send.disabled = false;
    });
    const detail = origin.days === null ? origin.reason : t('settleTarget.travel').replace('{n}', String(origin.days));
    const row = el('label');
    row.append(option, `${origin.name} — ${detail}`);
    picker.append(row);
  }
  send.addEventListener('click', () => { if (home !== null) onSend(home); });
  section.append(renderChips(model.chips), picker, send);
  return section;
}

/** Replace the panel content before focusing its newly attached controls. */
export function replaceDepartureDetails(parent: HTMLElement, focus: string | null, ...children: HTMLElement[]): void {
  parent.replaceChildren(...children);
  if (focus === null) return;
  const control = parent.querySelector<HTMLInputElement | HTMLButtonElement>(`[data-settle-focus="${focus}"]`);
  if (control && !control.disabled) control.focus({ preventScroll: true });
}

export function settlerMarker(world: World, eco: Economy, group: Settlers, fraction: number): {
  token: ScoutToken; path: ScoutPath | null;
} {
  const position = scoutPosition(world, group, fraction, settlerDays);
  return {
    token: { id: -1 - group.home, kind: 'settlers', ...position, lift: scoutLift(world, eco, group, fraction, settlerDays), selected: false },
    path: group.next === null ? null : {
      points: [position, ...[group.next, ...group.path].map((id) => provinceCenter(world, id))], preview: false,
    },
  };
}

/** Map marks for settler mode: valid targets, other foreign land dimmed, own land untouched. */
export function settleMarks(world: World, eco: Economy, vis: Uint8Array, owners?: Int16Array): Uint8Array {
  const own = new Set(eco.provinces.map(({ id }) => id));
  const marks = new Uint8Array(world.provinces.length);
  for (const province of world.provinces) {
    if (!province.isLand || own.has(province.id)) continue;
    marks[province.id] = settleTargetError(eco, world, vis, province.id, owners) === null ? MARK_VALID : MARK_DIM;
  }
  return marks;
}

/** What settling a province would give: capacity, best way, stone, authority upkeep change, unrest warning. */
export function settleFacts(world: World, eco: Economy, to: number): { rows: CardRow[]; note?: string } {
  const province = world.provinces[to];
  const economy = world.biomes.find(({ id }) => id === province?.biome)?.economy;
  const cap = report(world, { id: to, pop: 0, carry: 0, way: null, slots: [] }, eco.season).cap;
  const best = allowedWays(world, to).reduce<{ way: string; year: number } | null>((top, way) => {
    const year = yearlyPercent(way);
    return top === null || year > top.year ? { way: t(`way.${way}`), year } : top;
  }, null);
  const projected = projectedSettlement(eco, world, [to], eco.provinces.find(p => p.pop >= 30 && (p.control ?? 100) >= 70)?.id);
  const percent = 100 + economyModifiers(eco).territorialUpkeep;
  const upkeep = upkeepForGovernance(projected, percent) - upkeepForGovernance(governance(eco, world), percent);
  const net = monthlyAuthority(eco, world) - eco.authority - upkeep;
  const note = eco.authority - settlerCosts(eco).authority + net < 0 ? t('settleCard.unrest')
    : net < 0 ? t('settleCard.drain') : undefined;
  const stone = (economy?.stone ?? 0) > 0;
  return {
    rows: [
      { label: t('settleCard.capacity'), amount: String(cap), tone: 'neutral' },
      ...(best ? [{
        label: t('settleCard.way'),
        amount: t('settleCard.wayValue').replace('{way}', best.way).replace('{n}', String(best.year)),
        tone: 'neutral' as const,
      }] : []),
      { label: t('settleCard.stone'), amount: t(stone ? 'settleCard.yes' : 'settleCard.no'), tone: stone ? 'positive' : 'neutral' },
      {
        label: t('settleCard.upkeep'),
        amount: upkeep === 0
          ? t('resource.authorityDelta').replace('{delta}', '0')
          : t('settleCard.upkeepValue').replace('{n}', authorityNumber.format(upkeep / 100)),
        tone: note ? 'negative' : 'neutral',
      },
    ],
    ...(note ? { note } : {}),
  };
}

/** Hover card of a valid target: travel days plus `settleFacts`. */
export function settleCard(world: World, eco: Economy, to: number, days: number): TooltipCard {
  return { title: t('settleCard.title'), value: t('settleCard.days').replace('{n}', String(days)), ...settleFacts(world, eco, to) };
}

/** Settler mode on the map: target marks, the hover card body, the reason of a refused click. */
export class SettleMode {
  private marked: { world: World; eco: Economy; vis: Uint8Array; owners?: Int16Array } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly hint: HTMLElement) {}

  /** Syncs the marks with the order (home null — no settler order); returns the tooltip order content. */
  update(
    view: MapView, world: World, eco: Economy | null, vis: Uint8Array | null, home: number | null,
    hovered: number | null, target: SettleTarget | null, owners?: Int16Array,
  ): string | HTMLElement[] | null {
    if (home === null || !eco || !vis) {
      if (this.marked) view.setSettleMarks(null);
      this.marked = null;
      this.clearTimer();
      return null;
    }
    const { marked } = this;
    if (marked?.world !== world || marked.eco !== eco || marked.vis !== vis || marked.owners !== owners) {
      this.marked = { world, eco, vis, owners };
      view.setSettleMarks(settleMarks(world, eco, vis, owners));
    }
    if (target === null || hovered === null) return null;
    return 'error' in target ? settleTooltip(target) : renderCard(settleCard(world, eco, hovered, target.days));
  }

  /** Cancels the rejection timer to avoid stale hints. */
  clearTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** A refused click: the reason replaces the hint for a moment. */
  reject(error: SettleError): void {
    this.rejectText(t(`settle.${error}`));
  }

  rejectText(text: string): void {
    this.hint.textContent = text;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      // Only clear our own message: another order may have replaced the hint meanwhile.
      if (!this.hint.hidden && this.hint.textContent === text) this.hint.textContent = t('settle.hint');
    }, REJECT_MS);
  }
}
