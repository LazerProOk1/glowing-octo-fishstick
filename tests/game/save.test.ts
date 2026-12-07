import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy, stepEconomy } from '../../src/game/economy';
import { decodeBase64, encodeBase64, parseGame, SAVE_VERSION, serializeGame, type GameSnapshot } from '../../src/game/save';
import { hireScout, newScouts, orderScout, stepScouts } from '../../src/game/scouts';
import { sendSettlers } from '../../src/game/settlers';
import { startVisibility, updateVisibility } from '../../src/game/visibility';
import { createRng } from '../../src/sim/rng';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function line(count: number): World {
  const provinces: Province[] = Array.from({ length: count }, (_, id) => ({
    id, neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < count), biome: 'plains', isLand: true,
    water: null, center: { x: id, y: 0 }, cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
}

function played(): GameSnapshot {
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
  return { worldKey: '#seed=1', clock: { tick: 90, speed: 3 }, eco, vis, scouts, settlers: sent.groups };
}

describe('save round trip', () => {
  it('parses back exactly what was serialized', () => {
    const state = played();
    const save = parseGame(serializeGame(state));
    expect(save).not.toBeNull();
    expect(save?.version).toBe(SAVE_VERSION);
    expect(save?.eco).toEqual(state.eco);
    expect(save?.scouts).toEqual(state.scouts);
    expect(save?.settlers).toEqual(state.settlers);
    expect(save?.clock).toEqual(state.clock);
    expect(save?.worldKey).toBe(state.worldKey);
    expect(decodeBase64(save?.vis ?? '')).toEqual(state.vis);
    expect(state.eco.pending).not.toBeNull();
    expect(state.settlers).toHaveLength(1);
  });

  it('handles a save without settlers', () => {
    const state = { ...played(), settlers: [] };
    expect(parseGame(serializeGame(state))?.settlers).toEqual([]);
  });

  it('serializes the defaults when optional economy fields are absent', () => {
    const state = played();
    expect(parseGame(serializeGame({ ...state, eco: { ...state.eco, unrest: undefined, lastFeastMonth: undefined } }))
      ?.eco).toMatchObject({ unrest: false, lastFeastMonth: -12 });
  });

  it('preserves unrest, feast cooldown, signed migration and a shrine in v4', () => {
    const state = played();
    state.eco = {
      ...state.eco, unrest: true, lastFeastMonth: 1,
      provinces: state.eco.provinces.map((province, i) => ({
        ...province, moved: i === 0 ? -2 : 2,
        slots: i === 0 ? [{ building: 'shrine', monthsLeft: 1 }, ...province.slots.slice(1)] : province.slots,
      })),
      events: [...state.eco.events, { kind: 'unrestStarts', tick: 90 }],
    };
    const saved = parseGame(serializeGame(state));
    expect(saved?.version).toBe(4);
    expect(saved?.eco).toEqual(state.eco);
  });

  it('migrates v3 single settler group or null into the settlers list', () => {
    const state = played();
    const v3WithGroup = { ...state, version: 3, vis: encodeBase64(state.vis), settlers: state.settlers[0]! };
    expect(parseGame(JSON.stringify(v3WithGroup))).toEqual({
      ...state, version: SAVE_VERSION, vis: encodeBase64(state.vis),
    });
    const v3Empty = { ...v3WithGroup, settlers: null };
    expect(parseGame(JSON.stringify(v3Empty))?.settlers).toEqual([]);
  });

  it('migrates v2 to v4 without losing economy, travel or choice state', () => {
    const state = played();
    const oldEco: Partial<typeof state.eco> = { ...state.eco };
    delete oldEco.unrest;
    delete oldEco.lastFeastMonth;
    const provinces = state.eco.provinces.map((province) => {
      const old = { ...province };
      delete old.moved;
      return old;
    });
    const previous = {
      ...state, version: 2, eco: { ...oldEco, provinces }, vis: encodeBase64(state.vis), settlers: state.settlers[0]!,
    };
    expect(parseGame(JSON.stringify(previous))).toEqual({
      ...previous, version: SAVE_VERSION, eco: { ...previous.eco, unrest: false, lastFeastMonth: -12 },
      settlers: state.settlers,
    });
  });
});

describe('parseGame rejects', () => {
  const good = serializeGame(played());
  const mutate = (f: (raw: Record<string, unknown>) => void): string => {
    const raw = JSON.parse(good) as Record<string, unknown>;
    f(raw);
    return JSON.stringify(raw);
  };

  it('garbage and truncated text', () => {
    expect(parseGame('')).toBeNull();
    expect(parseGame('not json')).toBeNull();
    expect(parseGame('null')).toBeNull();
    expect(parseGame('[1,2]')).toBeNull();
    expect(parseGame(good.slice(0, good.length >> 1))).toBeNull();
  });

  it('a wrong version', () => {
    expect(parseGame(mutate((raw) => { raw.version = SAVE_VERSION + 1; }))).toBeNull();
    expect(parseGame(mutate((raw) => { delete raw.version; }))).toBeNull();
    // Version 1 kept a single `lastChoiceMonth` number.
    expect(parseGame(mutate((raw) => {
      raw.version = 1;
      (raw.eco as Record<string, unknown>).lastChoiceMonth = 12;
    }))).toBeNull();
  });

  it('a bad choice history', () => {
    const eco = (f: (e: Record<string, unknown>) => void) => mutate((raw) => f(raw.eco as Record<string, unknown>));
    expect(parseGame(eco((e) => { e.lastChoiceMonth = 12; }))).toBeNull();
    expect(parseGame(eco((e) => { e.lastChoiceMonth = { nope: 3 }; }))).toBeNull();
    expect(parseGame(eco((e) => { e.lastChoiceMonth = { quarrel: 'x' }; }))).toBeNull();
    expect(parseGame(eco((e) => { e.lastChoiceMonth = { quarrel: 30 }; }))?.eco.lastChoiceMonth).toEqual({ quarrel: 30 });
  });

  it('a wrong shape', () => {
    expect(parseGame(mutate((raw) => { raw.eco = {}; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.clock = { tick: 'x', speed: 1 }; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.vis = '!!!'; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.scouts = { list: [{}], nextId: 1 }; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.settlers = 5; }))).toBeNull();
    expect(parseGame(mutate((raw) => { delete raw.worldKey; }))).toBeNull();
  });

  it('malformed v3 economy additions', () => {
    const eco = (f: (e: Record<string, unknown>) => void) => mutate((raw) => f(raw.eco as Record<string, unknown>));
    expect(parseGame(eco((e) => { delete e.unrest; }))).toBeNull();
    expect(parseGame(eco((e) => { e.unrest = 'false'; }))).toBeNull();
    expect(parseGame(eco((e) => { delete e.lastFeastMonth; }))).toBeNull();
    expect(parseGame(eco((e) => { e.lastFeastMonth = 1.5; }))).toBeNull();
    expect(parseGame(eco((e) => { (e.provinces as Record<string, unknown>[])[0]!.moved = '2'; }))).toBeNull();
  });
});

describe('base64', () => {
  it('round-trips seeded random bytes of every length mod 3', () => {
    const rng = createRng('base64');
    for (let length = 0; length < 40; length++) {
      const bytes = Uint8Array.from({ length }, () => rng.int(0, 256));
      expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
    }
  });

  it('matches known vectors and rejects bad input', () => {
    expect(encodeBase64(new TextEncoder().encode('Man'))).toBe('TWFu');
    expect(encodeBase64(new TextEncoder().encode('Ma'))).toBe('TWE=');
    expect(encodeBase64(new TextEncoder().encode('M'))).toBe('TQ==');
    expect(decodeBase64('TQ=')).toBeNull();
    expect(decodeBase64('T*==')).toBeNull();
  });
});
