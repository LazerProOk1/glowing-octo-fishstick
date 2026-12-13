import type { BreakdownLine, BreakdownSection } from '../game/breakdown';
import { t, type RuKey } from '../i18n/ru';
import { researchRu } from '../i18n/techRu';
import type { CardRow, Tone, TooltipCard } from './richTooltip';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

/** «+4,5», «−12», «0». `hundredths` converts stock units to whole ones. */
export function signedAmount(value: number, hundredths = true): string {
  const whole = hundredths ? value / 100 : value;
  // Format first: a −0.04 rounds to a plain 0.
  const text = number.format(Math.abs(whole));
  if (text === '0') return '0';
  return `${whole < 0 ? '−' : '+'}${text}`;
}

function toneOf(value: number, hundredths: boolean): Tone {
  const text = signedAmount(value, hundredths);
  return text.startsWith('+') ? 'positive' : text.startsWith('−') ? 'negative' : 'neutral';
}

/** 1 провинция, 2 провинции, 5 провинций. */
export function provincesWord(n: number): string {
  const last = n % 10;
  const tens = n % 100;
  if (last === 1 && tens !== 11) return t('bd.provinces.one');
  if (last >= 2 && last <= 4 && (tens < 12 || tens > 14)) return t('bd.provinces.few');
  return t('bd.provinces.many');
}

function fill(key: RuKey, values: Record<string, number | string>): string {
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), t(key));
}

function countText(key: RuKey, line: BreakdownLine, extra: Record<string, number | string> = {}): string {
  const n = typeof line.detail?.n === 'number' ? line.detail.n : 1;
  return fill(key, { n, provinces: provincesWord(n), ...line.detail, ...extra });
}

/** Plain-language label of one line, e.g. «Рыболовство · 3 провинции · зима ×60 %». */
export function lineLabel(line: BreakdownLine): string {
  const { detail } = line;
  switch (line.key) {
    case 'way':
      return countText('bd.way', line, {
        way: t(`way.${String(detail?.way)}` as RuKey), season: t(`season.${String(detail?.season)}` as RuKey),
      });
    case 'cap': return detail?.cap === undefined ? t('bd.capFood') : countText('bd.capMaterial', line);
    case 'settling': return countText('bd.settling', line);
    case 'retrain': return countText('bd.retrain', line);
    case 'work': return countText('bd.work', line);
    case 'quarry': return t('building.quarry');
    case 'research': return researchRu.title;
    case 'crowd': return countText('bd.crowd', line);
    case 'eat': return countText('bd.eat', line);
    case 'spoil': return countText('bd.spoil', line);
    case 'tributeFood': return t('bd.tributeFood');
    case 'unmet': return countText('bd.unmet', line);
    case 'flint': return t('bd.flint');
    case 'unrest': return countText('bd.unrest', line);
    case 'people': return countText('bd.people', line);
    case 'finds': return t('bd.finds');
    case 'shrines': return countText('bd.shrines', line);
    case 'firewood': return t('bd.firewood');
    case 'cold': return t('bd.cold');
    case 'upkeep': return detail?.burden === undefined ? countText('bd.upkeep', line) : countText('governance.upkeep', line);
    case 'control': return t('governance.production');
    case 'unrestAuthority': return t('bd.unrestAuthority');
    case 'bound': return t('bd.bound');
    case 'growth': return t('bd.growth');
    case 'plenty': return t('bd.plenty');
    case 'starve': return t('bd.starve');
    case 'movedIn': return t('bd.movedIn');
    case 'movedOut': return t('bd.movedOut');
    case 'distantVillages': return t('bd.distantVillages');
    default: return line.key;
  }
}

function diseaseNote(line: BreakdownLine): string {
  const percent = typeof line.detail?.percent === 'number' ? line.detail.percent : 0;
  return percent <= 0 ? t('bd.diseaseNone') : fill('bd.disease', { percent });
}

/** Rows for a section; the disease line has no amount and goes to the footnote instead. */
export function sectionRows(section: BreakdownSection, hundredths = true): CardRow[] {
  return section.lines
    .filter(({ key }) => key !== 'disease' && key !== 'cold')
    .map((line) => {
      // Stock cannot fall below zero and authority cannot go below it: these positive offsets
      // measure unmet demand, not income, so show a plain count without a plus sign.
      if (line.key === 'unmet' || line.key === 'unrestAuthority') {
        return { label: lineLabel(line), amount: number.format(Math.abs(line.amount) / (hundredths ? 100 : 1)), tone: 'neutral' };
      }
      return { label: lineLabel(line), amount: signedAmount(line.amount, hundredths), tone: toneOf(line.amount, hundredths) };
    });
}

export function sectionCard(
  title: string, value: string, section: BreakdownSection, options: { hundredths?: boolean; note?: string } = {},
): TooltipCard {
  const hundredths = options.hundredths ?? true;
  const cold = section.lines.some(({ key }) => key === 'cold');
  const disease = section.lines.find(({ key }) => key === 'disease');
  const note = [options.note, cold ? t('bd.cold') : undefined, disease ? diseaseNote(disease) : undefined]
    .filter(Boolean).join('\n');
  return {
    title, value,
    rows: sectionRows(section, hundredths),
    total: { label: t('bd.total'), amount: signedAmount(section.total, hundredths), tone: toneOf(section.total, hundredths) },
    ...(note ? { note } : {}),
  };
}
