import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { CHOICES } from '../../src/game/choices';
import { newEconomy, type Economy } from '../../src/game/economy';
import { t, type RuKey } from '../../src/i18n/ru';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { choiceModel, effectLine, unaffordableReason } from '../../src/ui/choiceModal';

const provinces: Province[] = [{
  id: 0, neighbors: [], biome: 'plains', isLand: true, water: null, center: { x: 0, y: 0 },
  cellCount: 100, coastal: false, lakeside: false,
}];
const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
const eco = (patch: Partial<Economy> = {}): Economy => ({
  ...newEconomy(world, []),
  provinces: [{ id: 0, pop: 30, carry: 0, slots: [null], way: 'fields' }],
  food: 50_000, wood: 2_500, stone: 0, authority: 1_000,
  ...patch,
});

describe('effectLine', () => {
  it('joins signed amounts in a fixed order', () => {
    expect(effectLine({ food: -20, pop: 12 })).toBe('+12 чел. · −20 еды');
    expect(effectLine({ foodPercent: -25 })).toBe('−25 % еды');
    expect(effectLine({ authority: 3 })).toBe('+3 власти');
    expect(effectLine({ wood: -30 })).toBe('−30 дерева');
    expect(effectLine({})).toBe('без последствий');
  });
});

describe('unaffordableReason', () => {
  it('names what is missing, or is null when affordable', () => {
    expect(unaffordableReason(eco(), 0, { wood: -30 })).toBe('Не хватает дерева');
    expect(unaffordableReason(eco(), 0, { wood: -25 })).toBeNull();
    expect(unaffordableReason(eco({ authority: 200 }), 0, { authority: -5 })).toBe('Не хватает власти');
    expect(unaffordableReason(eco(), 0, { pop: -30 })).toBe('Слишком мало людей в селении');
  });
});

describe('choiceModel', () => {
  it('builds the title, text and options with affordability', () => {
    const state = eco({ pending: { id: 'wolves', province: 0, tick: 5 } });
    const model = choiceModel(state, state.pending!);
    expect(model.title).toBe('Волки у стад');
    expect(model.options).toHaveLength(2);
    expect(model.options[0]).toMatchObject({ effect: '−3 чел. · +2 власти', enabled: true, reason: null });
    expect(model.options[1]).toMatchObject({ effect: '−30 дерева', enabled: false, reason: 'Не хватает дерева' });
  });

  it('has texts for every choice and option', () => {
    for (const { id, options } of CHOICES) {
      expect(t(`choice.${id}.text` as RuKey)).not.toBe(`choice.${id}.text`);
      options.forEach((_, index) => {
        expect(t(`choice.${id}.${index}` as RuKey)).not.toBe(`choice.${id}.${index}`);
      });
    }
  });
});
