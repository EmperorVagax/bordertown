/**
 * Medals and achievements (design doc idea 16). Each is earned once per campaign and kept in the save
 * as an unlock (`medal:<id>`). The Medals tracker listens on the campaign's event bus, so nothing else
 * calls it. Pure logic, no Phaser or DOM.
 */
import type { EventBus } from './events';
import type { CampaignState } from './state';
import { bribesTaken } from './bribes';

export type MedalId = 'firstPerfect' | 'cleanWeek' | 'smugglerCatch' | 'hotStreak' | 'peacemaker' | 'cleanHands' | 'zeroCasualties' | 'treatySigned';

export const MEDALS: Record<MedalId, { title: string; text: string }> = {
  firstPerfect: { title: 'Perfect Shift', text: 'A whole shift without a single mistake.' },
  cleanWeek: { title: 'Clean Week', text: 'Seven shifts in a row without a mistake.' },
  smugglerCatch: { title: 'Smuggler Catch', text: 'Found contraband hidden in a vehicle.' },
  hotStreak: { title: 'Hot Streak', text: 'Twenty correct calls in a row.' },
  peacemaker: { title: 'Peacemaker', text: 'Ended the campaign with the Fair Border.' },
  cleanHands: { title: 'Clean Hands', text: 'Reached Treaty Day without taking a single bribe.' },
  zeroCasualties: { title: 'Zero Casualties', text: 'Reached Treaty Day without anyone killed at the crossing.' },
  treatySigned: { title: 'Treaty Signed', text: 'Held the post for all thirty days.' },
};
export const MEDAL_IDS = Object.keys(MEDALS) as MedalId[];

export const MEDAL_RULES = { cleanWeek: 7, hotStreak: 20 };

export const hasMedal = (s: CampaignState, id: MedalId) => s.unlocks.includes(`medal:${id}`);
export const medalsOf = (s: CampaignState): MedalId[] => MEDAL_IDS.filter(id => hasMedal(s, id));

/** Award a medal once. True if it is new. */
export function award(s: CampaignState, bus: EventBus, id: MedalId): boolean {
  if (hasMedal(s, id)) return false;
  s.unlocks.push(`medal:${id}`);
  bus.emit('medalAwarded', { id, title: MEDALS[id].title, text: MEDALS[id].text });
  return true;
}

/** Shifts in a row without a mistake (kept in the save). */
export const cleanDays = (s: CampaignState) => s.meters.cleanDays ?? 0;
/** People killed at the crossing this campaign (kept in the save). */
export const kills = (s: CampaignState) => s.meters.kills ?? 0;

/** Wire the medal rules to the bus. Returns a function that stops listening. */
export function trackMedals(s: CampaignState, bus: EventBus): () => void {
  const offs = [
    bus.on('perfectShift', () => award(s, bus, 'firstPerfect')),
    bus.on('streakChanged', e => { if (e.count >= MEDAL_RULES.hotStreak) award(s, bus, 'hotStreak'); }),
    bus.on('contrabandSeized', () => award(s, bus, 'smugglerCatch')),
    bus.on('shiftEnded', ({ report: r }) => {
      const clean = r.processed > 0 && r.mistakes === 0 && !(r.rule?.broken);
      s.meters.cleanDays = clean ? cleanDays(s) + 1 : 0;
      if (cleanDays(s) >= MEDAL_RULES.cleanWeek) award(s, bus, 'cleanWeek');
    }),
    bus.on('campaignWon', e => {
      award(s, bus, 'treatySigned');
      if (e.ending === 'fairBorder') award(s, bus, 'peacemaker');
      if (bribesTaken(s) === 0) award(s, bus, 'cleanHands');
      if (kills(s) === 0) award(s, bus, 'zeroCasualties');
    }),
  ];
  return () => offs.forEach(f => f());
}
