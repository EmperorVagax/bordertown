/**
 * Runs the day loop on top of the day flow controller: each day gets one shift with a clock; ending it
 * produces the report, and moving on starts the next day. Each shift opens with the day's rule card
 * (announced, then judged as travellers are handled). Pure logic, no Phaser or DOM.
 */
import { onTransaction, transact, type Economy } from '../economy/economy';
import { DayFlow } from './dayFlow';
import { dueEvents, planDay, type PlannedEvent } from './dailyEvents';
import { applyDelta, checkLose, DENY_EFFECT, effectFor, initMeters, recordFundsAtClose, snapshot, type LoseReason, type MeterDelta, type MeterId } from './meters';
import { EventBus } from './events';
import { createStreak, isPerfect, multiplier, recordCall, STREAK, type Streak } from './streak';
import { BRIBES, bribeAmount, crooked, integrity, takeBribe } from './bribes';
import { frontPage } from './newspaper';
import { MEDALS, medalsOf, trackMedals } from './medals';
import { CAMPAIGN, isFinale, pickEnding, type EndingId } from './endings';
import { trafficForDay, UPGRADES, type AutomatedCheck, type RuleCardDef } from '../content';
import { drawRuleCard, judgeRule, RULES, type RuleSubject } from './ruleCards';
import { createState, unlock, type CampaignState } from './state';
import { automationFrom, OUTAGE_EVENTS, upgradeBlock, upgradeShop, type ShopRow, type UpgradeBlock } from './upgrades';
import { closeShift, createShift, recordProcessed, recordTransaction, SHIFT, tickShift, type Shift, type ShiftReport } from './shift';

export class Campaign {
  readonly flow: DayFlow;
  shift: Shift | null = null;
  report: ShiftReport | null = null;
  /** Today's events on the shift clock (scripted plus rolled). */
  today: PlannedEvent[] = [];
  /** Today's rule card, null on days without one. */
  rule: RuleCardDef | null = null;
  /** How often today's card was kept and broken. */
  ruleTally = { kept: 0, broken: 0 };
  /** Dice for the random event pool and the rule card draw; tests swap in a seeded one. */
  rng: () => number = Math.random;
  /** True while an outage (power cut) has the machines down; cleared when the next shift opens. */
  outage = false;
  /** Correct calls in a row this shift (resets with each shift). */
  streak: Streak = createStreak();
  /** A bribe on the counter waiting for the player's answer ($), null when none. */
  bribe: number | null = null;
  /** Bribes answered this shift, for the report and the paper. */
  bribeTally = { taken: 0, refused: 0 };
  private meterStart: Record<MeterId, number>;
  private stop: (() => void)[] = [];

  constructor(readonly eco: Economy, readonly state: CampaignState = createState(), readonly bus = new EventBus(), readonly shiftLength = SHIFT.length) {
    this.flow = new DayFlow(state, bus);
    initMeters(state);
    this.meterStart = snapshot(state);
    this.stop.push(
      onTransaction(eco, tx => {
        if (!this.onShift) return;
        recordTransaction(this.shift!, tx);
        if (tx.reason === 'seizure') bus.emit('contrabandSeized', { day: state.day });
        const d = effectFor(tx.reason); if (d) this.moveMeters(d);
      }),
      bus.on('dayStarted', e => this.unlockTraffic(e.day)),
      trackMedals(state, bus),
      bus.on('travellerAdmitted', () => { if (this.shift) recordProcessed(this.shift, 'admitted'); }),
      bus.on('travellerDenied', () => { if (this.shift) recordProcessed(this.shift, 'denied'); if (this.onShift) this.moveMeters(DENY_EFFECT); }),
    );
  }

  get day() { return this.state.day; }
  get meters() { return snapshot(this.state); }
  /** The lose condition that ended the run, or null while it goes on. */
  get lost() { return this.state.lost as LoseReason | null; }
  /** The ending earned on Treaty Day, or null while the campaign goes on. */
  get ending() { return this.state.ending as EndingId | null; }
  get onShift() { return this.flow.phase === 'shift' && !!this.shift && !this.shift.closed; }

  /** Start the campaign's current day and open its shift. */
  begin() { this.flow.start(); this.openShift(); }

  tick(dt: number) {
    if (!this.onShift) return;
    tickShift(this.shift!, dt);
    for (const p of dueEvents(this.today, this.shift!.elapsed)) this.fireEvent(p);
  }

  /** An event happens: its money and meter effects apply, and it is announced (fixed ones also go in the save). */
  private fireEvent({ def, kind }: PlannedEvent) {
    if (def.funds) transact(this.eco, def.funds, 'event', { note: def.title });
    if (def.effect) this.moveMeters(def.effect);
    if (kind === 'fixed') unlock(this.state, `event:${def.id}`);
    this.bus.emit('eventTriggered', { id: def.id, day: this.state.day, kind, title: def.title, text: def.text });
    if (def.id === BRIBES.eventId) { this.bribe = bribeAmount(this.state.day); this.bus.emit('bribeOffered', { day: this.state.day, amount: this.bribe }); }
    if (OUTAGE_EVENTS.includes(def.id) && !this.outage) { this.outage = true; this.announceAutomation(); }
  }

  /** Manual checks the machines do for the player right now (none during an outage). */
  get automation(): Set<AutomatedCheck> { return this.outage ? new Set() : automationFrom(this.state.upgrades); }
  private announceAutomation() { this.bus.emit('automationChanged', { checks: [...this.automation], down: this.outage }); }

  /** The upgrade shop as it stands: every upgrade, whether it can be bought, and why not. */
  shop(): ShopRow[] { return upgradeShop(this.state, this.eco.funds); }

  /** Buy an upgrade with funds. Returns null on success, else why it could not be bought. */
  buyUpgrade(id: string): UpgradeBlock | 'unknown' | null {
    const def = UPGRADES.find(u => u.id === id);
    if (!def) return 'unknown';
    const block = upgradeBlock(def, this.state, this.eco.funds);
    if (block) return block;
    transact(this.eco, -def.cost, 'purchase', { note: def.title });
    this.state.funds = this.eco.funds;
    this.state.upgrades.push(def.id);
    this.bus.emit('upgradeBought', { id: def.id });
    if (def.automates) this.announceAutomation();
    return null;
  }

  /** Close the crossing for the day (fined if early) and move to the report. Null if no shift is running. */
  endShift(): ShiftReport | null {
    if (!this.onShift) return null;
    const r = this.report = closeShift(this.shift!, this.eco);
    const perfect = isPerfect(r.processed, r.mistakes + this.ruleTally.broken + this.streak.mistakes);
    if (perfect) {
      transact(this.eco, STREAK.perfectBonus, 'bonus', { note: 'perfect shift' });
      Object.assign(r, { earned: r.earned + STREAK.perfectBonus, net: r.net + STREAK.perfectBonus, funds: this.eco.funds });
    }
    Object.assign(r, { bribes: { ...this.bribeTally }, integrity: integrity(this.state), bestStreak: this.streak.best, perfect, perfectBonus: perfect ? STREAK.perfectBonus : 0 });
    this.state.funds = this.eco.funds;
    if (r.closedEarly) this.moveMeters(effectFor('earlyClose')!); // the shift is closed by now, so the listener skips it
    recordFundsAtClose(this.state, this.eco.funds);
    const lost = this.state.lost = checkLose(this.state);
    const ending = !lost && isFinale(r.day) ? (this.state.ending = pickEnding(snapshot(this.state), crooked(this.state))) : null;
    const meters = snapshot(this.state);
    const meterChange: MeterDelta = {};
    for (const id of Object.keys(meters) as MeterId[]) if (meters[id] !== this.meterStart[id]) meterChange[id] = meters[id] - this.meterStart[id];
    const events = this.today.filter(p => p.fired).map(p => p.def.title);
    const rule = this.rule ? { title: this.rule.title, ...this.ruleTally } : undefined;
    Object.assign(r, { meters, meterChange, loseReason: lost, ending, events, rule });
    this.flow.advance(); // -> report
    this.bus.emit('shiftEnded', { day: r.day, report: r });
    if (lost) this.bus.emit('campaignLost', { day: r.day, reason: lost });
    if (ending) this.bus.emit('campaignWon', { day: r.day, ending });
    if (perfect) this.bus.emit('perfectShift', { day: r.day, bonus: STREAK.perfectBonus });
    r.medals = medalsOf(this.state).map(id => MEDALS[id].title); // after the emits above, which may award some
    return r;
  }

  /** Leave the report: the day ends, the next one starts and its shift opens. */
  nextDay() {
    if (this.flow.phase !== 'report' || this.state.lost || this.state.ending) return; // a finished run does not go on
    const paper = this.report ? frontPage(this.report) : null;
    this.report = null;
    this.flow.advance(); // dayEnded, day + 1, morning
    if (paper) this.bus.emit('newspaper', paper); // the morning paper comes before the day's rule card
    this.openShift();
  }

  /**
   * Judge a traveller or vehicle against today's rule card: Trust moves and the tally counts it.
   * Returns 'kept', 'broken', or null when the card does not cover it (or no shift is running).
   */
  checkRule(s: RuleSubject): 'kept' | 'broken' | null {
    if (!this.onShift) return null;
    const v = judgeRule(this.rule, s);
    if (!v) return null;
    this.ruleTally[v]++;
    this.moveMeters(v === 'kept' ? RULES.follow : RULES.break);
    this.bus.emit('ruleJudged', { id: this.rule!.id, verdict: v });
    return v;
  }

  /**
   * The player made a call (a traveller judged, a car cleared or caught): a correct one grows the streak
   * and earns the multiplier's share of `fee` on top; a mistake resets it. Returns the bonus paid.
   */
  recordCall(correct: boolean, fee = 0, at: { x: number; y: number } | null = null): number {
    if (!this.onShift) return 0;
    const had = this.streak.count;
    const bonus = recordCall(this.streak, correct, fee);
    if (bonus > 0) transact(this.eco, bonus, 'bonus', { at, note: 'streak' });
    this.bus.emit('streakChanged', { count: this.streak.count, mult: multiplier(this.streak.count), broken: !correct && had > 0 });
    return bonus;
  }

  /** Someone was killed at the crossing (counts against the Zero Casualties medal). */
  recordKill() { this.state.meters.kills = (this.state.meters.kills ?? 0) + 1; }

  /** Take or refuse the bribe on the counter. Taking pays and costs Integrity; refusing earns a little Trust. */
  answerBribe(take: boolean): boolean {
    const amount = this.bribe;
    if (amount === null) return false;
    this.bribe = null;
    this.bribeTally[take ? 'taken' : 'refused']++;
    if (take) { transact(this.eco, amount, 'bribe', { note: 'envelope under the counter' }); takeBribe(this.state); }
    else this.moveMeters({ trust: BRIBES.refuseTrust });
    this.bus.emit('bribeAnswered', { taken: take, amount, integrity: integrity(this.state) });
    return true;
  }

  /** Shift the meters by `d` (clamped) and announce what moved. */
  moveMeters(d: MeterDelta): MeterDelta {
    if (isFinale(this.state.day) && this.onShift) d = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, (v ?? 0) * CAMPAIGN.finaleScale]));
    const change = applyDelta(this.state, d);
    if (Object.keys(change).length) this.bus.emit('metersChanged', { meters: snapshot(this.state), change });
    return change;
  }

  /** Traffic kinds that arrive on `day` go into the save's unlocks (`traffic:<kind>`); new ones are announced. */
  private unlockTraffic(day: number) {
    const fresh = trafficForDay(day).filter(k => unlock(this.state, `traffic:${k}`));
    if (fresh.length) this.bus.emit('trafficUnlocked', { day, kinds: fresh });
  }

  dispose() { for (const f of this.stop) f(); this.stop = []; }

  private openShift() {
    if (this.flow.phase === 'morning') this.flow.advance(); // -> shift
    this.shift = createShift(this.state.day, this.shiftLength);
    this.meterStart = snapshot(this.state);
    this.today = planDay(this.state.day, this.shiftLength, this.rng, [...this.state.unlocks, ...this.state.upgrades]);
    this.bus.emit('shiftStarted', { day: this.state.day, length: this.shiftLength });
    this.rule = drawRuleCard(this.state.day, this.rng, [...this.state.unlocks, ...this.state.upgrades], this.rule?.id ?? null);
    this.ruleTally = { kept: 0, broken: 0 };
    this.streak = createStreak();
    this.bribeTally = { taken: 0, refused: 0 };
    this.bribe = null; // an unanswered envelope does not wait overnight
    const wasDown = this.outage; this.outage = false; // the power is back by morning
    if (wasDown) this.announceAutomation();
    if (this.rule) this.bus.emit('ruleCardDrawn', { day: this.state.day, id: this.rule.id, title: this.rule.title, text: this.rule.text });
  }
}
