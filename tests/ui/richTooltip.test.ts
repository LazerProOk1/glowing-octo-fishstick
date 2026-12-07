import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BreakdownSection } from '../../src/game/breakdown';
import { lineLabel, provincesWord, sectionCard, sectionRows, signedAmount } from '../../src/ui/breakdownModel';
import {
  attachRichTooltip, hideDetachedRichTooltip, hideRichTooltip, placeCard, SHOW_DELAY_MS,
} from '../../src/ui/richTooltip';

describe('placeCard', () => {
  const viewport = { width: 1000, height: 700 };
  const card = { width: 200, height: 100 };

  it('sits under the element, left-aligned', () => {
    expect(placeCard({ left: 50, right: 150, top: 10, bottom: 56 }, card, viewport)).toEqual({ left: 50, top: 62 });
  });

  it('is pushed back inside the right edge', () => {
    expect(placeCard({ left: 900, right: 980, top: 10, bottom: 56 }, card, viewport).left).toBe(796);
  });

  it('never leaves through the left edge', () => {
    expect(placeCard({ left: -30, right: 20, top: 10, bottom: 56 }, { width: 2000, height: 100 }, viewport).left).toBe(4);
  });

  it('goes right of an open left panel', () => {
    expect(placeCard({ left: 70, right: 300, top: 200, bottom: 230 }, card, viewport, { beside: 400 })).toEqual({ left: 406, top: 200 });
  });

  it('opens under the goals strip instead of over it', () => {
    expect(placeCard({ left: 50, right: 150, top: 10, bottom: 56 }, card, viewport, { below: 90 }).top).toBe(96);
  });

  it('flips above the element when there is no room below', () => {
    expect(placeCard({ left: 50, right: 150, top: 640, bottom: 680 }, card, viewport).top).toBe(534);
  });
});

describe('breakdown card model', () => {
  it('formats signed amounts with the true minus and one decimal', () => {
    expect(signedAmount(16000)).toBe('+160');
    expect(signedAmount(-450)).toBe('−4,5');
    expect(signedAmount(-4)).toBe('0');
    expect(signedAmount(-3, false)).toBe('−3');
  });

  it('declines «провинция» by number', () => {
    expect([1, 2, 5, 11, 21, 24].map(provincesWord)).toEqual([
      'провинция', 'провинции', 'провинций', 'провинций', 'провинция', 'провинции',
    ]);
  });

  it('writes concrete labels', () => {
    expect(lineLabel({ key: 'way', amount: 1, detail: { way: 'fish', n: 3, percent: 60, season: 'winter' } }))
      .toBe('Рыболовство · 3 провинции · зима ×60 %');
    expect(lineLabel({ key: 'eat', amount: -1, detail: { people: 160 } })).toBe('Едят 160 чел.');
    expect(lineLabel({ key: 'spoil', amount: -1, detail: { percent: 4, protected: 200 } }))
      .toBe('Портится 4 % сверх амбаров (защищено 200)');
    expect(lineLabel({ key: 'upkeep', amount: -1, detail: { provinces: 6 } })).toBe('Содержание провинций сверх трёх (6)');
    expect(lineLabel({ key: 'unrest', amount: -1, detail: { percent: 10 } })).toBe('Смута −10 %');
  });

  it('shows unmet food and authority as plain amounts, not gains', () => {
    const lines = [
      { key: 'unmet', amount: 610, detail: { people: 7 } },
      { key: 'unrestAuthority', amount: 300 },
    ];
    expect(sectionRows({ total: 910, lines })).toEqual([
      { label: 'Запас пуст: не хватило на 7 чел.', amount: '6,1', tone: 'neutral' },
      { label: 'Смута: не хватило власти', amount: '3', tone: 'neutral' },
    ]);
  });

  it('builds rows with tones, a total, and puts disease risk in the footnote', () => {
    const section: BreakdownSection = {
      total: -300,
      lines: [
        { key: 'finds', amount: 100 },
        { key: 'upkeep', amount: -400, detail: { provinces: 6 } },
        { key: 'disease', amount: 0, detail: { percent: 8, n: 1 } },
      ],
    };
    const card = sectionCard('Власть вождя', '10', section, { note: 'Запас: 4 мес.' });
    expect(card.rows.map(({ tone, amount }) => [tone, amount])).toEqual([['positive', '+1'], ['negative', '−4']]);
    expect(card.total).toMatchObject({ amount: '−3', tone: 'negative' });
    expect(card.note).toContain('Запас: 4 мес.');
    expect(card.note).toContain('8 %');
  });
});

class FakeTipElement {
  hidden = false;
  tabIndex = -1;
  isConnected = true;
  textContent: string | null = '';
  className = '';
  style: Record<string, string> = {};
  offsetWidth = 240;
  offsetHeight = 80;
  children: FakeTipElement[] = [];
  private listeners = new Map<string, Set<(e: unknown) => void>>();
  append(...nodes: FakeTipElement[]): void { this.children.push(...nodes); }
  replaceChildren(...nodes: FakeTipElement[]): void { this.children = [...nodes]; }
  setAttribute(): void {}
  closest(): null { return null; }
  matches(): boolean { return true; }
  getBoundingClientRect() { return { left: 10, right: 50, top: 10, bottom: 50, width: 40, height: 40 }; }
  getClientRects() { return this.isConnected ? [this.getBoundingClientRect()] : []; }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type: string, event: Record<string, unknown> = {}): void {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }
}

describe('attachRichTooltip sticky guards', () => {
  afterEach(() => {
    hideRichTooltip();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('hides on pointerleave, pointerdown, wheel, and when the anchor detaches', () => {
    vi.useFakeTimers();
    const docListeners = new Map<string, Set<(e: unknown) => void>>();
    const winListeners = new Map<string, Set<(e: unknown) => void>>();
    const body = new FakeTipElement();
    const fakeDocument = {
      body,
      activeElement: null,
      createElement: () => new FakeTipElement(),
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener(type: string, fn: (e: unknown) => void) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (e: unknown) => void) {
        docListeners.get(type)?.delete(fn);
      },
    };
    const fakeWindow = {
      innerWidth: 1000,
      innerHeight: 700,
      addEventListener(type: string, fn: (e: unknown) => void) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (e: unknown) => void) {
        winListeners.get(type)?.delete(fn);
      },
    };
    vi.stubGlobal('document', fakeDocument);
    vi.stubGlobal('window', fakeWindow);

    const anchor = new FakeTipElement();
    const handle = attachRichTooltip(anchor as unknown as HTMLElement, () => ({
      title: 'Каменоломня', value: 'ещё 2 мес.', rows: [], note: '+3 камня в мес.',
    }));

    // Detaching before delay finishes must not pop up a sticky tooltip at (4, 6).
    anchor.emit('pointerenter');
    anchor.isConnected = false;
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    expect(body.children[0]?.hidden ?? true).toBe(true);

    // Reattach, hover, and verify pointerdown and wheel hide it immediately.
    anchor.isConnected = true;
    anchor.emit('pointerenter');
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    const tip = body.children[0]!;
    expect(tip.hidden).toBe(false);

    anchor.emit('pointerleave');
    expect(tip.hidden).toBe(true);

    // A click during the hover delay must cancel the pending card as well.
    anchor.emit('pointerenter');
    for (const fn of docListeners.get('pointerdown') ?? []) fn({});
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    expect(tip.hidden).toBe(true);

    anchor.emit('pointerenter');
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    expect(tip.hidden).toBe(false);
    for (const fn of docListeners.get('pointerdown') ?? []) fn({});
    expect(tip.hidden).toBe(true);

    anchor.emit('pointerenter');
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    expect(tip.hidden).toBe(false);

    for (const fn of winListeners.get('wheel') ?? []) fn({});
    expect(tip.hidden).toBe(true);

    // If anchor detaches while open, hideDetachedRichTooltip clears it.
    anchor.emit('pointerenter');
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    expect(tip.hidden).toBe(false);
    anchor.isConnected = false;
    hideDetachedRichTooltip();
    expect(tip.hidden).toBe(true);

    handle.destroy();
  });
});
