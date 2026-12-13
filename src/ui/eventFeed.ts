import { relocationEventText } from './relocationEventModel';
import type { BattleReport } from '../game/battles';
import { battleReasonLines } from './battleReasons';
import type { HistoryState } from '../game/history';
import { eventDate } from './historyModel';
import type { BuildingId } from '../game/buildings';
import { fillText } from '../game/choices';
import type { FallenTribe } from '../game/economy';
import type { GameEvent } from '../game/events';
import { provinceName } from '../game/names';
import type { Tribe } from '../game/tribes';
import { formatInt, t, type RuKey } from '../i18n/ru';
import { researchRu, researchMilestoneRu, techEraRu, techRu } from '../i18n/techRu';
import type { BattleEndedEvent } from './armyControl';
import { el } from './dom';
import { icon, type IconName } from './icons';
import { formatRelationFood, tribeNameById } from './tribeSession';
import './eventFeed.css';

const VISIBLE_EVENTS = 5;

type Tone = 'neutral' | 'warning';

export interface EventRow {
  date: string;
  text: string;
  tone: Tone;
  icon: IconName;
}

const builtKey = {
  farm: 'event.builtF',
  sawmill: 'event.builtF',
  quarry: 'event.builtF',
  granary: 'event.builtM',
  housing: 'event.builtPlural',
  shrine: 'event.builtN',
} as const satisfies Record<BuildingId, string>;

export function formatBattleReport(report: BattleReport): {
  won: boolean; ours: number; oursEnd: number; theirs: number; theirsEnd: number; reasons: string;
} {
  const isDefender = report.defender.owner === 1;
  const won = report.winner === 1;
  const ours = isDefender ? report.defender : report.attacker;
  const theirs = isDefender ? report.attacker : report.defender;
  const lines = battleReasonLines(report);
  const list = lines.all.join(', ');
  const reasons = list.length > 0
    ? t(won ? 'battle.reason.winPrefix' : 'battle.reason.losePrefix').replace('{list}', list)
    : '';
  return { won, ours: ours.start, oursEnd: ours.end, theirs: theirs.start, theirsEnd: theirs.end, reasons };
}

function eventMessage(
  event: GameEvent, seed: string, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[],
): Pick<EventRow, 'text' | 'tone' | 'icon'> {
  const name = (id: number) => tribeNameById(tribes, id, seed, fallen);
  switch (event.kind) {
    case 'technologyCompleted': return { text: fillText(researchRu.techEvent, { tech: techRu[event.technology].name, description: techRu[event.technology].description }), tone: 'neutral', icon: 'goals' };
    case 'eraAdvanced': return { text: fillText(researchRu.eraEvent, { era: techEraRu[event.era], tech: techRu[event.technology].name }), tone: 'neutral', icon: 'goals' };
    case 'knownTribeEraAdvanced': return { text: fillText(researchRu.knownEraEvent, { tribe: name(event.tribe), era: techEraRu[event.era] }), tone: 'neutral', icon: 'goals' };
    case 'researchFocusAvailable': return { text: fillText(researchRu.focusEvent, { source: researchMilestoneRu[event.source] }), tone: 'neutral', icon: 'goals' };
    case 'winterStarts':
      return { text: t('event.winterStarts'), tone: 'neutral', icon: 'winter' };
    case 'springStarts':
      return { text: t('event.springStarts'), tone: 'neutral', icon: 'spring' };
    case 'unrestStarts':
    case 'unrestEnds':
      return { text: t(`event.${event.kind}`), tone: event.kind === 'unrestStarts' ? 'warning' : 'neutral', icon: 'authority' };
    case 'famine':
      return { text: t('event.famine').replace('{n}', String(event.deaths)), tone: 'warning', icon: 'famine' };
    case 'disease':
      return {
        text: t('event.disease').replace('{name}', provinceName(seed, event.province))
          .replace('{n}', String(event.deaths)),
        tone: 'warning',
        icon: 'disease',
      };
    case 'built':
      return {
        text: t(builtKey[event.building]).replace('{name}', provinceName(seed, event.province))
          .replace('{building}', t(`building.${event.building}`).toLowerCase()),
        tone: 'neutral',
        icon: 'built',
      };
    case 'townGrew':
      return {
        text: t(event.tier === 2 ? 'event.village' : 'event.city').replace('{name}', provinceName(seed, event.province)),
        tone: 'neutral',
        icon: 'town',
      };
    case 'scoutHired':
    case 'scoutArrived':
      return {
        text: t(`event.${event.kind}`).replace('{name}', provinceName(seed, event.province)),
        tone: 'neutral',
        icon: 'explore',
      };
    case 'mapExplored':
      return { text: t('event.mapExplored'), tone: 'neutral', icon: 'explore' };
    case 'settled':
    case 'settleFailed':
      return {
        text: t(`event.${event.kind}`).replace('{name}', provinceName(seed, event.province)),
        tone: event.kind === 'settleFailed' ? 'warning' : 'neutral',
        icon: 'settlers',
      };
    case 'found':
      return {
        text: t('event.found').replace('{name}', provinceName(seed, event.province))
          .replace('{find}', t(`find.${event.find}`).toLowerCase()),
        tone: 'neutral',
        icon: `find-${event.find}`,
      };
    case 'goalDone':
      return { text: t('event.goalDone').replace('{goal}', t(`goal.${event.goal}`)), tone: 'neutral', icon: 'goals' };
    case 'choiceMade': {
      const { choice, option, tribe } = event;
      const label = choice === 'quarrel' && option === 0 ? t('event.quarrel.0') : t(`choice.${choice}.${option}` as RuKey);
      const text = fillText(t(tribe === undefined ? 'event.choiceMade' : 'event.choiceMade.tribe'), {
        choice: t(`choice.${choice}`), option: label,
        tribe: tribe === undefined ? '' : tribeNameById(tribes, tribe, seed, fallen, event.tribeName),
      });
      return { text, tone: 'neutral', icon: 'choice' };
    }
    case 'neighbourChoice': {
      const { choice, option, tribe, province, people } = event;
      const key = choice === 'defectors' ? 'event.defectors' : `event.${choice}.${option === 0 ? 0 : 1}` as const;
      const text = fillText(t(key), {
        tribe: tribeNameById(tribes, tribe, seed),
        name: province === undefined ? '' : provinceName(seed, province),
        people: people === undefined ? '' : String(people),
      });
      return { text, tone: 'neutral', icon: 'choice' };
    }
    case 'metTribe':
      return {
        text: t('event.metTribe').replace('{tribe}', tribeNameById(tribes, event.tribe, seed)),
        tone: 'neutral',
        icon: 'explore',
      };
    case 'tribeRumours':
      return {
        text: fillText(t('event.tribeRumours'), { tribe: name(event.tribe), name: provinceName(seed, event.province) }),
        tone: 'neutral',
        icon: 'explore',
      };
    case 'relocationStarted': case 'relocationRedirected': case 'relocationArrived': case 'relocationLost':
    case 'relocationRefuge': case 'provinceAbandoned': case 'provinceReleased':
      return { text: relocationEventText(event, seed)!, tone: event.kind === 'relocationLost' || event.kind === 'relocationRedirected' ? 'warning' : 'neutral', icon: 'authority' };
    case 'controlWarning':
      return { text: t('governance.warning').replace('{name}', provinceName(seed, event.province)), tone: 'warning', icon: 'authority' };
    case 'unrestWarning':
      return { text: t('event.unrestWarning'), tone: 'warning', icon: 'authority' };
    case 'seceded':
      return {
        text: t('event.seceded').replace('{tribe}', t('tribe.kinName').replace('{name}', provinceName(seed, event.province))),
        tone: 'warning',
        icon: 'authority',
      };
    case 'giftGiven':
      return {
        text: t(event.resource === 'food' ? 'event.giftFood' : 'event.giftWood')
          .replace('{tribe}', tribeNameById(tribes, event.tribe, seed)),
        tone: 'neutral',
        icon: event.resource,
      };
    case 'tradeDone':
      return {
        text: t(event.get === 'wood' ? 'event.tradeWood' : 'event.tradeStone')
          .replace('{tribe}', tribeNameById(tribes, event.tribe, seed)),
        tone: 'neutral',
        icon: event.get,
      };
    case 'warDeclared':
      return {
        text: fillText(t(`event.warDeclared.${event.by}`), { tribe: name(event.tribe) }),
        tone: 'warning', icon: 'authority',
      };
    case 'raid':
      return {
        text: fillText(t(`event.raid.${event.by}`), {
          tribe: name(event.tribe), raids: formatInt(event.raids), people: formatInt(event.people),
          food: formatRelationFood(event.food),
        }),
        tone: event.by === 'tribe' ? 'warning' : 'neutral', icon: 'authority',
      };
    case 'peaceMade':
      return {
        text: fillText(t(`event.peaceMade.${event.peaceKind}`), { tribe: name(event.tribe) }),
        tone: 'neutral', icon: 'users-three',
      };
    case 'pactSigned':
      return {
        text: fillText(t('event.pactSigned'), { tribe: name(event.tribe) }), tone: 'neutral', icon: 'users-three',
      };
    case 'tributeStarts':
      return {
        text: fillText(t(`event.tributeStarts.${event.payer}`), {
          tribe: name(event.tribe), food: formatRelationFood(event.food),
        }),
        tone: event.payer === 'player' ? 'warning' : 'neutral', icon: 'food',
      };
    case 'tributeRefused':
      return {
        text: fillText(t('event.tributeRefused'), { tribe: name(event.tribe) }), tone: 'warning', icon: 'food',
      };
    case 'tributeEnds':
      return {
        text: fillText(t(`event.tributeEnds.${event.payer}`), { tribe: name(event.tribe) }),
        tone: 'neutral', icon: 'food',
      };
    case 'allianceFormed':
    case 'tribeWar': {
      const key = event.kind === 'allianceFormed' ? 'event.allianceFormed' : event.atWar ? 'event.tribeWar' : 'event.tribePeace';
      return {
        text: fillText(t(key), { tribe: name(event.tribe), other: name(event.other) }),
        tone: key === 'event.tribePeace' ? 'neutral' : 'warning', icon: 'users-three',
      };
    }
    case 'armyReady':
      return { text: fillText(t('event.armyReady'), { name: provinceName(seed, event.province), n: formatInt(event.warriors) }), tone: 'neutral', icon: 'users-three' };
    case 'militaryLost':
      return { text: fillText(t('event.militaryLost'), { tribe: name(event.tribe), n: formatInt(event.warriors) }), tone: 'warning', icon: 'authority' };
    case 'warriorsReturned':
      return {
        text: fillText(t('event.warriorsReturned'), { name: provinceName(seed, event.province), n: formatInt(event.warriors) }),
        tone: 'neutral', icon: 'users-three',
      };
    case 'battleStarted':
      return {
        text: fillText(t('event.battleStarted'), { name: provinceName(seed, event.province), tribe: name(event.enemy) }),
        tone: 'warning', icon: 'authority',
      };
    case 'battleEnded': {
      const info = formatBattleReport(event.report);
      return {
        text: fillText(t(info.won ? 'event.battleEnded.win' : 'event.battleEnded.lose'), {
          name: provinceName(seed, event.province),
          tribe: name(event.enemy),
          ours: formatInt(info.ours),
          oursEnd: formatInt(info.oursEnd),
          theirs: formatInt(info.theirs),
          theirsEnd: formatInt(info.theirsEnd),
          reasons: info.reasons,
        }),
        tone: info.won ? 'neutral' : 'warning', icon: 'authority',
      };
    }
    case 'provinceCaptured':
      return {
        text: fillText(t('event.provinceCaptured'), { name: provinceName(seed, event.province), tribe: name(event.from) }),
        tone: 'neutral', icon: 'town',
      };
    case 'provinceLost':
      return {
        text: fillText(t('event.provinceLost'), { name: provinceName(seed, event.province), tribe: name(event.by) }),
        tone: 'warning', icon: 'authority',
      };
    case 'occupationWarning':
      return {
        text: event.by === 1
          ? fillText(t('event.occupationWarning.ours'), { name: provinceName(seed, event.province) })
          : fillText(t('event.occupationWarning'), { name: provinceName(seed, event.province), tribe: name(event.by) }),
        tone: event.by === 1 ? 'neutral' : 'warning', icon: 'authority',
      };
    case 'tribeDestroyed':
      return {
        text: fillText(t('event.tribeDestroyed'), { tribe: name(event.tribe) }),
        tone: 'neutral', icon: 'authority',
      };
    case 'victory':
      return { text: t(`event.victory.${event.reason}`), tone: 'neutral', icon: 'goals' };
    case 'defeat':
      return { text: t(`event.defeat.${event.reason}`), tone: 'warning', icon: 'authority' };
  }
}

export function eventRow(
  event: GameEvent, seed: string, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[], history?: HistoryState,
): EventRow {
  return { date: eventDate(event.tick, history), ...eventMessage(event, seed, tribes, fallen) };
}

function visibleEvents(events: readonly GameEvent[]): GameEvent[] {
  return events.slice(-VISIBLE_EVENTS);
}

export function eventLines(
  events: readonly GameEvent[], seed: string, tribes?: readonly Tribe[], fallen?: readonly FallenTribe[],
): EventRow[] {
  return visibleEvents(events).map((event) => eventRow(event, seed, tribes, fallen));
}

/** Only these pop up; everything else stays in the economy's event log. */
const TOAST_KINDS: ReadonlySet<GameEvent['kind']> = new Set<GameEvent['kind']>([
  'famine', 'disease', 'found', 'settled', 'settleFailed', 'goalDone', 'townGrew', 'mapExplored',
  'metTribe', 'tribeRumours', 'seceded', 'raid', 'battleEnded', 'provinceCaptured', 'provinceLost', 'tribeDestroyed',
  'victory', 'defeat', 'technologyCompleted', 'eraAdvanced', 'knownTribeEraAdvanced', 'controlWarning',
  'relocationStarted', 'relocationRedirected', 'relocationArrived', 'relocationLost', 'relocationRefuge', 'provinceAbandoned', 'provinceReleased',
]);

export function isKeyEventKind(kind: GameEvent['kind']): boolean {
  return TOAST_KINDS.has(kind);
}

export function isKeyEvent(event: GameEvent): boolean {
  if (!isKeyEventKind(event.kind)) return false;
  if (event.kind === 'raid') return event.by === 'tribe';
  if (event.kind === 'battleEnded') return event.report.attacker.owner === 1 || event.report.defender.owner === 1;
  return true;
}

export const TOAST_MS = 8000;
export const MAX_TOASTS = 3;

/**
 * Events of `events` that are new since `previous` and worth a toast, oldest first. A find or
 * started battle pops up only when `near` says it lies next to the tribe's land; the rest wait in the journal.
 */
export function newToasts(
  previous: readonly GameEvent[], events: readonly GameEvent[], near: (province: number) => boolean = () => true,
): GameEvent[] {
  const seen = new Set(previous);
  // Array.prototype.sort is stable, so same-tick events keep their log order.
  return events.filter((event) => !seen.has(event) && (
    (isKeyEvent(event) && (event.kind !== 'found' || near(event.province)))
    || (event.kind === 'battleStarted' && near(event.province))
  )).sort((a, b) => a.tick - b.tick).slice(-MAX_TOASTS);
}

function createRow({ date, text, tone, icon: iconName }: EventRow, onClick?: () => void): HTMLLIElement {
  const row = el('li', `event-feed__row event-feed__row--${tone}`);
  const body = el('div', 'event-feed__body');
  body.append(el('div', 'event-feed__date', date), el('div', 'event-feed__message', text));
  row.append(icon(iconName, `event-feed__icon event-feed__icon--${iconName}`), body);
  if (onClick) {
    row.classList.add('event-feed__row--clickable');
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    row.title = t('battle.openHint');
    row.addEventListener('click', onClick);
    row.addEventListener('keydown', (event) => {
      if (event.code === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }
    });
  }
  return row;
}

interface Toast {
  row: HTMLLIElement;
  timer: ReturnType<typeof setTimeout>;
}

/** Bottom-right toasts for important new events: at most three, each fades after eight seconds. */
export class EventFeed {
  private readonly root = el('ol', 'event-feed');
  private toasts: Toast[] = [];
  private events: readonly GameEvent[] | undefined;
  private seed: string | undefined;

  constructor(parent: HTMLElement, private readonly onBattle?: (event: BattleEndedEvent) => void) {
    this.root.hidden = true;
    this.root.setAttribute('aria-live', 'polite');
    parent.append(this.root);
  }

  update(events: readonly GameEvent[], seed: string, near?: (province: number) => boolean, tribes?: readonly Tribe[], history?: HistoryState): void {
    if (events === this.events && seed === this.seed) return;
    const previous = this.events;
    const sameWorld = seed === this.seed && previous !== undefined;
    this.events = events;
    this.seed = seed;
    // A new or loaded world shows no toasts for its history.
    if (!sameWorld) {
      for (const toast of this.toasts) this.drop(toast);
      return;
    }
    for (const event of newToasts(previous, events, near)) {
      const click = event.kind === 'battleEnded' && this.onBattle ? () => this.onBattle?.(event) : undefined;
      this.push(createRow(eventRow(event, seed, tribes, undefined, history), click));
    }
  }

  /** A toast that is not a stored event (e.g. a scout waiting for orders). */
  notify(row: EventRow): void {
    this.push(createRow(row));
  }

  private push(row: HTMLLIElement): void {
    const toast: Toast = { row, timer: setTimeout(() => this.drop(toast), TOAST_MS) };
    this.toasts.push(toast);
    this.root.append(row);
    while (this.toasts.length > MAX_TOASTS) this.drop(this.toasts[0]!);
    this.root.hidden = false;
  }

  private drop(toast: Toast): void {
    clearTimeout(toast.timer);
    toast.row.remove();
    this.toasts = this.toasts.filter((entry) => entry !== toast);
    this.root.hidden = this.toasts.length === 0;
  }
}
