import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../src/game/events';
import { appHotkeys } from '../../src/ui/hotkeys';
import { MENU_ITEMS, menuBadges, unreadCount } from '../../src/ui/menuModel';

const ev = (tick: number): GameEvent => ({ kind: 'springStarts', tick });

describe('menuBadges', () => {
  it('shows unread entries and unseen tribes; provinces, scouts, armies and chronicle have none', () => {
    expect(menuBadges({ scouts: 2, unread: 5, goalsDone: 3, goalsTotal: 10, unseenTribes: 2 }))
      .toEqual({ provinces: null, scouts: null, construction: null, armies: null, lands: null, neighbours: '2', technologies: null, chronicle: null, journal: '5' });
  });

  it('hides empty counts and caps large ones', () => {
    expect(menuBadges({ scouts: 0, unread: 0, goalsDone: 0, goalsTotal: 10 }))
      .toEqual({ provinces: null, scouts: null, construction: null, armies: null, lands: null, neighbours: null, technologies: null, chronicle: null, journal: null });
    expect(menuBadges({ scouts: 0, unread: 150, goalsDone: 0, goalsTotal: 10 }).journal).toBe('99+');
  });
});

describe('unreadCount', () => {
  const events = [ev(1), ev(2), ev(3)];

  it('counts events after the last seen one', () => {
    expect(unreadCount(events, events[0])).toBe(2);
    expect(unreadCount(events, events[2])).toBe(0);
  });

  it('is zero before a baseline exists and everything when the seen event is gone', () => {
    expect(unreadCount(events, undefined)).toBe(0);
    expect(unreadCount(events, null)).toBe(3);
    expect(unreadCount(events, ev(1))).toBe(3);
  });
});

describe('menu hotkeys', () => {
  it('binds P, R, H, B, G, C, T, L, J to the nine panels', () => {
    const opened: string[] = [];
    const keys = appHotkeys({
      toggleMenu: (id) => opened.push(id),
      toggleDebug() {}, nextMapMode() {}, togglePause() {}, setSpeed() {}, faster() {}, slower() {}, toggleFog() {},
    });
    expect(MENU_ITEMS.map(({ code }) => code)).toEqual(['KeyP', 'KeyR', 'KeyH', 'KeyB', 'KeyG', 'KeyC', 'KeyT', 'KeyL', 'KeyJ']);
    for (const { code } of MENU_ITEMS) keys.find((key) => key.code === code)?.action();
    expect(opened).toEqual(['provinces', 'scouts', 'construction', 'armies', 'lands', 'neighbours', 'technologies', 'chronicle', 'journal']);
  });
});
