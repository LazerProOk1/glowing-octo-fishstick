import {
  MIN_RECRUIT_POP, OCCUPY_DAYS, RECRUIT_SIZES, WOOD_PER_WARRIOR,
  armyNumber, disbandError, marchError, mergeError, pathDays, recruitArmy, recruitError,
  type Army, type ArmyState, type DisbandError, type MarchError, type RecruitError, type RecruitSize,
} from '../game/armies';
import { battleReasonLines } from './battleReasons';
import type { HistoryState } from '../game/history';
import { eventDate } from './historyModel';
import { foodProjection, type Economy, type FallenTribe } from '../game/economy';
import { foodOutlook, playerFoodPayments } from '../game/foodOutlook';
import type { GameEvent } from '../game/events';
import { provinceName } from '../game/names';
import { armyStepDays, pathTravelDays } from '../game/armyPath';
import { projectMusters } from '../game/recruitment';
import { manpower, localAvailable } from '../game/manpower';
import { armyWarriorsByOwner } from '../game/strength';
import type { Tribe } from '../game/tribes';
import { fillText } from '../game/choices';
import { formatInt, t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { signedAmount } from './breakdownModel';
import type { TooltipCard } from './richTooltip';
import { tribeNameById } from './tribeSession';
import { outlookLine } from './wayModel';

export type BattleEndedEvent = Extract<GameEvent, { kind: 'battleEnded' }>;

export function warriorsText(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const key = mod10 === 1 && mod100 !== 11
    ? 'army.warriors.one'
    : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
      ? 'army.warriors.few'
      : 'army.warriors.many';
  return t(key).replace('{n}', formatInt(n));
}

export function recruitErrorText(error: RecruitError): string {
  switch (error) {
    case 'notOwn': return t('army.recruitErr.notOwn');
    case 'control': return t('governance.recruitBlocked');
    case 'noPeople': return t('army.recruitErr.noPeople').replace('{n}', String(MIN_RECRUIT_POP));
    case 'noWood': return t('army.recruitErr.noWood');
    case 'limit': return t('army.recruitErr.limit');
  }
}

export function disbandErrorText(error: DisbandError): string {
  switch (error) {
    case 'inBattle': return t('army.err.inBattle');
    case 'notOwn': return t('army.err.notOwn');
    case 'notFound': return t('army.err.notFound');
  }
}

export function marchErrorText(error: MarchError): string {
  return t(`army.marchErr.${error}`);
}

export function armyTaskText(state: ArmyState, army: Army): string {
  const seed = state.world.params.seed;
  if (army.task === 'defend') {
    if (army.path.length > 0 && army.target !== null) {
      const days = pathDays(state, army.id, army.target) ?? army.daysLeft;
      return fillText(t('army.task.defendIntercept'), {
        name: provinceName(seed, army.target),
        n: String(days),
      });
    }
    return t('army.task.defend');
  }
  if (army.task === 'home') {
    if (army.path.length === 0 && state.eco.provinces.some((p) => p.id === army.province)) return t('army.task.atHome');
    if (army.path.length > 0 && army.target !== null) {
      const days = pathDays(state, army.id, army.target) ?? army.daysLeft;
      return t('army.task.homeDays').replace('{n}', String(days));
    }
    return t('army.task.home');
  }
  if (army.target !== null && army.path.length > 0) {
    const days = pathDays(state, army.id, army.target) ?? army.daysLeft;
    return fillText(t('army.task.march'), {
      name: provinceName(seed, army.target),
      n: String(days),
    });
  }
  return t('army.task.marchIdle').replace('{name}', provinceName(seed, army.province));
}

export interface ArmyActionState {
  disabled: boolean;
  pressed: boolean;
  reason: string | null;
}

export interface ArmyRowModel {
  id: number;
  name: string;
  warriors: string;
  location: string;
  taskText: string;
  inBattle: boolean;
  occupyText: string | null;
  occupyRatio: number;
  selected: boolean;
  defend: ArmyActionState;
  march: ArmyActionState;
  home: ArmyActionState;
  disband: ArmyActionState;
  reasons: string[];
  gatheringText: string | null;
  canMerge: boolean;
  mergeProvince: number;
}

export function armyRowModel(
  state: ArmyState,
  army: Army,
  orderingArmyId: number | null,
  selectedArmyId: number | null,
): ArmyRowModel {
  const inBattle = army.battle !== null;
  const inOwn = state.eco.provinces.some((p) => p.id === army.province);
  const occupying = army.occupyDays > 0 && !inOwn && !inBattle && army.path.length === 0;
  const disbandErr = disbandError(state, army.id);
  const disbandReason = disbandErr ? disbandErrorText(disbandErr) : null;
  const isMarching = army.task === 'march' && army.target !== null && army.path.length > 0;
  const battleReason = inBattle ? t('army.err.inBattle') : null;
  const gathering = (army.gatherDays ?? 0) > 0;
  const gatheringText = gathering ? t('army.gathering').replace('{n}', String(army.gatherDays)) : null;
  const taskReason = battleReason ?? gatheringText ?? (army.kind === 'militia' ? t('army.militia') : null);
  const homeReason = taskReason ?? ((inOwn && !isMarching) ? t('army.err.alreadyHome') : null);

  const reasons: string[] = [];
  if (battleReason) {
    reasons.push(battleReason);
  } else {
    if (homeReason && !gathering) reasons.push(`${t('army.btn.home')}: ${homeReason.toLowerCase()}`);
    if (disbandReason) reasons.push(disbandReason);
  }

  return {
    id: army.id,
    name: army.kind === 'militia' ? t('army.militia') : t('army.name').replace('{n}', String(armyNumber(army))),
    warriors: warriorsText(army.warriors),
    location: t('army.location').replace('{name}', provinceName(state.world.params.seed, army.province)),
    taskText: armyTaskText(state, army),
    inBattle,
    occupyText: occupying
      ? t('army.occupy').replace('{done}', String(army.occupyDays)).replace('{total}', String(OCCUPY_DAYS))
      : null,
    occupyRatio: occupying ? Math.min(1, army.occupyDays / OCCUPY_DAYS) : 0,
    selected: selectedArmyId === army.id,
    defend: { disabled: taskReason !== null, pressed: army.task === 'defend', reason: taskReason },
    march: { disabled: taskReason !== null, pressed: orderingArmyId === army.id, reason: taskReason },
    home: { disabled: homeReason !== null, pressed: army.task === 'home' && !inOwn, reason: homeReason },
    disband: { disabled: disbandErr !== null, pressed: false, reason: disbandReason },
    reasons,
    gatheringText,
    canMerge: army.owner === 1 && mergeError(state, army.province) === null,
    mergeProvince: army.province,
  };
}

export function returningWarriorRows(eco: Economy, world?: World): string[] {
  return (eco.returningWarriors ?? []).map(g => {
    const name = provinceName(eco.seed, g.province);
    const count = warriorsText(g.warriors);
    if (g.displaced) return fillText(t('army.returnDisplaced'), { name, count });
    const first = g.path?.[0];
    if (g.current !== undefined && g.current !== g.province && first === undefined)
      return fillText(t('army.returnPlanning'), { name, count });
    const travel = world && first !== undefined && g.current !== undefined
      ? (g.travelDaysLeft || armyStepDays(world, g.current, first)) + pathTravelDays(world, first, g.path!.slice(1)) : 0;
    return fillText(t('army.returningGroup'), { name, count, days: String(g.daysLeft + travel) });
  });
}

export type ArmyMarchResult =
  | { kind: 'here' }
  | { kind: 'valid'; days: number }
  | { kind: 'invalid'; error: MarchError; text: string };

export function armyMarchTarget(state: ArmyState, armyId: number, target: number): ArmyMarchResult {
  const err = marchError(state, armyId, target);
  if (err !== null) return { kind: 'invalid', error: err, text: marchErrorText(err) };
  const days = pathDays(state, armyId, target);
  if (days === null) return { kind: 'invalid', error: 'unreachable', text: marchErrorText('unreachable') };
  if (days === 0) return { kind: 'here' };
  return { kind: 'valid', days };
}

export interface RecruitChipModel {
  size: RecruitSize;
  label: string;
  cost: string;
  popShort: boolean;
  woodShort: boolean;
  disabled: boolean;
  reason: string | null;
  card: TooltipCard;
  forecast: string | null;
}

export interface RecruitPanelModel {
  chips: RecruitChipModel[];
  reason: string | null;
  limitText: string | null;
}

export function recruitPanelModel(eco: Economy, armies: readonly Army[], province: number, world?: World, tick = 0, tribes: readonly Tribe[] = []): RecruitPanelModel {
  const owned = eco.provinces.find((entry) => entry.id === province);
  const woodWhole = Math.floor(eco.wood / 100);
  const warriors = armyWarriorsByOwner(armies).get(1) ?? 0;
  const baseline = projectMusters(eco, warriors);
  const payments = world ? playerFoodPayments(tribes, eco.monthsRun) : undefined;
  const baseFood = world ? foodProjection(baseline.eco, world, tick, 1, baseline.warriors, payments)[0] : undefined;

  const chips: RecruitChipModel[] = RECRUIT_SIZES.map((size) => {
    const error = recruitError({ eco, armies, tribes }, province, size);
    const woodNeed = (size * WOOD_PER_WARRIOR) / 100;
    const woodShort = woodWhole < woodNeed;
    const reason = error ? recruitErrorText(error) : null;
    const recruited = error === null && world ? recruitArmy({ eco, armies, tribes, world }, province, size) : null;
    let forecast = null;
    if (recruited && typeof recruited !== 'string' && world && baseFood !== undefined) {
      const projected = projectMusters(recruited.eco, warriors);
      const afterFood = foodProjection(projected.eco, world, tick, 1, projected.warriors, payments)[0] ?? baseFood;
      const outlook = foodOutlook(projected.eco, world, tick, projected.warriors, payments);
      const shortage = recruited.eco.food <= 0 ? t('outlook.none') : outlook.emptyMonth === null ? t('army.recruitSafe') : outlookLine(outlook);
      forecast = fillText(t('army.recruitForecast'), { delta: signedAmount(afterFood - baseFood), forecast: shortage });
    }
    const rows = [
      { label: t('resource.population'), amount: `${owned ? localAvailable(owned) : 0} / ${size}`, tone: (!owned || size > localAvailable(owned)) ? 'negative' as const : 'neutral' as const },
      { label: t('resource.wood'), amount: `${Math.max(0, woodWhole)} / ${woodNeed}`, tone: woodShort ? 'negative' as const : 'neutral' as const },
    ];
    return {
      size,
      label: t('army.recruitChip').replace('{n}', String(size)),
      cost: t('army.recruitCost').replace('{pop}', String(size)).replace('{wood}', String(woodNeed)),
      popShort: !owned || size > localAvailable(owned),
      woodShort,
      disabled: error !== null,
      reason,
      forecast,
      card: {
        title: t('army.recruitLabel').replace('{n}', String(size)),
        value: t('army.recruitCost').replace('{pop}', String(size)).replace('{wood}', String(woodNeed)),
        rows,
        ...(reason ? { note: reason } : forecast ? { note: [forecast, t('outlook.conditional'), ...(payments ? [t('outlook.payments')] : [])].join('\n') } : {}),
      },
    };
  });

  const errors = RECRUIT_SIZES.map((size) => recruitError({ eco, armies, tribes }, province, size));
  const firstErr = errors[0] ?? null;
  let reason: string | null = null;
  if (firstErr === 'control' || firstErr === 'limit' || firstErr === 'noPeople' || firstErr === 'notOwn') {
    reason = recruitErrorText(firstErr);
  } else {
    const woodBlocked = RECRUIT_SIZES.filter((_, i) => errors[i] === 'noWood');
    if (woodBlocked.length === RECRUIT_SIZES.length) {
      reason = recruitErrorText('noWood');
    } else if (woodBlocked.length > 0) {
      reason = t('army.recruitErrPartial').replace('{sizes}', woodBlocked.join(', '));
    } else if (firstErr !== null) {
      reason = recruitErrorText(firstErr);
    }
  }

  const order = eco.musterOrders?.find(o => o.province === province);
  if (order) reason = order.phase === 'training'
    ? t('army.musterTraining').replace('{n}', String(order.trainingDaysLeft))
    : fillText(t('army.musterProgress'), { n: String(order.gathered), total: String(order.requested) });
  const m = manpower(eco, armies, 1);
  const limitText = m.slots >= m.armyLimit
    ? t('army.limitText').replace('{current}', String(m.slots)).replace('{max}', String(m.armyLimit))
    : null;

  return { chips, reason, limitText };
}

export interface BattleSideView {
  name: string;
  role: string;
  start: number;
  end: number;
  isPlayer: boolean;
  isWinner: boolean;
}

export interface BattleModalModel {
  title: string;
  flavour: string;
  won: boolean;
  sides: [BattleSideView, BattleSideView];
  winnerText: string;
  terrainText: string;
  whyTitle: string;
  reasons: string[];
  whyOurs: string[];
  whyTheirs: string[];
}

function capitalizeSentence(text: string): string {
  if (!text) return text;
  const first = text.charAt(0).toUpperCase() + text.slice(1);
  return first.endsWith('.') ? first : `${first}.`;
}

export function battleReportModel(
  event: BattleEndedEvent,
  seed: string,
  tribes?: readonly Tribe[],
  fallen?: readonly FallenTribe[],
  history?: HistoryState,
): BattleModalModel {
  const { report } = event;
  const provName = provinceName(seed, event.province);
  const date = eventDate(event.tick, history);
  const won = report.winner === 1;
  const isDefender = report.defender.owner === 1;

  const sideName = (owner: number): string =>
    owner === 1 ? t('battle.ourSide') : t('battle.enemySide').replace('{tribe}', tribeNameById(tribes, owner, seed, fallen));

  const ours = isDefender ? report.defender : report.attacker;
  const theirs = isDefender ? report.attacker : report.defender;

  const ourSide: BattleSideView = {
    name: sideName(ours.owner),
    role: t(isDefender ? 'battle.role.defender' : 'battle.role.attacker'),
    start: ours.start,
    end: ours.end,
    isPlayer: ours.owner === 1,
    isWinner: report.winner === ours.owner,
  };
  const theirSide: BattleSideView = {
    name: sideName(theirs.owner),
    role: t(isDefender ? 'battle.role.attacker' : 'battle.role.defender'),
    start: theirs.start,
    end: theirs.end,
    isPlayer: theirs.owner === 1,
    isWinner: report.winner === theirs.owner,
  };

  const terrainBase = t(`battle.terrain.${report.terrain}`);
  const terrainText = report.river ? `${terrainBase} · ${t('battle.riverSuffix')}` : terrainBase;
  const winnerText = report.winner === 1
    ? t('battle.winnerUs')
    : t('battle.winnerTribe').replace('{tribe}', tribeNameById(tribes, report.winner, seed, fallen));

  const lines = battleReasonLines(report);
  const whyOurs = lines.ours.map(capitalizeSentence);
  const whyTheirs = lines.theirs.map(capitalizeSentence);

  return {
    title: t(won ? 'battle.title.win' : 'battle.title.lose').replace('{name}', provName),
    flavour: fillText(t('battle.flavour'), { name: provName, date }),
    won,
    sides: [ourSide, theirSide],
    winnerText,
    terrainText,
    whyTitle: t('battle.whyTitle'),
    reasons: lines.all.map(capitalizeSentence),
    whyOurs,
    whyTheirs,
  };
}
