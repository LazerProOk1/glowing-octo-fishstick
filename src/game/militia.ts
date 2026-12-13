import { nextArmyId, type Army } from './armies';
import { idSetOf } from './armyPath';
import { nextOwnerNumber } from './armyMerge';
import { demobilise } from './militaryReturn';
import type { Economy, ProvinceEco } from './economy';

export const MILITIA_COOLDOWN = 90;

export function militiaSize(p: ProvinceEco): number {
  if (p.pop < 20 || (p.control ?? 100) < 70) return 0;
  return Math.min(20, Math.floor(p.pop / 10), p.pop - 15);
}

export function combatReady(army: Army): boolean {
  return army.warriors > 0 && (army.gatherDays ?? 0) === 0 && !(army.kind === 'militia' && army.task === 'home');
}

export function combatPower(army: Army): number {
  return combatReady(army) ? army.warriors * (army.kind === 'militia' ? 60 : 100) : 0;
}

/** Provinces of combat-ready non-militia armies by army owner; raising militia never changes it. */
export function militiaThreats(armies: readonly Army[]): Map<number, number[]> {
  const byOwner = new Map<number, number[]>();
  for (const a of armies) {
    if (!combatReady(a) || a.kind === 'militia') continue;
    const list = byOwner.get(a.owner);
    if (list) list.push(a.province);
    else byOwner.set(a.owner, [a.province]);
  }
  return byOwner;
}

export function raiseMilitia(
  eco: Economy, owner: number, input: readonly Army[], war: (a: number, b: number) => boolean, tick: number,
  threats: ReadonlyMap<number, readonly number[]> = militiaThreats(input),
) {
  let armies = input as Army[];
  const threatened = new Set<number>();
  const own = idSetOf(eco.provinces);
  for (const [enemy, provinces] of threats) {
    if (war(owner, enemy)) for (const id of provinces) if (own.has(id)) threatened.add(id);
  }
  // Only own threatened provinces can raise militia.
  if (threatened.size === 0) return { eco, armies };
  const provinces = eco.provinces.map(p => {
    const size = militiaSize(p);
    if (!threatened.has(p.id) || size === 0 || tick - (p.lastMilitiaTick ?? -MILITIA_COOLDOWN) < MILITIA_COOLDOWN
      || armies.some(a => a.owner === owner && a.kind === 'militia' && a.militiaHome === p.id)) return p;
    if (armies === input) armies = [...input];
    armies.push({ id: nextArmyId(armies), num: nextOwnerNumber(armies, owner), owner, province: p.id,
      warriors: size, startWarriors: size, task: 'defend', target: null, path: [], daysLeft: 0,
      battle: null, occupyDays: 0, kind: 'militia', militiaHome: p.id, recruitmentOriginCounts: [{ province: p.id, warriors: size }] });
    return { ...p, pop: p.pop - size, lastMilitiaTick: tick };
  });
  return { eco: armies === input ? eco : { ...eco, provinces }, armies };
}

export function releaseMilitia(eco: Economy, owner: number, input: readonly Army[], war: (a: number, b: number) => boolean) {
  if (!input.some(a => a.owner === owner && a.kind === 'militia' && a.battle === null)) return { eco, armies: input as Army[] };
  const armies: Army[] = [];
  for (const a of input) {
    if (a.owner !== owner || a.kind !== 'militia' || a.battle !== null) { armies.push(a); continue; }
    const threat = input.some(b => b.province === a.province && combatReady(b) && b.kind !== 'militia' && war(owner, b.owner));
    if (a.task !== 'home' && threat && eco.provinces.some(p => p.id === a.militiaHome)) armies.push(a);
    else eco = demobilise(eco, a);
  }
  return { eco, armies };
}
