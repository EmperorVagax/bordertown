import type { UpgradeDef } from './types';
/**
 * Automation upgrades (design doc: "Manual checks and automation"). Costs and days are placeholders to
 * tune in playtests. Machines fail during a power cut, and the checks go back to the player's eyes.
 */
export const UPGRADES: UpgradeDef[] = [
  { id: 'photo-lightbox', title: 'Photo light box', cost: 60, minDay: 3, automates: 'photo',
    approval: 'Issued after the first forged passport (day 3)',
    text: 'Lights up the passport photo and flags a face that does not match.' },
  { id: 'date-stamp', title: 'Date stamp machine', cost: 60, minDay: 4, automates: 'dates',
    approval: 'Available once you have run the footpath for a few days (day 4)',
    text: 'Reads every date against today and flags expired or future-dated papers.' },
  { id: 'ministry-telex', title: 'Ministry telex', cost: 90, minDay: 8, automates: 'watchList',
    approval: 'Needs Ministry approval, given after the first inspection (day 8)',
    text: 'Prints the watch list straight into the booth and flags any listed name.' },
];
