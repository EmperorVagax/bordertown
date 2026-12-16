/**
 * The checks the player does by hand at the booth: compare the photo with the face, read the dates
 * against today, and look the name up on the watch list. Each check has an automation upgrade that
 * can be earned later; once a check is in `automated`, the passport window flags its findings for the
 * player instead of leaving them to spot it. Pure data, no Phaser.
 *
 * To automate a check: `automate(cp.automated, 'photo')`. Nothing else changes.
 */
import { COUNTRIES } from '../data/people';
import { forgeryList, formatDate, type ForgeryKind, type GameDate, type Identity, type Passport } from './papers';

export type CheckId = 'photo' | 'dates' | 'watchList';

export interface ManualCheck {
  id: CheckId;
  label: string;      // what the check is called on the passport window
  manual: string;     // what the player does by hand
  automation: string; // the upgrade that does it for them (design doc: "Manual checks and automation")
}

export const CHECKS: Record<CheckId, ManualCheck> = {
  photo: { id: 'photo', label: 'Photo', manual: 'Look at the face and the photo', automation: 'Photo light box' },
  dates: { id: 'dates', label: 'Dates', manual: 'Read each date against today', automation: 'Date stamp machine' },
  watchList: { id: 'watchList', label: 'Watch list', manual: 'Open the list and read it', automation: 'Ministry telex' },
};
export const CHECK_IDS = Object.keys(CHECKS) as CheckId[];

/** Which checks have been automated (empty at the start of the campaign). */
export type Automation = Set<CheckId>;
export const automate = (a: Automation, id: CheckId) => { a.add(id); };
export const isAutomated = (a: Automation, id: CheckId) => a.has(id);

/** Which check would catch each kind of forgery; null: nothing automates it, the player checks the seal in the terminal's registry. */
export const FORGERY_CHECK: Record<ForgeryKind, CheckId | null> = { photo: 'photo', issued: 'dates', seal: null };

// --- watch list ---------------------------------------------------------------------------------

export interface WatchEntry { name: string; country: string; sex: 'M' | 'F'; reason: string }
export const WATCH_REASONS = ['Wanted for smuggling', 'Army deserter', 'Known agitator', 'Wanted for theft', 'Forger', 'Escaped prisoner'];
export const WATCH_LIST_SIZE = 5;

const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];

/** Today's watch list from the Ministry: a few names, all different. */
export function makeWatchList(r: () => number = Math.random, n = WATCH_LIST_SIZE): WatchEntry[] {
  const out: WatchEntry[] = [];
  for (let tries = 0; out.length < n && tries < n * 10; tries++) {
    const c = pick(r, COUNTRIES), sex: 'M' | 'F' = r() < 0.5 ? 'M' : 'F';
    const name = `${pick(r, sex === 'M' ? c.male : c.female)} ${pick(r, c.surnames)}`;
    if (!out.some(e => e.name === name)) out.push({ name, country: c.id, sex, reason: pick(r, WATCH_REASONS) });
  }
  return out;
}

export const onWatchList = (list: WatchEntry[], p: Passport): WatchEntry | undefined => list.find(e => e.name === p.name);

/** Turn a generated traveller into someone on the list (their papers otherwise stay as they were). */
export function makeWanted(id: Identity, e: WatchEntry): Identity {
  const p = id.passport;
  return { ...id, passport: { ...p, name: e.name, sex: e.sex, country: e.country, seal: p.seal === p.country ? e.country : p.seal } };
}

// --- findings -----------------------------------------------------------------------------------

/** What a check turns up on these papers: a short reason, or null when it is fine. */
export function finding(check: CheckId, id: Identity, today: GameDate, list: WatchEntry[]): string | null {
  const p = id.passport;
  switch (check) {
    case 'photo': return p.photoMatches ? null : 'Photo does not match the holder';
    case 'dates':
      if (p.expires < today) return `Expired on ${formatDate(p.expires)}`;
      if (p.issued > today) return `Issued on ${formatDate(p.issued)}, a date that hasn't come yet`;
      return null;
    case 'watchList': { const e = onWatchList(list, p); return e ? `On the watch list: ${e.reason.toLowerCase()}` : null; }
  }
}

/** Findings of the automated checks only: what the machines flag for the player. */
export function flagged(a: Automation, id: Identity, today: GameDate, list: WatchEntry[]): { check: CheckId; text: string }[] {
  return CHECK_IDS.filter(c => a.has(c)).map(c => ({ check: c, text: finding(c, id, today, list) })).filter((f): f is { check: CheckId; text: string } => f.text !== null);
}

/** Forgeries the inspector can point out: only those an automated check covers (the seal is always the player's to find). */
export function inspectorCanSpot(a: Automation, id: Identity, today: GameDate): string[] {
  return forgeryList(id, today).filter(f => { const c = FORGERY_CHECK[f.kind]; return c !== null && a.has(c); }).map(f => f.text);
}
