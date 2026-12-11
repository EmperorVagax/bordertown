/**
 * Tactics: how units move and react in a fight. Plain data; tune here.
 *
 *   PURSUIT  going after someone with a melee weapon: sprint to close the distance, wind up the
 *            swing while still running, and give up a chase that has gone too far.
 *   STAGGER  what a successful non-lethal hit does to the target for a moment: slows them down and
 *            makes the next hits land more often and count for more.
 */
export const PURSUIT = {
  sprintMul: 1.8,        // x walking speed while closing in (faster than a fleeing traveller's run)
  drawWithin: 4 * 32,    // px: baton comes out when this close
  windUpWithin: 2.4,     // x reach: start winding up the swing while still running in
  giveUpAt: 12 * 32,     // px: an enemy picked by the stance (not ordered) is let go beyond this
};

export const STAGGER = {
  duration: 1.4,         // s
  speedMul: 0.45,        // x speed while staggered
  hitBonus: 0.15,        // + chance to hit a staggered target
  subdualMul: 1.3,       // x resistance filled per hit on a staggered target
};
