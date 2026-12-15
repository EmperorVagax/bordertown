import { DAYS } from './days';
import { EVENT_POOL, FIXED_EVENTS } from './events';
import { RULE_CARDS } from './ruleCards';
import { UPGRADES } from './upgrades';
import type { EventDef } from './types';
export * from './types';
export { DAYS, EVENT_POOL, FIXED_EVENTS, RULE_CARDS, UPGRADES };

export const dayDef = (day: number) => DAYS.find(d => d.day === day);

/** Weighted random pick from the pool for a day; `rng` returns [0,1). Null if nothing is eligible. */
export function pickRandomEvent(day: number, rng: () => number = Math.random, pool: EventDef[] = EVENT_POOL): EventDef | null {
  const ok = pool.filter(e => (e.minDay ?? 1) <= day);
  const total = ok.reduce((n, e) => n + (e.weight ?? 1), 0);
  if (!ok.length || total <= 0) return null;
  let r = rng() * total;
  for (const e of ok) { r -= e.weight ?? 1; if (r < 0) return e; }
  return ok[ok.length - 1];
}
