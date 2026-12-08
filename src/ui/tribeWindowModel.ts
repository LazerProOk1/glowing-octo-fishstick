import type { Army } from '../game/armies';
import { fillText } from '../game/choices';
import type { Economy } from '../game/economy';
import {
  pactError, PEACE_MIN_MONTHS, peaceError, relationOf, tributeError, tributeOutlook, warError,
  type PeaceKind, type RelationError,
} from '../game/relations';
import { armyWarriorsByOwner, strength, strengthHundredths } from '../game/strength';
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

function peaceBlocker(error: RelationError | null, kind: PeaceKind, warMonths: number): string | null {
  if (error === 'tooSoon') {
    const left = Math.max(1, PEACE_MIN_MONTHS - warMonths);
    return fillText(t('relErr.peaceTooSoon'), { min: String(PEACE_MIN_MONTHS), left: String(left) });
  }
  if (error === 'refused') return t(kind === 'white' ? 'relErr.whiteRefused' : 'relErr.tributeRefused');
  return relationBlocker(error);
}

export function tribeWindowModel(
  eco: Economy, tribe: Tribe, world?: World, armies?: readonly Army[],
): TribeWindowModel {
  const warriorsByOwner = armies && armies.length > 0 ? armyWarriorsByOwner(armies) : undefined;
  const card = tribeCardModel(eco, tribe, world, undefined, armies, warriorsByOwner);
  const month = eco.monthsRun;
  const relation = relationOf(tribe, month);
  const warMonths = Math.max(0, month - (tribe.warSince ?? month));
  const ownStr = strength(eco, warriorsByOwner?.get(1) ?? 0);
  const tribeStr = strength(tribe.eco, warriorsByOwner?.get(tribe.id) ?? 0);
  const ownH = strengthHundredths(eco, warriorsByOwner?.get(1) ?? 0);
  const otherH = strengthHundredths(tribe.eco, warriorsByOwner?.get(tribe.id) ?? 0);
  const state = { eco, tribes: [tribe], ...(armies ? { armies } : {}) };

  const relationText = relation === 'war'
    ? t('relation.warMonths').replace('{n}', formatInt(warMonths))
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
  const wErr = warError(state, tribe.id);
  const pwErr = peaceError(state, tribe.id, 'white');
  const ptErr = peaceError(state, tribe.id, 'tribute');

  return {
    card,
    strengthText: fillText(t('tribe.strengthValue'), {
      n: formatInt(Math.round(tribeStr)),
      danger: card.dangerLabel,
    }),
    ownStrengthText: t('tribe.ownStrength').replace('{n}', formatInt(Math.round(ownStr))),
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
      chips: [],
      disabled: tErr !== null,
      reason: relationBlocker(tErr),
      note: tErr === null ? t(TRIBUTE_NOTE[tributeOutlook(state, tribe.id)]) : null,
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
      reason: peaceBlocker(pwErr, 'white', warMonths),
      note: null,
    },
    peaceTribute: {
      label: t('act.peaceTribute'),
      chips: [],
      disabled: ptErr !== null,
      reason: peaceBlocker(ptErr, 'tribute', warMonths),
      note: ptErr === null ? t(otherH * 10 <= ownH * 7 ? 'act.peaceTributeTribe' : 'act.peaceTributePlayer') : null,
    },
  };
}
