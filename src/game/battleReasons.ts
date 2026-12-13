import type { Battle, BattleReason, BattleReasons } from './battles';

export function buildReasons(battle: Battle, winner: number): BattleReasons {
  const perspective = (battle.attacker.owner === 1 || battle.defender.owner === 1) ? 1 : winner;
  const isDefender = perspective === battle.defender.owner;
  const ours: { reason: BattleReason; weight: number }[] = [];
  const theirs: { reason: BattleReason; weight: number }[] = [];

  const terrainReason: { reason: BattleReason; weight: number } | null =
    battle.terrain === 'mountains' ? { reason: 'terrainMountains', weight: 50 }
    : battle.terrain === 'hills' ? { reason: 'terrainHills', weight: 25 }
    : battle.terrain === 'jungle' ? { reason: 'terrainJungle', weight: 10 }
    : battle.terrain === 'forest' ? { reason: 'terrainForest', weight: 10 }
    : null;
  if (terrainReason) {
    (isDefender ? ours : theirs).push(terrainReason);
  }

  if (battle.river) {
    (isDefender ? theirs : ours).push({ reason: 'riverCrossing', weight: 20 });
  }

  const ourStart = isDefender ? battle.defender.startWarriors : battle.attacker.startWarriors;
  const theirStart = isDefender ? battle.attacker.startWarriors : battle.defender.startWarriors;
  if (ourStart >= 2 * theirStart && theirStart > 0) {
    ours.push({ reason: 'outnumbering', weight: 40 });
  } else if (theirStart >= 2 * ourStart && ourStart > 0) {
    theirs.push({ reason: 'outnumbered', weight: 40 });
  }

  const ourAttrition = isDefender ? (battle.defAttrition ?? false) : (battle.attAttrition ?? false);
  const theirAttrition = isDefender ? (battle.attAttrition ?? false) : (battle.defAttrition ?? false);
  if (ourAttrition) ours.push({ reason: 'attrition', weight: 15 });
  if (theirAttrition) theirs.push({ reason: 'attrition', weight: 15 });
  if (!ourAttrition && !theirAttrition && battle.hadAttrition && battle.attAttrition === undefined && battle.defAttrition === undefined) {
    ours.push({ reason: 'attrition', weight: 15 });
  }

  ours.sort((a, b) => b.weight - a.weight);
  theirs.sort((a, b) => b.weight - a.weight);
  return {
    ours: ours.slice(0, 3).map(({ reason }) => reason),
    theirs: theirs.slice(0, 3).map(({ reason }) => reason),
  };
}
