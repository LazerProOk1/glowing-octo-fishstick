import { newClock } from '../game/clock';
import { newEconomy } from '../game/economy';
import { discoverFinds } from '../game/finds';
import type { CampaignProfile, LateCalendar } from '../game/historyPacing';
import { pickStartGroup } from '../game/start';
import { initializeTribeResearch, researchOf } from '../game/tech/integration';
import { spawnTribes } from '../game/tribes';
import { startVisibility } from '../game/visibility';
import type { World } from '../sim/world/types';
import { initialSessionHistory } from './sessionHistory';

/** Data-only creation of a new campaign. Resuming a save does not go through this path. */
export function createCampaign(world: World, profile: CampaignProfile, late: LateCalendar) {
  const group = pickStartGroup(world);
  const tribes = spawnTribes(world, group).map(tribe => initializeTribeResearch(tribe, world, 0));
  const vis = startVisibility(world, group);
  const clock = { ...newClock(), history: initialSessionHistory(tribes, profile, late) };
  const initial = newEconomy(world, group);
  const eco = discoverFinds({ ...initial, research: researchOf(initial) }, world, vis, 0);
  return { group, tribes, vis, clock, eco };
}
