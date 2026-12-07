import { canAfford, choiceDef, choiceVars, fillText, type ChoiceEffect, type PendingChoice } from '../game/choices';
import type { Economy } from '../game/economy';
import type { World } from '../sim/world/types';
import { t, type RuKey } from '../i18n/ru';
import { el } from './dom';
import { icon } from './icons';
import './choiceModal.css';

export interface ChoiceOption {
  name: string;
  effect: string;
  enabled: boolean;
  /** Why the option is disabled. */
  reason: string | null;
}

export interface ChoiceModel {
  title: string;
  /** Place and season, e.g. «Уда», зима. */
  flavour: string;
  text: string;
  options: ChoiceOption[];
}

type Amount = keyof ChoiceEffect;
const ORDER: readonly Amount[] = ['pop', 'food', 'foodPercent', 'wood', 'stone', 'authority'];

function signed(n: number): string {
  return n < 0 ? `−${-n}` : `+${n}`;
}

/** «+12 чел. · −20 еды»; an empty effect reads «без последствий». */
export function effectLine(effect: ChoiceEffect): string {
  const parts = ORDER.flatMap((key) => {
    const n = effect[key] ?? 0;
    return n === 0 ? [] : [t(`choice.fx.${key}`).replace('{n}', signed(n))];
  });
  return parts.length === 0 ? t('choice.fx.none') : parts.join(' · ');
}

/** The first thing that is missing for the effect, or null when it can be afforded. */
export function unaffordableReason(eco: Economy, province: number | null, effect: ChoiceEffect): string | null {
  if (canAfford(eco, province, effect)) return null;
  const { food = 0, wood = 0, stone = 0, authority = 0 } = effect;
  const short: RuKey =
    eco.food + food * 100 < 0 ? 'choice.need.food'
      : eco.wood + wood * 100 < 0 ? 'choice.need.wood'
        : eco.stone + stone * 100 < 0 ? 'choice.need.stone'
          : eco.authority + authority * 100 < 0 ? 'choice.need.authority'
            : 'choice.need.pop';
  return t(short);
}

/** Everything the modal shows, with the province name and live numbers filled in. */
export function choiceModel(eco: Economy, pending: PendingChoice, world: World, tick: number): ChoiceModel {
  const { id, province } = pending;
  const vars = { ...choiceVars(eco, pending, world, tick), season: t(`season.${eco.season}`) };
  return {
    title: t(`choice.${id}`),
    flavour: fillText(t(province === null ? 'choice.flavourTribe' : 'choice.flavour'), vars),
    text: fillText(t(`choice.${id}.text`), vars),
    options: choiceDef(id).options.map((effect, index) => {
      const reason = unaffordableReason(eco, province, effect);
      return {
        name: fillText(t(`choice.${id}.${index}` as RuKey), vars),
        effect: effectLine(effect),
        enabled: reason === null,
        reason,
      };
    }),
  };
}

/** Required choice: a centred card with one button per option. Esc and clicks outside do nothing. */
export class ChoiceModal {
  private readonly root = el('div', 'choice-modal');
  private readonly card = el('section', 'choice-modal__card ui-panel');
  private shown: PendingChoice | null = null;

  constructor(parent: HTMLElement, private readonly onPick: (index: number) => void) {
    this.root.hidden = true;
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-modal', 'true');
    this.card.setAttribute('aria-label', t('choice.modal'));
    this.root.append(this.card);
    parent.append(this.root);
  }

  clear(): void {
    this.shown = null;
    this.root.hidden = true;
  }

  update(eco: Economy, world: World, tick: number): void {
    const { pending } = eco;
    if (pending === null) {
      this.clear();
      return;
    }
    const model = choiceModel(eco, pending, world, tick);
    const fresh = this.shown?.id !== pending.id || this.shown.tick !== pending.tick;
    this.shown = pending;
    this.root.hidden = false;
    const head = el('h2', 'choice-modal__title ui-title');
    head.append(icon('choice', 'choice-modal__icon'), el('span', undefined, model.title));
    const buttons = model.options.map((option, index) => {
      const button = el('button', 'ui-button choice-modal__option');
      button.type = 'button';
      button.disabled = !option.enabled;
      button.title = option.reason ?? '';
      button.append(el('span', 'choice-modal__name', option.name), el('span', 'choice-modal__effect', option.effect));
      button.addEventListener('click', () => {
        if (!button.disabled) this.onPick(index);
      });
      return button;
    });
    this.card.replaceChildren(
      head, el('p', 'choice-modal__flavour ui-label', model.flavour), el('p', 'choice-modal__text', model.text), ...buttons,
    );
    if (fresh) buttons.find((button) => !button.disabled)?.focus({ preventScroll: true });
  }
}
