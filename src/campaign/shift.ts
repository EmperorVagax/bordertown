/**
 * One shift per day: a clock, what happened during it, and the end-of-shift report.
 * Closing before the clock runs out costs funds; working past it is allowed but flagged as overtime.
 * Pure logic, no Phaser or DOM.
 */
import { METER_IDS, METER_LABELS, METERS, type LoseReason, type MeterDelta, type MeterId } from './meters';
import { transact, type Economy, type Reason, type Transaction } from '../economy/economy';
import type { EndingId } from './endings';

export const SHIFT = {
  length: 360,             // s of game time in a shift (design: 5 to 8 minutes)
  earlyFinePerMinute: 5,   // $ for each started minute left on the clock when the player closes early
};

/** Money moves that count as a mistake in the report (fines and smugglers getting through). */
export const MISTAKE_REASONS: Reason[] = ['fine', 'smuggling'];

export interface ShiftStats { admitted: number; denied: number; earned: number; lost: number; mistakes: number }

export interface Shift {
  day: number;
  length: number;   // s
  elapsed: number;  // s
  closed: boolean;
  stats: ShiftStats;
}

export interface ShiftReport extends ShiftStats {
  day: number;
  processed: number;   // admitted + denied
  net: number;         // earned - lost (the early-close fine included)
  earlyFine: number;   // $ paid for closing early, 0 if not
  closedEarly: boolean;
  overtime: number;    // s worked past the end of the clock, 0 if none
  funds: number;       // balance after the shift
  meters?: Record<MeterId, number>; // where the meters stand after the shift (filled in by the campaign)
  meterChange?: MeterDelta;         // how far each meter moved during the shift
  loseReason?: LoseReason | null;   // the lose condition this shift ended the run with
  ending?: EndingId | null;         // the ending earned when this was Treaty Day's shift
  events?: string[];                // titles of the day's events that fired during the shift
  rule?: { title: string; kept: number; broken: number }; // the day's rule card and how it went
  medals?: string[];                // titles of medals earned so far this campaign
  bribes?: { taken: number; refused: number }; // bribes answered during the shift
  integrity?: number;               // Integrity after the shift, shown once bribes have cost some
  bestStreak?: number;              // longest run of correct calls in the shift
  perfect?: boolean;                // no mistakes (and enough travellers): the perfect shift bonus was paid
  perfectBonus?: number;            // $ paid for it
}

export function createShift(day: number, length = SHIFT.length): Shift {
  return { day, length, elapsed: 0, closed: false, stats: { admitted: 0, denied: 0, earned: 0, lost: 0, mistakes: 0 } };
}

export function tickShift(s: Shift, dt: number) { if (!s.closed && dt > 0) s.elapsed += dt; }
export const shiftRemaining = (s: Shift) => Math.max(0, s.length - s.elapsed);
export const shiftOvertime = (s: Shift) => Math.max(0, s.elapsed - s.length);
export const inOvertime = (s: Shift) => s.elapsed > s.length;

/** What closing right now would cost: `earlyFinePerMinute` for each started minute still on the clock. */
export function earlyCloseFine(s: Shift, perMinute = SHIFT.earlyFinePerMinute): number {
  const left = shiftRemaining(s);
  return left > 0 ? Math.ceil(left / 60) * perMinute : 0;
}

/** Count a money move into the shift's totals (ignored once the shift is closed). */
export function recordTransaction(s: Shift, tx: Pick<Transaction, 'amount' | 'reason'>) {
  if (s.closed) return;
  if (tx.amount > 0) s.stats.earned += tx.amount; else s.stats.lost -= tx.amount;
  if (MISTAKE_REASONS.includes(tx.reason)) s.stats.mistakes++;
}

/** Count a traveller (person or car) the checkpoint let through or turned away. */
export function recordProcessed(s: Shift, kind: 'admitted' | 'denied') { if (!s.closed) s.stats[kind]++; }

/** End the shift: charge the early-close fine if the clock has not run out, and sum it all up. */
export function closeShift(s: Shift, eco: Economy): ShiftReport {
  const earlyFine = s.closed ? 0 : earlyCloseFine(s);
  const closedEarly = !s.closed && shiftRemaining(s) > 0;
  s.closed = true; // first, so the fine's own transaction is not counted twice by a listener
  if (earlyFine) { transact(eco, -earlyFine, 'earlyClose', { note: 'closed the crossing early' }); s.stats.lost += earlyFine; }
  const st = s.stats;
  return { ...st, day: s.day, processed: st.admitted + st.denied, net: st.earned - st.lost, earlyFine, closedEarly, overtime: shiftOvertime(s), funds: eco.funds };
}

/** "5:42"; whole seconds, rounded up so the clock shows 0:00 only when time is really up. */
export function formatClock(sec: number): string {
  const t = Math.max(0, Math.ceil(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

export interface ReportRow { label: string; value: string; tone?: 'good' | 'bad' | 'warn' }

/** The report as label / value rows, for the end-of-shift screen. */
export function reportRows(r: ShiftReport): ReportRow[] {
  const money = (n: number) => `${n < 0 ? '-' : n > 0 ? '+' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
  const rows: ReportRow[] = [
    { label: 'Travellers processed', value: `${r.processed} (${r.admitted} in, ${r.denied} turned away)` },
    { label: 'Funds earned', value: money(r.earned), tone: r.earned ? 'good' : undefined },
    { label: 'Funds lost', value: money(-r.lost), tone: r.lost ? 'bad' : undefined },
    { label: 'Mistakes', value: String(r.mistakes), tone: r.mistakes ? 'bad' : 'good' },
  ];
  if (r.closedEarly) rows.push({ label: 'Closed early', value: `${money(-r.earlyFine)} fine`, tone: 'bad' });
  if (r.overtime > 0) rows.push({ label: 'Overtime', value: formatClock(r.overtime), tone: 'warn' });
  if (r.events?.length) rows.push({ label: 'Events', value: r.events.join(', ') });
  if (r.rule) rows.push({ label: `Rule: ${r.rule.title}`, value: `${r.rule.kept} kept, ${r.rule.broken} broken`, tone: r.rule.broken ? 'bad' : r.rule.kept ? 'good' : undefined });
  if (r.integrity !== undefined && r.integrity < 100) rows.push({ label: 'Integrity', value: String(r.integrity), tone: r.integrity <= 25 ? 'bad' : 'warn' });
  if (r.bestStreak) rows.push({ label: 'Best streak', value: `${r.bestStreak} in a row` });
  if (r.perfect) rows.push({ label: 'Perfect shift', value: money(r.perfectBonus ?? 0), tone: 'good' });
  if (r.meters) for (const id of METER_IDS) rows.push(meterRow(id, r.meters[id], r.meterChange?.[id] ?? 0));
  if (r.medals?.length) rows.push({ label: 'Medals', value: r.medals.join(', '), tone: 'good' });
  rows.push({ label: 'Net for the day', value: money(r.net), tone: r.net > 0 ? 'good' : r.net < 0 ? 'bad' : undefined });
  return rows;
}

/** "62 (+4)": a meter's value with the change over the shift; red at or below the warning line. */
export function meterRow(id: MeterId, value: number, change: number): ReportRow {
  const ch = change ? ` (${change > 0 ? '+' : ''}${change})` : '';
  const tone = value <= METERS.low ? 'bad' : change > 0 ? 'good' : change < 0 ? 'warn' : undefined;
  return { label: METER_LABELS[id], value: `${value}${ch}`, tone };
}
