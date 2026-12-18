import { SCOUT_POP } from '../game/scouts';

type Holdings = { capitalId?: number; provinces: readonly { id: number; pop: number }[] };

/** A navigation target, not a hire order. Leave affordability to the province card. */
export function scoutOrigin({ capitalId, provinces }: Holdings): number | null {
  const capital = provinces.find(p => p.id === capitalId);
  const canSpare = ({ pop }: {pop: number}): boolean => pop - SCOUT_POP >= 2;
  if (capital && canSpare(capital)) return capital.id;
  return (provinces.find(canSpare) ?? capital ?? provinces[0])?.id ?? null;
}
