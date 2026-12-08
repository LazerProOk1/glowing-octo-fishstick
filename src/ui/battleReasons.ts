import type { BattleReason, BattleReport } from '../game/battles';
import { t } from '../i18n/ru';

export interface BattleReasonLines {
  ours: string[];
  theirs: string[];
  /** Both columns together, biggest contribution first. */
  all: string[];
}

type Weighted = { text: string; weight: number };

const WEIGHT: Record<BattleReason, number> = {
  terrainMountains: 50, terrainHills: 25, terrainForest: 10, terrainJungle: 10,
  riverCrossing: 20, outnumbered: 0, outnumbering: 0, attrition: 15,
};
const MIN_RATIO_HUNDREDTHS = 125;

/** "5 раз", "1,3 раза": whole counts follow Russian plural rules, fractions take the genitive singular. */
export function formatTimes(ratioHundredths: number): string {
  const tenths = Math.round(ratioHundredths / 10);
  if (tenths % 10 !== 0) return `${Math.floor(tenths / 10)},${tenths % 10} ${t('battle.times.few')}`;
  const n = tenths / 10;
  const tail = n % 100;
  const few = tail < 11 || tail > 14 ? [2, 3, 4].includes(n % 10) : false;
  return `${n} ${t(few ? 'battle.times.few' : 'battle.times.many')}`;
}

function sorted(items: Weighted[]): string[] {
  return items.map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.weight - a.item.weight || a.index - b.index)
    .map(({ item }) => item.text);
}

/** Reasons per side from the player's view, biggest contribution first; the ratio is the real start-size ratio. */
export function battleReasonLines(report: BattleReport): BattleReasonLines {
  const isDefender = report.defender.owner === 1;
  const own = isDefender ? report.defender : report.attacker;
  const foe = isDefender ? report.attacker : report.defender;
  const legacy = Array.isArray(report.reasons);
  const source = legacy
    ? { ours: report.reasons as unknown as BattleReason[], theirs: [] as BattleReason[] }
    : report.reasons;
  const ours: Weighted[] = [];
  const theirs: Weighted[] = [];
  const add = (list: Weighted[], reason: BattleReason, side: 'ours' | 'theirs') => {
    if (reason === 'outnumbered' || reason === 'outnumbering') return;
    const weight = WEIGHT[reason];
    const text = reason === 'attrition' ? t(`battle.reason.attrition.${side}`)
      : reason === 'riverCrossing' ? t(`battle.reason.riverCrossing.${side}`)
      : t(`battle.reason.${reason}.${side === 'ours' ? 'defWin' : 'attLose'}`);
    list.push({ text, weight });
  };
  for (const reason of source.ours) add(ours, reason, 'ours');
  for (const reason of source.theirs) add(theirs, reason, 'theirs');
  if (own.start > 0 && foe.start > 0) {
    const ratio = Math.floor(Math.max(own.start, foe.start) * 100 / Math.min(own.start, foe.start));
    if (ratio >= MIN_RATIO_HUNDREDTHS) {
      const mine = own.start > foe.start;
      (mine ? ours : theirs).push({
        text: t(mine ? 'battle.reason.numbers.ours' : 'battle.reason.numbers.theirs').replace('{times}', formatTimes(ratio)),
        weight: ratio - 100,
      });
    }
  }
  return { ours: sorted(ours), theirs: sorted(theirs), all: sorted([...ours, ...theirs]) };
}
