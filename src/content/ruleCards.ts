import type { RuleCardDef } from './types';

/**
 * Daily rule cards: each morning one card changes what counts as correct at the crossing.
 * Days in DAYS[].ruleCards get their card by id; other days draw one at random (see campaign/ruleCards.ts).
 */
export const RULE_CARDS: RuleCardDef[] = [
  { id: 'no-tarsians', title: 'No Tarsians', text: 'Ministry order: no Tarsian citizens cross today. Turn every Tarsian away, whatever their papers say.', rule: { kind: 'refuse', countries: ['tarsia'] } },
  { id: 'no-velmarkish', title: 'No Velmarkish', text: 'Velmark has recalled its envoy from the treaty talks. Turn away every Velmarkish traveller today.', rule: { kind: 'refuse', countries: ['velmark'] } },
  { id: 'tarsian-embassy', title: 'Tarsians need embassy papers', text: 'Tarsian travellers cross today only with embassy papers. Turn away those without.', rule: { kind: 'needItem', item: 'embassyPapers', countries: ['tarsia'] }, minDay: 4 },
  { id: 'velmark-embassy', title: 'Velmarkish need embassy papers', text: 'Velmarkish travellers cross today only with embassy papers. Turn away those without.', rule: { kind: 'needItem', item: 'embassyPapers', countries: ['velmark'] }, minDay: 4 },
  { id: 'search-cars', title: 'Search every car', text: 'A smuggling ring is using private cars. Search every car before it passes.', rule: { kind: 'search', vehicles: ['car'] }, requires: ['traffic:car'] },
  { id: 'search-trucks', title: 'Double inspection on trucks', text: 'No truck passes today without a full search.', rule: { kind: 'search', vehicles: ['truck'] }, requires: ['traffic:truck'] },
  { id: 'search-buses', title: 'Search the buses', text: 'Reports of goods hidden on coaches. Search every bus before it passes.', rule: { kind: 'search', vehicles: ['bus'] }, requires: ['traffic:bus'] },
];
