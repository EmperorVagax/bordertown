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

/** Cover colour of a country's passport (stable per country, so a wrong seal stands out). */
export const COVER_COLORS: Record<string, string> = { korvan: '#1f4d8f', aldmere: '#7a1f2b', velmark: '#1f6b4a', tarsia: '#6b4a1f' };
export const coverColor = (country: string) => COVER_COLORS[country] ?? '#3a3f4a';

/** A small drawn portrait for the photo box; a mismatching photo is a different face. */
const portrait = (id: Identity) => {
  const p = id.passport, skin = p.photoMatches ? '#d9a77a' : '#b97f55', hair = p.sex === 'F' ? '#4a2c1a' : '#2b2b2b';
  return `<svg viewBox="0 0 40 50" width="100%" height="100%" aria-hidden="true"><rect width="40" height="50" fill="#c9d6e3"/>
    <path d="M4 50c0-12 7-18 16-18s16 6 16 18z" fill="${p.photoMatches ? '#556b4a' : '#6b4a55'}"/>
    <ellipse cx="20" cy="21" rx="8" ry="10" fill="${skin}"/><path d="M11 19c0-9 18-9 18 0-4-4-14-4-18 0z" fill="${hair}"/>${p.sex === 'F' ? `<rect x="10" y="18" width="3" height="14" rx="1.5" fill="${hair}"/><rect x="27" y="18" width="3" height="14" rx="1.5" fill="${hair}"/>` : ''}</svg>`;
};

/** The round seal stamped on the page (the country's cover colour; a forged one carries another country's). */
const sealSvg = (country: string, bad: boolean) => `<svg viewBox="0 0 40 40" width="100%" height="100%" aria-hidden="true">
  <circle cx="20" cy="20" r="17" fill="none" stroke="${coverColor(country)}" stroke-width="2" ${bad ? 'stroke-dasharray="4 2"' : ''}/>
  <circle cx="20" cy="20" r="11" fill="none" stroke="${coverColor(country)}" stroke-width="1"/>
  <path d="M20 11l2.6 6.2 6.4.5-4.9 4.2 1.6 6.3-5.7-3.5-5.7 3.5 1.6-6.3-4.9-4.2 6.4-.5z" fill="${coverColor(country)}"/></svg>`;

/** `status` replaces the foot-crossing line (drivers at the road checkpoint have their own). */
export function personHtml(cp: Checkpoint, tr: Traveller, status?: { text: string; tone: '' | 'good' | 'bad' }, who = 'traveller'): string {
  const today = cp.opts.today;
  const checked = tr.seen >= 1;
  const known = tr.seen > 0;
  const pp = tr.identity.passport;
  const title = known ? esc(pp.name) : `Unknown ${who}`;
  const st = status ?? statusText(cp, tr);
  const all = panelRows(tr, today);
  const rowHtml = (r: Row) =>
    `<div class="row${r.hidden ? ' hid' : ''}"><span class="k">${r.label}</span><span class="v ${r.hidden ? '' : r.flag ?? ''}">${r.hidden ? '&nbsp;' : esc(r.value)}</span></div>`;
  const byLabel = (l: string) => all.find(r => r.label === l)!;
  const photo = byLabel('Photo'), seal = byLabel('Seal');
  const countryName = countryById(pp.country)?.name ?? pp.country;
  const hint = tr.awaiting && tr.hint?.length ? `<div class="hint">Inspector: “${tr.hint.map(esc).join('; ')}”</div>` : '';
  const verdict = tr.reasons.length ? `<div class="verdict bad">${tr.reasons.map(esc).join('<br>')}</div>` : '';
  return `<div class="pp" style="--cover:${coverColor(pp.country)}">
    <div class="cover"><span class="crest">★</span><span class="cn">${known ? esc(countryName) : 'Passport'}</span><span class="pt">PASSPORT</span></div>
    <div class="page">
      <div class="top">
        <div class="photo${photo.hidden ? ' hid' : ''}">${photo.hidden ? '' : portrait(tr.identity)}</div>
        <div class="id"><div class="ttl">${title}</div><div class="st ${st.tone}">${st.text}</div>
          ${[byLabel('Sex'), byLabel('Height'), byLabel('Country')].map(rowHtml).join('')}</div>
      </div>
      <div class="chk ${photo.hidden ? '' : photo.flag ?? ''}">${photo.hidden ? '&nbsp;' : esc('Photo: ' + photo.value)}</div>
      <div class="dates">${[byLabel('Issued'), byLabel('Expires')].map(rowHtml).join('')}</div>
      <div class="sealrow"><div class="stamp${seal.hidden ? ' hid' : ''}">${seal.hidden ? '' : sealSvg(pp.seal, seal.flag === 'bad')}</div>
        <div class="v ${seal.hidden ? '' : seal.flag ?? ''}">${seal.hidden ? (checked ? '' : known ? 'being read…' : 'not checked yet') : esc(seal.value)}</div></div>
      ${hint}${verdict}
    </div></div>`;
}
