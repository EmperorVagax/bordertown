/**
 * The booth conversation, shown beside the passport as a 1980s telex print-out: the inspector's
 * questions and the traveller's answers, in capitals, each line ending STOP.
 * `conversation` is pure and seeded by the traveller (tested); `talkHtml` turns it into markup for the HUD.
 *
 * Answers are flavour with the odd tell: a forger sometimes fumbles a question about their papers,
 * someone with an expired passport may plead about it, and a fleeing migrant sounds desperate.
 * None of it decides anything; the player still judges the papers.
 */
import type { Traveller } from '../sim/checkpoint';
import { countryById, formatDate, type GameDate } from '../sim/papers';

export type Speaker = 'insp' | 'subj';
export interface TalkLine { who: Speaker; text: string }

const hash = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
/** A tiny seeded stream of 0..1 numbers, so the same traveller always says the same things. */
function stream(seed: string) {
  let h = hash(seed) || 1;
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
}
const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];

const PURPOSE: Record<string, readonly string[]> = {
  aldermoor: ['VISITING MY SISTER. THE LINE CUT OUR FAMILY IN TWO', 'WORK AT THE DOCKS. SEASONAL', 'MY SON NEEDS YOUR HOSPITAL', 'TRADE. I SELL TIMBER', 'I HAVE AN AUNT ON THE COAST ROAD', 'A JOB AT THE FACTORY. I HAVE A LETTER'],
  rhosenburg: ['I LIVE HERE. COMING HOME', 'RETURNING FROM FAMILY IN KESTREL\'S FORD', 'BUSINESS IN GRAUHOLM. NOW HOME', 'HOME. FINALLY'],
  velmark: ['BUSINESS. I BUY COAL', 'TRANSIT TO THE PORT', 'ADVISER. THE TREATY TALKS'],
  tarsia: ['TRADE. TEXTILES', 'JOURNALIST. MY PAPER SENT ME', 'VISITING A FRIEND FROM UNIVERSITY'],
};
const STAY = ['THREE DAYS', 'ONE WEEK', 'TWO WEEKS', 'UNTIL THE HARVEST IS IN', 'A MONTH, NO MORE', 'JUST THE WEEKEND'];
const DECLARE = ['NOTHING. CLOTHES ONLY', 'BREAD AND A LITTLE SAUSAGE', 'NOTHING TO DECLARE', 'A RADIO. FOR MY BROTHER', 'BOOKS. NOT POLITICAL'];
/** A forger, asked where the passport was issued, sometimes stumbles. */
const FUMBLE = ['ISSUED? IN... THE CAPITAL. I THINK', 'A FRIEND HELPED ME WITH IT', 'WHY DO YOU ASK ABOUT THE PAPERS', 'IT IS A GOOD PASSPORT. VERY GOOD'];
const EXPIRED_PLEA = ['THE DATE? IT IS STILL GOOD, YES?', 'THE OFFICE WAS CLOSED. I COULD NOT RENEW', 'PLEASE. IT IS ONLY A FEW MONTHS'];
const FLEEING = ['PLEASE. I CANNOT GO BACK', 'THEY WILL ARREST ME IF I RETURN', 'I HAVE NOTHING LEFT THERE. PLEASE'];

/** The whole exchange for one traveller (stable: the same traveller always gets the same lines). */
export function conversation(tr: Traveller, today: GameDate): TalkLine[] {
  const p = tr.identity.passport, r = stream(`${p.name}#${tr.id}`);
  const forged = !p.photoMatches || p.seal !== p.country || p.issued > today;
  const expired = p.expires < today;
  const fleeing = tr.behavior === 'fleeing';
  const home = p.country === 'rhosenburg';
  const lines: TalkLine[] = [];
  const q = (text: string) => lines.push({ who: 'insp', text });
  const a = (text: string) => lines.push({ who: 'subj', text });

  q('PAPERS. STATE YOUR NAME');
  a(p.name.toUpperCase());
  q('PURPOSE OF VISIT');
  a(fleeing ? pick(r, FLEEING) : pick(r, PURPOSE[p.country] ?? PURPOSE.aldermoor));
  if (!home) { q('DURATION OF STAY'); a(fleeing ? 'AS LONG AS YOU WILL LET ME' : pick(r, STAY)); }
  q('WHERE WAS THIS PASSPORT ISSUED');
  const honest = `${(countryById(p.country)?.name ?? p.country).toUpperCase()}. ${formatDate(p.issued).toUpperCase()}`;
  a(forged && r() < 0.5 ? pick(r, FUMBLE) : honest);
  if (expired && r() < 0.5) { q('THIS PASSPORT HAS A DATE ON IT'); a(pick(r, EXPIRED_PLEA)); }
  if (tr.identity.items.some(it => it.kind === 'embassyPapers')) { q('ANY OTHER DOCUMENTS'); a('A LETTER FROM THE EMBASSY. HERE'); }
  q('ANYTHING TO DECLARE');
  a(pick(r, DECLARE));
  return lines;
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** The telex print-out; before the traveller reaches the booth it carries only the header. */
export function talkHtml(tr: Traveller, today: GameDate): string {
  const ref = String(tr.id).padStart(4, '0');
  const head = `<div class="tx-h"><span>TELEX</span><span>BORDERTOWN BORDER POST</span><span>${esc(formatDate(today).toUpperCase())}</span><span>REF ${ref}</span></div>`;
  const atBooth = tr.seen > 0 || tr.stage === 'checking';
  const body = atBooth
    ? conversation(tr, today).map(l => `<div class="tx-l ${l.who}"><span class="tx-w">${l.who === 'insp' ? 'INSP' : 'SUBJ'}&gt;</span> ${esc(l.text)} STOP</div>`).join('') + '<div class="tx-end">+++ END MSG +++</div>'
    : '<div class="tx-l idle">NO TRAFFIC. SUBJECT NOT AT BOOTH STOP</div>';
  return `<div class="tx">${head}${body}</div>`;
}
