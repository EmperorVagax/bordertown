/**
 * Runs the day loop on top of the day flow controller: each day gets one shift with a clock; ending it
 * produces the report, and moving on starts the next day. The morning phase is passed straight through
 * for now (rule cards and briefings will live there). Pure logic, no Phaser or DOM.
 */
import { onTransaction, type Economy } from '../economy/economy';
import { DayFlow } from './dayFlow';
import { EventBus } from './events';
import { createState, type CampaignState } from './state';
import { closeShift, createShift, recordProcessed, recordTransaction, SHIFT, tickShift, type Shift, type ShiftReport } from './shift';

export class Campaign {
  readonly flow: DayFlow;
  shift: Shift | null = null;
  report: ShiftReport | null = null;
  private stop: (() => void)[] = [];

  constructor(readonly eco: Economy, readonly state: CampaignState = createState(), readonly bus = new EventBus(), readonly shiftLength = SHIFT.length) {
    this.flow = new DayFlow(state, bus);
    this.stop.push(
      onTransaction(eco, tx => { if (this.shift) recordTransaction(this.shift, tx); }),
      bus.on('travellerAdmitted', () => { if (this.shift) recordProcessed(this.shift, 'admitted'); }),
      bus.on('travellerDenied', () => { if (this.shift) recordProcessed(this.shift, 'denied'); }),
    );
  }

  get day() { return this.state.day; }
  get onShift() { return this.flow.phase === 'shift' && !!this.shift && !this.shift.closed; }

  /** Start the campaign's current day and open its shift. */
  begin() { this.flow.start(); this.openShift(); }

  tick(dt: number) { if (this.onShift) tickShift(this.shift!, dt); }

  /** Close the crossing for the day (fined if early) and move to the report. Null if no shift is running. */
  endShift(): ShiftReport | null {
    if (!this.onShift) return null;
    const r = this.report = closeShift(this.shift!, this.eco);
    this.state.funds = this.eco.funds;
    this.flow.advance(); // -> report
    this.bus.emit('shiftEnded', { day: r.day, report: r });
    return r;
  }

  /** Leave the report: the day ends, the next one starts and its shift opens. */
  nextDay() {
    if (this.flow.phase !== 'report') return;
    this.report = null;
    this.flow.advance(); // dayEnded, day + 1, morning
    this.openShift();
  }

  dispose() { for (const f of this.stop) f(); this.stop = []; }

  private openShift() {
    if (this.flow.phase === 'morning') this.flow.advance(); // -> shift
    this.shift = createShift(this.state.day, this.shiftLength);
    this.bus.emit('shiftStarted', { day: this.state.day, length: this.shiftLength });
  }
}
