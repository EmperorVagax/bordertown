/**
 * The checkpoint terminal: the seal registry the player checks passports against, and Ministry files
 * to read. Pure data; `src/ui/terminalMenu.ts` draws it. Add a lore entry to grow the archive.
 */
import { COUNTRIES } from '../data/people';

export interface SealEntry { country: string; name: string; adjective: string; seal: string }
export interface LoreEntry { id: string; title: string; body: string[] }

/** How the registry describes each country's seal (drawn in src/ui/seals.ts). */
export const SEAL_DESCRIPTIONS: Record<string, string> = {
  korvan: 'Solid five-point star',
  aldmere: 'Fortress tower with an open gate',
  velmark: 'Three-point ducal crown on a bar',
  tarsia: 'Rising sun with seven rays over the horizon',
};

/** One registry line per country that sends travellers. */
export const SEAL_REGISTRY: SealEntry[] = COUNTRIES.map(c => ({
  country: c.id, name: c.name, adjective: c.adjective, seal: SEAL_DESCRIPTIONS[c.id] ?? 'No seal on file',
}));

export const LORE: LoreEntry[] = [
  { id: 'halvik', title: 'Halvik crossing', body: [
    'Halvik sits where the old trade road crosses the border wall. The checkpoint was built in 1961 out of a customs shed and two lengths of rail.',
    'The Ministry calls it a minor crossing. Its commanders tend to get reassigned without notice.',
  ] },
  { id: 'ministry', title: 'The Ministry of Peace', body: [
    'All border posts answer to the Ministry of Peace in the capital. Orders arrive by telex and are not to be questioned over an open line.',
    'Directive 14/88: every passport seal is to be compared with the registry held on this terminal. Seals are not to be judged by eye alone.',
  ] },
  { id: 'korvan', title: 'File: Korvan Union', body: [
    'Our largest neighbour, and most of the traffic through Halvik. Korvan workers cross for the factories and the markets.',
    'Forgers in the Korvan border towns copy foreign seals cheaply. A Korvan passport stamped with another country\'s emblem is a forgery.',
  ] },
  { id: 'aldmere', title: 'File: Republic of Aldmere', body: [
    'A small western republic with an embassy in the capital. Aldmeri travellers often carry embassy papers.',
    'Their seal shows the tower of the Aldmere citadel, which has not fallen in four hundred years, as they will tell you.',
  ] },
  { id: 'velmark', title: 'File: Grand Duchy of Velmark', body: [
    'The Grand Duke still signs every passport law by hand. Velmarkish papers are thought hard to forge, so forgers favour them.',
  ] },
  { id: 'tarsia', title: 'File: Tarsian Republic', body: [
    'The Tarsian Republic took the rising sun as its seal after the 1974 revolution. Older Tarsian passports were all recalled in 1979.',
  ] },
  { id: 'forgery', title: 'Bulletin: Spotting forgeries', body: [
    'Compare the photo with the face. Read the issue and expiry dates against today. Look the name up on the watch list.',
    'Then check the seal: the emblem must match the registry entry for the country printed on the passport.',
  ] },
];
