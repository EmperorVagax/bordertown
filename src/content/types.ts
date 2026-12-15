/** Content shapes. Data lives in sibling files so designers can edit it without touching logic. */
export interface DayDef { day: number; title: string; fixedEvents: string[]; ruleCards: string[] }
export interface EventDef { id: string; title: string; text: string; weight?: number; minDay?: number }
export interface RuleCardDef { id: string; title: string; text: string }
export interface UpgradeDef { id: string; title: string; cost: number; requires?: string[]; text: string }
