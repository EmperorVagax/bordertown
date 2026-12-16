import type { LoseReason, MeterDelta, MeterId } from './meters';
import type { ShiftReport } from './shift';
import type { EndingId } from './endings';
import type { AutomatedCheck, TrafficKind } from '../content/types';

/** Typed event bus. Systems announce things; others listen. Pure logic, no Phaser or DOM. */
export interface GameEvents {
  travellerAdmitted: { id: number };
  travellerDenied: { id: number };
  dayStarted: { day: number };
  trafficUnlocked: { day: number; kinds: TrafficKind[] };
  phaseChanged: { day: number; phase: DayPhase };
  dayEnded: { day: number };
  shiftStarted: { day: number; length: number };
  shiftEnded: { day: number; report: ShiftReport };
  upgradeBought: { id: string };
  /** Which manual checks the machines now do; `down` while an outage has them off. */
  automationChanged: { checks: AutomatedCheck[]; down: boolean };
  eventTriggered: { id: string; day: number; kind: 'fixed' | 'random'; title: string; text: string };
  ruleCardDrawn: { day: number; id: string; title: string; text: string };
  ruleJudged: { id: string; verdict: 'kept' | 'broken' };
  metersChanged: { meters: Record<MeterId, number>; change: MeterDelta };
  campaignLost: { day: number; reason: LoseReason };
  campaignWon: { day: number; ending: EndingId };
  /** A correct call or a mistake moved the streak; `mult` is the pay multiplier now. */
  streakChanged: { count: number; mult: number; broken: boolean };
  perfectShift: { day: number; bonus: number };
  /** The morning paper's front page for the day that just started. */
  newspaper: { day: number; headline: string; stories: string[] };
  medalAwarded: { id: string; title: string; text: string };
  contrabandSeized: { day: number };
  bribeOffered: { day: number; amount: number };
  bribeAnswered: { taken: boolean; amount: number; integrity: number };
}
export type DayPhase = 'morning' | 'shift' | 'report';
export type EventName = keyof GameEvents;
export type Handler<K extends EventName> = (payload: GameEvents[K]) => void;

export class EventBus {
  private handlers = new Map<EventName, Set<Handler<any>>>();
  /** Listen; returns an unsubscribe function. */
  on<K extends EventName>(name: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(name);
    if (!set) this.handlers.set(name, (set = new Set()));
    set.add(fn);
    return () => this.off(name, fn);
  }
  off<K extends EventName>(name: K, fn: Handler<K>) { this.handlers.get(name)?.delete(fn); }
  emit<K extends EventName>(name: K, payload: GameEvents[K]) {
    for (const fn of [...(this.handlers.get(name) ?? [])]) fn(payload);
  }
}
