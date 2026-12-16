import type { EventDef } from './types';

/** Scripted story events, referenced by id from DAYS[].fixedEvents. They always happen on their day. */
export const FIXED_EVENTS: EventDef[] = [
  { id: 'first-shift', title: 'First shift', text: 'You are acting commander of the footpath crossing. Check papers and keep the line moving.', at: 0.05 },
  { id: 'first-forgery', title: 'A forged passport', text: 'Word from the ministry: forged papers are in circulation. Look closely at photos and dates today.', effect: { security: -2 } },
  { id: 'barrier-opens', title: 'The road opens', text: 'The barrier opens for vehicles. The first car is on its way.', effect: { trade: 3 }, at: 0.05 },
  { id: 'ministry-inspection', title: 'Ministry inspection', text: 'An inspector reviews your records. Clean books earn the ministry\'s trust.', effect: { trust: 3 }, at: 0.5 },
  { id: 'first-truck', title: 'First truck', text: 'Trucks and buses now cross. Captain Ilse Varga calls from the Aldermoor gate to introduce herself.', effect: { trade: 3 }, at: 0.05 },
  { id: 'husher-protest', title: 'Protest at the gate', text: 'The Hushers\' heirs march on the crossing. Keep order without breaking heads.', effect: { security: -3, trust: -2 }, at: 0.3 },
  { id: 'refugee-wave', title: 'Refugee wave', text: 'A clash on the Aldermoor side sends a wave of refugees to your gate.', effect: { security: -3, trust: 2 }, at: 0.2 },
  { id: 'syndicate-boss', title: 'The Syndicate boss', text: 'A well-dressed man in a black car crosses for the first time. Everyone knows who he is; nobody says it.', effect: { security: -2 }, at: 0.4 },
  { id: 'bombing', title: 'Bombing nearby', text: 'A bomb goes off in the valley. Both sides blame each other, and the ministry wants answers.', effect: { security: -5, trust: -3 }, at: 0.3 },
  { id: 'advisers-arrive', title: 'Foreign advisers', text: 'Advisers from the foreign backers arrive for the treaty talks. Every mistake will be noticed.', effect: { trade: 2 }, at: 0.2 },
  { id: 'mass-deportation', title: 'Deportation order', text: 'The ministry orders a mass deportation. How you carry it out is up to you.', effect: { trust: -4 }, at: 0.1 },
  { id: 'bombing-truth', title: 'The truth comes out', text: 'Papers leak: the valley bombing was not what either side claimed.', effect: { trust: 3 }, at: 0.3 },
  { id: 'treaty-day', title: 'Treaty Day', text: 'The delegations arrive. Today the treaty is signed, or it is not. Both sides are watching: every choice counts double. This is the last shift.', at: 0.05 },
];

/** Random pool: each day rolls up to 2 of these. `weight` defaults to 1, `minDay` gates early days. */
export const EVENT_POOL: EventDef[] = [
  { id: 'runner', title: 'A runner', text: 'Someone bolts from the queue and runs for the line.', effect: { security: -2 }, weight: 2 },
  { id: 'collapse', title: 'Traveller collapses', text: 'A traveller collapses in the queue. A doctor is called; the line waits.', effect: { trade: -1, trust: 1 } },
  { id: 'bribe-offer', title: 'A bribe', text: 'A traveller slips an envelope across the counter. You hand it back, and note it in the report.', effect: { trust: 1 }, minDay: 3 },
  { id: 'power-cut', title: 'Power cut', text: 'The power is out. Machines are dead; check everything by hand until it comes back.', effect: { trade: -2 }, minDay: 6 },
  { id: 'protest', title: 'Protest at the gate', text: 'A crowd gathers at the gate with banners and whistles.', effect: { security: -2, trust: -1 }, minDay: 8 },
  { id: 'broken-truck', title: 'Broken-down truck', text: 'A truck breaks down in the lane. Towing it costs money and time.', effect: { trade: -2 }, funds: -20, requires: ['traffic:truck'] },
  { id: 'smuggler-tip', title: 'Radio tip-off', text: 'The radio crackles: a smuggler is due at your crossing today. Search carefully.', effect: { security: 2 }, minDay: 4 },
  { id: 'family-reunion', title: 'Family reunion', text: 'A family meets again across the line after years apart. The queue claps.', effect: { trust: 2 } },
];
