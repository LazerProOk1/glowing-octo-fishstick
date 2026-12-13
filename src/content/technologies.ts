export const DIRECTIONS = ['economy', 'society', 'warfare'] as const;
export type DirectionId = typeof DIRECTIONS[number];
export const ERAS = ['stone', 'bronze', 'iron'] as const;
export type EraId = typeof ERAS[number];
export const TECH_IDS = [
  'S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10',
  'B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10', 'B11', 'B12',
  'I01', 'I02', 'I03', 'I04',
] as const;
export type TechId = typeof TECH_IDS[number];

export type PracticeSource =
  | 'farm' | 'granary' | 'quarry' | 'sawmill' | 'housing' | 'shrine' | 'knowledgeHouse'
  | 'shrineOrHouse' | 'riverFarm' | 'coastalFishing' | 'herding' | 'steppeHerding'
  | 'flint' | 'copper' | 'salt' | 'amberOrObsidian' | 'provinces' | 'readyWarriors' | 'contacts';
export interface PracticeRule {
  source: PracticeSource;
  percent: number;
  cap: number;
  /** When set, award the bonus once if the count reaches this threshold. */
  threshold?: number;
}
export type EffectKind =
  | 'weaponPower' | 'materialOutput' | 'granaryCapacity' | 'spoilagePoints'
  | 'foodOutput' | 'settlerWoodCost' | 'populationAuthority' | 'baseResearchHundredths'
  | 'constructionWoodCost' | 'winterFirewood' | 'territorialUpkeep'
  | 'settlerFoodCost' | 'attackPower' | 'diseaseChance' | 'prestigeAuthority'
  | 'quarryWoodCost' | 'recruitWoodCost' | 'settlerAuthorityCost';
export type EffectCondition =
  | 'flintProvince' | 'copperProvince' | 'fields' | 'riverFields' | 'coastalFishing'
  | 'ownedSalt' | 'amberOrObsidianFind' | 'ownedCopper' | 'plainsOrSteppeAttack';
export interface TechEffect {
  kind: EffectKind;
  /** Relative percent except spoilagePoints and baseResearchHundredths. */
  amount: number;
  condition?: EffectCondition;
}
export interface EraGate {
  previousEra: EraId;
  requiredCount: number;
  requiredTechnology: TechId;
}
export interface TechDef {
  id: TechId;
  era: EraId;
  direction: DirectionId;
  baseCost: number;
  prerequisites: readonly TechId[];
  eraGate?: EraGate;
  practiceRules: readonly PracticeRule[];
  effects: readonly TechEffect[];
  nameKey: TechId;
  descriptionKey: TechId;
  historyKey: TechId;
  treePosition: { column: number; row: number };
}

const per = (source: PracticeSource, percent = 10, cap = 30): PracticeRule => ({ source, percent, cap });
const at = (source: PracticeSource, threshold = 1): PracticeRule => ({ source, percent: 10, cap: 10, threshold });
const effect = (kind: EffectKind, amount: number, condition?: EffectCondition): TechEffect =>
  condition === undefined ? { kind, amount } : { kind, amount, condition };
const E = 'economy', S = 'society', W = 'warfare';
function def(
  id: TechId, direction: DirectionId, baseCost: number, prerequisites: readonly TechId[],
  practiceRules: readonly PracticeRule[], effects: readonly TechEffect[],
  column: number, row: number, eraGate?: EraGate,
): TechDef {
  return {
    id, era: id.startsWith('S') ? 'stone' : id.startsWith('B') ? 'bronze' : 'iron',
    direction, baseCost, prerequisites, practiceRules, effects, nameKey: id, descriptionKey: id,
    historyKey: id, treePosition: { column, row }, ...(eraGate ? { eraGate } : {}),
  };
}

export const TECHNOLOGIES: readonly TechDef[] = [
  def('S01', W, 60, [], [per('quarry', 10, 20), at('flint')],
    [effect('weaponPower', 5), effect('materialOutput', 10, 'flintProvince')], 0, 8),
  def('S02', E, 80, [], [per('granary', 15)], [effect('granaryCapacity', 10)], 0, 0),
  def('S03', E, 80, ['S02'], [per('granary')], [effect('spoilagePoints', -1)], 1, 0),
  def('S04', E, 100, [], [per('farm')], [effect('foodOutput', 15, 'fields')], 0, 1),
  def('S05', E, 120, ['S04'], [per('riverFarm')], [effect('foodOutput', 20, 'riverFields')], 1, 1),
  def('S06', E, 100, [], [per('sawmill', 10, 20), at('provinces', 5)], [effect('settlerWoodCost', -15)], 0, 2),
  def('S07', E, 100, [], [per('coastalFishing')], [effect('foodOutput', 15, 'coastalFishing')], 0, 3),
  def('S08', W, 120, [], [per('quarry', 10, 20), at('copper')], [effect('materialOutput', 15, 'copperProvince')], 0, 9),
  def('S09', S, 100, [], [per('shrine')], [effect('populationAuthority', 10)], 0, 4),
  def('S10', S, 140, ['S09'], [per('shrineOrHouse')], [effect('baseResearchHundredths', 50)], 1, 4),
  def('B01', E, 180, ['S08'], [per('quarry', 10, 20), at('copper')], [effect('materialOutput', 10)], 2, 0,
    { previousEra: 'stone', requiredCount: 5, requiredTechnology: 'S08' }),
  def('B02', S, 140, ['B01', 'S09'], [per('granary', 10, 20), at('provinces', 3)],
    [effect('constructionWoodCost', -5)], 3, 4),
  def('B03', E, 140, ['B01'], [per('herding')], [effect('winterFirewood', -15)], 3, 0),
  def('B04', S, 180, ['B01', 'S10'], [per('shrineOrHouse')], [effect('territorialUpkeep', -10)], 3, 5),
  def('B05', W, 180, ['B01'], [per('steppeHerding')], [effect('settlerFoodCost', -10)], 3, 8),
  def('B06', W, 220, ['B05', 'S06'], [per('sawmill', 10, 20), at('readyWarriors', 20)],
    [effect('attackPower', 10, 'plainsOrSteppeAttack')], 4, 8),
  def('B07', S, 180, ['B01'], [per('housing')], [effect('diseaseChance', -15)], 3, 6),
  def('B08', E, 140, ['B01', 'S03'], [per('granary', 10, 20), at('salt')],
    [effect('spoilagePoints', -1, 'ownedSalt')], 3, 1),
  def('B09', S, 140, ['B01'], [per('shrine', 10, 20), at('amberOrObsidian')],
    [effect('prestigeAuthority', 25, 'amberOrObsidianFind')], 3, 7),
  def('B10', E, 240, ['B01', 'S02'], [per('quarry')], [effect('quarryWoodCost', -15)], 3, 2),
  def('B11', W, 200, ['B01'], [per('quarry', 10, 20), at('copper')], [effect('weaponPower', 10, 'ownedCopper')], 3, 9),
  def('B12', S, 200, ['B01', 'S10'], [per('knowledgeHouse', 10, 20), at('contacts', 3)],
    [effect('baseResearchHundredths', 50)], 4, 4),
  def('I01', W, 320, ['B10', 'B01'], [per('quarry')], [effect('recruitWoodCost', -10)], 5, 8,
    { previousEra: 'bronze', requiredCount: 5, requiredTechnology: 'B10' }),
  def('I02', E, 260, ['I01'], [per('sawmill', 10, 20), at('quarry')], [effect('materialOutput', 15)], 6, 0),
  def('I03', W, 280, ['I01'], [per('quarry', 10, 20), at('readyWarriors', 20)], [effect('weaponPower', 15)], 6, 8),
  def('I04', S, 260, ['I01', 'B12'], [per('shrineOrHouse')], [effect('settlerAuthorityCost', -10)], 6, 4),
];

const byId = new Map(TECHNOLOGIES.map((tech) => [tech.id, tech]));
export function techDef(id: TechId): TechDef {
  const tech = byId.get(id);
  if (!tech) throw new RangeError('Unknown technology: ' + id);
  return tech;
}
export function isTechId(value: unknown): value is TechId {
  return typeof value === 'string' && TECH_IDS.some((id) => id === value);
}
export const KNOWLEDGE_HOUSE = { id: 'knowledge_house', wood: 70, stone: 10, months: 4, maxPerProvince: 1, minPopulation: 60 } as const;
