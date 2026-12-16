/**
 * The three campaign meters (Security, Trade, Trust) and the lose conditions that end a run.
 * Every choice moves at least one meter; the ending depends on where they finish. Pure logic, no Phaser or DOM.
 */
import type { Reason } from '../economy/economy';
import { addMeter, type CampaignState } from './state';

export type MeterId = 'security' | 'trade' | 'trust';
export const METER_IDS: MeterId[] = ['security', 'trade', 'trust'];
export const METER_LABELS: Record<MeterId, string> = { security: 'Security', trade: 'Trade', trust: 'Trust' };

export const METERS = {
  start: 50,       // every meter starts here (neutral)
  min: 0,
  max: 100,
  low: 25,         // at or below this the HUD and report warn
  brokeDays: 3,    // funds below zero at the end of this many shifts in a row: bankrupt
};

export type MeterDelta = Partial<Record<MeterId, number>>;

/** How each kind of money move shifts the meters. Placeholders to tune in playtests. */
export const REASON_EFFECTS: Partial<Record<Reason, MeterDelta>> = {
  admission: { trade: 1 },                        // traffic flows
  seizure: { security: 3 },                       // contraband found in a search
  bounty: { security: 4, trust: 1 },              // forged papers caught
  smuggling: { security: -6, trust: -2 },         // a smuggler got through
  fine: { trust: -5 },                            // wrongful turn-back or deport, forger let in
  earlyClose: { trade: -4, trust: -2 },           // closed the crossing early
};
/** Turning someone away slows trade a little; the fine for a wrongful refusal comes on top. */
export const DENY_EFFECT: MeterDelta = { trade: -1 };

export type LoseReason = 'dismissed' | 'overrun' | 'bankrupt' | 'corrupted';
export const LOSE_TEXT: Record<LoseReason, { title: string; body: string }> = {
  dismissed: { title: 'Dismissed', body: 'The ministry has lost all trust in you. You are relieved of command.' },
  overrun: { title: 'Overrun', body: 'Security has collapsed. Smugglers and armed groups have taken the checkpoint.' },
  corrupted: { title: 'Corrupted', body: 'The ministry has traced the envelopes back to your booth. You are arrested at your desk.' },
  bankrupt: { title: 'Bankrupt', body: `The checkpoint has been in debt for ${METERS.brokeDays} days. The ministry shuts it down.` },
};

/** Give a state its starting meters (missing ones only), so old saves and fresh games both work. */
export function initMeters(s: CampaignState) {
  for (const id of METER_IDS) if (!Number.isFinite(s.meters[id])) s.meters[id] = METERS.start;
}

export const meter = (s: CampaignState, id: MeterId) => s.meters[id] ?? METERS.start;
export const snapshot = (s: CampaignState): Record<MeterId, number> =>
  ({ security: meter(s, 'security'), trade: meter(s, 'trade'), trust: meter(s, 'trust') });

/** Apply a delta, clamped to the meter range. Returns what actually changed (zero entries left out). */
export function applyDelta(s: CampaignState, d: MeterDelta): MeterDelta {
  const out: MeterDelta = {};
  for (const id of METER_IDS) {
    const v = d[id];
    if (!v) continue;
    const before = meter(s, id);
    const after = addMeter(s, id, v, METERS.min, METERS.max);
    if (after !== before) out[id] = after - before;
  }
  return out;
}

export const effectFor = (reason: Reason): MeterDelta | undefined => REASON_EFFECTS[reason];

/** Count the end of a shift towards bankruptcy: funds below zero extend the streak, anything else resets it. */
export function recordFundsAtClose(s: CampaignState, funds: number): number {
  s.brokeDays = funds < 0 ? (s.brokeDays ?? 0) + 1 : 0;
  return s.brokeDays;
}

/** The lose condition the state has hit, if any. Trust first: the ministry acts before anything else. */
export function checkLose(s: CampaignState): LoseReason | null {
  if (meter(s, 'trust') <= METERS.min) return 'dismissed';
  if (meter(s, 'security') <= METERS.min) return 'overrun';
  if ((s.brokeDays ?? 0) >= METERS.brokeDays) return 'bankrupt';
  if ((s.meters.integrity ?? 100) <= 0) return 'corrupted';
  return null;
}
