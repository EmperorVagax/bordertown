/**
 * The day's events: the scripted ones for the day plus up to two rolled from the random pool, each placed
 * at a time on the shift clock. The campaign fires them as the clock passes. Pure logic, no Phaser or DOM.
 */
import { EVENT_POOL, fixedEventsFor, pickRandomEvent, type EventDef } from '../content';

export const EVENTS = {
  maxRandom: 2,                       // random events a day, at most
  chance: [0.25, 0.4, 0.55, 0.7],     // odds of each random slot rolling an event, by act (1 to 4)
  window: [0.15, 0.85] as [number, number], // random events land in this share of the shift clock
  fixedAt: 0.1,                       // default time of a scripted event, as a share of the clock
};

/** Acts start on these days: The Footpath, The Road, The Pressure, Treaty Week. */
export const ACT_STARTS = [1, 6, 13, 23];
export const actFor = (day: number) => ACT_STARTS.filter(d => d <= day).length || 1;

export interface PlannedEvent { def: EventDef; kind: 'fixed' | 'random'; at: number; fired: boolean }

/**
 * Plan `day`'s events for a shift of `length` seconds. `owned` holds unlocks and upgrades (for `requires`).
 * Random events never repeat within a day. Sorted by time.
 */
export function planDay(day: number, length: number, rng: () => number = Math.random, owned: readonly string[] = [], pool: EventDef[] = EVENT_POOL): PlannedEvent[] {
  const out: PlannedEvent[] = fixedEventsFor(day).map(def => ({ def, kind: 'fixed', at: (def.at ?? EVENTS.fixedAt) * length, fired: false }));
  const chance = EVENTS.chance[actFor(day) - 1] ?? EVENTS.chance[EVENTS.chance.length - 1];
  let left = pool;
  for (let i = 0; i < EVENTS.maxRandom; i++) {
    if (rng() >= chance) continue;
    const def = pickRandomEvent(day, rng, left, owned);
    if (!def) break;
    left = left.filter(e => e !== def);
    const [a, b] = EVENTS.window;
    out.push({ def, kind: 'random', at: (a + rng() * (b - a)) * length, fired: false });
  }
  return out.sort((x, y) => x.at - y.at);
}

/** Mark and return the events whose time has come by `elapsed` seconds into the shift. */
export function dueEvents(plan: PlannedEvent[], elapsed: number): PlannedEvent[] {
  const due = plan.filter(p => !p.fired && p.at <= elapsed);
  for (const p of due) p.fired = true;
  return due;
}
