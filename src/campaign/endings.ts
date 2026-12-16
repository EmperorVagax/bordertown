/**
 * How the campaign ends when the player survives to Treaty Day (design doc: "End of the game"). The
 * ending is read from where the three meters finish. Losing a run early is the "Fired" ending and is
 * handled by the lose conditions in meters.ts. Pure logic, no Phaser or DOM.
 */
import type { MeterId } from './meters';

export const CAMPAIGN = {
  days: 30,          // Treaty Day: the last shift
  finaleScale: 2,    // on Treaty Day both delegations watch: every meter move counts double
  high: 60,          // a meter at or above this is "high"
  low: 45,           // a meter below this is "low"
  balanced: 15,      // all three meters within this many points of each other...
  balancedMin: 40,   // ...and none below this: the Fair Border
};

export type EndingId = 'openGate' | 'ironWall' | 'fairBorder' | 'uneasyPeace' | 'crookedCommander';

export const ENDINGS: Record<EndingId, { title: string; body: string }> = {
  openGate: { title: 'The Open Gate', body: 'Trade flows and people trust the crossing. The treaty opens the border wide, and your gate becomes its symbol. Some say you let too much through.' },
  ironWall: { title: 'The Iron Wall', body: 'Nothing crossed that you did not allow. The ministry praises your order; the valley remembers your walls. The treaty is signed behind them.' },
  fairBorder: { title: 'The Fair Border', body: 'Safe, open and trusted in equal measure. Both delegations sign at your booth, and Bordertown becomes the model for every crossing on the line.' },
  crookedCommander: { title: 'The Crooked Commander', body: 'The treaty is signed and your accounts are fat. The ministry never asked where the envelopes went, and you retire to a villa above the valley.' },
  uneasyPeace: { title: 'The Uneasy Peace', body: 'You held the post to the end. The treaty is signed, but nothing at the crossing is settled, and tomorrow the queue will be there again.' },
};

/** The ending earned by where the meters stand at the end of Treaty Day; `crooked`: rich on bribes, never caught. */
export function pickEnding(m: Record<MeterId, number>, crooked = false): EndingId {
  if (crooked) return 'crookedCommander';
  const { high, low, balanced, balancedMin } = CAMPAIGN;
  const v = [m.security, m.trade, m.trust];
  if (Math.max(...v) - Math.min(...v) <= balanced && Math.min(...v) >= balancedMin) return 'fairBorder';
  if (m.trade >= high && m.trust >= high && m.security < low) return 'openGate';
  if (m.security >= high && m.trust < low && m.trade < low) return 'ironWall';
  return 'uneasyPeace';
}

export const isFinale = (day: number) => day >= CAMPAIGN.days;
