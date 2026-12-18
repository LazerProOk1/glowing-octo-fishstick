// The signature path is pure. Quote it instead of duplicating strength thresholds, percentages or floors.
import type { Army } from '../game/armies';
import { fillText } from '../game/choices';
import type { Economy } from '../game/economy';
import { foodOutlook, playerFoodPayments, type FoodOutlook } from '../game/foodOutlook';
import { offerPeace, SUBDUE_TRIBUTE_MONTHS } from '../game/relations';
import { armyWarriorsByOwner } from '../game/strength';
import type { Tribe, Tribute } from '../game/tribes';
import { t } from '../i18n/ru';
import { MONTHS_PREPOSITIONAL } from '../i18n/ruMidgame';
import type { World } from '../sim/world/types';

type Minimum = FoodOutlook['winterMinimum'];
type Terms = Pick<Tribute, 'payer' | 'food'> & { months: number; paid: number; branch: boolean };
interface Ledger { offer?: Terms; active?: Terms; winter: Minimum; without?: Minimum }
const foodNumber = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:2});

export function peaceLedger(eco: Economy, target: Tribe, tribes: readonly Tribe[], world: World, tick: number,
  armies: readonly Army[] = []): Ledger | null {
  if (!target.met) return null;
  const month = eco.monthsRun;
  const active = target.tribute && target.tribute.until > month ? target.tribute : null;
  if (!active && target.relation !== 'war') return null;
  const accepted = !active ? offerPeace({ eco, tribes: [...tribes], world, tick, armies }, target.id, 'tribute') : null;
  const acceptedTribes = accepted && typeof accepted !== 'string' ? accepted.tribes : null;
  const contract = active ?? acceptedTribes?.find(other => other.id === target.id)?.tribute;
  if (!contract) return null;
  const terms: Terms = { payer:contract.payer, food:contract.food, months:contract.until-month,
    paid:contract.payer === 'tribe' ? target.tributeMonths ?? 0 : 0,
    branch:target.parent != null || (target.kin && target.name === null) };
  const warriors = armyWarriorsByOwner(armies).get(1) ?? 0;
  const minimum = (termsTribes: readonly Tribe[]): Minimum =>
    foodOutlook(eco, world, tick, warriors, playerFoodPayments(termsTribes, month)).winterMinimum;
  if (active) return { active:terms, winter:minimum(tribes) };
  const without = minimum(tribes);
  return { offer:terms, without, winter:contract.payer === 'tribe' ? without : minimum(acceptedTribes!) };
}

function winterText(min: Minimum): string {
  return min ? fillText(t('treaty.minimum'), { food:foodNumber.format(Math.floor(min.stock/100)), month:MONTHS_PREPOSITIONAL[min.month-1]??'' })
    : t('treaty.emptyEarly');
}
export function peaceLedgerLines(result: Ledger): string[] {
  const terms=result.active ?? result.offer!;
  return [
    fillText(t(terms.payer==='player'?'treaty.pay':'treaty.receive'),
      {food:foodNumber.format(terms.food/100),months:String(terms.months)}),
    result.offer && terms.payer==='player'
      ? fillText(t('treaty.compare'),{before:winterText(result.without??null),after:winterText(result.winter)})
      : fillText(t('treaty.winter'),{stock:winterText(result.winter)}),
    terms.payer==='tribe'
      ? (terms.branch ? t('treaty.branch') : fillText(t('treaty.progress'),{n:String(terms.paid),goal:String(SUBDUE_TRIBUTE_MONTHS)}))
      : t('treaty.payProgress'),
    t('treaty.assumptions'),
  ];
}
