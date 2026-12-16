/**
 * The town's money. Every change to the funds goes through `transact`, carries a reason and is
 * announced to listeners, so the HUD counter, the floating "+$2" and later spending / upkeep all
 * hang off one place. Pure game logic, no Phaser or DOM.
 */
import type { Pt } from '../sim/pathfinding';

/**
 * Why money moved. Add new reasons here as features arrive (purchases, wages, upkeep, fines...);
 * `REASONS` gives each a label for ledgers and tooltips.
 */
export type Reason = 'admission' | 'construction' | 'hire' | 'purchase' | 'adjustment' | 'seizure' | 'smuggling' | 'bounty' | 'fine' | 'earlyClose' | 'event' | 'bonus' | 'bribe';

export const REASONS: Record<Reason, { label: string }> = {
  admission: { label: 'Entry fee' },
  construction: { label: 'Construction' },
  hire: { label: 'Hiring' },
  purchase: { label: 'Purchase' },
  adjustment: { label: 'Adjustment' },
  bounty: { label: 'Forger caught' },
  fine: { label: 'Fine' },
  seizure: { label: 'Contraband seized' },
  smuggling: { label: 'Smuggler got through' },
  earlyClose: { label: 'Closed early' },
  event: { label: 'Incident' },
  bonus: { label: 'Bonus' },
  bribe: { label: 'Bribe' },
};

export interface Transaction {
  id: number;
  amount: number;        // + income, - loss; whole dollars
  reason: Reason;
  balance: number;       // funds right after this transaction
  time: number;          // game time (s) when it happened
  at: Pt | null;         // where in the world it happened (for the floating number); null = no spot
  note?: string;
}

export type Listener = (tx: Transaction) => void;

export interface Economy {
  funds: number;
  time: number;              // advanced by `tickEconomy`
  ledger: Transaction[];     // most recent last, capped at `ledgerMax`
  ledgerMax: number;
  totals: Partial<Record<Reason, number>>; // lifetime sum per reason
  nextId: number;
  listeners: Set<Listener>;
}

export const START_FUNDS = 0;

export function createEconomy(funds = START_FUNDS, ledgerMax = 200): Economy {
  return { funds, time: 0, ledger: [], ledgerMax, totals: {}, nextId: 1, listeners: new Set() };
}

/** Keep the economy's clock in step with the game, so transactions are timestamped. */
export function tickEconomy(eco: Economy, dt: number) { eco.time += dt; }

/**
 * Add (`amount` > 0) or take away (`amount` < 0) money. Amounts are rounded to whole dollars;
 * a zero or non-finite amount is ignored and returns null. Funds may go negative (debt); callers
 * that must not overspend check `canAfford` first.
 */
export function transact(eco: Economy, amount: number, reason: Reason, opts: { at?: Pt | null; note?: string } = {}): Transaction | null {
  const a = Math.round(amount);
  if (!Number.isFinite(a) || a === 0) return null;
  eco.funds += a;
  const tx: Transaction = { id: eco.nextId++, amount: a, reason, balance: eco.funds, time: eco.time, at: opts.at ? { x: opts.at.x, y: opts.at.y } : null };
  if (opts.note) tx.note = opts.note;
  eco.totals[reason] = (eco.totals[reason] ?? 0) + a;
  eco.ledger.push(tx);
  if (eco.ledger.length > eco.ledgerMax) eco.ledger.splice(0, eco.ledger.length - eco.ledgerMax);
  for (const l of [...eco.listeners]) l(tx);
  return tx;
}

export const canAfford = (eco: Economy, cost: number) => eco.funds >= cost;

/** Listen for every transaction. Returns a function that stops listening. */
export function onTransaction(eco: Economy, l: Listener): () => void {
  eco.listeners.add(l);
  return () => { eco.listeners.delete(l); };
}

/** "$1,250", "-$40". */
export function formatMoney(n: number): string {
  const s = Math.abs(Math.round(n)).toLocaleString('en-US');
  return n < 0 ? `-$${s}` : `$${s}`;
}

/** "+$2", "-$15": the floating number for a transaction. */
export const formatDelta = (n: number) => (n > 0 ? '+' : '') + formatMoney(n);
