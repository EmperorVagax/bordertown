/**
 * The morning newspaper (design doc idea 23): each morning's front page reports on yesterday's shift.
 * Built only from the end-of-shift report, so it says what the player actually did. Pure logic, no Phaser or DOM.
 */
import type { ShiftReport } from './shift';

export const PAPER_NAME = 'THE VALLEY COURIER';

export interface FrontPage { day: number; headline: string; stories: string[] }

interface Item { score: number; headline: string; story: string }

/** Everything worth printing about a shift, most newsworthy first. */
export function newsItems(r: ShiftReport): Item[] {
  const out: Item[] = [];
  const ch = r.meterChange ?? {};
  if (r.events?.length) out.push({ score: 90, headline: r.events[0].toUpperCase(), story: `At the crossing yesterday: ${r.events.join(', ').toLowerCase()}.` });
  if ((r.bribes?.taken ?? 0) > 0) out.push({ score: (r.integrity ?? 100) <= 50 ? 85 : 40, headline: 'ENVELOPES AT THE BOOTH?', story: 'Travellers whisper that cash changes hands at the Bordertown counter. The ministry says it is looking into it.' });
  if ((ch.security ?? 0) <= -5) out.push({ score: 80, headline: 'SMUGGLERS SLIP PAST BORDERTOWN', story: 'Contraband is turning up in the valley markets, and locals ask who is minding the gate.' });
  if (r.rule && r.rule.broken > 0) out.push({ score: 70, headline: 'COMMANDER IGNORES MINISTRY ORDER', story: `"${r.rule.title}" was broken ${r.rule.broken} time${r.rule.broken > 1 ? 's' : ''} yesterday, the ministry notes.` });
  if (r.perfect) out.push({ score: 65, headline: 'SPOTLESS SHIFT AT BORDERTOWN', story: `Not one mistake in ${r.processed} travellers. The ministry is said to be pleased.` });
  if ((r.bribes?.refused ?? 0) > 0) out.push({ score: 50, headline: 'HONEST OFFICER TURNS DOWN CASH', story: 'A traveller who tried to buy their way across was handed their envelope back.' });
  if (r.closedEarly) out.push({ score: 45, headline: 'CROSSING SHUTS EARLY, QUEUE FUMES', story: 'The Bordertown crossing closed before time yesterday, leaving travellers stranded on the path.' });
  if (r.mistakes >= 3) out.push({ score: 40, headline: 'CHAOS AT THE CHECKPOINT', story: `${r.mistakes} blunders at the booth in one day, by our count.` });
  if ((ch.trade ?? 0) >= 3) out.push({ score: 30, headline: 'TRADE BOOMS ON THE BORDER', story: `${r.admitted} travellers crossed yesterday. Market stalls report a good week.` });
  if (r.processed === 0) out.push({ score: 25, headline: 'BORDERTOWN STANDS STILL', story: 'Nobody crossed the line yesterday. Farmers on both sides wait for news.' });
  out.push({ score: 10, headline: 'ANOTHER DAY ON THE LINE', story: `${r.processed} travellers processed at Bordertown, ${r.denied} turned away.` });
  return out.sort((a, b) => b.score - a.score);
}

/** The front page for the morning after `r`: the top item is the headline, the next two run below it. */
export function frontPage(r: ShiftReport): FrontPage {
  const items = newsItems(r);
  return { day: r.day + 1, headline: items[0].headline, stories: [items[0].story, ...items.slice(1, 3).map(i => i.story)] };
}

/** Lines for the CRT popup: masthead, headline, stories. */
export const pageLines = (p: FrontPage): string[] => [`${PAPER_NAME}, DAY ${p.day}`, p.headline, ...p.stories];
