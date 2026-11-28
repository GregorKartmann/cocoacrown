/**
 * Filialen: four cities, each with a factory of its own (0.12.0). With the
 * 10th floor standing a new city opens and starts from scratch; cities already
 * opened can be switched to at any time and continue where they were left.
 * Only the city the player is in runs – the others pause. Every city's crowns
 * earn Filialsterne (with the square root); every star ever earned adds
 * income, spent stars buy permanent bonuses. Cities left behind add a small
 * income bonus by how far they were built up (Filialbonus, 0.11.1).
 */
import type { GameState } from '../sim/types';

export type CityId = 'stammhaus' | 'bruessel' | 'zuerich' | 'wien';

export interface City {
  id: CityId;
  name: string;
  crest: string;
  /** Far skyline behind the tower (none for the home town). */
  skyline: string | null;
  /** Pin position on filialen/karte, as a share of width and height (tip of the pin). */
  map: [number, number];
  flavor: string;
}

export const CITIES: City[] = [
  { id: 'stammhaus', name: 'Stammhaus', crest: 'filialen/wappen/stammhaus', skyline: null, map: [0.52, 0.385], flavor: 'Die Heimat der Krone: hier begann alles mit einem Trommelröster.' },
  { id: 'bruessel', name: 'Brüssel', crest: 'filialen/wappen/bruessel', skyline: 'filialen/skyline/bruessel', map: [0.14, 0.43], flavor: 'Pralinen unter den Giebeln der Gildehäuser.' },
  { id: 'zuerich', name: 'Zürich', crest: 'filialen/wappen/zuerich', skyline: 'filialen/skyline/zuerich', map: [0.315, 0.57], flavor: 'Feinste Tafeln am See, die Alpen im Rücken.' },
  { id: 'wien', name: 'Wien', crest: 'filialen/wappen/wien', skyline: 'filialen/skyline/wien', map: [0.835, 0.585], flavor: 'Torten und Kaffeehäuser im Schatten des Doms.' },
];

export const CITY_BY_ID = Object.fromEntries(CITIES.map((c) => [c.id, c])) as Record<CityId, City>;

/** City of the n-th opening in the 0.11 saves (0 = Stammhaus, after Wien again Brüssel); used by migrations. */
export function cityFor(count: number): City {
  return CITIES[count === 0 ? 0 : 1 + ((count - 1) % (CITIES.length - 1))];
}

/** The city the player is in. */
export function currentCity(s: GameState): City {
  return CITY_BY_ID[s.filialen.current] ?? CITIES[0];
}

/** The next city that has not been opened yet, if any. */
export function nextNewCity(s: GameState): City | null {
  return CITIES.find((c) => !s.filialen.opened.includes(c.id)) ?? null;
}

/** Filialen (and their stars) start once the 10th floor was built for the first time. */
export function filialenOpen(s: GameState): boolean {
  return s.stats.maxFloors >= CITIES_UNLOCK_FLOORS || s.filialen.opened.length > 1;
}
const CITIES_UNLOCK_FLOORS = 10;

/** Stars a city's crowns are worth: grows with the square root (2000 crowns → 8 stars). */
export function starsFor(crowns: number): number {
  return Math.floor(Math.sqrt(Math.max(0, crowns) / FILIALE.crownsPerStarSquared) + 1e-9);
}

/** Crowns the current city needs for its next star. */
export function crownsForNextStar(s: GameState): number {
  const n = starsFor(s.prestige.crowns) + 1;
  return Math.ceil(n * n * FILIALE.crownsPerStarSquared);
}

/** Pays out the stars the current city's crowns earned since the last time; returns how many. */
export function syncStars(s: GameState): number {
  if (!filialenOpen(s)) return 0;
  const f = s.filialen;
  const target = starsFor(s.prestige.crowns);
  const given = f.starsGiven[f.current] ?? 0;
  if (target <= given) return 0;
  f.starsGiven[f.current] = target;
  f.stars += target - given;
  f.earned += target - given;
  return target - given;
}

export const FILIALE = {
  /** The 10th floor (index 9) has to stand in the current run. */
  unlockFloor: 9,
  /** Stars of a city = √(crowns / this): 2000 crowns give 8 stars (spent crowns count). */
  crownsPerStarSquared: 31.25,
  /** Income bonus per star ever earned … */
  starIncome: 0.05,
  /** … in full up to this many stars, beyond that it grows with the square root (like the crowns). */
  fullStarsUpTo: 20,
  /** A city left behind adds up to this much income (at Ausbaugrad 100 %), growing with the square of the grade. */
  cityBonusMax: 0.1,
  /** Each floor counts up to this level for the Ausbaugrad. */
  cityLevelCap: 100,
};

export type StarBonusId = 'kronenpraegung' | 'gruenderkapital' | 'belegschaft' | 'lieferflotte' | 'rezeptarchiv';

export interface StarBonus {
  id: StarBonusId;
  name: string;
  icon: string;
  desc: string;
  /** Stars for rank r (index r-1). */
  costs: number[];
  /** Value at rank r (index r-1); 0 at rank 0. */
  values: number[];
  /** Effect text for a value. */
  text: (v: number) => string;
}

const pct = (v: number) => `${Math.round(v * 100)} %`;
const MONEY: Record<number, string> = { 1e6: '1 Mio.', 1e8: '100 Mio.', 1e10: '10 Mrd.', 1e12: '1 Bio.', 1e14: '100 Bio.' };

export const STAR_BONUSES: StarBonus[] = [
  {
    id: 'kronenpraegung',
    name: 'Kronenprägung',
    icon: 'filialen/boni/kronenpraegung',
    desc: 'Jeder Markenverkauf bringt mehr Kronen.',
    costs: [2, 4, 6, 8, 10],
    values: [0.2, 0.4, 0.6, 0.8, 1.0],
    text: (v) => `+${pct(v)} Kronen pro Verkauf`,
  },
  {
    id: 'gruenderkapital',
    name: 'Gründerkapital',
    icon: 'filialen/boni/gruenderkapital',
    desc: 'Startgeld nach jedem Markenverkauf und jeder Eröffnung.',
    costs: [1, 2, 4, 6, 9],
    values: [1e6, 1e8, 1e10, 1e12, 1e14],
    text: (v) => `${MONEY[v] ?? v.toExponential(0)} € Startgeld`,
  },
  {
    id: 'belegschaft',
    name: 'Erfahrene Belegschaft',
    icon: 'filialen/boni/belegschaft',
    desc: 'Die besten Manager ziehen mit in die neue Filiale.',
    costs: [3, 5, 8],
    values: [4, 8, 99],
    text: (v) => (v >= 99 ? 'Alle Manager ziehen mit' : `${v} Manager ziehen mit`),
  },
  {
    id: 'lieferflotte',
    name: 'Lieferflotte',
    icon: 'filialen/boni/lieferflotte',
    desc: 'Aufzug und Lieferwagen laden mehr.',
    costs: [2, 4, 6, 8, 10],
    values: [0.25, 0.5, 0.75, 1, 1.25],
    text: (v) => `+${pct(v)} Ladung für Aufzug und Lieferwagen`,
  },
  {
    id: 'rezeptarchiv',
    name: 'Rezeptarchiv',
    icon: 'filialen/boni/rezeptarchiv',
    desc: 'Ein Teil der Forschung zieht mit um.',
    costs: [3, 5, 8],
    values: [1 / 3, 2 / 3, 1],
    text: (v) => (v >= 1 ? 'Die ganze Forschung bleibt' : `${pct(v)} der Forschung bleiben`),
  },
];
export const STAR_BONUS_BY_ID = Object.fromEntries(STAR_BONUSES.map((b) => [b.id, b])) as Record<StarBonusId, StarBonus>;

export function starRank(s: GameState, id: StarBonusId): number {
  return s.filialen.ranks[id] ?? 0;
}

/** Current value of a star bonus (0 when not bought). */
export function starValue(s: GameState, id: StarBonusId): number {
  const r = starRank(s, id);
  return r > 0 ? STAR_BONUS_BY_ID[id].values[Math.min(r, STAR_BONUS_BY_ID[id].values.length) - 1] : 0;
}

/** Stars for the next rank, or null at the top. */
export function starCost(s: GameState, id: StarBonusId): number | null {
  const b = STAR_BONUS_BY_ID[id];
  const r = starRank(s, id);
  return r < b.costs.length ? b.costs[r] : null;
}

/** Stars that count for income: all up to 20, beyond that with the square root. */
export function bonusStars(earned: number): number {
  const t = FILIALE.fullStarsUpTo;
  return earned <= t ? earned : t * Math.sqrt(earned / t);
}

/** Income factor of all stars ever earned. */
export function starFactor(s: GameState): number {
  return 1 + FILIALE.starIncome * bonusStars(s.filialen.earned);
}

/**
 * Ausbaugrad of the running factory (0..1): every one of the ten floors
 * counts with its level up to 100 – unbuilt floors count 0.
 */
export function cityGrade(s: GameState): number {
  let sum = 0;
  for (const f of s.floors) if (f.unlocked) sum += Math.min(FILIALE.cityLevelCap, f.level);
  return sum / (FILIALE.cityLevelCap * s.floors.length);
}

/** Income share a city left with this Ausbaugrad keeps delivering. */
export function cityBonus(grade: number): number {
  const g = Math.max(0, Math.min(1, grade));
  return FILIALE.cityBonusMax * g * g;
}

/** Income factor of all cities left behind (the current one does not count). */
export function cityFactor(s: GameState): number {
  const here = s.filialen.current;
  let sum = 0;
  for (const c of CITIES) if (c.id !== here) sum += cityBonus(s.filialen.cities[c.id] ?? 0);
  return 1 + sum;
}

/** Capacity factor of lift and vans from the Lieferflotte bonus. */
export function fleetFactor(s: GameState): number {
  return 1 + starValue(s, 'lieferflotte');
}
