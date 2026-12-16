/**
 * The checkpoint terminal: the seal registry the player checks passports against, and Ministry files
 * to read. Pure data; `src/ui/terminalMenu.ts` draws it. Add a lore entry to grow the archive.
 */
import { COUNTRIES } from '../data/people';

export interface SealEntry { country: string; name: string; adjective: string; seal: string }
export interface LoreEntry { id: string; title: string; body: string[] }

/** How the registry describes each country's seal (drawn in src/ui/seals.ts). */
export const SEAL_DESCRIPTIONS: Record<string, string> = {
  aldermoor: 'Alder tree over a wavy line',
  rhosenburg: 'Anchor under a five-point star',
  velmark: 'Three-point ducal crown on a bar',
  tarsia: 'Rising sun with seven rays over the horizon',
};

/** One registry line per country that sends travellers. */
export const SEAL_REGISTRY: SealEntry[] = COUNTRIES.map(c => ({
  country: c.id, name: c.name, adjective: c.adjective, seal: SEAL_DESCRIPTIONS[c.id] ?? 'No seal on file',
}));

export const LORE: LoreEntry[] = [
  { id: 'bordertown', title: 'Bordertown crossing', body: [
    'Since the ceasefire, Bordertown is the only open crossing between Rhosenburg and Aldermoor. Across the line, Kestrel\'s Ford is Aldermoor\'s half of the old town, close enough to see from the booth.',
    'Between the two posts lies the Bramble, the scarred forest where the war\'s heaviest fighting happened.',
  ] },
  { id: 'ministry', title: 'The Ministry of Peace', body: [
    'Every border post answers to the Ministry of Peace, and the Ministry answers to the Custodians. Orders arrive by telex and are not to be questioned over an open line.',
    'Directive 14/88: every passport seal is to be compared with the registry held on this terminal. Seals are not to be judged by eye alone.',
  ] },
  { id: 'rhosenburg', title: 'File: Rhosenburg', body: [
    'Our nation. Once a mighty seafaring trading empire; for two hundred years the Custodians have kept the order the Hushers promised would be temporary.',
    'The seal is the anchor of the fleet under the star of the Custodians. Citizens coming home from Aldermoor must still show it.',
  ] },
  { id: 'aldermoor', title: 'File: Republic of Aldermoor', body: [
    'The lost province. A young republic in the highlands, sitting on the coal, timber and ore our factories lack. Its capital is Grauholm. Most traffic through Bordertown comes from there.',
    'Its seal is the alder tree, which grows in wet ground and survives floods: "Alder bends, alder stays." Old paper, hand stamps and clerks\' spelling mistakes are normal on genuine Aldermoor papers.',
    'Forgers in Kestrel\'s Ford copy foreign seals cheaply. An Aldermoor passport stamped with another country\'s emblem is a forgery.',
  ] },
  { id: 'velmark', title: 'File: Grand Duchy of Velmark', body: [
    'The rich foreign power that signed the exclusive resource deal with Aldermoor, the deal that started the Bramble War. Its "buyers" and advisers cross with embassy papers.',
    'Velmarkish papers are thought hard to forge, so forgers favour them.',
  ] },
  { id: 'tarsia', title: 'File: Tarsian Republic', body: [
    'A distant power that backed Rhosenburg through the Bramble War. Its traders and journalists cross freely, but are loyal only to Tarsia.',
    'The Tarsian Republic took the rising sun as its seal after the 1974 revolution. Older Tarsian passports were all recalled in 1979.',
  ] },
  { id: 'forgery', title: 'Bulletin: Spotting forgeries', body: [
    'Compare the photo with the face. Read the issue and expiry dates against today. Look the name up on the watch list.',
    'Then check the seal: the emblem must match the registry entry for the country printed on the passport.',
  ] },
];
