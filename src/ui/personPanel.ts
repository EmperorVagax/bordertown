/**
 * The traveller info panel: who someone is, and, once the inspector has looked, what their papers say.
 * `panelRows` is pure (tested); `personHtml` turns it into markup for the HUD.
 */
import { placeInLine, type Checkpoint, type Traveller } from '../sim/checkpoint';
import { countryById, formatDate, ITEM_KINDS, type Identity } from '../sim/papers';
import type { GameDate } from '../sim/papers';
import { itemIcon } from './itemIcons';

export interface Row { label: string; value: string; hidden: boolean; flag?: 'bad' | 'good' }

/** Passport lines in the order the inspector reads them; each is revealed as the check gets to it. */
const FIELDS: { label: string; value: (id: Identity, today: GameDate) => { value: string; flag?: 'bad' | 'good' } }[] = [
  { label: 'Name', value: id => ({ value: id.passport.name }) },
  { label: 'Sex', value: id => ({ value: id.passport.sex === 'M' ? 'Male' : 'Female' }) },
  { label: 'Height', value: id => ({ value: `${id.passport.heightCm} cm` }) },
  { label: 'Country', value: id => ({ value: countryById(id.passport.country)?.name ?? id.passport.country }) },
  { label: 'Photo', value: id => (id.passport.photoMatches ? { value: 'Matches the holder', flag: 'good' } : { value: 'Does not match', flag: 'bad' }) },
  { label: 'Seal', value: id => (id.passport.seal === id.passport.country
    ? { value: `${countryById(id.passport.seal)?.adjective ?? id.passport.seal} seal`, flag: 'good' }
    : { value: `${countryById(id.passport.seal)?.adjective ?? id.passport.seal} seal: wrong one`, flag: 'bad' }) },
  { label: 'Issued', value: (id, today) => (id.passport.issued > today
    ? { value: `${formatDate(id.passport.issued)} (not yet)`, flag: 'bad' } : { value: formatDate(id.passport.issued) }) },
  { label: 'Expires', value: (id, today) => (id.passport.expires < today
    ? { value: `${formatDate(id.passport.expires)} (expired)`, flag: 'bad' } : { value: formatDate(id.passport.expires) }) },
];

const STEPS = FIELDS.length + 1; // the passport lines, then the items last
const shownSteps = (tr: Traveller) => (tr.seen >= 1 ? STEPS : Math.floor(tr.seen * STEPS));

/** Passport rows, with everything past what the inspector has read hidden. */
export function panelRows(tr: Traveller, today: GameDate): Row[] {
  const shown = shownSteps(tr);
  return FIELDS.map((f, i) => ({ label: f.label, ...f.value(tr.identity, today), hidden: i >= shown }));
}

/** What they carry, once the inspector has got to it; null while still hidden. */
export function revealedItems(tr: Traveller): { name: string; blurb: string; icon: string; color: string }[] | null {
  if (shownSteps(tr) < STEPS) return null;
  return tr.identity.items.map(it => ({ ...ITEM_KINDS[it.kind] }));
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** One line on where they are in the crossing. */
export function statusText(cp: Checkpoint, tr: Traveller): { text: string; tone: '' | 'good' | 'bad' } {
  const denied = tr.outcome === 'denied';
  switch (tr.stage) {
    case 'queue': {
      const n = placeInLine(cp, tr.id);
      return { text: cp.closed ? `Waiting: the booth is closed (${ordinal(n)} in line)` : `Waiting in line, ${ordinal(n)}`, tone: '' };
    }
    case 'called': return { text: 'Called forward to the booth', tone: '' };
    case 'checking': if (tr.awaiting) return { text: 'Waiting for your decision', tone: '' };
      return { text: `Papers being checked: ${Math.round(tr.seen * 100)}%`, tone: '' };
    case 'leaving': return { text: 'Admitted: walking into Halvik', tone: 'good' };
    case 'turnedBack': return tr.outcome === 'deported' ? { text: 'Deported: walking back north', tone: 'bad' } : denied ? { text: 'Denied entry: walking back north', tone: 'bad' } : { text: 'Sent back: the booth closed on them', tone: 'bad' };
    case 'climbing': return { text: 'Going over the border wall!', tone: 'bad' };
    case 'fleeing': if (tr.outcome === null) return { text: 'Climbed the wall: running for the border!', tone: 'bad' }; return { text: 'Denied entry: running for the border!', tone: 'bad' };
    case 'caught': return { text: 'Denied entry, ran, and was stopped', tone: 'bad' };
    case 'gone': return tr.outcome === 'admitted' ? { text: 'Entered Halvik', tone: 'good' }
      : tr.outcome === 'escaped' ? { text: 'Ran across the border and got away', tone: 'bad' }
      : tr.outcome === 'deported' ? { text: 'Deported to their own country', tone: 'bad' } : { text: 'Returned to their own country', tone: 'bad' };
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** The items window, shown under the passport. */
export function itemsHtml(tr: Traveller): string {
  const items = revealedItems(tr);
  const body = items === null
    ? `<div class="none">${tr.seen > 0 ? 'Not looked at yet' : 'Not checked yet'}</div>`
    : items.length === 0 ? '<div class="none">Nothing of note</div>'
    : items.map(it => `<div class="item"><div class="ico">${itemIcon(it.icon, it.color)}</div><div><div class="nm">${esc(it.name)}</div><div class="bl">${esc(it.blurb)}</div></div></div>`).join('');
  return `<div class="sec">Carrying</div>${body}`;
}

/** `status` replaces the foot-crossing line (drivers at the road checkpoint have their own). */
export function personHtml(cp: Checkpoint, tr: Traveller, status?: { text: string; tone: '' | 'good' | 'bad' }, who = 'traveller'): string {
  const today = cp.opts.today;
  const checked = tr.seen >= 1;
  const known = tr.seen > 0;
  const title = known ? esc(tr.identity.passport.name) : `Unknown ${who}`;
  const st = status ?? statusText(cp, tr);
  const rows = panelRows(tr, today).map(r =>
    `<div class="row${r.hidden ? ' hid' : ''}"><span class="k">${r.label}</span><span class="v ${r.hidden ? '' : r.flag ?? ''}">${r.hidden ? '&nbsp;' : esc(r.value)}</span></div>`).join('');
  const hint = tr.awaiting && tr.hint?.length ? `<div class="hint">Inspector: “${tr.hint.map(esc).join('; ')}”</div>` : '';
  const verdict = tr.reasons.length ? `<div class="verdict bad">${tr.reasons.map(esc).join('<br>')}</div>` : '';
  return `<div class="ttl">${title}</div>
    <div class="st ${st.tone}">${st.text}</div>
    <div class="sec">Passport${checked ? '' : known ? ' · being read' : ' · not checked yet'}</div>
    ${rows}${hint}${verdict}`;
}
