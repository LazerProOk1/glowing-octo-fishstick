import { findsOf, type FindId } from '../game/finds';
import type { Economy } from '../game/economy';
import { t } from '../i18n/ru';
import type { FindMarker } from '../render/findLayer';
import type { World } from '../sim/world/types';
import { provinceCenter } from './scoutControl';

export function findName(find: FindId): string {
  return t(`find.${find}`);
}

/** «Находка: Медь — +1 власти в месяц». */
export function findLine(find: FindId): string {
  return t('province.find').replace('{find}', findName(find)).replace('{effect}', t(`find.effect.${find}`));
}

/** The finds in provinces the tribe has seen, in province order. */
export function findMarkers(world: World, eco: Economy): FindMarker[] {
  const known = new Set(eco.knownFinds);
  const markers: FindMarker[] = [];
  for (const [province, find] of findsOf(world)) {
    if (known.has(province)) markers.push({ province, ...provinceCenter(world, province), find });
  }
  return markers.sort((a, b) => a.province - b.province);
}

export function knownFindNames(world: World, eco: Economy): Map<number, string> {
  return new Map(findMarkers(world, eco).map(({ province, find }) => [province, findName(find)]));
}
