import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { newEconomy } from '../../src/game/economy';
import { provinceName } from '../../src/game/names';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { provincePanelModel } from '../../src/ui/provincePanel';

const plains: BiomeDef = {
  id: 'plains', nameKey: 'biome.plains', kind: 'land', fantasy: false,
  color: [100, 100, 100], detail: 'grass', priority: 0, when: {},
  economy: { food: 140, wood: 24, stone: 5, capacity: 24, travelDays: 3 },
};

function tiny(cellCount = 150, biome = plains): World {
  const provinces: Province[] = [0, 1].map((id) => ({
    id, isLand: true, water: null, center: { x: id, y: 0 }, neighbors: [],
    biome: biome.id, cellCount, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('panel-test'), provinces, biomes: [biome] } as World;
}

describe('provincePanelModel', () => {
  it('does not expose an owned province under fog or show a missing selection', () => {
    const world = tiny();
    const economy = newEconomy(world, [0]);
    const vis = Uint8Array.of(0, 1, 1);

    expect(provincePanelModel(world, economy, vis, 0)).toBeNull();
    expect(provincePanelModel(world, economy, vis, 2)).toBeNull();
    expect(provincePanelModel(world, economy, vis, null)).toBeNull();
  });

  it('does not open a panel for visible water', () => {
    const world = tiny();
    const [land, water] = world.provinces;
    world.provinces = [land!, { ...water!, isLand: false, water: 'sea', biome: 'ocean' }];

    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 1)).toBeNull();
  });

  it('shows only location and size for a visible neutral province', () => {
    const world = tiny();

    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 1)).toEqual({
      name: provinceName(world.params.seed, 1), biome: 'Равнины',
      size: 'Размер: 150 клеток', status: 'Ничейная земля', owned: null,
    });
  });

  it('shows population and floors fractional positive net flows for an owned province', () => {
    const world = tiny();

    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 0)?.owned).toEqual({
      pop: 120, cap: 360, population: '120 из 360', fill: 120 / 360,
      foodWorkers: 86, otherWorkers: 34,
      flow: { food: '0', wood: '+6', stone: '0' }, slots: 2,
    });
  });

  it('floors a fractional food deficit and caps the meter when a province is overcrowded', () => {
    const world = tiny(10, { ...plains, economy: { food: 82, wood: 0, stone: 0, capacity: 8, travelDays: 3 } });

    expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1, 1), 0)?.owned).toMatchObject({
      pop: 120, cap: 8, population: '120 из 8', fill: 1, flow: { food: '−22', wood: '0', stone: '0' }, slots: 1,
    });
  });

  it.each([[149, 1], [150, 2], [300, 3], [450, 4], [600, 4]])(
    'shows %i cells with %i building slots', (cells, slots) => {
      const world = tiny(cells);
      expect(provincePanelModel(world, newEconomy(world, [0]), Uint8Array.of(1), 0)?.owned?.slots).toBe(slots);
    },
  );
});
