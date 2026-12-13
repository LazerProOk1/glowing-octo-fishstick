import type { GameEvent } from '../game/events';
import type { RuKey } from '../i18n/ru';
import type { IconName } from './icons';

export type MenuId = 'provinces' | 'scouts' | 'armies' | 'neighbours' | 'chronicle' | 'journal' | 'technologies' | 'lands' | 'construction';

export interface MenuItem {
  id: MenuId;
  /** KeyboardEvent.code of the hotkey. */
  code: string;
  icon: IconName;
  name: RuKey;
  key: RuKey;
  hint: RuKey;
  hotkeyName: RuKey;
}

export const MENU_ITEMS: readonly MenuItem[] = [
  { id: 'provinces', code: 'KeyP', icon: 'town', name: 'menu.provinces', key: 'menu.provinces.key', hint: 'menu.provinces.hint', hotkeyName: 'key.menuProvinces' },
  { id: 'scouts', code: 'KeyR', icon: 'scout', name: 'menu.scouts', key: 'menu.scouts.key', hint: 'menu.scouts.hint', hotkeyName: 'key.menuScouts' },
  { id: 'construction', code: 'KeyH', icon: 'built', name: 'menu.construction', key: 'menu.construction.key', hint: 'menu.construction.hint', hotkeyName: 'key.menuConstruction' },
  { id: 'armies', code: 'KeyB', icon: 'sword', name: 'menu.armies', key: 'menu.armies.key', hint: 'menu.armies.hint', hotkeyName: 'key.menuArmies' },
  { id: 'lands', code: 'KeyG', icon: 'authority', name: 'menu.lands', key: 'menu.lands.key', hint: 'menu.lands.hint', hotkeyName: 'key.menuLands' },
  { id: 'neighbours', code: 'KeyC', icon: 'users-three', name: 'menu.neighbours', key: 'menu.neighbours.key', hint: 'menu.neighbours.hint', hotkeyName: 'key.menuNeighbours' },
  { id: 'technologies', code: 'KeyT', icon: 'goals', name: 'menu.technologies', key: 'menu.technologies.key', hint: 'menu.technologies.hint', hotkeyName: 'key.menuTechnologies' },
  { id: 'chronicle', code: 'KeyL', icon: 'goals', name: 'menu.chronicle', key: 'menu.chronicle.key', hint: 'menu.chronicle.hint', hotkeyName: 'key.menuChronicle' },
  { id: 'journal', code: 'KeyJ', icon: 'journal', name: 'menu.journal', key: 'menu.journal.key', hint: 'menu.journal.hint', hotkeyName: 'key.menuJournal' },
];

const BADGE_CAP = 99;

export interface BadgeInput {
  scouts: number;
  unread: number;
  goalsDone: number;
  goalsTotal: number;
  unseenTribes?: number;
  researchAttention?: number;
}

/**
 * Text of each button's badge; null = no badge. Only news earns a badge (unread journal entries
 * and newly met neighbours): counts that are always there cluttered the icons and said nothing new.
 */
export function menuBadges({ unread, unseenTribes = 0, researchAttention = 0 }: BadgeInput): Record<MenuId, string | null> {
  const count = (n: number): string | null => (n <= 0 ? null : n > BADGE_CAP ? `${BADGE_CAP}+` : String(n));
  return { provinces: null, scouts: null, construction: null, armies: null, lands: null, neighbours: count(unseenTribes), chronicle: null, technologies: count(researchAttention), journal: count(unread) };
}

/** Events after `lastSeen`; all of them when it has already scrolled out of the log, none when null. */
export function unreadCount(events: readonly GameEvent[], lastSeen: GameEvent | null | undefined): number {
  if (lastSeen === undefined) return 0;
  if (lastSeen === null) return events.length;
  const index = events.lastIndexOf(lastSeen);
  return index < 0 ? events.length : events.length - index - 1;
}
