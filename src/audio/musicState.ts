// Pure music settings (no Phaser), so they can be unit tested and persisted.
export const DEFAULT_VOLUME = 0.4;
const KEY = 'bordertown.music';

export interface MusicState { volume: number; muted: boolean; paused: boolean }

export const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_VOLUME);
export const newMusicState = (): MusicState => ({ volume: DEFAULT_VOLUME, muted: false, paused: false });
/** The volume the speaker should actually get. */
export const effectiveVolume = (s: MusicState) => (s.muted ? 0 : clamp01(s.volume));

export function loadMusicState(store: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): MusicState {
  const s = newMusicState();
  try {
    const raw = store?.getItem(KEY);
    if (raw) { const o = JSON.parse(raw); s.volume = clamp01(o.volume ?? s.volume); s.muted = o.muted === true; }
  } catch { /* corrupt or unavailable storage: use defaults */ }
  return s;
}
export function saveMusicState(s: MusicState, store: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage) {
  try { store?.setItem(KEY, JSON.stringify({ volume: s.volume, muted: s.muted })); } catch { /* ignore */ }
}
