import { describe, expect, it } from 'vitest';
import { LABEL_GAP_PX, LabelBoxes, OFFSET_PX, byAreaDesc, findAnchor, fitLabelOffset, exploredFade, fullLabelZoom } from '../../src/render/labelLayer';

describe('exploredFade', () => {
  it('is 0 below the fade start, 1 at full zoom and above, monotonic between', () => {
    expect(exploredFade(0, 2)).toBe(0);
    expect(exploredFade(1.4, 2)).toBe(0);
    expect(exploredFade(Number.NaN, 2)).toBe(0);
    expect(exploredFade(2, 2)).toBe(1);
    expect(exploredFade(5, 2)).toBe(1);
    const a = exploredFade(1.6, 2);
    const b = exploredFade(1.8, 2);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(1);
  });
});

describe('fullLabelZoom', () => {
  it('scales inversely with the typical province span', () => {
    expect(fullLabelZoom(100 * 100, 100)).toBeCloseTo(9);
    expect(fullLabelZoom(400 * 400, 100)).toBeCloseTo(fullLabelZoom(100 * 100, 100) / 4);
    expect(Number.isFinite(fullLabelZoom(100, 0))).toBe(true);
  });
});

describe('label collisions', () => {
  it('refuses a box overlapping or nearly touching a placed one', () => {
    const boxes = new LabelBoxes();
    expect(boxes.place(0, 0, 50, 16)).toBe(true);
    expect(boxes.place(40, 5, 90, 21)).toBe(false);
    expect(boxes.place(50 + LABEL_GAP_PX - 1, 0, 120, 16)).toBe(false);
    expect(boxes.place(50 + LABEL_GAP_PX, 0, 120, 16)).toBe(true);
    expect(boxes.place(0, 16, 50, 32)).toBe(true);
  });

  it('orders own provinces largest first, so the smaller name gives way', () => {
    const world = { provinces: [{ cellCount: 10 }, { cellCount: 40 }, { cellCount: 25 }] } as unknown as Parameters<typeof byAreaDesc>[0];
    expect(byAreaDesc(world, [0, 1, 2])).toEqual([1, 2, 0]);
  });
});

describe('label anchor and fit', () => {
  /** Province 1 is the rectangle x 0..20, y 0..40; everything else is province 2. */
  const pick = (x: number, y: number): number => (x >= 0 && x < 20 && y >= 0 && y < 40 ? 1 : 2);

  it('keeps the centre when the pick agrees, else finds the nearest interior point', () => {
    expect(findAnchor(pick, 1, 10, 20)).toEqual({ x: 10.5, y: 20.5 });
    const a = findAnchor(pick, 1, 25, 20)!;
    expect(pick(a.x, a.y)).toBe(1);
    expect(findAnchor(() => 2, 1, 5, 5)).toBeNull();
  });

  it('keeps the full offset when the box fits inside the province', () => {
    expect(fitLabelOffset(pick, 1, 10, 10, 1, 8)).toBe(OFFSET_PX);
  });

  it('shrinks the offset when the box would leave the province below', () => {
    const offset = fitLabelOffset(pick, 1, 10, 40 - 12, 1, 8);
    expect(offset).not.toBeNull();
    expect(offset!).toBeLessThan(OFFSET_PX);
  });

  it('drops the label when it is wider than the province', () => {
    expect(fitLabelOffset(pick, 1, 10, 20, 1, 30)).toBeNull();
  });

  it('measures in screen px, so a zoomed-out province drops the label', () => {
    expect(fitLabelOffset(pick, 1, 10, 20, 0.5, 8)).toBeNull();
    expect(fitLabelOffset(pick, 1, 10, 20, 4, 30)).toBe(OFFSET_PX);
  });
});
