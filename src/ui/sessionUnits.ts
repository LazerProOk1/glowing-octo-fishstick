import type { Clock } from '../game/clock';
import type { Economy } from '../game/economy';
import { ownersArray } from '../game/owners';
import type { Scouts } from '../game/scouts';
import { sendSettlers, type Settlers } from '../game/settlers';
import type { Tribe } from '../game/tribes';
import { isVisible } from '../game/visibility';
import { t } from '../i18n/ru';
import type { MapView } from '../render/MapView';
import type { ScoutPath } from '../render/scoutLayer';
import type { World } from '../sim/world/types';
import { dayFraction, ScoutPreview, scoutTokens } from './scoutControl';
import { SettleMode, SettlePreview, settlerMarker } from './settlerControl';
import type { ProvinceTooltip } from './tooltip';
import { isKnownTribeLand, tribeNameById } from './tribeSession';

export type Order = { kind: 'scout'; id: number } | { kind: 'settlers'; home: number };

export function trySendSettlers(
  eco: Economy,
  world: World,
  vis: Uint8Array,
  settlers: readonly Settlers[],
  tribes: readonly Tribe[],
  home: number,
  target: number,
  tick: number,
  settleMode: SettleMode,
): { eco: Economy; groups: Settlers[] } | null {
  const owners = ownersArray({ eco, tribes, vis });
  const result = sendSettlers(eco, world, vis, settlers, home, target, tick, owners);
  if (typeof result !== 'string') return result;
  if (result === 'taken') {
    if (isVisible(vis, target)) {
      settleMode.rejectText(t('settle.taken').replace('{tribe}', tribeNameById(tribes, owners[target] ?? 0, eco.seed)));
    } else {
      settleMode.reject('unknown');
    }
  } else {
    settleMode.reject(result);
  }
  return null;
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

export interface DrawUnitsInput {
  clock: Clock;
  world: World;
  eco: Economy | null;
  vis: Uint8Array | null;
  scouts: Scouts;
  settlers: readonly Settlers[];
  tribes: readonly Tribe[];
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
  clock, world, eco, vis, scouts, settlers, tribes, order, hovered, owners,
  preview, settlePreview, settleMode, view, tooltip,
}: DrawUnitsInput): void {
  const fraction = dayFraction(clock);
  const paths: ScoutPath[] = [];
  const selected = order?.kind === 'scout' ? order.id : null;
  const tokens = scoutTokens(world, eco, scouts, { fraction, selected, hovered }, preview, paths);
  if (eco) {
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
  tooltip.setOrderInfo(target ? hovered : null, settleMode.update(view, world, eco, vis, home, hovered, target, owners ?? undefined));
  view.setScouts(tokens);
  view.setScoutPaths(paths);
}
