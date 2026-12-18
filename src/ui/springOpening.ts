import { provinceName } from '../game/names';
import { SCOUT_FOOD, SCOUT_POP } from '../game/scouts';
import type { Economy } from '../game/economy';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { granaryGuide, type GranaryGuide } from './buildMenu';
import { el } from './dom';
import { icon } from './icons';
import { scoutOrigin } from './scoutOrigin';
import './springOpening.css';

/** A temporary alternative to the normal goal strip, never a modal or a simulated event. */
export class SpringOpening {
  private readonly root = el('div', 'spring-opening');
  private readonly goalStrip: HTMLElement;
  constructor(strip: HTMLElement) {
    this.goalStrip = strip;
    this.root.hidden = true;
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', t('spring.title'));
    strip.append(this.root);
  }

  show(eco: Economy, world: World, showScout: (id: number) => void, showGranary: (g: GranaryGuide) => void): void {
    this.hide();
    const id = scoutOrigin(eco);
    const guide = granaryGuide(eco, world);
    if (id === null || !guide || guide.kind !== 'choose') return;
    const heading = el('div', 'spring-opening__head');
    heading.append(el('strong', undefined, t('spring.title')),
      el('span', undefined, t('spring.hint').replace('{name}', provinceName(eco.seed, id))));
    const route = (title: string, detail: string, glyph: 'explore' | 'food', run: () => void): HTMLButtonElement => {
      const button = el('button', 'spring-opening__route');
      button.type = 'button';
      const label = el('span');
      label.append(el('strong', undefined, title), el('small', undefined, detail));
      button.append(icon(glyph, 'spring-opening__icon'), label);
      button.addEventListener('click', () => { this.hide(); run(); });
      return button;
    };
    const close = el('button', 'spring-opening__close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', t('spring.dismiss'));
    close.title = t('spring.dismiss');
    close.addEventListener('click', () => {
      this.hide();
      this.goalStrip.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    });
    this.root.replaceChildren(heading,
      route(t('spring.granary'), t('spring.granaryHint'), 'food', () => showGranary(guide)),
      route(t('spring.scout'), t('spring.scoutHint').replace('{people}', String(SCOUT_POP)).replace('{n}', String(SCOUT_FOOD / 100)), 'explore', () => showScout(id)), close);
    this.root.hidden = false;
    this.goalStrip.classList.add('goal-tracker--spring');
  }

  hide(): void {
    this.root.hidden = true;
    this.goalStrip.classList.remove('goal-tracker--spring');
  }
}
