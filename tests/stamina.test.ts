import { describe, it, expect } from 'vitest';
import { newStamina, stepStamina, staminaBarAlpha, isDoubleTap, STAMINA } from '../src/sim/stamina';

const run = (s: ReturnType<typeof newStamina>, moving: boolean, secs: number) => { for (let i = 0; i < secs * 60; i++) stepStamina(s, moving, 1 / 60); };

describe('stamina', () => {
  it('drains while sprinting and recovers walking or standing', () => {
    const s = newStamina(); s.sprint = true;
    run(s, true, 2);
    expect(s.value).toBeCloseTo(STAMINA.max - 2 * STAMINA.drain, 0);
    s.sprint = false;
    const v = s.value; run(s, true, 1);
    expect(s.value).toBeCloseTo(v + STAMINA.recoverWalk, 0);
    const w = s.value; run(s, false, 1);
    expect(s.value).toBeCloseTo(w + STAMINA.recoverIdle, 0);
  });
  it('winds at zero, walks, and resumes only once back at the threshold', () => {
    const s = newStamina(); s.sprint = true;
    run(s, true, STAMINA.max / STAMINA.drain + 0.5);
    expect(s.winded).toBe(true);
    expect(stepStamina(s, true, 1 / 60)).toBe(false);
    run(s, true, 1);                                   // 10 recovered: still below resumeAt
    expect(s.winded).toBe(true);
    let n = 0;
    while (s.winded && n++ < 6000) stepStamina(s, true, 1 / 60);
    expect(s.value).toBeGreaterThanOrEqual(STAMINA.resumeAt);
    expect(stepStamina(s, true, 1 / 60)).toBe(true);   // the sprint order was kept
  });
  it('ends the sprint order on arrival', () => {
    const s = newStamina(); s.sprint = true;
    stepStamina(s, false, 1 / 60);
    expect(s.sprint).toBe(false);
  });
  it('never exceeds max', () => { const s = newStamina(); run(s, false, 5); expect(s.value).toBe(s.max); });
  it('bar stays while not full, then fades after full', () => {
    const s = newStamina(); s.value = 50;
    expect(staminaBarAlpha(s, 0)).toBe(1);
    s.value = s.max;
    expect(staminaBarAlpha(s, STAMINA.fadeDelay - 0.01)).toBe(1);
    expect(staminaBarAlpha(s, STAMINA.fadeDelay + STAMINA.fadeTime)).toBe(0);
  });
});

describe('double tap', () => {
  const p = { t: 1000, x: 100, y: 100 };
  it('needs a quick second tap close by', () => {
    expect(isDoubleTap(p, 1000 + STAMINA.doubleTapMs - 10, 105, 100)).toBe(true);
    expect(isDoubleTap(p, 1000 + STAMINA.doubleTapMs + 10, 100, 100)).toBe(false);
    expect(isDoubleTap(p, 1100, 100 + STAMINA.doubleTapPx + 5, 100)).toBe(false);
    expect(isDoubleTap(null, 1100, 100, 100)).toBe(false);
  });
});
