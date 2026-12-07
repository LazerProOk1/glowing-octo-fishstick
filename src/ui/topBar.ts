import { dateOfTick, MONTH_DAYS } from '../game/calendar';
import { SPEEDS, type Clock } from '../game/clock';
import { currentSeason } from '../game/economy';
import type { Season } from '../game/seasons';
import { formatDayMonth, formatYear, t } from '../i18n/ru';
import { el } from './dom';
import { icon } from './icons';

/** The calendar and clock values shown by the panel. */
export function topBarState(c: Clock): {
  dayMonth: string;
  year: string;
  yearProgress: number;
  season: Season;
  speed: number;
  paused: boolean;
} {
  const date = dateOfTick(c.tick);
  const elapsedDays = MONTH_DAYS.slice(0, date.month - 1).reduce((sum, days) => sum + days, date.day - 1);
  return {
    dayMonth: formatDayMonth(date),
    year: formatYear(date),
    yearProgress: elapsedDays / 365,
    season: currentSeason(c.tick),
    speed: c.speed,
    paused: c.paused,
  };
}

export interface TopBarActions {
  setSpeed(index: number): void;
  togglePause(): void;
}

/** Time panel: pause/play | season | calendar | speed. */
export class TopBar {
  private readonly root: HTMLElement;
  private readonly seasonCell = el('div', 'topbar__season');
  private readonly dayMonth = el('div', 'topbar__daymonth');
  private readonly year = el('div', 'topbar__year');
  private readonly progress = el('div', 'topbar__progress');
  private readonly mult = el('span', 'topbar__mult');
  private readonly pauseBtn: HTMLButtonElement;
  private readonly pips: HTMLButtonElement[] = [];
  private seasonIcon: HTMLElement | null = null;
  private lastSeason: Season | null = null;
  private last = '';

  constructor(parent: HTMLElement, actions: TopBarActions) {
    this.root = el('section', 'topbar');
    this.root.hidden = true;
    const pauseCell = el('div', 'topbar__pause-cell');
    this.pauseBtn = this.button(`${t('bar.pause')} (${t('key.space')})`, actions.togglePause);
    this.pauseBtn.classList.add('topbar__pause');
    this.pauseBtn.append(el('span', 'topbar__glyph'));
    pauseCell.append(this.pauseBtn);

    const date = el('div', 'topbar__date');
    date.append(this.dayMonth, this.year);

    const speed = el('div', 'topbar__speed');
    const pips = el('div', 'topbar__pips');
    SPEEDS.forEach((multiplier, i) => {
      const number = i + 1;
      const b = this.button(`${t('bar.speed')} ${number} — ×${multiplier} (${number})`, () => actions.setSpeed(i));
      b.classList.add('topbar__pip');
      b.style.setProperty('--pip-height', `${6 + i * 3}px`);
      b.addEventListener('pointerenter', () => this.previewSpeed(i));
      b.addEventListener('pointerleave', () => this.previewSpeed(-1));
      this.pips.push(b);
      pips.append(b);
    });
    speed.append(pips, this.mult);
    this.root.append(pauseCell, this.seasonCell, date, speed, this.progress);
    parent.append(this.root);
  }

  get element(): HTMLElement {
    return this.root;
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
    if (!on) {
      this.last = '';
      this.lastSeason = null;
      this.seasonIcon = null;
      this.seasonCell.replaceChildren();
      this.previewSpeed(-1);
    }
  }

  /** Touches the DOM only when the date, speed or pause changed. */
  update(c: Clock): void {
    const key = `${c.tick}|${c.speed}|${c.paused}`;
    if (key === this.last) return;
    this.last = key;
    const s = topBarState(c);
    this.updateSeason(s.season);
    this.dayMonth.textContent = s.dayMonth;
    this.year.textContent = s.paused ? t('bar.paused') : s.year;
    this.progress.style.width = `${100 * s.yearProgress}%`;
    this.mult.textContent = `×${SPEEDS[s.speed]}`;
    this.root.classList.toggle('topbar--paused', s.paused);
    this.pauseBtn.setAttribute('aria-pressed', String(s.paused));
    this.pips.forEach((b, i) => b.classList.toggle('topbar__pip--on', i <= s.speed));
  }

  private updateSeason(season: Season): void {
    if (season === this.lastSeason) return;
    const raw = t(`season.${season}`);
    const label = raw.charAt(0).toUpperCase() + raw.slice(1);
    this.seasonCell.title = label;
    this.seasonCell.setAttribute('aria-label', label);

    for (const old of this.seasonCell.querySelectorAll('.topbar__season-icon--leave')) old.remove();
    const prev = this.seasonIcon;
    const next = icon(season, `topbar__season-icon topbar__season-icon--${season}`);
    if (prev) {
      next.classList.add('topbar__season-icon--enter');
      this.seasonCell.append(next);
      void next.offsetWidth;
      next.classList.remove('topbar__season-icon--enter');
      prev.classList.add('topbar__season-icon--leave');
      prev.addEventListener('transitionend', () => prev.remove(), { once: true });
    } else {
      this.seasonCell.replaceChildren(next);
    }
    this.seasonIcon = next;
    this.lastSeason = season;
  }

  private previewSpeed(index: number): void {
    this.pips.forEach((b, i) => b.classList.toggle('topbar__pip--preview', i <= index));
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = el('button', 'topbar__btn');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => {
      onClick();
      b.blur(); // Space must pause the game, not "press" the button again
    });
    return b;
  }
}
