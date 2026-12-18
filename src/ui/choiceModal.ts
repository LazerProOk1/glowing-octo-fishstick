import type { Army } from '../game/armies';
import { canAfford, choiceOptions, choiceVars, fillText, type ChoiceEffect, type PendingChoice } from '../game/choices';
import type { Economy } from '../game/economy';
import type { RelationChoiceId } from '../game/relations';
import type { Tribe } from '../game/tribes';
import type { World } from '../sim/world/types';
import { t, type RuKey } from '../i18n/ru';
import { el } from './dom';
import { icon } from './icons';
import { isPauseKey } from './hotkeys';
import { formatRelationFood, performChoice, tribeNameById } from './tribeSession';
import './choiceModal.css';

export interface EffectPart {
  text: string;
  tone: 'positive' | 'negative' | 'neutral';
}

export interface ChoiceOption {
  name: string;
  effect: string;
  /** The same effect split into coloured parts. */
  effects: EffectPart[];
  enabled: boolean;
  /** Index sent to the resolver when it differs from the position in the list. */
  pick?: number;
  /** Why the option is disabled. */
  reason: string | null;
}

export interface ChoiceModel {
  title: string;
  /** Place and season, e.g. «Уда», зима. */
  flavour: string;
  text: string;
  options: ChoiceOption[];
  /** First enabled option, or -1 if a stale decision has no valid answer. */
  focusIndex: number;
}
type ChoiceContent = Omit<ChoiceModel, 'focusIndex'>;

function withFocus(content: ChoiceContent): ChoiceModel {
  return { ...content, focusIndex: content.options.findIndex(option => option.enabled) };
}

type Amount = 'pop' | 'food' | 'foodPercent' | 'wood' | 'stone' | 'authority' | 'attitude';
const ORDER: readonly Amount[] = ['pop', 'food', 'foodPercent', 'wood', 'stone', 'authority', 'attitude'];

function signed(n: number): string {
  return n < 0 ? `−${-n}` : `+${n}`;
}

/** Each non-zero amount as its own part; an empty effect is one neutral «без последствий». */
export function effectParts(effect: ChoiceEffect): EffectPart[] {
  const parts = ORDER.flatMap((key): EffectPart[] => {
    const n = effect[key] ?? 0;
    return n === 0 ? [] : [{ text: t(`choice.fx.${key}`).replace('{n}', signed(n)), tone: n > 0 ? 'positive' : 'negative' }];
  });
  if (effect.cede) parts.push({ text: t('choice.fx.cede'), tone: 'negative' });
  if (effect.reserve) parts.push({ text: fillText(t('choice.fx.reserve'), { n: String(effect.reserve) }), tone: 'positive' });
  if (effect.kin) parts.push({ text: t('choice.fx.kin'), tone: 'positive' });
  else if (effect.grudge) parts.push({
    text: fillText(t('choice.fx.grudge'), { n: signed(effect.grudge) }),
    tone: effect.grudge > 0 ? 'negative' : 'positive',
  });
  return parts.length === 0 ? [{ text: t('choice.fx.none'), tone: 'neutral' }] : parts;
}

/** «+12 чел. · −20 еды»; an empty effect reads «без последствий». */
export function effectLine(effect: ChoiceEffect): string {
  return effectParts(effect).map(({ text }) => text).join(' · ');
}

/** The first thing that is missing for the effect with how much is needed, or null when it can be afforded. */
export function unaffordableReason(eco: Economy, province: number | null, effect: ChoiceEffect): string | null {
  if (canAfford(eco, province, effect)) return null;
  if (effect.minProvinces !== undefined && eco.provinces.length < effect.minProvinces) {
    return t('choice.need.provinces').replace('{need}', String(effect.minProvinces)).replace('{have}', String(eco.provinces.length));
  }
  const stocks = [['food', eco.food], ['wood', eco.wood], ['stone', eco.stone], ['authority', eco.authority]] as const;
  for (const [key, stock] of stocks) {
    const change = effect[key] ?? 0;
    if (stock + change * 100 >= 0) continue;
    return t('choice.needAmount').replace('{what}', t(`choice.need.${key}`))
      .replace('{need}', String(-change)).replace('{have}', String(Math.floor(stock / 100)));
  }
  return t('choice.need.pop');
}

function relationOption(name: RuKey, effects: EffectPart[]): ChoiceOption {
  return { name: t(name), effect: effects.map(({ text }) => text).join(' · '), effects, enabled: true, reason: null };
}

function relationChoiceModel(
  eco: Economy, pending: PendingChoice, id: RelationChoiceId,
  world: World, tick: number, tribes: readonly Tribe[] | undefined, vars: Record<string, string>,
  armies?: readonly Army[],
): ChoiceContent {
  const demand = id === 'tributeDemand';
  const accepted = tribes && performChoice({ ...eco, pending }, [...tribes], world, tick, 0, undefined, armies);
  const tribute = accepted?.tribes.find(({ id: otherId }) => otherId === pending.tribe)?.tribute;
  const effects: EffectPart[] = [];
  if (!demand) effects.push({ text: t('choice.fx.truce'), tone: 'positive' });
  if (tribute) {
    effects.push({
      text: fillText(t(`choice.fx.tribute.${tribute.payer}`), {
        food: formatRelationFood(tribute.food), months: String(tribute.until - eco.monthsRun),
      }),
      tone: tribute.payer === 'player' ? 'negative' : 'positive',
    });
  } else if (demand || pending.peaceKind === 'tribute') {
    effects.push({ text: t('choice.fx.tribute.unknown'), tone: demand ? 'negative' : 'neutral' });
  }
  const also = pending.alsoPeace ?? [];
  if (!demand && also.length > 0) {
    const names = [pending.tribe, ...also.map(({ tribe }) => tribe)].map((tribeId) => tribeId === undefined
      ? vars.tribe ?? '' : tribeNameById(tribes, tribeId, eco.seed));
    const peaceFx: EffectPart[] = [{ text: t('choice.fx.truce'), tone: 'positive' }];
    return {
      title: t('choice.peaceOffer'),
      flavour: fillText(t('choice.flavourNeighbour'), vars),
      text: fillText(t('choice.peaceOffer.many.text'), { tribes: names.map((n) => `«${n}»`).join(', ') }),
      options: [
        ...names.map((name, i) => ({
          ...relationOption('choice.peaceOffer.0', peaceFx),
          name: fillText(t('choice.peaceOffer.with'), { tribe: name }),
          pick: i === 0 ? 0 : i + 1,
        })),
        {
          ...relationOption('choice.peaceOffer.many.decline', [{ text: t('choice.fx.warContinues'), tone: 'negative' }]),
          pick: 1,
        },
      ],
    };
  }
  return {
    title: t(`choice.${id}`),
    flavour: fillText(t('choice.flavourNeighbour'), vars),
    text: fillText(t(demand ? 'choice.tributeDemand.text'
      : pending.peaceKind === 'tribute' ? 'choice.peaceOffer.tribute.text' : 'choice.peaceOffer.text'), vars),
    options: [
      relationOption(`choice.${id}.0`, effects),
      relationOption(`choice.${id}.1`, [{ text: t(demand ? 'choice.fx.warStarts' : 'choice.fx.warContinues'), tone: 'negative' }]),
    ],
  };
}

/** Everything the modal shows, with the province name and live numbers filled in. */
export function choiceModel(
  eco: Economy, pending: PendingChoice, world: World, tick: number, tribes?: readonly Tribe[], armyWarriors = 0,
  armies?: readonly Army[],
): ChoiceModel {
  const { id, province, tribe } = pending;
  const tribeText = tribe !== undefined ? tribeNameById(tribes, tribe, eco.seed) : undefined;
  const vars = { ...choiceVars(eco, pending, world, tick, tribeText, armyWarriors), season: t(`season.${eco.season}`) };
  if (id === 'peaceOffer' || id === 'tributeDemand') {
    return withFocus(relationChoiceModel(eco, pending, id, world, tick, tribes, { tribe: t('choice.unknownNeighbour'), ...vars }, armies));
  }
  if (pending.people !== undefined) Object.assign(vars, { people: String(pending.people) });
  return withFocus({
    title: t(`choice.${id}`),
    flavour: fillText(t(province === null ? 'choice.flavourTribe' : 'choice.flavour'), vars),
    text: fillText(t(`choice.${id}.text`), vars),
    options: choiceOptions(pending).map((effect, index) => {
      const reason = unaffordableReason(eco, province, effect);
      return {
        name: fillText(t(`choice.${id}.${index}` as RuKey), vars),
        effect: effectLine(effect),
        effects: effectParts(effect),
        enabled: reason === null,
        reason,
      };
    }),
  });
}

/** Required choice: focus an available answer, never activate it automatically.
 * Keep keyboard navigation inside the dialog. Space remains the global pause key, never a choice.
 */
export class ChoiceModal {
  private readonly root = el('div', 'choice-modal');
  private readonly card = el('section', 'choice-modal__card ui-panel');
  private shown: PendingChoice | null = null;

  constructor(parent: HTMLElement, private readonly onPick: (index: number) => void) {
    this.root.hidden = true;
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-modal', 'true');
    this.card.setAttribute('aria-label', t('choice.modal'));
    this.card.tabIndex = -1;
    this.card.addEventListener('keydown', event => {
      if (isPauseKey(event)) return;
      event.stopPropagation();
      if (event.repeat && event.key === 'Enter') event.preventDefault();
      if (event.key !== 'Tab') return;
      const available = Array.from(this.card.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      const index = available.findIndex(button => button === document.activeElement);
      if (available.length === 0 || index === -1 || (event.shiftKey ? index === 0 : index === available.length - 1)) {
        event.preventDefault();
        (available[event.shiftKey ? available.length - 1 : 0] ?? this.card).focus();
      }
    });
    this.card.addEventListener('keyup', event => { if (!isPauseKey(event)) event.stopPropagation(); });
    this.root.append(this.card);
    parent.append(this.root);
  }

  clear(): void {
    this.shown = null;
    this.root.hidden = true;
  }

  update(
    eco: Economy, world: World, tick: number, tribes?: readonly Tribe[], armyWarriors = 0, armies?: readonly Army[],
  ): void {
    const { pending } = eco;
    if (pending === null) {
      this.clear();
      return;
    }
    const model = choiceModel(eco, pending, world, tick, tribes, armyWarriors, armies);
    const fresh = this.shown?.id !== pending.id || this.shown.tick !== pending.tick || this.shown.tribe !== pending.tribe;
    const previousPick = fresh ? undefined : this.card.querySelector<HTMLButtonElement>('button:focus')?.dataset.pick;
    this.shown = pending;
    this.root.hidden = false;
    const head = el('h2', 'choice-modal__title ui-title');
    head.append(icon('choice', 'choice-modal__icon'), el('span', undefined, model.title));
    const buttons = model.options.map((option, index) => {
      const button = el('button', 'ui-button choice-modal__option');
      button.type = 'button';
      button.disabled = !option.enabled;
      button.dataset.pick = String(option.pick ?? index);
      if (option.reason) button.title = option.reason;
      const effects = el('span', 'choice-modal__effect');
      option.effects.forEach(({ text, tone }, i) => {
        if (i > 0) effects.append(el('span', 'choice-modal__sep', ' · '));
        effects.append(el('span', `choice-modal__fx choice-modal__fx--${tone}`, text));
      });
      button.append(el('span', 'choice-modal__name', option.name), effects);
      if (option.reason) button.append(el('span', 'choice-modal__reason', option.reason));
      button.addEventListener('click', () => {
        if (!button.disabled) this.onPick(model.options[index]?.pick ?? index);
      });
      return button;
    });
    const options = el('div', 'choice-modal__options');
    options.append(...buttons);
    this.card.replaceChildren(
      el('p', 'choice-modal__flavour ui-label', model.flavour), head, el('p', 'choice-modal__text', model.text),
      el('p', 'choice-modal__hint', t('choice.selectAvailable')), options,
    );
    const retained = buttons.find(button => !button.disabled && button.dataset.pick === previousPick);
    (retained ?? buttons[model.focusIndex] ?? this.card).focus();
  }
}
