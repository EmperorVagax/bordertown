/** Content shapes. Data lives in sibling files so designers can edit it without touching logic. */
export interface DayDef { day: number; title: string; fixedEvents: string[]; ruleCards: string[] }
/** How an event moves the campaign meters (same ids as `MeterId` in the campaign). */
export type EventEffect = Partial<Record<'security' | 'trade' | 'trust', number>>;
export interface EventDef {
  id: string; title: string; text: string;
  weight?: number;     // random pool: relative odds, default 1
  minDay?: number;     // random pool: not before this day
  maxDay?: number;     // random pool: not after this day
  requires?: string[]; // unlock or upgrade ids that must be owned, e.g. 'traffic:truck'
  effect?: EventEffect;// meters moved when it fires
  funds?: number;      // $ gained (+) or lost (-) when it fires
  at?: number;         // fixed events: when in the shift it fires, as a share of the clock (default 0.1)
}
/**
 * What a rule card asks of the player today:
 * - refuse: turn away everyone from these countries (Country ids in src/data/people.ts);
 * - needItem: let these countries' citizens in only if they carry the item (no `countries`: everyone);
 * - search: search every vehicle of these kinds before it passes.
 */
export type RuleDef =
  | { kind: 'refuse'; countries: string[] }
  | { kind: 'needItem'; item: 'embassyPapers'; countries?: string[] }
  | { kind: 'search'; vehicles: VehicleKind[] };
export interface RuleCardDef {
  id: string; title: string; text: string;
  rule: RuleDef;
  weight?: number;     // relative odds in the morning draw, default 1
  minDay?: number;     // not drawn before this day
  maxDay?: number;     // not drawn after this day
  requires?: string[]; // unlock or upgrade ids that must be owned, e.g. 'traffic:truck'
}
/** Manual checks an upgrade can take over (same ids as `CheckId` in src/sim/manualChecks.ts). */
export type AutomatedCheck = 'photo' | 'dates' | 'watchList';
/**
 * An upgrade bought after a shift. Automation is earned, not just bought: besides funds each one waits for
 * a day (`minDay`, standing in for a rank or a Ministry approval) and may need other unlocks or upgrades.
 */
export interface UpgradeDef {
  id: string; title: string; cost: number; text: string;
  minDay?: number;            // not on sale before this day
  approval?: string;          // why it unlocks then, shown while it is still locked
  requires?: string[];        // unlock or upgrade ids that must be owned first
  automates?: AutomatedCheck; // the manual check it takes over
}
/** Kinds of traffic at the crossing: people on foot, or a vehicle on the road. */
export type TrafficKind = 'pedestrian' | 'car' | 'truck' | 'bus' | 'military' | 'convoy' | 'vip';
export type VehicleKind = Exclude<TrafficKind, 'pedestrian'>;
export interface TrafficUnlockDef { day: number; kinds: TrafficKind[]; note: string }
