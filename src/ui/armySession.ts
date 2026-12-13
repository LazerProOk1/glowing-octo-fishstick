import {
  armyViews, buildAllyCheck, buildOwnSets, buildWarCheck, disbandArmy, disbandError, marchArmy, marchError,
  ownersFromState, pathDays, reconcileArmies, recruitArmy, recruitError, setArmyTask, stepArmies,
  stepArmyAttrition, stepReturningWarriors, type Army, type ArmyState, type ArmyTask, type ArmyView, type DisbandError,
  type MarchError, type RecruitError, type RecruitSize,
} from '../game/armies';
import { stepBattles, type Battle } from '../game/battles';
import { pushEvents, type Economy } from '../game/economy';
import { stepOccupation } from '../game/occupation';
import { combatReady, militiaThreats, raiseMilitia, releaseMilitia } from '../game/militia';
import { updateStats, type GameStats } from '../game/stats';
import { technologyCombatPower } from '../game/tech/militaryEffects';
import type { Tribe } from '../game/tribes';
import type { World } from '../sim/world/types';

export {
  armyViews, disbandArmy, disbandError, marchArmy, marchError, pathDays, recruitArmy, recruitError, setArmyTask,
  type Army, type ArmyState, type ArmyTask, type ArmyView, type DisbandError, type MarchError, type RecruitError,
  type RecruitSize,
};

export interface PlayerArmyContext {
  eco: Economy;
  tribes: Tribe[];
  armies: Army[];
  world: World;
}

export function recruitPlayerArmy(
  ctx: PlayerArmyContext, province: number, size: number, stats?: GameStats,
): { eco: Economy; armies: Army[]; stats?: GameStats } | null {
  const res = recruitArmy(ctx, province, size);
  return typeof res === 'string' ? null : {
    eco: res.eco,
    armies: res.armies,
    ...(stats ? { stats: updateStats(stats, ctx.eco.events, res.eco) } : {}),
  };
}

export function taskPlayerArmy(ctx: PlayerArmyContext, id: number, task: 'defend' | 'home'): Army[] {
  return setArmyTask(ctx, id, task).armies;
}

export function disbandPlayerArmy(
  ctx: PlayerArmyContext, id: number, stats?: GameStats,
): { eco: Economy; armies: Army[]; stats?: GameStats } | null {
  const res = disbandArmy(ctx, id);
  return typeof res === 'string' ? null : {
    eco: res.eco,
    armies: res.armies,
    ...(stats ? { stats: updateStats(stats, ctx.eco.events, res.eco) } : {}),
  };
}

export interface ArmyStepInput {
  eco: Economy;
  tribes: Tribe[];
  armies: Army[];
  battles: Battle[];
  world: World;
  tick: number;
  newMonth: boolean;
  stats?: GameStats;
}

export interface ArmyStepResult {
  eco: Economy;
  tribes: Tribe[];
  armies: Army[];
  battles: Battle[];
  stats?: GameStats;
}

/** One game day of armies: reconcile peace changes, move, fight battles, occupy provinces, apply attrition. */
export function stepArmyDay(input: ArmyStepInput): ArmyStepResult {
  const { world, tick, newMonth } = input;
  let { eco, armies, battles, tribes } = input;
  const war = buildWarCheck(tribes);
  const unsafe = (owner: number, id: number) => armies.some(a => a.province === id && combatReady(a) && war(owner, a.owner));
  eco = stepReturningWarriors(eco, tick, world, id => unsafe(1, id));
  if (tribes.some(t => t.eco.returningWarriors?.length)) tribes = tribes.map(t => t.eco.returningWarriors?.length ? { ...t, eco: stepReturningWarriors(t.eco, tick, world, id => unsafe(t.id, id)) } : t);
  if (armies.length === 0 && battles.length === 0) {
    return input.stats ? { eco, tribes, armies, battles, stats: input.stats } : { eco, tribes, armies, battles };
  }
  const owners = ownersFromState(eco, tribes, world.provinces.length);
  const ownSets = buildOwnSets(eco, tribes);
  const warCheck = buildWarCheck(tribes);
  const allyCheck = buildAllyCheck(tribes);

  ({ armies, battles } = reconcileArmies(armies, battles, world, owners, ownSets, warCheck, allyCheck));

  const moved = stepArmies(armies, world, owners, ownSets, warCheck, allyCheck);
  armies = moved.armies;
  const threats = militiaThreats(armies);
  ({ eco, armies } = raiseMilitia(eco, 1, armies, warCheck, tick, threats));
  tribes = tribes.map(t => {
    const raised = raiseMilitia(t.eco, t.id, armies, warCheck, tick, threats);
    armies = raised.armies;
    return raised.eco === t.eco ? t : { ...t, eco: raised.eco };
  });

  const attr = stepArmyAttrition(armies, owners, eco, tribes, tick, newMonth);
  armies = attr.armies;

  const fought = stepBattles({
    armies,
    battles,
    world,
    owners,
    tribes,
    ownSets,
    warCheck,
    arrivedFrom: moved.arrivedFrom,
    tick,
    attritionProvinces: attr.attritionProvinces,
    attritionOwners: attr.attritionOwners,
    technologyPower: (owner, province, attacking) => technologyCombatPower(owner === 1 ? eco : tribes.find((t) => t.id === owner)?.eco, world, province, attacking),
  });
  armies = fought.armies;
  battles = fought.battles;
  if (fought.events.length > 0) eco = pushEvents(eco, fought.events);

  // Releasing one owner's militia leaves other owners' militia untouched, so this set stays valid for the loop.
  const idleMilitia = new Set(armies.filter(a => a.kind === 'militia' && a.battle === null).map(a => a.owner));
  ({ eco, armies } = releaseMilitia(eco, 1, armies, warCheck));
  tribes = tribes.map(t => {
    if (!idleMilitia.has(t.id)) return t;
    const released = releaseMilitia(t.eco, t.id, armies, warCheck);
    armies = released.armies;
    return released.eco === t.eco ? t : { ...t, eco: released.eco };
  });
  const occupied = stepOccupation({ eco, tribes, armies, battles, owners, warCheck, tick });
  return input.stats
    ? { ...occupied, stats: updateStats(input.stats, input.eco.events, occupied.eco) }
    : occupied;
}
