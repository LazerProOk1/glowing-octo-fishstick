import { dateOfTick, MONTH_DAYS } from '../game/calendar';
import { fillText } from '../game/choices';
import { SPEEDS, type Clock } from '../game/clock';
import { currentSeason } from '../game/economy';
import type { Season } from '../game/seasons';
import type { Tribe } from '../game/tribes';
import type { EraId } from '../content/technologies';
import { techEraRu } from '../i18n/techRu';
import { formatDayMonth, formatInt, formatYear, t } from '../i18n/ru';
import { el } from './dom';
import { icon } from './icons';
import { calendarPresentation } from './historyModel';
import { tribeDisplayName } from './tribeSession';

/** The calendar and clock values shown by the panel. */
export function topBarState(c: Clock, presentation = c.history ? calendarPresentation(c) : undefined): {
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
    dayMonth: presentation?.economicLabel ?? formatDayMonth(date),
    year: presentation?.historicalLabel ?? formatYear(date),
    yearProgress: c.history ? (c.tick % 365) / 365 : elapsedDays / 365,
    season: currentSeason(c.tick),
    speed: c.speed,
    paused: c.paused,
  };
}

export interface TopBarActions {
  setSpeed(index: number): void;
  togglePause(): void;
  openTribe?(tribeId: number): void;
  openNeighbours?(): void;
  openResearch?(): void;
}

export interface WarPill {
  tribeId: number;
  text: string;
}

export interface WarPillsModel {
  pills: WarPill[];
  moreCount: number;
  moreTribeId: number | null;
}

const MAX_WAR_PILLS = 2;

export function warPillsModel(tribes: readonly Tribe[], month: number, seed: string): WarPillsModel {
  const warring = tribes
    .filter((tribe) => tribe.relation === 'war')
    .sort((a, b) => a.id - b.id);
  const pills = warring.slice(0, MAX_WAR_PILLS).map((tribe) => ({
    tribeId: tribe.id,
    text: fillText(t('topbar.warPill'), {
      tribe: tribeDisplayName(tribe, seed),
      n: formatInt(Math.max(0, month - (tribe.warSince ?? month))),
    }),
  }));
  const moreCount = Math.max(0, warring.length - MAX_WAR_PILLS);
  return { pills, moreCount, moreTribeId: warring[MAX_WAR_PILLS]?.id ?? null };
}

/** Time panel: pause/play | season | calendar | speed. */
export class TopBar {
  private readonly root: HTMLElement;
  private readonly seasonCell = el('div', 'topbar__season');
  private readonly dayMonth = el('div', 'topbar__daymonth');
  private readonly year = el('div', 'topbar__year');
  private readonly date = el('div', 'topbar__date');
  private readonly dayLine = el('div', 'topbar__dayline');
  private readonly era = el('button', 'topbar__era');
  private readonly progress = el('div', 'topbar__progress');
  private readonly mult = el('span', 'topbar__mult');
  private readonly wars = el('div', 'topbar__wars');
  private readonly pauseBtn: HTMLButtonElement;
  private readonly pauseLabel = el('span', 'topbar__pause-label', t('bar.paused'));
  private readonly pips: HTMLButtonElement[] = [];
  private seasonIcon: HTMLElement | null = null;
  private lastSeason: Season | null = null;
  private last = '';
  private lastWars = '';

  constructor(parent: HTMLElement, private readonly actions: TopBarActions) {
    this.root = el('section', 'topbar');
    this.root.hidden = true;
    this.wars.hidden = true;
    const pauseCell = el('div', 'topbar__pause-cell');
    this.pauseBtn = this.button(`${t('bar.pause')} (${t('key.space')})`, actions.togglePause);
    this.pauseBtn.classList.add('topbar__pause');
    this.pauseBtn.append(el('span', 'topbar__glyph'));
    this.pauseLabel.hidden = true;
    this.pauseLabel.setAttribute('aria-hidden', 'true'); // The button exposes the same state via aria-pressed.
    pauseCell.append(this.pauseBtn, this.pauseLabel);

    this.era.type = 'button';
    this.era.hidden = true;
    this.era.addEventListener('click', () => this.actions.openResearch?.());
    this.dayLine.append(this.dayMonth, this.era);
    this.date.append(this.dayLine, this.year);
    this.progress.setAttribute('role', 'progressbar');
    this.progress.setAttribute('aria-label', t('history.cycle'));
    this.progress.setAttribute('aria-valuemin', '0');
    this.progress.setAttribute('aria-valuemax', '100');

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
    const cycleMarks = el('div', 'topbar__cycle-marks');
    cycleMarks.setAttribute('aria-hidden', 'true');
    for (const day of [92, 184, 275]) {
      const mark = el('span', 'topbar__cycle-mark');
      mark.style.left = `${100 * day / 365}%`;
      cycleMarks.append(mark);
    }
    this.root.append(pauseCell, this.seasonCell, this.date, speed, this.progress, cycleMarks, this.wars);
    parent.append(this.root);
  }

  get element(): HTMLElement {
    return this.root;
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
    if (!on) {
      this.last = '';
      this.lastWars = '';
      this.lastSeason = null;
      this.seasonIcon = null;
      this.seasonCell.replaceChildren();
      this.wars.hidden = true;
      this.wars.replaceChildren();
      this.previewSpeed(-1);
    }
  }

  updateEra(era: EraId): void {
    this.era.hidden = false;
    if (document.documentElement.dataset.atlasEra !== era) document.documentElement.dataset.atlasEra = era;
    if (this.era.textContent !== techEraRu[era]) this.era.textContent = techEraRu[era];
  }

  updateWars(tribes: readonly Tribe[], month: number, seed: string): void {
    const model = warPillsModel(tribes, month, seed);
    const key = `${model.pills.map((p) => `${p.tribeId}:${p.text}`).join('|')}+${model.moreCount}`;
    if (key === this.lastWars) return;
    this.lastWars = key;
    if (model.pills.length === 0) {
      this.wars.hidden = true;
      this.wars.replaceChildren();
      return;
    }
    const items: HTMLButtonElement[] = model.pills.map(({ tribeId, text }) => {
      const b = el('button', 'ui-button topbar__war-pill ui-num', text);
      b.type = 'button';
      b.addEventListener('click', () => {
        this.actions.openTribe?.(tribeId);
        b.blur();
      });
      return b;
    });
    if (model.moreCount > 0) {
      const more = el('button', 'ui-button topbar__war-pill topbar__war-more ui-num',
        t('topbar.warMore').replace('{n}', String(model.moreCount)));
      more.type = 'button';
      more.title = t('topbar.warMoreTitle').replace('{n}', String(model.moreCount));
      more.setAttribute('aria-label', more.title);
      more.addEventListener('click', () => {
        if (this.actions.openNeighbours) this.actions.openNeighbours();
        else if (model.moreTribeId !== null) this.actions.openTribe?.(model.moreTribeId);
        more.blur();
      });
      items.push(more);
    }
    this.wars.replaceChildren(...items);
    this.wars.hidden = false;
  }

  /** Touches the DOM only when the date, speed or pause changed. */
  update(c: Clock): void {
    const key = `${c.tick}|${c.speed}|${c.paused}|${c.history?.historyDayQ ?? ''}|${c.history?.boostQ ?? ''}`;
    if (key === this.last) return;
    this.last = key;
    const presentation = c.history ? calendarPresentation(c) : undefined;
    const s = topBarState(c, presentation);
    this.updateSeason(s.season);
    this.dayMonth.textContent = s.dayMonth;
    if (this.year.textContent !== s.year) this.year.textContent = s.year;
    if (presentation) {
      this.date.title = presentation.tooltip;
      this.date.setAttribute('aria-label', presentation.tooltip);
      this.date.tabIndex = 0;
    } else {
      this.date.title = '';
      this.date.tabIndex = -1;
    }
    this.root.classList.toggle('topbar--history', c.history !== undefined);
    this.progress.setAttribute('aria-valuenow', String(Math.floor(s.yearProgress * 100)));
    this.pauseLabel.hidden = !s.paused;
    this.progress.style.width = `${100 * s.yearProgress}%`;
    this.mult.textContent = `×${SPEEDS[s.speed]}`;
    this.root.classList.toggle('topbar--paused', s.paused);
    this.pauseBtn.setAttribute('aria-pressed', String(s.paused));
    this.pips.forEach((b, i) => {
      b.classList.toggle('topbar__pip--on', i <= s.speed);
      b.setAttribute('aria-pressed', String(i === s.speed));
    });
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
