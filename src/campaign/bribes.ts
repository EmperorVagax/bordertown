/**
 * Bribe offers and the Integrity meter (design doc idea 19). A traveller slips cash over: taking it pays
 * but drains Integrity; when Integrity is gone the ministry catches you (the Corrupted lose condition).
 * Take enough and never get caught, and Treaty Day ends as the Crooked Commander. Pure logic, no Phaser or DOM.
 */
import type { CampaignState } from './state';

export const BRIBES = {
  eventId: 'bribe-offer',  // the random event that brings an offer
  base: 20,                // $ offered on day 0...
  perDay: 1,               // ...plus this per campaign day
  integrityStart: 100,
  integrityCost: 25,       // Integrity lost per bribe taken: the fourth one gets you caught
  refuseTrust: 2,          // Trust gained for handing it back
  crooked: 3,              // bribes taken (and never caught) for the Crooked Commander ending
};

export const bribeAmount = (day: number) => BRIBES.base + BRIBES.perDay * day;
export const integrity = (s: CampaignState) => s.meters.integrity ?? BRIBES.integrityStart;
export const bribesTaken = (s: CampaignState) => s.meters.bribes ?? 0;

/** Take the bribe: Integrity drops, the count goes up. Returns Integrity left. */
export function takeBribe(s: CampaignState): number {
  s.meters.integrity = Math.max(0, integrity(s) - BRIBES.integrityCost);
  s.meters.bribes = bribesTaken(s) + 1;
  return s.meters.integrity;
}

/** Integrity is gone: the ministry has caught on. */
export const corrupted = (s: CampaignState) => integrity(s) <= 0;
/** Rich on bribes and never caught. */
export const crooked = (s: CampaignState) => !corrupted(s) && bribesTaken(s) >= BRIBES.crooked;
