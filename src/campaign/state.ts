/** One game state store for the campaign: day, funds, meters, unlocks, upgrades. Save/load via local storage. */
export interface CampaignState {
  version: number;
  day: number;
  funds: number;
  meters: Record<string, number>;
  unlocks: string[];
  upgrades: string[];
  brokeDays: number;   // shifts in a row that ended with funds below zero
  lost: string | null; // the lose condition that ended the run, null while it goes on
  ending: string | null; // the ending earned on Treaty Day, null until then
}

export const SAVE_KEY = 'bordertown.campaign';
export const SAVE_VERSION = 1;

export function createState(over: Partial<CampaignState> = {}): CampaignState {
  return { version: SAVE_VERSION, day: 1, funds: 0, meters: {}, unlocks: [], upgrades: [], brokeDays: 0, lost: null, ending: null, ...over };
}

export function addMeter(s: CampaignState, name: string, delta: number, min = 0, max = 100): number {
  const v = Math.min(max, Math.max(min, (s.meters[name] ?? 0) + delta));
  s.meters[name] = v;
  return v;
}
export function unlock(s: CampaignState, id: string): boolean {
  if (s.unlocks.includes(id)) return false;
  s.unlocks.push(id); return true;
}
export function hasUnlock(s: CampaignState, id: string) { return s.unlocks.includes(id); }
/** Buy an upgrade if affordable and not owned. Returns true on success. */
export function buyUpgrade(s: CampaignState, id: string, cost: number): boolean {
  if (s.upgrades.includes(id) || s.funds < cost) return false;
  s.funds -= cost; s.upgrades.push(id); return true;
}

type Store = Pick<Storage, 'getItem' | 'setItem'> | undefined;
const defaultStore = (): Store => globalThis.localStorage;

export function saveState(s: CampaignState, store: Store = defaultStore()) {
  try { store?.setItem(SAVE_KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
}

/** Load a saved state; a missing, corrupt or wrong-version save gives a fresh state. */
export function loadState(store: Store = defaultStore()): CampaignState {
  try {
    const raw = store?.getItem(SAVE_KEY);
    if (!raw) return createState();
    const d = JSON.parse(raw);
    if (!d || d.version !== SAVE_VERSION || !Number.isFinite(d.day) || !Number.isFinite(d.funds)) return createState();
    return createState({
      day: d.day, funds: d.funds,
      meters: d.meters && typeof d.meters === 'object' ? d.meters : {},
      unlocks: Array.isArray(d.unlocks) ? d.unlocks : [],
      upgrades: Array.isArray(d.upgrades) ? d.upgrades : [],
      brokeDays: Number.isFinite(d.brokeDays) ? d.brokeDays : 0,
      lost: typeof d.lost === 'string' ? d.lost : null,
      ending: typeof d.ending === 'string' ? d.ending : null,
    });
  } catch { return createState(); }
}
