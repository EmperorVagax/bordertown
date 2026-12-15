import type { EventDef } from './types';
/** Scripted events, referenced by id from DAYS[].fixedEvents. */
export const FIXED_EVENTS: EventDef[] = [];
/** Random pool; `weight` defaults to 1, `minDay` gates early days. */
export const EVENT_POOL: EventDef[] = [];
