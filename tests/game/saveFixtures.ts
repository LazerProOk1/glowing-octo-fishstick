import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy, stepEconomy } from '../../src/game/economy';
import { encodeBase64, type GameSnapshot } from '../../src/game/save';
import { hireScout, newScouts, orderScout, stepScouts } from '../../src/game/scouts';
import { sendSettlers } from '../../src/game/settlers';
import { startVisibility, updateVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

export function line(count: number): World {
  const provinces: Province[] = Array.from({ length: count }, (_, id) => ({
    id, neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < count), biome: 'plains', isLand: true,
    water: null, center: { x: id, y: 0 }, cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
}

export function played(): GameSnapshot {
  const world = line(8);
  let eco = newEconomy(world, [0, 1]);
  let vis = startVisibility(world, [0, 1]);
  let scouts = newScouts();
  const hired = hireScout(eco, scouts, 0, 0);
  if (typeof hired === 'string') throw new Error(hired);
  eco = hired.eco;
  scouts = orderScout(hired.scouts, world, 1, 5) ?? hired.scouts;
  const sent = sendSettlers(eco, world, vis, [], 1, 2, 0);
  if (typeof sent === 'string') throw new Error(sent);
  eco = sent.eco;
  for (let tick = 1; tick <= 90; tick++) {
    eco = stepEconomy(eco, world, tick);
    const stepped = stepScouts(scouts, world, vis, tick);
    scouts = stepped.scouts;
    vis = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), stepped.scouts.list.map(({ province }) => province));
  }
  eco = { ...eco, pending: { id: 'drought', province: null, tick: 90 } };
  const tribe = {
    id: 2, name: 'Сувеки', colour: 0, eco: newEconomy(world, [6, 7]), kin: false, parent: null,
    attitude: 15, met: true, lastGiftMonth: 1, lastTradeMonth: -99, grudge: 0,
    relation: 'peace' as const, wars: [], allies: [], memory: [], warEnds: {},
    settlers: [{ home: 7, province: 6, next: 5, target: 5, path: [], progress: 1 }],
  };
  return { worldKey: '#seed=1', clock: { tick: 90, speed: 3 }, eco, vis, scouts, settlers: sent.groups, tribes: [tribe] };
}

export function legacyPayload({ worldKey, clock, eco, vis, scouts, settlers }: GameSnapshot) {
  return { worldKey, clock, eco, vis: encodeBase64(vis), scouts, settlers };
}

