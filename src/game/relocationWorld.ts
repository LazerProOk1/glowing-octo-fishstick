import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { buildWarCheck } from './armyPath';
import type { Battle } from './battles';
import { newEconomy, pushEvents, type Economy } from './economy';
import type { GameEvent } from './events';
import { stepRelocations, type RelocationGroup } from './relocation';
import { inheritResearch } from './tech/state';
import { usedTerritoryIds } from './territoryRelease';
import type { Tribe } from './tribes';

/** Shared owner step; only construct territorial lookup when there are actual travellers. */
export function stepWorldRelocations(eco: Economy, input: Tribe[], armies: readonly Army[], battles: readonly Battle[],
  world: World, tick: number): { eco: Economy; tribes: Tribe[] } {
  if (tick <= 0 || (!eco.relocationGroups?.length && !input.some(t => t.eco.relocationGroups?.length))) return { eco, tribes: input };
  const atWar = buildWarCheck(input);
  const used = usedTerritoryIds(eco, input);
  const claimed = new Set([eco, ...input.map(t => t.eco)].flatMap(e => e.provinces.map(p => p.id)));
  const tribes: Tribe[] = [];
  const children: Tribe[] = [];
  const colours = new Set(input.map(t => t.colour));
  const move = (e: Economy, owner: number): Economy => {
    if (!e.relocationGroups?.length) return e;
    const contested = new Set([
      ...armies.filter(a => a.warriors > 0 && atWar(owner, a.owner)).map(a => a.province),
      ...battles.map(b => b.province),
    ]);
    const result = stepRelocations(e, world, tick, contested);
    let next = result.eco;
    for (const { group: g } of result.refugees) {
      let id = 2;
      while (used.has(id)) id++;
      const occupied = armies.some(a => a.province === g.province && a.warriors > 0);
      if (id > 255 || claimed.has(g.province) || occupied || contested.has(g.province) || !world.provinces[g.province]?.isLand) {
        next = pushEvents(next, [{ kind: 'relocationLost', tick, province: g.province, deaths: g.initialPeople }]);
        continue;
      }
      used.add(id);
      claimed.add(g.province);
      let colour = 0;
      while (colours.has(colour)) colour++;
      colours.add(colour);
      const base = newEconomy(world, [g.province]);
      const research = e.research && inheritResearch(e.research, { farms: 0, shrines: 0, readyWarriors: 0 });
      children.push({ id, name: null, origin: g.province, colour, kin: true, parent: owner, attitude: 0, met: owner === 1,
        lastGiftMonth: -99, lastTradeMonth: -99, settlers: [],
        ...(owner === 1 ? { relation: 'peace', pactUntil: e.monthsRun + 24 } : { releasePactUntil: e.monthsRun + 24 }),
        eco: { ...base, provinces: [{ ...base.provinces[0]!, pop: g.people, control: 75 }],
          seed: `${e.seed}:tribe:${id}`, food: g.foodRemaining, wood: 0, stone: 0, authority: 0,
          monthsRun: e.monthsRun, season: e.season, ...(research ? { research } : {}) } });
      next = pushEvents(next, [{ kind: 'relocationRefuge', tick, province: g.province, tribe: id, people: g.people, deaths: g.initialPeople - g.people }]);
    }
    return next;
  };
  eco = move(eco, 1);
  for (const tribe of input) {
    const next = move(tribe.eco, tribe.id);
    tribes.push(next === tribe.eco ? tribe : { ...tribe, eco: next });
  }
  return { eco, tribes: children.length === 0 && tribes.every((t, i) => t === input[i]) ? input : [...tribes, ...children] };
}

/** A destroyed owner cannot keep a travelling container. Account for all remaining people explicitly. */
export function lostRelocations(eco: Economy, before: readonly Tribe[], after: readonly Tribe[], tick: number): Economy {
  const living = new Set(after.map(t => t.id));
  const events: GameEvent[] = [];
  for (const t of before) if (!living.has(t.id)) {
    for (const g of t.eco.relocationGroups ?? []) events.push(loss(g, tick));
  }
  return pushEvents(eco, events);
}
function loss(g: RelocationGroup, tick: number): GameEvent {
  return { kind: 'relocationLost', tick, province: g.province, deaths: g.initialPeople };
}
