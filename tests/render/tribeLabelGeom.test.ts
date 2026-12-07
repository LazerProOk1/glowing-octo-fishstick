import { describe, expect, it } from 'vitest';
import { MAX_ANGLE, labelScreenPx, placeLabel, rotatedBox, tribeInk } from '../../src/render/tribeLabelGeom';

describe('placeLabel', () => {
  it('weighted centroid, level for a compact blob', () => {
    const p = placeLabel([{ x: 0, y: 0, w: 1 }, { x: 2, y: 0, w: 1 }, { x: 0, y: 2, w: 1 }, { x: 2, y: 2, w: 1 }, { x: 1, y: 1, w: 4 }])!;
    expect(p.x).toBeCloseTo(1);
    expect(p.y).toBeCloseTo(1);
    expect(p.angle).toBe(0);
  });

  it('follows a diagonal ridge, clamped to MAX_ANGLE', () => {
    const line = Array.from({ length: 6 }, (_, i) => ({ x: i * 10, y: i * 3, w: 9 }));
    const p = placeLabel(line)!;
    expect(p.angle).toBeCloseTo(Math.atan2(3, 10), 5);
    expect(p.length).toBeGreaterThan(50);
    const steep = placeLabel(Array.from({ length: 6 }, (_, i) => ({ x: i, y: i * 10, w: 9 })))!;
    expect(steep.angle).toBeCloseTo(MAX_ANGLE, 5);
  });

  it('a single province gets its own span; empty is null', () => {
    const p = placeLabel([{ x: 5, y: 5, w: 100 }])!;
    expect(p.length).toBeCloseTo(10);
    expect(placeLabel([])).toBeNull();
  });
});

describe('label helpers', () => {
  it('screen size clamps', () => {
    const place = { x: 0, y: 0, angle: 0, length: 100, across: 40 };
    expect(labelScreenPx(place, 5, 1, 12, 44)).toBe(16);
    expect(labelScreenPx(place, 5, 0.1, 12, 44)).toBe(12);
    expect(labelScreenPx(place, 5, 10, 12, 44)).toBe(44);
  });

  it('rotated box and darkened ink', () => {
    expect(rotatedBox(0, 0, 10, 2, 0)).toEqual([-5, -1, 5, 1]);
    const ink = tribeInk(0xffffff);
    expect((ink >> 16) & 255).toBeLessThan(110);
  });
});
