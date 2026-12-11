import { describe, it, expect } from 'vitest';
import { PaperChecks, PAPER, type StartPaper } from '../src/audio/paperSound';

function rig() {
  const ends: Array<() => void> = [];
  const log = { starts: 0, stops: 0 };
  const start: StartPaper = (_id, onEnd) => { log.starts++; ends.push(onEnd); return () => { log.stops++; }; };
  return { log, ends, pc: new PaperChecks(start, () => 0.5) };
}

describe('paper rustle during checks', () => {
  it('waits a random delay before the first rustle, not at once', () => {
    const { log, pc } = rig();
    pc.update([1], 0.05);
    expect(log.starts).toBe(0);
    pc.update([1], PAPER.firstDelay[1]);
    expect(log.starts).toBe(1);
  });
  it('does not stack: no second rustle while the first is still playing', () => {
    const { log, pc } = rig();
    pc.update([1], 2);
    for (let i = 0; i < 50; i++) pc.update([1], 1);
    expect(log.starts).toBe(1);
  });
  it('rustles again after a gap once the clip has ended, until the check stops', () => {
    const { log, ends, pc } = rig();
    pc.update([1], 2);
    ends[0]();
    pc.update([1], 0.05);
    expect(log.starts).toBe(1);
    pc.update([1], PAPER.gap[1]);
    expect(log.starts).toBe(2);
  });
  it('cuts the sound cleanly when the check ends, and does not restart it', () => {
    const { log, pc } = rig();
    pc.update([1], 2);
    pc.update([], 0.1);
    expect(log.stops).toBe(1);
    expect(pc.count).toBe(0);
    pc.update([], 5);
    expect(log.starts).toBe(1);
  });
  it('a pending delay is cancelled when the check ends before it fires', () => {
    const { log, pc } = rig();
    pc.update([1], 0.01);
    pc.update([], 0.1);
    pc.update([], 5);
    expect(log.starts).toBe(0);
  });
  it('retries later when nothing could play (muted or audio locked)', () => {
    let ok = false, starts = 0;
    const pc = new PaperChecks(() => { starts++; return ok ? () => {} : null; }, () => 0.5);
    pc.update([1], 2);
    pc.update([1], 0.01);
    expect(starts).toBe(1);
    ok = true;
    pc.update([1], PAPER.gap[1]);
    expect(starts).toBe(2);
  });
  it('keeps separate voices for separate checks and stopAll silences them', () => {
    const { log, pc } = rig();
    pc.update([1, 2], 2);
    expect(log.starts).toBe(2);
    pc.stopAll();
    expect(log.stops).toBe(2);
  });
});

import { PAPER_SPATIAL, PAPER as P } from '../src/audio/paperSound';
import { SPATIAL, shotParams, gainFor } from '../src/audio/spatial';

describe('paper rustle spatial mapping', () => {
  it('is quiet overall and silent a screen-edge away, unlike gunshots', () => {
    expect(P.volume).toBeLessThanOrEqual(0.15);
    expect(shotParams(0, 0, 0, 0, 400, 0.5, PAPER_SPATIAL).gain).toBe(1);
    expect(shotParams(400, 0, 0, 0, 400, 0.5, PAPER_SPATIAL).gain).toBe(0);
    expect(gainFor(0.9)).toBeGreaterThan(0.3); // gunshot mapping unchanged
  });
  it('falls off faster than a gunshot and pans harder', () => {
    for (const d of [0.3, 0.5, 0.7]) expect(gainFor(d, PAPER_SPATIAL)).toBeLessThan(gainFor(d, SPATIAL));
    expect(Math.abs(shotParams(100, 0, 0, 0, 400, 0.5, PAPER_SPATIAL).pan)).toBeGreaterThan(Math.abs(shotParams(100, 0, 0, 0, 400).pan));
  });
});
