/**
 * What the Ministry has currently ordered. The Orders menu lists these and nothing else.
 * Add an entry to grow a list; the menu builds its tabs from `ORDER_TABS`.
 */
export interface OrderEntry {
  id: string;
  title: string;
}

export interface OrderTab {
  id: string;
  label: string;
  /** The line above the entries, naming whose orders these are. */
  intro: string;
  entries: OrderEntry[];
}

export const ORDER_TABS: OrderTab[] = [
  {
    id: 'missions',
    label: 'Missions',
    intro: 'Active missions',
    entries: [{ id: 'survive', title: 'Survive' }],
  },
  {
    id: 'regulations',
    label: 'Regulations',
    intro: 'Active regulations set by the Ministry',
    entries: [{ id: 'validPassport', title: 'Have a valid passport' }],
  },
];
