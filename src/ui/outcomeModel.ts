import type { Economy, FallenTribe } from '../game/economy';
import type { GameEvent } from '../game/events';
import type { HistoryState } from '../game/history';
import { provinceName } from '../game/names';
import { DEFEAT_MIN_POP, MIN_OWN_LAND, VICTORY_MIN_RIVALS, type GameOutcome, type VictoryProgress } from '../game/outcome';
import type { GameStats } from '../game/stats';
import type { Tribe } from '../game/tribes';
import { formatInt, t, type RuKey } from '../i18n/ru';
import { techEraRu } from '../i18n/techRu';
import { chronicleDate } from './chronicleModel';
import { tribeNameById } from './tribeSession';

const YEAR_DAYS = 365;
const MAX_SUMMARY = 5;

export interface VictoryPathView {
  /** Progress toward the land goal, 0..1. */
  ratio: number;
  landValue: string;
  provincesValue: string;
  rivalsValue: string;
  rivalsHint: string;
  defeat: string;
}

export interface ResultsStat { label: string; value: string }

export interface ResultsModel {
  victory: boolean;
  title: string;
  reason: string;
  years: string;
  stats: ResultsStat[];
  summary: string[];
  replayIdea: string;
  canContinue: boolean;
  victoryText: string | null;
}

export interface ResultsContext {
  eco: Economy;
  tribes: readonly Tribe[];
  stats: GameStats;
  progress: VictoryProgress;
  tick: number;
  history?: HistoryState;
}

/** ‰ → «12,5» (one decimal only when needed). */
function permille(n: number): string {
  const whole = Math.floor(n / 10);
  const tenth = n % 10;
  return tenth === 0 ? String(whole) : `${whole},${tenth}`;
}

export function victoryPathView(progress: VictoryProgress): VictoryPathView {
  const { landShare, landTarget, ownLand, rivalsOnLandmass, rivalsSubdued } = progress;
  return {
    ratio: landTarget > 0 ? Math.min(1, landShare / landTarget, ownLand / MIN_OWN_LAND) : 0,
    landValue: t('path.landValue').replace('{share}', permille(landShare)).replace('{target}', permille(landTarget)),
    provincesValue: t('goals.progress').replace('{value}', String(ownLand)).replace('{target}', String(MIN_OWN_LAND)),
    rivalsValue: rivalsOnLandmass === 0
      ? t('path.rivalsNone')
      : t('path.rivalsValue').replace('{done}', String(rivalsSubdued)).replace('{total}', String(rivalsOnLandmass)),
    rivalsHint: rivalsOnLandmass >= VICTORY_MIN_RIVALS
      ? t('path.winRivals')
      : t('path.rivalsUnavailable').replace('{min}', String(VICTORY_MIN_RIVALS)),
    defeat: t('path.defeat').replace('{n}', String(DEFEAT_MIN_POP)),
  };
}

function yearWord(n: number): string {
  const abs = n % 100;
  const last = abs % 10;
  if (last === 1 && abs !== 11) return t('results.year.one');
  if (last >= 2 && last <= 4 && (abs < 12 || abs > 14)) return t('results.year.few');
  return t('results.year.many');
}

/** «за 37 лет», or «меньше чем за год». */
export function yearsText(days: number): string {
  const n = Math.floor(Math.max(0, days) / YEAR_DAYS);
  return n === 0 ? t('results.yearsLess') : t('results.years').replace('{n}', String(n)).replace('{word}', yearWord(n));
}

function pair(a: number, b: number): string {
  return t('results.pair').replace('{a}', formatInt(a)).replace('{b}', formatInt(b));
}

interface SummaryItem { tick: number; text: string }

/**
 * Up to five dated lines from major events, oldest first. Include civilian milestones
 * when the campaign was not dominated by war.
 * The journal keeps only recent events, so early ones may be gone.
 */
export function chronicleSummary(
  events: readonly GameEvent[], seed: string, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[], history?: HistoryState,
): string[] {
  const name = (id: number): string => tribeNameById(tribes, id, seed, fallen);
  const items: SummaryItem[] = [];
  const met = events.find((e) => e.kind === 'metTribe');
  if (met?.kind === 'metTribe') items.push({ tick: met.tick, text: t('results.summary.met').replace('{tribe}', name(met.tribe)) });
  const war = events.find((e) => e.kind === 'warDeclared');
  if (war?.kind === 'warDeclared') items.push({ tick: war.tick, text: t('results.summary.war').replace('{tribe}', name(war.tribe)) });
  let biggest: { event: Extract<GameEvent, { kind: 'battleEnded' }>; losses: number } | null = null;
  for (const event of events) {
    if (event.kind !== 'battleEnded') continue;
    const { attacker, defender } = event.report;
    const losses = attacker.start - attacker.end + defender.start - defender.end;
    if (biggest === null || losses > biggest.losses) biggest = { event, losses };
  }
  if (biggest) {
    const key: RuKey = biggest.event.report.winner === 1 ? 'results.summary.battleWon' : 'results.summary.battleLost';
    items.push({
      tick: biggest.event.tick,
      text: t(key).replace('{place}', provinceName(seed, biggest.event.province)).replace('{n}', formatInt(biggest.losses)),
    });
  }
  const captures = events.filter((e) => e.kind === 'provinceCaptured');
  const first = captures[0];
  if (first?.kind === 'provinceCaptured') {
    const key: RuKey = captures.length > 1 ? 'results.summary.captures' : 'results.summary.capture';
    items.push({
      tick: first.tick,
      text: t(key).replace('{place}', provinceName(seed, first.province)).replace('{n}', String(captures.length)),
    });
  }
  for (const event of events) {
    if (event.kind === 'tribeDestroyed') {
      items.push({ tick: event.tick, text: t('results.summary.destroyed').replace('{tribe}', name(event.tribe)) });
    }
  }
  const latest = [...events].reverse();
  const era = latest.find((e) => e.kind === 'eraAdvanced');
  const treaty = latest.find((e) => e.kind === 'tributeStarts');
  const famine = latest.find((e) => e.kind === 'famine' && e.deaths > 0);
  const settled = events.find((e) => e.kind === 'settled');
  function add(event: { tick: number } | undefined, text: string): void {
    if (event && items.length < MAX_SUMMARY) items.push({ tick: event.tick, text });
  }
  if (era?.kind === 'eraAdvanced') add(era, t('results.summary.era').replace('{era}', techEraRu[era.era]));
  if (treaty?.kind === 'tributeStarts') {
    add(treaty, t(treaty.payer === 'player' ? 'results.summary.treatyPay' : 'results.summary.treatyReceive')
      .replace('{tribe}', name(treaty.tribe)));
  }
  if (famine?.kind === 'famine') add(famine, t('results.summary.famine').replace('{n}', formatInt(famine.deaths)));
  if (settled?.kind === 'settled') add(settled, t('results.summary.settled').replace('{place}', provinceName(seed, settled.province)));
  const lines = items
    .sort((a, b) => a.tick - b.tick)
    .slice(0, MAX_SUMMARY)
    .map(({ tick, text }) => t('chronicle.line').replace('{date}', chronicleDate(tick, history)).replace('{text}', text));
  return lines.length > 0 ? lines : [t('results.summary.empty')];
}

export const endedVictoryContinuation = (outcome: GameOutcome | null, homeCount: number): boolean =>
  outcome?.kind === 'victory' && homeCount === 0;

export function resultsModel(outcome: GameOutcome, ctx: ResultsContext): ResultsModel {
  const { eco, tribes, stats, progress, tick, history } = ctx;
  const victory = outcome.kind === 'victory';
  const ownLand = progress.ownLand ?? eco.provinces.length;
  const totalLand = progress.totalLand ?? 0;
  const percent = totalLand > 0 ? Math.round((ownLand / totalLand) * 100) : 0;
  const ended = endedVictoryContinuation(outcome, ownLand);
  const victoryText = ended || outcome.kind !== 'victory' ? null : outcome.reason === 'subdued'
    ? t('results.subduedValue').replace('{done}', formatInt(progress.rivalsSubdued))
      .replace('{total}', formatInt(progress.rivalsOnLandmass))
    : t('victory.provinces').replace('{own}', formatInt(ownLand)).replace('{total}', formatInt(totalLand))
      .replace('{percent}', formatInt(percent));

  return {
    victory,
    title: t(victory ? 'results.victory' : 'results.defeat'),
    reason: ended ? t('results.wonThenNoLand') : t(`results.reason.${outcome.reason}`),
    canContinue: victory && !ended,
    years: history ? t('history.resultsDuration').replace('{duration}', yearsText(tick - stats.startTick)) : yearsText(tick - stats.startTick),
    stats: [
      { label: t('results.stat.peakPop'), value: formatInt(stats.peakPop) },
      { label: t('results.stat.peakProvinces'), value: formatInt(stats.peakProvinces) },
      { label: t('results.stat.battles'), value: pair(stats.battlesWon, stats.battlesLost) },
      { label: t('results.stat.provinces'), value: pair(stats.provincesCaptured, stats.provincesLost) },
      { label: t('results.stat.tribes'), value: pair(progress.rivalsSubdued, stats.tribesDestroyed) },
      { label: t('results.stat.wars'), value: formatInt(stats.wars) },
    ],
    summary: chronicleSummary(eco.events, eco.seed, tribes, eco.fallenTribes, history),
    replayIdea: outcome.reason === 'land' && progress.rivalsOnLandmass < VICTORY_MIN_RIVALS
      ? t('results.replay.landNewMap') : t(`results.replay.${outcome.reason}`),
    victoryText,
  };
}
