/**
 * What the inspector checks. Each rule looks at a traveller's papers and either passes or gives a
 * reason to deny entry. Add a rule to RULES to make inspections stricter; nothing else changes.
 */
import { formatDate, GAME_DATE, type GameDate, type Identity } from './papers';

export interface Rule {
  id: string;
  /** null when fine, otherwise a short reason shown to the player. */
  check(id: Identity, today: GameDate): string | null;
}

export const RULES: Rule[] = [
  {
    id: 'passportExpired',
    // valid through its expiry date; expired from the day after
    check: (p, today) => (p.passport.expires < today ? `Passport expired on ${formatDate(p.passport.expires)}` : null),
  },
];

export interface Verdict { admit: boolean; reasons: string[] }

export function inspect(id: Identity, today: GameDate = GAME_DATE, rules: Rule[] = RULES): Verdict {
  const reasons = rules.map(r => r.check(id, today)).filter((x): x is string => x !== null);
  return { admit: reasons.length === 0, reasons };
}
