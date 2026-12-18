import type { Army } from '../game/armies';
import { fillText } from '../game/choices';
import type { Economy } from '../game/economy';
import {
  firstPeaceMonth, pactError, peaceError, peaceTributePayer, tributeError, tributeOutlook, warError,
  type PeaceKind, type RelationError,
} from '../game/relations';
import { musterByOwner, strengthHundredths } from '../game/strength';
import { tributePressure } from '../game/relationsPolicy';
import type { Relation, Tribe } from '../game/tribes';
import { formatInt, t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { pactChips, warChips, type Chip } from './actionChips';
import { tribeCardModel, type DiplomacyHandlers, type TribeCardModel } from './neighboursModel';
import { formatMonthYear, formatRelationFood } from './tribeSession';

export interface TribeWindowHandlers extends DiplomacyHandlers {
  onPact(tribeId: number): void;
  onTribute(tribeId: number): void;
  onWar(tribeId: number): void;
  onPeace(tribeId: number, kind: PeaceKind): void;
}

export interface RelationActionModel {
  label: string;
  chips: Chip[];
  disabled: boolean;
  reason: string | null;
  note: string | null;
}

export interface MemoryLineModel {
  text: string;
  tone: 'positive' | 'negative';
}

export interface TribeWindowModel {
  card: TribeCardModel;
  strengthText: string;
  ownStrengthText: string;
  negotiationStrengthText: string | null;
  relation: Relation;
  relationText: string;
  pactText: string | null;
  tributeText: string | null;
  tributeTone: 'positive' | 'warning' | null;
  memory: MemoryLineModel[];
  pact: RelationActionModel;
  tribute: RelationActionModel;
  war: RelationActionModel;
  peaceWhite: RelationActionModel;
  peaceTribute: RelationActionModel;
}

const TRIBUTE_NOTE = {
  accept: 'act.tributeAccept', mayRefuse: 'act.tributeMayRefuse', refuse: 'act.tributeRefuse',
} as const;
const strengthNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

function relationBlocker(error: RelationError | null): string | null {
  switch (error) {
    case 'atWar': return t('relErr.atWar');
    case 'notAtWar': return t('relErr.notAtWar');
    case 'pact': return t('relErr.pact');
    case 'truce': return t('relErr.truce');
    case 'notFriendly': return t('relErr.notFriendly');
    case 'alreadyTribute': return t('relErr.alreadyTribute');
    default: return null;
  }
}

function peaceBlocker(error: RelationError | null, kind: PeaceKind, peaceDate: string): string | null {
  if (error === 'tooSoon') {
    return t('relErr.peaceTooSoon').replace('{date}', peaceDate);
  }
  if (error === 'refused') return t(kind === 'white' ? 'relErr.whiteRefused' : 'relErr.tributeRefused');
  return relationBlocker(error);
}

export function tribeWindowModel(
  eco: Economy, tribe: Tribe, world?: World, armies?: readonly Army[],
): TribeWindowModel {
  const musters = armies ? musterByOwner(armies) : undefined;
  const card = tribeCardModel(eco, tribe, world, undefined, armies, musters);
  const month = eco.monthsRun;
  const { relation, warMonths } = card;
  const peaceDate = formatMonthYear(firstPeaceMonth(tribe, month));
  const ownMuster = musters?.get(1) ?? { ready: 0, gathering: 0 };
  const otherMuster = musters?.get(tribe.id) ?? { ready: 0, gathering: 0 };
  const countsGathering = armies?.some((army) =>
    (army.owner === 1 || army.owner === tribe.id) && army.warriors > 0 && (army.gatherDays ?? 0) > 0);
  const state = { eco, tribes: [tribe], ...(armies ? { armies } : {}) };

  const relationText = relation === 'war'
    ? fillText(t('relation.warMonthsPeace'), { n: formatInt(warMonths ?? 0), date: peaceDate })
    : relation === 'truce'
      ? t('relation.truceUntil').replace('{date}', formatMonthYear(tribe.truceUntil ?? month))
      : t('relation.peace');

  const pactText = (tribe.pactUntil ?? 0) > month
    ? t('relation.pactUntil').replace('{date}', formatMonthYear(tribe.pactUntil!))
    : null;

  let tributeText: string | null = null;
  let tributeTone: 'positive' | 'warning' | null = null;
  if (tribe.tribute && tribe.tribute.until > month) {
    const key = tribe.tribute.payer === 'tribe' ? 'relation.tributeUs' : 'relation.tributeThem';
    tributeText = fillText(t(key), {
      food: formatRelationFood(tribe.tribute.food),
      date: formatMonthYear(tribe.tribute.until),
    });
    tributeTone = tribe.tribute.payer === 'tribe' ? 'positive' : 'warning';
  }

  const memory: MemoryLineModel[] = [...(tribe.memory ?? [])].reverse().map((entry) => {
    const value = entry.value > 0 ? `+${entry.value}` : `−${-entry.value}`;
    const ago = Math.max(0, month - entry.month);
    const when = ago === 0 ? t('tribe.memoryNow') : t('tribe.memoryAgo').replace('{n}', formatInt(ago));
    return {
      text: fillText(t('tribe.memoryItem'), { value, reason: t(`memory.${entry.reason}`), when }),
      tone: entry.value > 0 ? 'positive' : 'negative',
    };
  });

  const pErr = pactError(state, tribe.id);
  const tErr = tributeError(state, tribe.id);
  const outlook = tErr === null || tErr === 'noAuthority' ? tributeOutlook(state, tribe.id) : null;
  const wErr = warError(state, tribe.id);
  const pwErr = peaceError(state, tribe.id, 'white');
  const ptErr = peaceError(state, tribe.id, 'tribute');

  const ownTotalH = strengthHundredths(eco, ownMuster.ready + ownMuster.gathering);
  const otherTotalH = strengthHundredths(tribe.eco, otherMuster.ready + otherMuster.gathering);
  const ptPayer = ptErr === null ? peaceTributePayer(eco, tribe, armies) : null;
  return {
    card,
    strengthText: card.strengthText,
    ownStrengthText: card.ownStrengthText,
    negotiationStrengthText: countsGathering ? fillText(t('tribe.negotiationStrength'), {
      theirs: strengthNumber.format(otherTotalH / 100), ours: strengthNumber.format(ownTotalH / 100),
    }) : null,
    relation,
    relationText,
    pactText,
    tributeText,
    tributeTone,
    memory,
    pact: {
      label: t('act.pact'),
      chips: pactChips(eco),
      disabled: pErr !== null,
      reason: relationBlocker(pErr),
      note: pErr === null ? t('act.pactNote') : null,
    },
    tribute: {
      label: t('act.tribute'),
      chips: outlook === 'refuse' ? warChips(eco) : [],
      disabled: tErr !== null,
      reason: relationBlocker(tErr),
      note: outlook ? t(TRIBUTE_NOTE[outlook]) : null,
    },
    war: {
      label: t('act.war'),
      chips: warChips(eco),
      disabled: wErr !== null,
      reason: relationBlocker(wErr),
      note: null,
    },
    peaceWhite: {
      label: t('act.peaceWhite'),
      chips: [],
      disabled: pwErr !== null,
      reason: pwErr === 'refused' && tributePressure(tribe, ownTotalH, otherTotalH)
        ? t('relErr.whiteTributePressure') : peaceBlocker(pwErr, 'white', peaceDate),
      note: null,
    },
    peaceTribute: {
      label: t('act.peaceTribute'),
      chips: [],
      disabled: ptErr !== null,
      reason: peaceBlocker(ptErr, 'tribute', peaceDate),
      note: ptPayer === null ? null : ptPayer === 'player' && tribe.refusedTributeFood !== undefined
        ? t('act.peaceTributeFloor').replace('{food}', formatRelationFood(tribe.refusedTributeFood))
        : t(ptPayer === 'tribe' ? 'act.peaceTributeTribe' : 'act.peaceTributePlayer'),
    },
  };
}
