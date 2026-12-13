import {
  armyViews, buildAllyCheck, buildOwnSets, buildWarCheck, disbandArmy, disbandError, marchArmy, marchError,
  ownersFromState, pathDays, reconcileArmies, recruitArmy, recruitError, setArmyTask, stepArmies,
  stepArmyAttrition, stepReturningWarriors, type Army, type ArmyState, type ArmyTask, type ArmyView, type DisbandError,
  type MarchError, type RecruitError, type RecruitSize,
} from '../game/armies';
import { stepBattles, type Battle } from '../game/battles';
import { pushEvents, type Economy } from '../game/economy';
import { stepOccupation } from '../game/occupation';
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
  ctx: PlayerArmyContext, province: number, size: RecruitSize, stats?: GameStats,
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
  const { world, tick, newMonth, tribes } = input;
  let { eco, armies, battles } = input;
  eco = stepReturningWarriors(eco, tick);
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

  const occupied = stepOccupation({ eco, tribes, armies, battles, owners, warCheck, tick });
  return input.stats
    ? { ...occupied, stats: updateStats(input.stats, input.eco.events, occupied.eco) }
    : occupied;
}
