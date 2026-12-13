import { describe, expect, it } from 'vitest';
import { nextResearchCandidate } from '../../src/game/tech/continuation';
import { activateResearchFocus, awardFocus } from '../../src/game/tech/focus';
import { newResearch, selectResearch } from '../../src/game/tech/state';
import { adjustResearchEffort, idleResearchDirections, idleResearchText, latestResearchCompletions, researchFocusHint, researchNoticeTarget, researchNoticeText } from '../../src/ui/researchModel';
import { menuBadges } from '../../src/ui/menuModel';

describe('research window model', () => {
  it('redistributes effort in five-percent increments without losing capacity', () => {
    expect(adjustResearchEffort({ economy: 40, society: 35, warfare: 25 }, 'economy', 5))
      .toEqual({ economy: 45, society: 30, warfare: 25 });
    expect(adjustResearchEffort({ economy: 100, society: 0, warfare: 0 }, 'economy', -5))
      .toEqual({ economy: 95, society: 5, warfare: 0 });
  });

  it('distinguishes actionable idle directions, zero effort, and locked directions', () => {
    const state = selectResearch(newResearch(), 'economy', 'S04')!;
    expect(idleResearchDirections(state)).toEqual(['society', 'warfare']);
    const blocked = { ...state, completed: { S01: 1, S08: 2 },
      effort: { economy: 100, society: 0, warfare: 0 }, autoWaiting: ['warfare'] as const };
    const waiting = { ...blocked, autoWaiting: [...blocked.autoWaiting] };
    expect(idleResearchDirections(waiting)).toEqual([]);
    expect(idleResearchText(waiting, 'warfare')).toBe('Ждём открытия новых технологий');
    expect(nextResearchCandidate(waiting, 'warfare')).toBeNull();
    expect(idleResearchText({ ...waiting, autoWaiting: [] }, 'warfare')).toBe('Пока нет доступных технологий в этом направлении.');
  });

  it('reports the latest simultaneous completions and the new active order', () => {
    const state = { ...newResearch(), completed: { S02: 10, S04: 20, S09: 20 } };
    const next = selectResearch(state, 'economy', 'S03')!;
    expect(latestResearchCompletions(next)).toEqual(['S04', 'S09']);
    expect(researchNoticeText(next, latestResearchCompletions(next))).toBe(
      'Изучено: Плуг, Печати и учёт. Следующее: Хранение зерна. Свободные направления: Общество, Военное дело.');
    expect(researchNoticeText(next, latestResearchCompletions(next), false)).not.toContain('Свободные направления');
    expect(researchNoticeTarget(next, ['S04', 'S09'])).toBe('S10');
    expect(menuBadges({ scouts: 0, unread: 0, goalsDone: 0, goalsTotal: 0, researchAttention: 2 }).technologies).toBe('2');
  });

  it('explains unavailable, earned, active, and expired acceleration using the command rules', () => {
    const state = newResearch();
    expect(researchFocusHint(state, 'economy', 0)).toContain('постройте две пашни');
    expect(researchFocusHint(state, 'society', 0)).toContain('постройте два святилища');
    expect(researchFocusHint(state, 'warfare', 0)).toContain('подготовьте 20 воинов');
    expect(activateResearchFocus(state, 'economy', 0)).toBeNull();
    const earned = awardFocus(state, { farms: 2, shrines: 0, readyWarriors: 0 }, 1);
    expect(researchFocusHint(earned, 'economy', 1)).toContain('«два поля»');
    expect(researchFocusHint(earned, 'economy', 1)).toContain('12 мес.');
    expect(researchFocusHint(earned, 'society', 1)).not.toContain('«два поля»');
    const active = activateResearchFocus(earned, 'economy', 1)!;
    expect(researchFocusHint(active, 'economy', 1)).toBe('Ускорение уже действует: ещё 6 мес.');
    expect(activateResearchFocus(active, 'economy', 2)).toBeNull();
    expect(activateResearchFocus(earned, 'economy', 13)).toBeNull();
    expect(researchFocusHint(earned, 'economy', 13)).not.toContain('Награда за достижение');
    expect(researchFocusHint(earned, 'economy', 13)).not.toContain('постройте две пашни');
    expect(researchFocusHint({ ...state, claimedMilestones: ['farms', 'bronze', 'iron'] }, 'economy', 13))
      .toBe('Награды уже использованы или истекли.');
  });
});
