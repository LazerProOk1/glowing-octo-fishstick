import type { Army } from '../game/armies';
import { provinceBreakdown } from '../game/breakdown';
import { growthTenths, isWellFed, provinceReport, WATER_CAPACITY, type Economy } from '../game/economy';
import { findsOf } from '../game/finds';
import { provinceName } from '../game/names';
import { ownersArray } from '../game/owners';
import type { HireError } from '../game/scouts';
import type { Settlers } from '../game/settlers';
import type { Tribe } from '../game/tribes';
import { isVisible } from '../game/visibility';
import { t, translate } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { scoutBlocker, scoutChips, settleChips } from './actionChips';
import { recruitPanelModel } from './armyControl';
import { sectionCard } from './breakdownModel';
import { buildingSlotModel, buildMenuModel } from './buildMenu';
import { settleDepartureModel, settleFacts, type SettlePreview } from './settlerControl';
import { findLine } from './findModel';
import { tribeCardModel } from './neighboursModel';
import type { TooltipCard } from './richTooltip';
import { waySection } from './wayModel';

function signedWhole(hundredths: number): string {
  const whole = Math.floor(hundredths / 100);
  return whole < 0 ? `−${-whole}` : whole > 0 ? `+${whole}` : '0';
}

/** Hover cards for the «За месяц» rows: this province's own reasons. */
function monthlyCards(eco: Economy, world: World, id: number): Record<'food' | 'wood' | 'stone', TooltipCard> | null {
  const breakdown = provinceBreakdown(eco, world, id);
  if (!breakdown) return null;
  const card = (resource: 'food' | 'wood' | 'stone') =>
    sectionCard(t(`resource.${resource}`), signedWhole(breakdown[resource].total), breakdown[resource]);
  return { food: card('food'), wood: card('wood'), stone: card('stone') };
}

const lower = (text: string): string => text.toLowerCase();

/** What limits the population: land, water and housing; plus a note on how growth works. */
function populationCard(world: World, id: number, pop: number, cap: number, biomeName: string): TooltipCard {
  const province = world.provinces[id]!;
  const base = world.biomes.find((biome) => biome.id === province.biome)?.economy?.capacity ?? 0;
  const water = province.coastal || province.lakeside ? WATER_CAPACITY : 0;
  const housing = cap - base - water;
  const row = (label: string, amount: number) => ({ label, amount: `+${amount}`, tone: 'positive' as const });
  return {
    title: t('resource.population'),
    value: t('province.population').replace('{pop}', String(pop)).replace('{cap}', String(cap)),
    rows: [
      row(t('province.capLand').replace('{biome}', lower(biomeName)), base),
      ...(water > 0 ? [row(t('province.capWater'), water)] : []),
      ...(housing > 0 ? [row(t('province.capHousing'), housing)] : []),
    ],
    total: { label: t('province.capTotal'), amount: String(cap), tone: 'neutral' },
    note: t('province.capNote'),
  };
}

function signedTenths(tenths: number): string {
  if (tenths === 0) return '0';
  const sign = tenths > 0 ? '+' : '−';
  return `${sign}${(Math.abs(tenths) / 10).toLocaleString('ru-RU')}`;
}

function migrationCounterpart(world: World, eco: Economy, id: number, moved: number): number | null {
  if (moved === 0) return null;
  const neighbors = world.provinces[id]?.neighbors;
  if (!neighbors || neighbors.length === 0) return null;
  const ownedMoved = new Map<number, number>();
  for (const province of eco.provinces) {
    if (province.id !== id && (province.moved ?? 0) !== 0) ownedMoved.set(province.id, province.moved!);
  }
  let bestId: number | null = null;
  let bestDiff = Infinity;
  for (const neighbor of neighbors) {
    const otherMoved = ownedMoved.get(neighbor);
    if (otherMoved === undefined) continue;
    if ((moved < 0 && otherMoved <= 0) || (moved > 0 && otherMoved >= 0)) continue;
    const diff = Math.abs(Math.abs(otherMoved) - Math.abs(moved));
    if (diff < bestDiff || (diff === bestDiff && (bestId === null || neighbor < bestId))) {
      bestDiff = diff;
      bestId = neighbor;
    }
  }
  return bestId;
}

function growthLine(
  world: World, eco: Economy, id: number, pop: number, cap: number, fed: boolean, wellFed: boolean, moved: number,
): string {
  const tenths = fed ? growthTenths(pop, cap, wellFed) : 0;
  if (moved === 0) {
    if (tenths > 0) return t('province.growth').replace('{n}', (tenths / 10).toLocaleString('ru-RU'));
    if (pop >= cap) return t('province.crowded');
    return t(fed ? 'province.growthSlow' : 'province.growthStopped');
  }
  const netText = t('province.growthNet').replace('{n}', signedTenths(tenths + moved * 10));
  const counterpart = migrationCounterpart(world, eco, id, moved);
  const movePart = counterpart !== null
    ? t(moved > 0 ? 'province.movedFrom' : 'province.movedTo')
        .replace('{n}', String(Math.abs(moved)))
        .replace('{name}', provinceName(world.params.seed, counterpart))
    : t(moved > 0 ? 'province.movedInOther' : 'province.movedOutOther')
        .replace('{n}', String(Math.abs(moved)));
  const birthPart = tenths > 0
    ? t('province.growthBorn').replace('{n}', (tenths / 10).toLocaleString('ru-RU'))
    : pop >= cap ? t('province.crowded') : fed ? null : t('province.growthStopped');
  const parts = birthPart ? `${birthPart} · ${movePart}` : movePart;
  return `${netText} (${parts})`;
}

function townTierInfo(pop: number): { label: string; card: TooltipCard } {
  if (pop >= 150) {
    return {
      label: t('tier.city'),
      card: { title: t('tier.cityTitle'), value: t('tier.cityBonus'), rows: [], note: t('tier.cityNote') },
    };
  }
  if (pop >= 60) {
    return {
      label: t('tier.village'),
      card: { title: t('tier.villageTitle'), value: t('tier.villageBonus'), rows: [], note: t('tier.villageNote') },
    };
  }
  return {
    label: t('tier.camp'),
    card: { title: t('tier.campTitle'), value: '', rows: [], note: t('tier.campNote') },
  };
}

/** Only visible land provinces have a panel; only owned ones show economic details. */
export function provincePanelModel(
  world: World, eco: Economy, vis: Uint8Array, id: number | null, hireError: HireError | null = null, tick = 0,
  tribes: readonly Tribe[] = [], armies: readonly Army[] = [], settlers: readonly Settlers[] = [], preview?: SettlePreview,
) {
  if (id === null || !isVisible(vis, id)) return null;
  const province = world.provinces[id];
  if (!province?.isLand) return null;

  const biome = world.biomes.find((b) => b.id === province.biome);
  const biomeName = biome ? translate(biome.nameKey) : province.biome;
  const biomeTitle = biomeName.charAt(0).toUpperCase() + biomeName.slice(1);
  const location = {
    name: provinceName(world.params.seed, id),
    biome: biomeTitle,
    place: province.coastal || province.lakeside ? `${biomeTitle} · ${t('province.nearWater')}` : biomeTitle,
    find: eco.knownFinds.includes(id) ? findLine(findsOf(world).get(id)!) : null,
  };
  const report = provinceReport(eco, world, id);
  const owned = eco.provinces.find((entry) => entry.id === id);
  if (!report || !owned) {
    const tribe = tribes.find((entry) => entry.met && entry.eco.provinces.some((prov) => prov.id === id));
    if (tribe) {
      return {
        ...location,
        owned: null,
        foreign: tribeCardModel(eco, tribe, world),
      };
    }
    return {
      ...location,
      owned: null,
      status: t('province.neutral'),
      settle: settleFacts(world, eco, id),
      departure: settleDepartureModel(world, eco, vis, settlers, id, ownersArray({ eco, tribes, vis }), preview),
    };
  }
  const fed = eco.food > 0;
  const note = (key: 'province.foodWorkersNote' | 'province.otherWorkersNote', title: string, value: number): TooltipCard =>
    ({ title, value: String(value), rows: [], note: t(key) });
  return {
    ...location,
    hire: { chips: scoutChips(eco, id), blocker: scoutBlocker(hireError), disabled: hireError !== null },
    recruit: recruitPanelModel(eco, armies, id, world, tick, tribes),
    construction: {
      province: id,
      settleChips: settleChips(eco, id),
      slots: owned.slots.map((entry, slot) => ({
        building: buildingSlotModel(entry),
        choices: entry ? null : buildMenuModel(eco, world, id, slot),
      })),
    },
    owned: {
      control: owned.control ?? 100,
      pop: report.pop,
      cap: report.cap,
      population: t('province.population').replace('{pop}', String(report.pop)).replace('{cap}', String(report.cap)),
      fill: report.cap > 0 ? Math.min(1, report.pop / report.cap) : Number(report.pop > 0),
      growth: growthLine(world, eco, id, report.pop, report.cap, fed, isWellFed(eco), owned.moved ?? 0),
      tier: townTierInfo(report.pop),
      populationCard: populationCard(world, id, report.pop, report.cap, biomeName),
      foodWorkers: report.foodWorkers,
      otherWorkers: report.otherWorkers,
      workCards: {
        food: note('province.foodWorkersNote', t('province.foodWorkers'), report.foodWorkers),
        other: note('province.otherWorkersNote', t('province.otherWorkers'), report.otherWorkers),
      },
      flow: {
        food: signedWhole(report.produce.food - report.eat),
        wood: signedWhole(report.produce.wood),
        stone: signedWhole(report.produce.stone),
      },
      cards: monthlyCards(eco, world, id),
      slots: owned.slots.length,
      way: waySection(world, id, owned.way, owned.retrain ?? 0, tick, { eco, armies, tribes }),
    },
  };
}

export type PanelModel = ReturnType<typeof provincePanelModel>;
