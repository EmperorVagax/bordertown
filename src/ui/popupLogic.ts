/** Pure logic for the CRT message popup: a queue of messages and the typewriter reveal. */
export interface CrtMessage {
  id: string;
  /** First line is the header (e.g. "NEW MISSION"), the rest is the body. */
  lines: string[];
  tone?: 'green' | 'amber';
}

export interface PopupQueue { current: CrtMessage | null; waiting: CrtMessage[] }

export const createQueue = (): PopupQueue => ({ current: null, waiting: [] });

/** Add a message; it becomes current at once if nothing is showing. */
export function enqueue(q: PopupQueue, m: CrtMessage) {
  if (!q.current) q.current = m; else q.waiting.push(m);
}

/** Close the current message and bring up the next. Returns the new current (or null). */
export function dismiss(q: PopupQueue): CrtMessage | null {
  q.current = q.waiting.shift() ?? null;
  return q.current;
}

export const TYPE_CPS = 45; // characters per second

/** How many characters of `total` are visible after `elapsed` seconds. */
export const revealedChars = (total: number, elapsed: number, cps = TYPE_CPS) =>
  Math.max(0, Math.min(total, Math.floor(elapsed * cps)));

/** The visible part of a message's lines after `n` characters (lines joined, header counted first). */
export function sliceLines(lines: string[], n: number): string[] {
  const out: string[] = [];
  for (const l of lines) {
    out.push(l.slice(0, Math.max(0, n)));
    n -= l.length;
    if (n <= 0) break;
  }
  return out;
}

export const totalChars = (lines: string[]) => lines.reduce((a, l) => a + l.length, 0);
