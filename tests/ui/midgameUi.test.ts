import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { monthBreakdown } from '../../src/game/breakdown';
import { newEconomy, type Economy } from '../../src/game/economy';
import type { GameEvent } from '../../src/game/events';
import { holdFeast } from '../../src/game/feast';
import { provinceName } from '../../src/game/names';
import { newScouts, type Scout } from '../../src/game/scouts';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { feastBlocker, feastChips } from '../../src/ui/actionChips';
import { chronicleLines } from '../../src/ui/chronicleModel';
import { newToasts } from '../../src/ui/eventFeed';
import { digestFinds } from '../../src/ui/findDigest';
import { IDLE_REMIND_DAYS, idleReminder, nearOwnLand, newIdleScouts } from '../../src/ui/hud';
import { logEntries } from '../../src/ui/logModel';
import { provincePanelModel } from '../../src/ui/provincePanel';
import { resourceBarModel } from '../../src/ui/resourceBar';

const plains: BiomeDef = {
  id: 'plains', nameKey: 'biome.plains', kind: 'land', fantasy: false,
  color: [100, 100, 100], detail: 'grass', priority: 0, when: {},
  economy: { food: 100, wood: 30, stone: 0, capacity: 220, travelDays: 3, ways: ['fields', 'herds'] },
};
// A chain 0–1–2–3–4.
const provinces: Province[] = [0, 1, 2, 3, 4].map((id) => ({
  id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < 5),
  biome: plains.id, cellCount: 150, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('midgame-ui'), provinces, biomes: [plains] } as World;
const found = (tick: number, province: number, find: 'flint' | 'salt'): GameEvent => ({ kind: 'found', tick, province, find });

describe('top bar = hover card', () => {
  it('shows the next-month projection of every stock, the same number as the card total', () => {
    const eco: Economy = { ...newEconomy(world, [0, 1]), lastMonth: { food: 11_000, wood: 0, stone: 0, authority: 0, spoiled: 0 } };
    for (const tick of [0, 100, 250]) {
      const breakdown = monthBreakdown(eco, world, tick);
      const cells = resourceBarModel(eco, world, tick);
      for (const [index, resource] of (['food', 'wood', 'stone'] as const).entries()) {
        const whole = Math.trunc(breakdown[resource].total / 100);
        expect(cells[index + 1]?.delta).toBe(whole === 0 ? '' : `${whole > 0 ? '+' : '−'}${Math.abs(whole)}`);
        // «−121» on the bar, «−121,4» as the card's «Итого за месяц».
        expect(cells[index + 1]?.card?.total?.amount.startsWith(cells[index + 1]!.delta)).toBe(true);
      }
    }
  });

  it('turns the authority cell into a warning during unrest', () => {
    const calm = resourceBarModel(newEconomy(world, [0]), world, 0).at(-1);
    const unrest = resourceBarModel({ ...newEconomy(world, [0]), unrest: true }, world, 0).at(-1);
    expect(calm?.warning).toBeUndefined();
    expect(unrest).toMatchObject({ warning: true, note: 'смута' });
    expect(unrest?.card?.note).toContain('Смута');
  });
});

describe('finds digest', () => {
  it('folds a month of finds into one line and keeps a lone find with its place', () => {
    const events = [found(5, 1, 'flint'), found(6, 2, 'flint'), { kind: 'springStarts', tick: 7 } as GameEvent,
      found(8, 3, 'salt'), found(8, 4, 'flint'), found(40, 2, 'salt')];
    const items = digestFinds(events);
    expect(items.map(({ kind }) => kind)).toEqual(['springStarts', 'findDigest', 'found']);
    const rows = logEntries(events, 'seed', 'all');
    expect(rows.map(({ text }) => text)).toEqual([
      expect.stringContaining('найдено — соль'),
      'Разведчики нашли: кремень ×3, соль',
      'Пришла весна',
    ]);
    expect(chronicleLines(events, 'seed').map(({ text }) => text)[1]).toBe('Разведчики нашли: кремень ×3, соль.');
  });

  it('pops up only finds next to the tribe', () => {
    const eco = newEconomy(world, [0]);
    const near = nearOwnLand(eco, world);
    expect([0, 1, 2].map(near)).toEqual([true, true, false]);
    const toasts = newToasts([], [found(1, 1, 'flint'), found(1, 3, 'salt')], near);
    expect(toasts.map((event) => event.kind === 'found' && event.province)).toEqual([1]);
  });
});

describe('idle scouts', () => {
  it('announces a scout once each time it is left without orders', () => {
    const scout: Scout = { id: 1, province: 0, next: null, progress: 0, path: [], target: null, auto: false };
    const announced = new Set<number>();
    const scouts = { ...newScouts(), list: [scout] };
    expect(newIdleScouts(scouts, announced)).toEqual([1]);
    expect(newIdleScouts(scouts, announced)).toEqual([]);
    expect(newIdleScouts({ ...scouts, list: [{ ...scout, next: 1 }] }, announced)).toEqual([]);
    expect(newIdleScouts(scouts, announced)).toEqual([1]);
    expect(newIdleScouts({ ...scouts, list: [{ ...scout, auto: true }] }, new Set())).toEqual([]);
  });

  it('reminds at most once per three months while a scout stays idle', () => {
    const first = idleReminder(true, 10, null);
    expect(first).toEqual({ show: true, remindAt: 10 + IDLE_REMIND_DAYS });
    expect(idleReminder(true, 50, first.remindAt).show).toBe(false);
    expect(idleReminder(true, 10 + IDLE_REMIND_DAYS, first.remindAt).show).toBe(true);
    expect(idleReminder(false, 60, first.remindAt)).toEqual({ show: false, remindAt: null });
  });
});

describe('feast', () => {
  it('prices the feast and names the wait after one', () => {
    const eco = newEconomy(world, [0]);
    expect(feastChips(eco).map(({ text, short }) => [text, short])).toEqual([['100 еды', false], ['30 дерева', false]]);
    expect(feastBlocker(eco)).toBeNull();
    const fed = holdFeast(eco);
    if (typeof fed === 'string') throw new Error(fed);
    expect(feastBlocker(fed)).toBe('Следующий пир — через 6 мес.');
    expect(feastChips({ ...eco, wood: 0 })[1]?.short).toBe(true);
  });

  it('names the authority cap even when the player can afford the feast', () => {
    const eco = { ...newEconomy(world, [0, 1, 2, 3]), authority: 9_000 };
    expect(feastBlocker(eco)).toBe('Власть вождя уже на пределе.');
    expect(feastChips(eco).some(({ short }) => short)).toBe(false);
  });
});

describe('province card moves', () => {
  it('adds net and migration parts with province name to the growth line', () => {
    const eco = newEconomy(world, [0, 1]);
    const vis = new Uint8Array(5).fill(2);
    eco.provinces[0]!.moved = -3;
    eco.provinces[1]!.moved = 3;
    const growth = (id: number) => {
      const model = provincePanelModel(world, eco, vis, id);
      return model && model.owned ? model.owned.growth : null;
    };
    expect(growth(0)).toBe(`−1,8 в мес. (+1,2 рождается · −3 ушло в «${provinceName(world.params.seed, 1)}»)`);
    expect(growth(1)).toBe(`+3,5 в мес. (+0,5 рождается · +3 пришло из «${provinceName(world.params.seed, 0)}»)`);
  });
});
