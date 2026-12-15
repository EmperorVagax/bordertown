/** Day flow controller: morning -> shift -> report/upgrade, then the next day. */
import { EventBus, type DayPhase } from './events';
import type { CampaignState } from './state';

export const PHASES: DayPhase[] = ['morning', 'shift', 'report'];

export class DayFlow {
  phase: DayPhase = 'morning';
  constructor(readonly state: CampaignState, readonly bus: EventBus) {}

  /** Begin the current day in its morning phase. */
  start() {
    this.phase = 'morning';
    this.bus.emit('dayStarted', { day: this.state.day });
    this.bus.emit('phaseChanged', { day: this.state.day, phase: this.phase });
  }

  /** Move to the next phase; after the report the day ends and the next one begins. */
  advance(): DayPhase {
    const i = PHASES.indexOf(this.phase);
    if (i < PHASES.length - 1) {
      this.phase = PHASES[i + 1];
      this.bus.emit('phaseChanged', { day: this.state.day, phase: this.phase });
      return this.phase;
    }
    this.bus.emit('dayEnded', { day: this.state.day });
    this.state.day += 1;
    this.start();
    return this.phase;
  }
}
