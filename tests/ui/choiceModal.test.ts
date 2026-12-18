import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { CHOICES, FIRST_CONTACT_CHOICE } from '../../src/game/choices';
import { newEconomy, type Economy } from '../../src/game/economy';
import { provinceName } from '../../src/game/names';
import type { Tribe } from '../../src/game/tribes';
import { t, type RuKey } from '../../src/i18n/ru';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { choiceModel, effectLine, unaffordableReason } from '../../src/ui/choiceModal';

const provinces: Province[] = [{
  id: 0, neighbors: [], biome: 'plains', isLand: true, water: null, center: { x: 0, y: 0 },
  cellCount: 100, coastal: false, lakeside: false,
}];
const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
const world2 = { ...world, provinces: [provinces[0]!, { ...provinces[0]!, id: 1 }] } as World;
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
    expect(unaffordableReason(eco(), 0, { wood: -30 })).toBe('Не хватает дерева: нужно 30, есть 25');
    expect(unaffordableReason(eco(), 0, { wood: -25 })).toBeNull();
    expect(unaffordableReason(eco({ authority: 200 }), 0, { authority: -5 })).toBe('Не хватает власти: нужно 5, есть 2');
    expect(unaffordableReason(eco(), 0, { pop: -30 })).toBe('Слишком мало людей в селении');
  });
});

describe('choiceModel', () => {
  it('focuses an affordable answer instead of a disabled first-contact gift', () => {
    const state = eco({ food: 0, pending: { id: 'firstContact', province: null, tick: 10, tribe: 2 } });
    const model = choiceModel(state, state.pending!, world, 10);
    expect(model.options[0]).toMatchObject({ enabled: false, reason: 'Не хватает еды: нужно 40, есть 0' });
    expect(model.options[1]).toMatchObject({ enabled: true, reason: null });
    expect(model).toMatchObject({ focusIndex: 1 });
  });

  it('builds the title, text and options with affordability', () => {
    const state = eco({ pending: { id: 'wolves', province: 0, tick: 5 } });
    const model = choiceModel(state, state.pending!, world, 0);
    expect(model.title).toBe('Волки у стад');
    const name = provinceName(state.seed, 0);
    expect(model.flavour).toBe(`«${name}», весна`);
    expect(model.text).toContain(`У селения «${name}»`);
    expect(model.options).toHaveLength(2);
    expect(model.options[0]).toMatchObject({ effect: '−3 чел. · +2 власти', enabled: true, reason: null });
    expect(model.options[1]).toMatchObject({ effect: '−30 дерева', enabled: false, reason: 'Не хватает дерева: нужно 30, есть 25' });
  });

  it('fills live numbers and both names into texts and option labels', () => {
    const two = eco({
      season: 'winter', food: 1_000,
      provinces: [{ id: 0, pop: 40, carry: 0, slots: [null], way: 'fields' }, { id: 1, pop: 25, carry: 0, slots: [null], way: 'fields' }],
    });
    const quarrel = choiceModel(two, { id: 'quarrel', province: 1, tick: 0 }, world2, 0);
    expect(quarrel.text).toContain(`«${provinceName(two.seed, 1)}» и «${provinceName(two.seed, 0)}»`);
    expect(quarrel.options[0]?.name).toBe(`Отдать угодья «${provinceName(two.seed, 0)}»`);
    const winter = choiceModel(two, { id: 'hardWinter', province: 0, tick: 0 }, world2, 300);
    expect(winter.text).toMatch(new RegExp(`«${provinceName(two.seed, 0)}» 40 чел\\., а еды до весны не хватит: запаса на \\d+ мес\\.`));
    expect(winter.flavour).toBe(`«${provinceName(two.seed, 0)}», зима`);
    expect(choiceModel(two, { id: 'drought', province: null, tick: 0 }, world2, 0).flavour).toBe('Всё племя, зима');
    for (const { id } of CHOICES) {
      const text = choiceModel(two, { id, province: 1, tick: 0 }, world2, 300).text;
      expect(text, id).not.toMatch(/\{\w+\}/);
    }
  });

  it('has texts for every choice and option', () => {
    for (const { id, options } of [...CHOICES, FIRST_CONTACT_CHOICE]) {
      expect(t(`choice.${id}.text` as RuKey)).not.toBe(`choice.${id}.text`);
      options.forEach((_, index) => {
        expect(t(`choice.${id}.${index}` as RuKey)).not.toBe(`choice.${id}.${index}`);
      });
    }
  });

  it('formats firstContact choice with tribe name and province requirement', () => {
    const tribe: Tribe = {
      id: 2, name: null, origin: 0, colour: 0, eco: eco(), settlers: [],
      kin: true, parent: 1, attitude: 0, met: true, lastGiftMonth: -99,
    };
    const model = choiceModel(
      eco({ pending: { id: 'firstContact', province: null, tick: 10, tribe: 2 } }),
      { id: 'firstContact', province: null, tick: 10, tribe: 2 },
      world, 10, [tribe],
    );
    expect(model.title).toBe('Встреча с племенем');
    expect(model.text).toContain(`Родичи из ${provinceName('1', 0)}`);
    expect(model.options[0]).toMatchObject({ effect: '−40 еды · +25 к отношениям', enabled: true });
    expect(model.options[1]).toMatchObject({ effect: '+2 власти', enabled: true });
    expect(model.options[2]).toMatchObject({ enabled: false, reason: 'Нужно поселений: 5 (сейчас 1)' });
  });
});
