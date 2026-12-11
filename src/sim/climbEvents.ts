/**
 * Wall-climbing events (debug-triggered for now). Plain data: add an entry to make a new kind.
 *
 *   people    how many cross (the first one brings the gear)
 *   tool      what is set against the wall
 *   setupT    s the carrier spends placing the ladder / throwing the rope
 *   climbT    s one person takes to get from the foot of the wall to the ground on the far side
 *   upFrac    share of climbT spent climbing up the north face; the rest is going over and dropping down
 *   stagger   s between one person starting up and the next
 *   lift      px a climber is raised above the ground at the top of the wall
 */
export interface ClimbEvent {
  id: string;
  label: string;
  tool: 'ladder' | 'rope';
  people: number;
  setupT: number;
  climbT: number;
  upFrac: number;
  stagger: number;
  lift: number;
}

export const CLIMB_EVENTS = {
  ladder: { id: 'ladder', label: 'Ladder crossing', tool: 'ladder', people: 4, setupT: 1.2, climbT: 2.4, upFrac: 0.6, stagger: 1, lift: 14 },
  rope: { id: 'rope', label: 'Rope climber', tool: 'rope', people: 1, setupT: 1.4, climbT: 4, upFrac: 0.7, stagger: 0, lift: 16 },
} satisfies Record<string, ClimbEvent>;

export type ClimbEventId = keyof typeof CLIMB_EVENTS;
