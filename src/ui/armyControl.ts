import {
  DISBAND_RETURN_DAYS, GATHER_DAYS, MAX_PLAYER_ARMIES, MIN_RECRUIT_POP, OCCUPY_DAYS, RECRUIT_SIZES, WOOD_PER_WARRIOR,
  disbandError, marchError, pathDays, recruitError,
  type Army, type ArmyState, type DisbandError, type MarchError, type RecruitError, type RecruitSize,
} from '../game/armies';
import type { BattleReason } from '../game/battles';
import { dateOfTick } from '../game/calendar';
import type { Economy, FallenTribe } from '../game/economy';
import type { GameEvent } from '../game/events';
import { provinceName } from '../game/names';
import type { Tribe } from '../game/tribes';
import { fillText } from '../game/choices';
import { formatDate, formatInt, t } from '../i18n/ru';
import type { TooltipCard } from './richTooltip';
import { tribeNameById } from './tribeSession';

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
    case 'noPeople': return t('army.recruitErr.noPeople').replace('{n}', String(MIN_RECRUIT_POP));
    case 'noWood': return t('army.recruitErr.noWood');
    case 'limit': return t('army.recruitErr.limit').replaceAll('{n}', String(MAX_PLAYER_ARMIES));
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
  returningText: string | null;
}

export function armyRowModel(
  state: ArmyState,
  army: Army,
  orderingArmyId: number | null,
  selectedArmyId: number | null,
): ArmyRowModel {
  const inBattle = army.battle !== null;
  const inOwn = state.eco.provinces.some((p) => p.id === army.province);
  const disbandErr = disbandError(state, army.id);
  const disbandReason = disbandErr ? disbandErrorText(disbandErr) : null;
  const isMarching = army.task === 'march' && army.target !== null && army.path.length > 0;
  const homeReason = inBattle ? t('army.err.inBattle') : (inOwn && !isMarching) ? t('army.err.alreadyHome') : null;
  const battleReason = inBattle ? t('army.err.inBattle') : null;

  const reasons: string[] = [];
  if (battleReason) {
    reasons.push(battleReason);
  } else {
    if (homeReason) reasons.push(`${t('army.btn.home')}: ${homeReason.toLowerCase()}`);
    if (disbandReason) reasons.push(disbandReason);
  }

  const gatheringText = (army.gatherDays ?? 0) > 0
    ? t('army.gathering').replace('{done}', String(army.gatherDays!)).replace('{total}', String(GATHER_DAYS))
    : null;

  const returning = state.eco.returningWarriors?.find((r) => r.province === army.province);
  const returningText = returning
    ? t('army.returning').replace('{done}', String(returning.daysLeft)).replace('{total}', String(DISBAND_RETURN_DAYS))
    : null;

  return {
    id: army.id,
    name: t('army.name').replace('{n}', String(army.id)),
    warriors: warriorsText(army.warriors),
    location: t('army.location').replace('{name}', provinceName(state.world.params.seed, army.province)),
    taskText: armyTaskText(state, army),
    inBattle,
    occupyText: army.occupyDays > 0
      ? t('army.occupy').replace('{done}', String(army.occupyDays)).replace('{total}', String(OCCUPY_DAYS))
      : null,
    occupyRatio: Math.min(1, army.occupyDays / OCCUPY_DAYS),
    selected: selectedArmyId === army.id,
    defend: { disabled: inBattle, pressed: army.task === 'defend', reason: battleReason },
    march: { disabled: inBattle, pressed: orderingArmyId === army.id, reason: battleReason },
    home: { disabled: inBattle || (inOwn && !isMarching), pressed: army.task === 'home' && !inOwn, reason: homeReason },
    disband: { disabled: disbandErr !== null, pressed: false, reason: disbandReason },
    reasons,
    gatheringText,
    returningText,
  };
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
}

export interface RecruitPanelModel {
  chips: RecruitChipModel[];
  reason: string | null;
  limitText: string | null;
}

export function recruitPanelModel(eco: Economy, armies: readonly Army[], province: number): RecruitPanelModel {
  const owned = eco.provinces.find((entry) => entry.id === province);
  const pop = owned?.pop ?? 0;
  const woodWhole = Math.floor(eco.wood / 100);
  const popShort = pop < MIN_RECRUIT_POP;

  const chips: RecruitChipModel[] = RECRUIT_SIZES.map((size) => {
    const error = recruitError({ eco, armies }, province, size);
    const woodNeed = (size * WOOD_PER_WARRIOR) / 100;
    const woodShort = woodWhole < woodNeed;
    const reason = error ? recruitErrorText(error) : null;
    const rows = [
      { label: t('resource.population'), amount: `${pop} / ${MIN_RECRUIT_POP}`, tone: popShort ? 'negative' as const : 'neutral' as const },
      { label: t('resource.wood'), amount: `${Math.max(0, woodWhole)} / ${woodNeed}`, tone: woodShort ? 'negative' as const : 'neutral' as const },
    ];
    return {
      size,
      label: t('army.recruitChip').replace('{n}', String(size)),
      cost: t('army.recruitCost').replace('{pop}', String(size)).replace('{wood}', String(woodNeed)),
      popShort,
      woodShort,
      disabled: error !== null,
      reason,
      card: {
        title: t('army.recruitLabel').replace('{n}', String(size)),
        value: t('army.recruitCost').replace('{pop}', String(size)).replace('{wood}', String(woodNeed)),
        rows,
        ...(reason ? { note: reason } : {}),
      },
    };
  });

  const errors = RECRUIT_SIZES.map((size) => recruitError({ eco, armies }, province, size));
  const firstErr = errors[0] ?? null;
  let reason: string | null = null;
  if (firstErr === 'limit' || firstErr === 'noPeople' || firstErr === 'notOwn') {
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

  const currentArmies = armies.filter((a) => a.owner === 1).length;
  const limitText = currentArmies >= MAX_PLAYER_ARMIES
    ? t('army.limitText').replace('{current}', String(currentArmies)).replace('{max}', String(MAX_PLAYER_ARMIES))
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

function modalReasonSentence(reason: BattleReason, won: boolean, isDefender: boolean): string {
  const role = won && isDefender ? 'defWin' : !won && !isDefender ? 'attLose' : 'other';
  switch (reason) {
    case 'terrainHills': return capitalizeSentence(t(`battle.reason.terrainHills.${role}`));
    case 'terrainMountains': return capitalizeSentence(t(`battle.reason.terrainMountains.${role}`));
    case 'terrainForest': return capitalizeSentence(t(`battle.reason.terrainForest.${role}`));
    case 'terrainJungle': return capitalizeSentence(t(`battle.reason.terrainJungle.${role}`));
    case 'riverCrossing': return capitalizeSentence(t('battle.reason.riverCrossing'));
    case 'outnumbered': return capitalizeSentence(t('battle.reason.outnumbered'));
    case 'outnumbering': return capitalizeSentence(t('battle.reason.outnumbering'));
    case 'attrition': return capitalizeSentence(t('battle.modal.attrition'));
  }
}

export function battleReportModel(
  event: BattleEndedEvent,
  seed: string,
  tribes?: readonly Tribe[],
  fallen?: readonly FallenTribe[],
): BattleModalModel {
  const { report } = event;
  const provName = provinceName(seed, event.province);
  const date = formatDate(dateOfTick(event.tick));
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

  // Old saves carry one flat reason list; new reports split it by side (from the player's view).
  const legacy = Array.isArray(report.reasons) ? (report.reasons as readonly BattleReason[]) : null;
  const reasonsList = legacy ?? [...report.reasons.ours, ...report.reasons.theirs];
  const splitReasons = legacy
    ? { ours: legacy.map((r) => modalReasonSentence(r, won, isDefender)), theirs: [] as string[] }
    : {
        ours: report.reasons.ours.map((r) => modalReasonSentence(r, won, isDefender)),
        theirs: report.reasons.theirs.map((r) => modalReasonSentence(r, won, !isDefender)),
      };

  return {
    title: t(won ? 'battle.title.win' : 'battle.title.lose').replace('{name}', provName),
    flavour: fillText(t('battle.flavour'), { name: provName, date }),
    won,
    sides: [ourSide, theirSide],
    winnerText,
    terrainText,
    whyTitle: t('battle.whyTitle'),
    reasons: reasonsList.map((r) => modalReasonSentence(r, won, isDefender)),
    whyOurs: splitReasons.ours,
    whyTheirs: splitReasons.theirs,
  };
}
