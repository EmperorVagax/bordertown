/**
 * Tactics: how units move and react in a fight. Plain data; tune here.
 *
 *   PURSUIT  going after someone with a melee weapon: sprint to close the distance, wind up the
 *            swing while still running, and give up a chase that has gone too far.
 *   STAGGER  what a hit (baton or bullet) does to the target for a moment: slows them down and
 *            makes the next hits land more often and count for more.
 *   WOUND    the hurt move slower: speed falls with health lost.
 *
 * In lethal mode there is no sprint: rangers and guards follow a moving target at their normal run to
 * keep it in range and in sight, up to PURSUIT.lethalGiveUpAt.
 */
export const PURSUIT = {
  sprintMul: 1.8,        // x walking speed while closing in (faster than a fleeing traveller's run)
  drawWithin: 4 * 32,    // px: baton comes out when this close
  windUpWithin: 2.4,     // x reach: start winding up the swing while still running in
  giveUpAt: 12 * 32,     // px: an enemy picked by the stance (not ordered) is let go beyond this
  lethalGiveUpAt: 16 * 32, // px: the same for guns (they follow at a run, never sprint)
  lethalRepath: 0.4,     // s between path updates while following a moving target with a gun
};

export const STAGGER = {
  duration: 1.4,         // s after a baton hit
  gunshotDuration: 1.0,  // s after a bullet hit that doesn't kill
  speedMul: 0.45,        // x speed while staggered
  hitBonus: 0.15,        // + chance to hit a staggered target
  subdualMul: 1.3,       // x resistance filled per hit on a staggered target
};

export const WOUND = {
  minSpeedMul: 0.4,      // x speed at the edge of death; full speed at full health, in a straight line between
};

/** Speed factor for a unit's health: 1 at full health, down to WOUND.minSpeedMul near zero. */
export const woundMul = (hp: number, maxHp: number): number =>
  maxHp > 0 ? WOUND.minSpeedMul + (1 - WOUND.minSpeedMul) * Math.max(0, Math.min(1, hp / maxHp)) : 1;

/**
 * Guns hit more often up close: a bonus (or penalty) on the weapon's accuracy by distance, as a
 * fraction of the weapon's range. Points are [distance / range, bonus]; straight lines in between,
 * flat beyond the ends. The weapon's own `accuracy` is what it gets at half range.
 */
export const RANGE_ACCURACY: [number, number][] = [[0, 0.3], [0.15, 0.22], [0.5, 0], [1, -0.2]];

/** The accuracy bonus for a shot at `dist` px with a gun of `range` px. */
export function rangeBonus(dist: number, range: number, curve: [number, number][] = RANGE_ACCURACY): number {
  const f = range > 0 ? dist / range : 1;
  if (f <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [f0, b0] = curve[i - 1], [f1, b1] = curve[i];
    if (f <= f1) return b0 + (b1 - b0) * ((f - f0) / (f1 - f0));
  }
  return curve[curve.length - 1][1];
}
