/**
 * The upgrade shop: what can be bought after a shift, why the rest cannot, and which manual checks the
 * owned upgrades automate. Pure logic, no Phaser or DOM.
 */
import { UPGRADES, type AutomatedCheck, type UpgradeDef } from '../content';
import type { CampaignState } from './state';

/** Why an upgrade cannot be bought right now: already owned, not yet on sale, missing a prerequisite, too dear. */
export type UpgradeBlock = 'owned' | 'day' | 'requires' | 'funds';

export function upgradeBlock(u: UpgradeDef, s: CampaignState, funds: number): UpgradeBlock | null {
  if (s.upgrades.includes(u.id)) return 'owned';
  if ((u.minDay ?? 1) > s.day) return 'day';
  const owned = [...s.unlocks, ...s.upgrades];
  if (!(u.requires ?? []).every(r => owned.includes(r))) return 'requires';
  if (funds < u.cost) return 'funds';
  return null;
}

export interface ShopRow { def: UpgradeDef; block: UpgradeBlock | null; note: string }

/** Every upgrade with whether it can be bought and a short line saying why not. */
export function upgradeShop(s: CampaignState, funds: number, list: UpgradeDef[] = UPGRADES): ShopRow[] {
  return list.map(def => {
    const block = upgradeBlock(def, s, funds);
    const note = block === 'owned' ? 'Installed'
      : block === 'day' ? def.approval ?? `Available from day ${def.minDay}`
      : block === 'requires' ? 'Needs an earlier upgrade first'
      : block === 'funds' ? `Needs $${def.cost - funds} more`
      : `$${def.cost}`;
    return { def, block, note };
  });
}

/** The manual checks the owned upgrades take over. */
export function automationFrom(owned: readonly string[], list: UpgradeDef[] = UPGRADES): Set<AutomatedCheck> {
  const out = new Set<AutomatedCheck>();
  for (const u of list) if (u.automates && owned.includes(u.id)) out.add(u.automates);
  return out;
}

/** Events that knock the machines out for the rest of the shift. */
export const OUTAGE_EVENTS = ['power-cut'];
