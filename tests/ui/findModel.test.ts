import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy } from '../../src/game/economy';
import { findsOf } from '../../src/game/finds';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { findLine, findMarkers, knownFindNames } from '../../src/ui/findModel';

const provinces: Province[] = Array.from({ length: 3000 }, (_, id) => ({
  id, neighbors: [], biome: 'hills', isLand: true, water: null, center: { x: id, y: 7 },
  cellCount: 100, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
const ids = [...findsOf(world).keys()].sort((a, b) => a - b);

describe('findMarkers', () => {
  it('lists only known finds, at the province centre, in province order', () => {
    const eco = { ...newEconomy(world, []), knownFinds: [ids[2]!, ids[0]!] };
    const markers = findMarkers(world, eco);
    expect(markers.map(({ province }) => province)).toEqual([ids[0], ids[2]]);
    expect(markers[0]).toEqual({ province: ids[0], x: ids[0]! + 0.5, y: 7.5, find: findsOf(world).get(ids[0]!) });
  });

  it('is empty before anything is known', () => {
    expect(findMarkers(world, newEconomy(world, []))).toEqual([]);
  });

  it('names the finds and describes their effect', () => {
    const eco = { ...newEconomy(world, []), knownFinds: [ids[0]!] };
    expect(knownFindNames(world, eco).get(ids[0]!)).toMatch(/^[А-Я]/);
    expect(findLine('copper')).toBe('Находка: Медь — +1 власти в месяц');
  });
});
