import { describe, expect, it } from 'vitest';
import { CameraFlight, fitProvinces, lerpCamera, revealCamera } from '../../src/render/cameraFlight';

describe('camera flight', () => {
  const a = { x: 0, y: 0, zoom: 1 };
  const b = { x: 100, y: 50, zoom: 8 };
  it('stays between the endpoints and ends exactly at the target', () => {
    for (let t = 0; t <= 1; t += 0.05) {
      const c = lerpCamera(a, b, t);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(100);
      expect(c.zoom).toBeGreaterThanOrEqual(1);
      expect(c.zoom).toBeLessThanOrEqual(8);
    }
    const fl = new CameraFlight();
    fl.start(a, b, 1000);
    expect(fl.step(600)).not.toEqual(b);
    expect(fl.step(600)).toEqual(b);
    expect(fl.step(16)).toBeNull();
  });
  it('cancel stops the flight', () => {
    const fl = new CameraFlight();
    fl.start(a, b, 1000);
    fl.cancel();
    expect(fl.step(16)).toBeNull();
  });
});

describe('revealCamera', () => {
  const view = { width: 1000, height: 800 };
  const cam = { x: 500, y: 400, zoom: 2 };
  it('leaves the camera alone when the point is on screen and not under the panel', () => {
    expect(revealCamera(cam, { x: 550, y: 400 }, view, 300)).toBeNull();
  });
  it('pans at the same zoom when the point is under the panel or off screen', () => {
    const under = revealCamera(cam, { x: 300, y: 400 }, view, 300);
    expect(under).toEqual({ x: 300 - 75, y: 400, zoom: 2 });
    expect(revealCamera(cam, { x: 2000, y: 400 }, view)?.zoom).toBe(2);
  });
});

describe('fitProvinces', () => {
  const p = (id: number, x: number, y: number, cellCount: number) => ({ id, center: { x, y }, cellCount });
  const world = { provinces: [p(0, 10, 10, 100), p(1, 90, 50, 100)] } as unknown as Parameters<typeof fitProvinces>[0];

  it('centres on the bounds and fits them into the free area', () => {
    const cam = fitProvinces(world, [0, 1], { width: 1000, height: 600 });
    expect(cam).not.toBeNull();
    const r = Math.sqrt(100 / Math.PI);
    expect(cam!.x).toBeCloseTo(50.5);
    expect(cam!.y).toBeCloseTo(30.5);
    expect((80 + 2 * r) * cam!.zoom).toBeLessThanOrEqual(1000 * 0.6 + 1e-9);
    expect((40 + 2 * r) * cam!.zoom).toBeLessThanOrEqual(600 * 0.6 + 1e-9);
  });

  it('shifts the centre left for a panel cover and caps the zoom for one province', () => {
    const plain = fitProvinces(world, [0], { width: 1000, height: 600 })!;
    const covered = fitProvinces(world, [0], { width: 1000, height: 600 }, 400)!;
    expect(plain.zoom).toBeLessThanOrEqual(8);
    expect(covered.x).toBeLessThan(plain.x);
  });

  it('returns null without known provinces', () => {
    expect(fitProvinces(world, [], { width: 1000, height: 600 })).toBeNull();
    expect(fitProvinces(world, [7], { width: 1000, height: 600 })).toBeNull();
  });
});
