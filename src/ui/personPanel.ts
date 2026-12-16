/**
 * The traveller info panel: who someone is, and, once the inspector has looked, what their papers say.
 * `panelRows` is pure (tested); `personHtml` turns it into markup for the HUD.
 */
import { placeInLine, type Checkpoint, type Traveller } from '../sim/checkpoint';
import { countryById, formatDate, ITEM_KINDS, type Identity } from '../sim/papers';
import type { GameDate } from '../sim/papers';
import { itemIcon } from './itemIcons';
import { CHECKS, flagged, onWatchList, type Automation, type WatchEntry } from '../sim/manualChecks';

export interface Row { label: string; value: string; hidden: boolean; flag?: 'bad' | 'good' }

/**
 * Passport lines, all shown at once as soon as the papers are handed over.
 * Photo and dates are the player's to judge (see manualChecks.ts): their rows carry a flag only once
 * that check is automated. The seal is the inspector's own reading and is always flagged.
 */
const FIELDS: { label: string; value: (id: Identity, today: GameDate, auto: Automation) => { value: string; flag?: 'bad' | 'good' } }[] = [
  { label: 'Name', value: id => ({ value: id.passport.name }) },
  { label: 'Sex', value: id => ({ value: id.passport.sex === 'M' ? 'Male' : 'Female' }) },
  { label: 'Height', value: id => ({ value: `${id.passport.heightCm} cm` }) },
  { label: 'Country', value: id => ({ value: countryById(id.passport.country)?.name ?? id.passport.country }) },
  { label: 'Photo', value: (id, _t, auto) => (!auto.has('photo') ? { value: 'Compare it with the face' }
    : id.passport.photoMatches ? { value: 'Light box: matches the holder', flag: 'good' } : { value: 'Light box: does not match', flag: 'bad' }) },
  { label: 'Seal', value: id => (id.passport.seal === id.passport.country
    ? { value: `${countryById(id.passport.seal)?.adjective ?? id.passport.seal} seal`, flag: 'good' }
    : { value: `${countryById(id.passport.seal)?.adjective ?? id.passport.seal} seal: wrong one`, flag: 'bad' }) },
  { label: 'Issued', value: (id, today, auto) => (auto.has('dates') && id.passport.issued > today
    ? { value: `${formatDate(id.passport.issued)} (not yet)`, flag: 'bad' } : { value: formatDate(id.passport.issued) }) },
  { label: 'Expires', value: (id, today, auto) => (auto.has('dates') && id.passport.expires < today
    ? { value: `${formatDate(id.passport.expires)} (expired)`, flag: 'bad' } : { value: formatDate(id.passport.expires) }) },
];

const STEPS = FIELDS.length + 1; // the passport lines, then the items last
const shownSteps = (tr: Traveller) => (tr.seen > 0 ? STEPS : 0); // no slow reveal: everything at once

/** Passport rows: all hidden until the papers are handed over, then all shown. */
export function panelRows(tr: Traveller, today: GameDate, auto: Automation = new Set()): Row[] {
  const shown = shownSteps(tr);
  return FIELDS.map((f, i) => ({ label: f.label, ...f.value(tr.identity, today, auto), hidden: i >= shown }));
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

/** Looks for a drawn face, picked from a name so the same person always looks the same. */
const SKIN = ['#f1c9a0', '#d9a77a', '#b97f55', '#8a5a3a'], HAIR = ['#2b2b2b', '#4a2c1a', '#8a6a3a', '#c9b48a', '#7a2f1a'], SHIRT = ['#556b4a', '#6b4a55', '#3f5a7a', '#7a6a3f', '#5a5a5a'];
const hash = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
export function faceLook(seed: string) {
  const h = hash(seed);
  return { skin: SKIN[h % SKIN.length], hair: HAIR[(h >>> 4) % HAIR.length], shirt: SHIRT[(h >>> 8) % SHIRT.length], wide: ((h >>> 12) & 1) === 1 };
}
/** The face in the passport photo: the holder's own, or (a forgery) somebody else's, which differs in skin and hair. */
export function photoLook(id: Identity) {
  const own = faceLook(id.passport.name);
  if (id.passport.photoMatches) return own;
  const other = faceLook(`${id.passport.name}#photo`);
  const i = SKIN.indexOf(own.skin), j = HAIR.indexOf(own.hair);
  return { ...other, skin: SKIN[(i + 1 + (hash(id.passport.name) >>> 16) % (SKIN.length - 1)) % SKIN.length], hair: HAIR[(j + 1 + (hash(id.passport.name) >>> 20) % (HAIR.length - 1)) % HAIR.length] };
}
const portrait = (look: ReturnType<typeof faceLook>, sex: 'M' | 'F', bg = '#c9d6e3') => {
  const { skin, hair, shirt, wide } = look, rx = wide ? 9 : 8;
  return `<svg viewBox="0 0 40 50" width="100%" height="100%" aria-hidden="true"><rect width="40" height="50" fill="${bg}"/>
    <path d="M4 50c0-12 7-18 16-18s16 6 16 18z" fill="${shirt}"/>
    <ellipse cx="20" cy="21" rx="${rx}" ry="10" fill="${skin}"/><path d="M11 19c0-9 18-9 18 0-4-4-14-4-18 0z" fill="${hair}"/>${sex === 'F' ? `<rect x="10" y="18" width="3" height="14" rx="1.5" fill="${hair}"/><rect x="27" y="18" width="3" height="14" rx="1.5" fill="${hair}"/>` : ''}</svg>`;
};

/** Today's watch list, as the player reads it in the passport window; a listed name is marked only once the telex is in. */
export function watchListHtml(list: WatchEntry[], auto: Automation, holder?: string): string {
  const telex = auto.has('watchList');
  const rows = list.map(e => `<div class="wl-row${telex && e.name === holder ? ' bad' : ''}"><span class="nm">${esc(e.name)}</span><span class="why">${esc(countryById(e.country)?.adjective ?? e.country)} · ${esc(e.reason)}</span></div>`).join('');
  return `<div class="wl"><div class="wl-h">Ministry watch list</div>${rows || '<div class="wl-row">No names today</div>'}</div>`;
}

/** The round seal stamped on the page (the country's cover colour; a forged one carries another country's). */
const sealSvg = (country: string, bad: boolean) => `<svg viewBox="0 0 40 40" width="100%" height="100%" aria-hidden="true">
  <circle cx="20" cy="20" r="17" fill="none" stroke="${coverColor(country)}" stroke-width="2" ${bad ? 'stroke-dasharray="4 2"' : ''}/>
  <circle cx="20" cy="20" r="11" fill="none" stroke="${coverColor(country)}" stroke-width="1"/>
  <path d="M20 11l2.6 6.2 6.4.5-4.9 4.2 1.6 6.3-5.7-3.5-5.7 3.5 1.6-6.3-4.9-4.2 6.4-.5z" fill="${coverColor(country)}"/></svg>`;

/** `status` replaces the foot-crossing line (drivers at the road checkpoint have their own). */
/** The debug answer badge: the right call on these papers (see rightCall in checkpoint.ts). */
export const answerHtml = (a: { admit: boolean; why: string[] }) =>
  `<div class="dbg-answer ${a.admit ? 'good' : 'bad'}">Debug: ${a.admit ? 'ALLOW' : 'DENY'}${a.why.length ? ` · ${a.why.map(esc).join('; ')}` : ''}</div>`;

/** `answer`, when given (debug toggle), shows the right call at the top of the page. */
export function personHtml(cp: Checkpoint, tr: Traveller, status?: { text: string; tone: '' | 'good' | 'bad' }, who = 'traveller', watchOpen = false,
  answer?: { admit: boolean; why: string[] }): string {
  const today = cp.opts.today, auto: Automation = cp.automated ?? new Set(), list = cp.watchList ?? [];
  const checked = tr.seen >= 1;
  const known = tr.seen > 0;
  const pp = tr.identity.passport;
  const title = known ? esc(pp.name) : `Unknown ${who}`;
  const st = status ?? statusText(cp, tr);
  const all = panelRows(tr, today, auto);
  const rowHtml = (r: Row) =>
    `<div class="row${r.hidden ? ' hid' : ''}"><span class="k">${r.label}</span><span class="v ${r.hidden ? '' : r.flag ?? ''}">${r.hidden ? '&nbsp;' : esc(r.value)}</span></div>`;
  const byLabel = (l: string) => all.find(r => r.label === l)!;
  const photo = byLabel('Photo'), seal = byLabel('Seal');
  const countryName = countryById(pp.country)?.name ?? pp.country;
  const hint = tr.awaiting && tr.hint?.length ? `<div class="hint">Inspector: “${tr.hint.map(esc).join('; ')}”</div>` : '';
  // what the automated checks found (nothing until an upgrade is earned)
  const machines = checked ? flagged(auto, tr.identity, today, list).map(f => `<div class="hint mach">${esc(CHECKS[f.check].automation)}: ${esc(f.text)}</div>`).join('') : '';
  const listed = auto.has('watchList') && checked && onWatchList(list, pp);
  const face = known ? `<div class="face"><div class="fl">Holder</div>${portrait(faceLook(pp.name), pp.sex, '#b8c4a8')}</div>` : '';
  const dateCheck = checked && !auto.has('dates') ? `<div class="today">Today: ${formatDate(today)}</div>` : '';
  const wl = known ? `<button type="button" class="wl-btn${watchOpen ? ' on' : ''}${listed ? ' bad' : ''}" data-act="watch" aria-pressed="${watchOpen}">${watchOpen ? 'Hide watch list' : `Watch list (${list.length})`}</button>${watchOpen ? watchListHtml(list, auto, pp.name) : ''}` : '';
  const verdict = tr.reasons.length ? `<div class="verdict bad">${tr.reasons.map(esc).join('<br>')}</div>` : '';
  return `<div class="pp" style="--cover:${coverColor(pp.country)}">
    <div class="cover"><span class="crest">★</span><span class="cn">${known ? esc(countryName) : 'Passport'}</span><span class="pt">PASSPORT</span></div>
    <div class="page">${answer && known ? answerHtml(answer) : ''}
      <div class="top">
        <div class="photo${photo.hidden ? ' hid' : ''}">${photo.hidden ? '' : portrait(photoLook(tr.identity), pp.sex)}</div>${photo.hidden ? '' : face}
        <div class="id"><div class="ttl">${title}</div><div class="st ${st.tone}">${st.text}</div>
          ${[byLabel('Sex'), byLabel('Height'), byLabel('Country')].map(rowHtml).join('')}</div>
      </div>
      <div class="chk ${photo.hidden ? '' : photo.flag ?? ''}">${photo.hidden ? '&nbsp;' : esc('Photo: ' + photo.value)}</div>
      <div class="dates">${dateCheck}${[byLabel('Issued'), byLabel('Expires')].map(rowHtml).join('')}</div>
      <div class="sealrow"><div class="stamp${seal.hidden ? ' hid' : ''}">${seal.hidden ? '' : sealSvg(pp.seal, seal.flag === 'bad')}</div>
        <div class="v ${seal.hidden ? '' : seal.flag ?? ''}">${seal.hidden ? (checked ? '' : known ? 'being read…' : 'not checked yet') : esc(seal.value)}</div></div>
      ${wl}${machines}${hint}${verdict}
    </div></div>`;
}
