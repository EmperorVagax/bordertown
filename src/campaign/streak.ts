/**
 * Combo streaks and the perfect shift (design doc ideas 10 and 11). Each correct call in a row raises a
 * pay multiplier; one mistake resets it. A shift with no mistakes pays a bonus. Pure logic, no Phaser or DOM.
 */
export const STREAK = {
  step: 5,          // correct calls in a row per multiplier level
  perLevel: 0.5,    // multiplier gained per level
  maxMult: 3,       // the multiplier never goes above this
  perfectMin: 5,    // travellers a shift must process to count as perfect
  perfectBonus: 25, // $ for a perfect shift
};

export interface Streak { count: number; best: number; mistakes: number }
export const createStreak = (): Streak => ({ count: 0, best: 0, mistakes: 0 });

/** Pay multiplier for a streak of `count` correct calls: 1, then +0.5 every 5 calls, up to 3. */
export const multiplier = (count: number) => Math.min(STREAK.maxMult, 1 + Math.floor(count / STREAK.step) * STREAK.perLevel);

/** Record one call. Returns the extra pay on `fee` the streak earns (0 for a mistake or no multiplier yet). */
export function recordCall(s: Streak, correct: boolean, fee = 0): number {
  if (!correct) { s.count = 0; s.mistakes++; return 0; }
  s.count++; s.best = Math.max(s.best, s.count);
  return Math.round(fee * (multiplier(s.count) - 1));
}

/** A shift is perfect when it processed enough travellers and made no mistakes. */
export const isPerfect = (processed: number, mistakes: number) => processed >= STREAK.perfectMin && mistakes === 0;
