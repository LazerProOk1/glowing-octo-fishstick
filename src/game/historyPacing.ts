/** Fixed-point historical pacing; never used for economic calculations. */
import { START_YEAR, YEAR_DAYS } from './calendar';
export const HISTORY_Q = 10_000;
export type CampaignProfile = 'short' | 'standard' | 'epic';
export type LateCalendar = 'profile' | 'oneToOne';
export type EraRank = 0 | 1 | 2 | 3 | 4 | 5;
export const DEFAULT_PROFILE: CampaignProfile = 'standard';
const Q = HISTORY_Q;

/** Elapsed historical days on 1 March of a signed, nonzero calendar year. */
export function historicalAnchor(year: number): number {
  return (year - START_YEAR - (year > 0 ? 1 : 0)) * YEAR_DAYS;
}

const ANCHORS = [-2500, -1200, 500, 1750, 2000].map(historicalAnchor);
const HALF_WIDTHS = [50, 50, 50, 25, 10];
const SHORT_PACES = [200, 200, 200, 400, 2000, 10000];
const PROFILE_SCALE: Record<CampaignProfile, number> = { short: 1, standard: 2, epic: 4 };
const FULL_LEAD = [0, 500, 500, 300, 100, 50];

export function smoothstepQ(xQ: number): number {
  const x = Math.max(0, Math.min(Q, xQ));
  return Math.floor(x * x * (3 * Q - 2 * x) / (Q * Q));
}

/** Economic cycles per historical year, multiplied by Q. */
export function nominalPaceQ(dayQ: number, profile: CampaignProfile, late: LateCalendar): number {
  const pace = (index: number): number => index === 5 && late === 'oneToOne'
    ? Q : SHORT_PACES[index]! * PROFILE_SCALE[profile];
  for (let i = 0; i < ANCHORS.length; i++) {
    const center = ANCHORS[i]! * Q;
    const half = HALF_WIDTHS[i]! * YEAR_DAYS * Q;
    if (dayQ < center - half) return pace(i);
    if (dayQ <= center + half) {
      // Divide out Q before multiplying to keep all intermediates safe.
      const x = Math.floor((dayQ - center + half) / (2 * HALF_WIDTHS[i]! * YEAR_DAYS));
      const w = smoothstepQ(x);
      return pace(i) + Math.floor((pace(i + 1) - pace(i)) * w / Q);
    }
  }
  return pace(5);
}

/** Fixed founder cohort: each entry is the lineage's highest attained era. */
export function consensusEra(levels: readonly EraRank[]): EraRank {
  if (levels.length === 0) return 0;
  const quorum = levels.length === 1 ? 1 : Math.max(2, Math.ceil(2 * levels.length / 3));
  const sorted = [...levels].sort((a, b) => b - a);
  return sorted[quorum - 1] ?? 0;
}

export function targetBoostQ(dayQ: number, era: EraRank): number {
  if (era === 0) return Q;
  const lead = Math.max(0, ANCHORS[era - 1]! * Q - dayQ);
  const x = Math.min(Q, Math.floor(lead / (FULL_LEAD[era]! * YEAR_DAYS)));
  return Q + 2 * smoothstepQ(x);
}

export function nextBoostQ(current: number, target: number): number {
  const step = Math.ceil(Q / YEAR_DAYS);
  return current + Math.max(-step, Math.min(step, target - current));
}
