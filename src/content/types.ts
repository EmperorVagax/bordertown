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
export interface RuleCardDef { id: string; title: string; text: string }
export interface UpgradeDef { id: string; title: string; cost: number; requires?: string[]; text: string }
/** Kinds of traffic at the crossing: people on foot, or a vehicle on the road. */
export type TrafficKind = 'pedestrian' | 'car' | 'truck' | 'bus' | 'military' | 'convoy' | 'vip';
export type VehicleKind = Exclude<TrafficKind, 'pedestrian'>;
export interface TrafficUnlockDef { day: number; kinds: TrafficKind[]; note: string }
