/**
 * Who a traveller is and what they carry: a passport and a few items, generated from the data lists
 * in `src/data/people.ts`. Pure data, no Phaser. Extend by adding passport fields, item kinds
 * (ITEM_KINDS) or inspection rules (`inspection.ts`).
 */
import { COUNTRIES, type Country } from '../data/people';

/** Calendar dates as ISO strings (YYYY-MM-DD): they compare correctly as plain strings. */
export type GameDate = string;
export const GAME_DATE: GameDate = '1988-03-12';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '1988-03-12' -> '12 Mar 1988' */
export function formatDate(d: GameDate): string {
  const [y, m, day] = d.split('-').map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}
const iso = (y: number, m: number, d: number): GameDate => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export type Sex = 'M' | 'F';

export interface Passport {
  name: string;          // given name + surname
  sex: Sex;
  heightCm: number;
  photoMatches: boolean; // does the photo actually look like the holder?
  country: string;       // Country.id
  expires: GameDate;
}

/** Every kind of item a traveller can carry. Add new kinds here (`icon` names a drawing in src/ui/itemIcons.ts). */
export const ITEM_KINDS = {
  embassyPapers: { name: 'Embassy papers', blurb: 'A letter of passage stamped by an embassy.', icon: 'papers', color: '#3f9a4a' },
} as const;
export type ItemKind = keyof typeof ITEM_KINDS;
export interface Item { kind: ItemKind }

export interface Identity { passport: Passport; items: Item[] }

export const countryById = (id: string): Country | undefined => COUNTRIES.find(c => c.id === id);

export interface PapersOptions {
  expiredChance: number;   // share of passports that have run out
  photoMismatch: number;   // share whose photo doesn't match the holder
  embassyPapers: number;   // share carrying embassy papers
}
export const DEFAULT_PAPERS: PapersOptions = { expiredChance: 0.2, photoMismatch: 0.1, embassyPapers: 0.25 };

const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];

function pickCountry(r: () => number): Country {
  const total = COUNTRIES.reduce((s, c) => s + c.weight, 0);
  let x = r() * total;
  for (const c of COUNTRIES) { x -= c.weight; if (x < 0) return c; }
  return COUNTRIES[0];
}

/** A random date in [from, to] (inclusive). */
function dateBetween(r: () => number, from: GameDate, to: GameDate): GameDate {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  const t = new Date(a + Math.floor(r() * ((b - a) / 86400000 + 1)) * 86400000);
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Shift an ISO date by whole days. */
export function addDays(d: GameDate, days: number): GameDate {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) + days * 86400000);
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function generateIdentity(r: () => number = Math.random, today: GameDate = GAME_DATE, o: PapersOptions = DEFAULT_PAPERS): Identity {
  const c = pickCountry(r);
  const sex: Sex = r() < 0.5 ? 'M' : 'F';
  const name = `${pick(r, sex === 'M' ? c.male : c.female)} ${pick(r, c.surnames)}`;
  const heightCm = Math.round(sex === 'M' ? 162 + r() * 32 : 150 + r() * 28);
  const expired = r() < o.expiredChance;
  // valid passports run out within the next five years; expired ones ran out up to four years ago
  const expires = expired ? dateBetween(r, addDays(today, -4 * 365), addDays(today, -1)) : dateBetween(r, today, addDays(today, 5 * 365));
  const photoMatches = r() >= o.photoMismatch;
  const items: Item[] = [];
  if (r() < o.embassyPapers) items.push({ kind: 'embassyPapers' });
  return { passport: { name, sex, heightCm, photoMatches, country: c.id, expires }, items };
}
