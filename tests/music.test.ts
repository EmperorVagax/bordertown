import { describe, it, expect } from 'vitest';
import { DEFAULT_VOLUME, clamp01, effectiveVolume, loadMusicState, saveMusicState, newMusicState } from '../src/audio/musicState';

describe('music settings', () => {
  it('has a gentle default volume and clamps to 0..1', () => {
    expect(DEFAULT_VOLUME).toBeGreaterThan(0);
    expect(DEFAULT_VOLUME).toBeLessThanOrEqual(0.5);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(NaN)).toBe(DEFAULT_VOLUME);
  });
  it('mute silences without losing the volume', () => {
    const s = { ...newMusicState(), volume: 0.7, muted: true };
    expect(effectiveVolume(s)).toBe(0);
    expect(effectiveVolume({ ...s, muted: false })).toBe(0.7);
  });
  it('saves and restores volume and mute, and survives bad storage', () => {
    const mem: Record<string, string> = {};
    const store = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; } };
    saveMusicState({ volume: 0.25, muted: true, paused: true }, store);
    expect(loadMusicState(store)).toEqual({ volume: 0.25, muted: true, paused: false });
    expect(loadMusicState({ getItem: () => '{bad' })).toEqual(newMusicState());
  });
});
