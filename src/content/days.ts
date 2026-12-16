import type { DayDef } from './types';
/** Days with something scripted. Day numbers are drafts lined up with the four acts. */
export const DAYS: DayDef[] = [
  { day: 1, title: 'First shift', fixedEvents: ['first-shift'], ruleCards: [] },
  { day: 3, title: 'Forged papers', fixedEvents: ['first-forgery'], ruleCards: [] },
  { day: 6, title: 'The Road', fixedEvents: ['barrier-opens'], ruleCards: [] },
  { day: 8, title: 'Inspection', fixedEvents: ['ministry-inspection'], ruleCards: [] },
  { day: 10, title: 'Heavy traffic', fixedEvents: ['first-truck'], ruleCards: ['search-trucks'] },
  { day: 13, title: 'The Pressure', fixedEvents: ['husher-protest'], ruleCards: [] },
  { day: 15, title: 'Refugees', fixedEvents: ['refugee-wave'], ruleCards: [] },
  { day: 18, title: 'The Syndicate', fixedEvents: ['syndicate-boss'], ruleCards: [] },
  { day: 20, title: 'The bombing', fixedEvents: ['bombing'], ruleCards: [] },
  { day: 23, title: 'Treaty Week', fixedEvents: ['advisers-arrive'], ruleCards: [] },
  { day: 26, title: 'Deportation', fixedEvents: ['mass-deportation'], ruleCards: [] },
  { day: 28, title: 'The truth', fixedEvents: ['bombing-truth'], ruleCards: [] },
  { day: 30, title: 'Treaty Day', fixedEvents: ['treaty-day'], ruleCards: [] },
];
