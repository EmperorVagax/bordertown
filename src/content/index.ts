import { DAYS } from './days';
import { EVENT_POOL, FIXED_EVENTS } from './events';
import { RULE_CARDS } from './ruleCards';
import { UPGRADES } from './upgrades';
import { TRAFFIC_UNLOCKS } from './traffic';
import type { EventDef, TrafficKind, TrafficUnlockDef, VehicleKind } from './types';
export * from './types';
export { DAYS, EVENT_POOL, FIXED_EVENTS, RULE_CARDS, UPGRADES, TRAFFIC_UNLOCKS };

export const dayDef = (day: number) => DAYS.find(d => d.day === day);

/** Can `e` roll on `day`? Day window, plus any unlocks or upgrades it needs (`owned`). */
export const eventEligible = (e: EventDef, day: number, owned: readonly string[] = []) =>
  (e.minDay ?? 1) <= day && day <= (e.maxDay ?? Infinity) && (e.requires ?? []).every(r => owned.includes(r));

/** Weighted random pick from the pool for a day; `rng` returns [0,1). Null if nothing is eligible. */
export function pickRandomEvent(day: number, rng: () => number = Math.random, pool: EventDef[] = EVENT_POOL, owned: readonly string[] = []): EventDef | null {
  const ok = pool.filter(e => eventEligible(e, day, owned));
  const total = ok.reduce((n, e) => n + (e.weight ?? 1), 0);
  if (!ok.length || total <= 0) return null;
  let r = rng() * total;
  for (const e of ok) { r -= e.weight ?? 1; if (r < 0) return e; }
  return ok[ok.length - 1];
}

/** The scripted events for `day`, in the order DAYS lists them. */
export const fixedEventsFor = (day: number): EventDef[] =>
  (dayDef(day)?.fixedEvents ?? []).map(id => FIXED_EVENTS.find(e => e.id === id)).filter((e): e is EventDef => !!e);

/** Every traffic kind that arrives on `day` (unlocks are cumulative). */
export function trafficForDay(day: number, table: TrafficUnlockDef[] = TRAFFIC_UNLOCKS): TrafficKind[] {
  const out: TrafficKind[] = [];
  for (const u of table) if (u.day <= day) for (const k of u.kinds) if (!out.includes(k)) out.push(k);
  return out;
}
/** The road's share of `trafficForDay`: vehicle kinds only. */
export const vehiclesForDay = (day: number, table?: TrafficUnlockDef[]): VehicleKind[] =>
  trafficForDay(day, table).filter((k): k is VehicleKind => k !== 'pedestrian');
/** Kinds that arrive for the first time on `day`. */
export const newTrafficOn = (day: number, table?: TrafficUnlockDef[]): TrafficKind[] => {
  const before = trafficForDay(day - 1, table);
  return trafficForDay(day, table).filter(k => !before.includes(k));
};
