/**
 * Name lists and countries for generating travellers. All fictional, in keeping with the lore:
 * most people cross from Aldermoor into Rhosenburg; some are Rhosenburgers coming home, and a few come
 * from the foreign powers backing each side (Velmark backs Aldermoor, Tarsia backs Rhosenburg).
 * Add a country by adding an entry here; `weight` sets how often its people turn up at Bordertown.
 */
export interface Country {
  id: string;
  name: string;        // as printed on the passport
  adjective: string;
  weight: number;      // relative share of arrivals
  male: string[];
  female: string[];
  surnames: string[];
}

export const COUNTRIES: Country[] = [
  {
    id: 'aldermoor', name: 'Republic of Aldermoor', adjective: 'Aldermoor', weight: 70,
    male: ['Dmitar', 'Oleg', 'Vasil', 'Teodor', 'Radomir', 'Ilya', 'Bogdan', 'Janos', 'Stanek', 'Pavel', 'Grigor', 'Lev', 'Mirko', 'Anton', 'Kazimir', 'Fedor'],
    female: ['Irina', 'Vesna', 'Mila', 'Darya', 'Lyuba', 'Katya', 'Zora', 'Nadia', 'Olga', 'Raisa', 'Yelena', 'Tamara', 'Sonja', 'Agata', 'Vera', 'Ilse'],
    surnames: ['Volkar', 'Drevnik', 'Sorokin', 'Malek', 'Petrov', 'Hrabal', 'Zelenko', 'Ostrov', 'Brannik', 'Kovac', 'Lisetsky', 'Morov', 'Varga', 'Vukov', 'Grishin', 'Radek'],
  },
  {
    id: 'rhosenburg', name: 'Rhosenburg', adjective: 'Rhosenburg', weight: 15,
    male: ['Edwin', 'Tomas', 'Hendrik', 'Marten', 'Joost', 'Willem', 'Bram', 'Evert', 'Klaas', 'Piet'],
    female: ['Maren', 'Elsie', 'Femke', 'Ida', 'Clara', 'Hester', 'Wenna', 'Neeltje', 'Agnes', 'Liesel'],
    surnames: ['Harrow', 'Vos', 'Ruyter', 'Brandt', 'Cole', 'Marsh', 'Haven', 'Zeeman', 'Ashby', 'Penrose'],
  },
  {
    id: 'velmark', name: 'Grand Duchy of Velmark', adjective: 'Velmarkish', weight: 8,
    male: ['Aurel', 'Matthis', 'Sven', 'Egon', 'Lorenz', 'Kasimir'],
    female: ['Annelie', 'Brigit', 'Helka', 'Signe', 'Ottilie', 'Malin'],
    surnames: ['Lindqvar', 'Oberhal', 'Steen', 'Rasmund', 'Falck', 'Vennberg'],
  },
  {
    id: 'tarsia', name: 'Tarsian Republic', adjective: 'Tarsian', weight: 7,
    male: ['Darius', 'Nikos', 'Elian', 'Sandro', 'Ferran', 'Talos'],
    female: ['Ilaria', 'Thea', 'Zenia', 'Calla', 'Marisol', 'Dora'],
    surnames: ['Andrakis', 'Morelli', 'Castan', 'Delos', 'Ferro', 'Serrat'],
  },
];
