/**
 * The traveller info panel: who someone is, and, once the inspector has looked, what their papers say.
 * `panelRows` is pure (tested); `personHtml` turns it into markup for the HUD.
 */
import { placeInLine, type Checkpoint, type Traveller } from '../sim/checkpoint';
import { countryById, formatDate, ITEM_KINDS, type Identity } from '../sim/papers';
import type { GameDate } from '../sim/papers';

export interface Row { label: string; value: string; hidden: boolean; flag?: 'bad' | 'good' }

/** Passport lines in the order the inspector reads them; each is revealed as the check gets to it. */
const FIELDS: { label: string; value: (id: Identity, today: GameDate) => { value: string; flag?: 'bad' | 'good' } }[] = [
  { label: 'Name', value: id => ({ value: id.passport.name }) },
  { label: 'Sex', value: id => ({ value: id.passport.sex === 'M' ? 'Male' : 'Female' }) },
  { label: 'Height', value: id => ({ value: `${id.passport.heightCm} cm` }) },
  { label: 'Country', value: id => ({ value: countryById(id.passport.country)?.name ?? id.passport.country }) },
  { label: 'Photo', value: id => (id.passport.photoMatches ? { value: 'Matches the holder', flag: 'good' } : { value: 'Does not match', flag: 'bad' }) },
  { label: 'Expires', value: (id, today) => (id.passport.expires < today
    ? { value: `${formatDate(id.passport.expires)} (expired)`, flag: 'bad' } : { value: formatDate(id.passport.expires) }) },
];

/** Passport rows plus one items row, with everything past what the inspector has seen hidden. */
export function panelRows(tr: Traveller, today: GameDate): Row[] {
  const steps = FIELDS.length + 1;             // the items are looked at last
  const shown = tr.seen >= 1 ? steps : Math.floor(tr.seen * steps);
  const rows: Row[] = FIELDS.map((f, i) => ({ label: f.label, ...f.value(tr.identity, today), hidden: i >= shown }));
  const items = tr.identity.items.map(it => ITEM_KINDS[it.kind].name).join(', ') || 'Nothing of note';
  rows.push({ label: 'Carrying', value: items, hidden: shown < steps });
  return rows;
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
    case 'checking': return { text: `Papers being checked: ${Math.round(tr.seen * 100)}%`, tone: '' };
    case 'leaving': return { text: 'Admitted: walking into Halvik', tone: 'good' };
    case 'turnedBack': return denied ? { text: 'Denied entry: walking back north', tone: 'bad' } : { text: 'Sent back: the booth closed on them', tone: 'bad' };
    case 'gone': return tr.outcome === 'admitted' ? { text: 'Entered Halvik', tone: 'good' } : { text: 'Returned to their own country', tone: 'bad' };
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function personHtml(cp: Checkpoint, tr: Traveller): string {
  const today = cp.opts.today;
  const checked = tr.seen >= 1;
  const known = tr.seen > 0;
  const title = known ? esc(tr.identity.passport.name) : 'Unknown traveller';
  const st = statusText(cp, tr);
  const rows = panelRows(tr, today).map(r =>
    `<div class="row${r.hidden ? ' hid' : ''}"><span class="k">${r.label}</span><span class="v ${r.hidden ? '' : r.flag ?? ''}">${r.hidden ? '&nbsp;' : esc(r.value)}</span></div>`).join('');
  const verdict = tr.reasons.length ? `<div class="verdict bad">${tr.reasons.map(esc).join('<br>')}</div>` : '';
  return `<div class="ttl">${title}</div>
    <div class="st ${st.tone}">${st.text}</div>
    <div class="sec">Passport${checked ? '' : known ? ' · being read' : ' · not checked yet'}</div>
    ${rows}${verdict}`;
}
