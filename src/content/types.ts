/** Content shapes. Data lives in sibling files so designers can edit it without touching logic. */
export interface DayDef { day: number; title: string; fixedEvents: string[]; ruleCards: string[] }
export interface EventDef { id: string; title: string; text: string; weight?: number; minDay?: number }
export interface RuleCardDef { id: string; title: string; text: string }
export interface UpgradeDef { id: string; title: string; cost: number; requires?: string[]; text: string }
/** Kinds of traffic at the crossing: people on foot, or a vehicle on the road. */
export type TrafficKind = 'pedestrian' | 'car' | 'truck' | 'bus' | 'military' | 'convoy' | 'vip';
export type VehicleKind = Exclude<TrafficKind, 'pedestrian'>;
export interface TrafficUnlockDef { day: number; kinds: TrafficKind[]; note: string }
