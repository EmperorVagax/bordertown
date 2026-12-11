/**
 * Name lists and countries for generating travellers. All fictional, in keeping with the backstory:
 * most people come south from the Korvan Union; a few are Aldmeri coming home or are from further off.
 * Add a country by adding an entry here; `weight` sets how often its people turn up at Halvik.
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
    id: 'korvan', name: 'Korvan Union', adjective: 'Korvan', weight: 70,
    male: ['Dmitar', 'Oleg', 'Vasil', 'Teodor', 'Radomir', 'Ilya', 'Bogdan', 'Yuri', 'Stanek', 'Pavel', 'Grigor', 'Lev', 'Mirko', 'Anton', 'Kazimir', 'Fedor'],
    female: ['Irina', 'Vesna', 'Mila', 'Darya', 'Lyuba', 'Katya', 'Zora', 'Nadia', 'Olga', 'Raisa', 'Yelena', 'Tamara', 'Sonja', 'Agata', 'Vera', 'Inessa'],
    surnames: ['Volkar', 'Drevnik', 'Sorokin', 'Malek', 'Petrov', 'Hrabal', 'Zelenko', 'Ostrov', 'Brannik', 'Kovac', 'Lisetsky', 'Morov', 'Tarasenko', 'Vukov', 'Grishin', 'Radek'],
  },
  {
    id: 'aldmere', name: 'Republic of Aldmere', adjective: 'Aldmeri', weight: 15,
    male: ['Edwin', 'Tomas', 'Hugh', 'Marten', 'Corran', 'Alder', 'Bram', 'Neville', 'Osric', 'Piet'],
    female: ['Maren', 'Elsie', 'Rowan', 'Ida', 'Clara', 'Hester', 'Wenna', 'Nell', 'Agnes', 'Liesel'],
    surnames: ['Harrow', 'Fenwick', 'Aldous', 'Brandt', 'Cole', 'Marsh', 'Tolley', 'Wycliff', 'Ashby', 'Penrose'],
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
    surnames: ['Andrakis', 'Morelli', 'Castan', 'Delos', 'Varga', 'Serrat'],
  },
];
