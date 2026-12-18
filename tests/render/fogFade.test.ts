import { describe, expect, it } from 'vitest';
import { EXPLORED, UNKNOWN, VISIBLE } from '../../src/game/visibility';
import { FogFade } from '../../src/render/fogFade';

describe('FogFade', () => {
  it('can mount a paused or reduced-motion map with no pending reveal frames', () => {
    const f = new FogFade(3);
    const levels = new Uint8Array(3);
    f.setTarget(new Uint8Array([0, 1, 2]));
    f.settle((id, level) => { levels[id] = level; });
    expect([...levels]).toEqual([0, 150, 255]);
    expect(f.busy).toBe(false);
  });

  it('moves at a constant rate and stops at each of the three visibility levels', () => {
    const f = new FogFade(3, 1000);
    const lv = [0, 0, 0];
    f.setTarget(Uint8Array.from([VISIBLE, UNKNOWN, EXPLORED]));
    f.step(200, (id, l) => (lv[id] = l));
    expect(lv).toEqual([51, 0, 51]);
    f.step(400, (id, l) => (lv[id] = l));
    expect(lv).toEqual([153, 0, 150]);
    expect(f.busy).toBe(true);
    f.step(400, (id, l) => (lv[id] = l));
    expect(lv).toEqual([255, 0, 150]);
    expect(f.busy).toBe(false);
  });

  it('fades back from the current level without slowing another province', () => {
    const f = new FogFade(2, 1000);
    const lv = [0, 0];
    expect(f.step(16, () => {})).toBe(false);
    f.setTarget(Uint8Array.from([VISIBLE, VISIBLE]));
    f.step(800, (id, l) => (lv[id] = l));
    expect(lv).toEqual([204, 204]);
    f.setTarget(Uint8Array.from([EXPLORED, VISIBLE]));
    f.step(200, (id, l) => (lv[id] = l));
    expect(lv).toEqual([153, 255]);
    f.step(20, (id, l) => (lv[id] = l));
    expect(lv).toEqual([150, 255]);
    expect(f.step(16, () => {})).toBe(false);
  });

  it('keeps fractional progress through frequent retargets and only writes changed bytes', () => {
    const f = new FogFade(2, 1024);
    const writes: [number, number][] = [];
    for (let i = 0; i < 1024; i++) {
      f.setTarget(Uint8Array.from([VISIBLE, i % 2 === 0 ? VISIBLE : UNKNOWN]));
      const changed = f.step(1, (id, l) => writes.push([id, l]));
      expect(changed).toBe(Math.round((i + 1) * 255 / 1024) !== Math.round(i * 255 / 1024));
    }
    expect(writes).toEqual(Array.from({ length: 255 }, (_, i) => [0, i + 1]));
    expect(f.busy).toBe(false);
  });
});
