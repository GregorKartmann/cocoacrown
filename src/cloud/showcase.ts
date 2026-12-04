import { BALANCE } from '../config/balance';
import { CITIES, type CityId } from '../config/filialen';
import type { GameState, ManagerCategory } from '../sim/types';

/**
 * Schaufenster (0.18.0): what friends see when they visit. Only the stations
 * of the current city with level and manager, plus the opened cities; no
 * money, no save, nothing personal.
 */
export interface ShowcaseManager {
  name: string;
  category: ManagerCategory;
  rarity: number;
  /** Portrait variant (ManagerLook.hair). */
  hair: number;
}

export interface ShowcaseStation {
  level: number;
  manager: ShowcaseManager | null;
}

export interface Showcase {
  v: 1;
  city: CityId;
  cities: CityId[];
  /** Built floors, from the ground up. */
  floors: ShowcaseStation[];
  lift: ShowcaseStation;
  ship: ShowcaseStation;
}

export function showcaseOf(s: GameState): Showcase {
  const manager = (id: string | null): ShowcaseManager | null => {
    const m = id ? s.managers.find((x) => x.id === id) : undefined;
    return m ? { name: m.name, category: m.category, rarity: m.rarity, hair: m.look.hair } : null;
  };
  return {
    v: 1,
    city: s.filialen.current,
    cities: [...s.filialen.opened],
    floors: s.floors.filter((f) => f.unlocked).map((f) => ({ level: f.level, manager: manager(f.managerId) })),
    lift: { level: s.lift.level, manager: manager(s.lift.managerId) },
    ship: { level: s.ship.level, manager: manager(s.ship.managerId) },
  };
}

const CITY_IDS = new Set<string>(CITIES.map((c) => c.id));
const CATEGORIES = new Set<string>(['floor', 'lift', 'ship']);
const RARITIES = BALANCE.managers.rarities.length;

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

function parseManager(raw: unknown): ShowcaseManager | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 40) return null;
  if (typeof m.category !== 'string' || !CATEGORIES.has(m.category)) return null;
  if (!isInt(m.rarity, 0, RARITIES - 1) || !isInt(m.hair, 0, 99)) return null;
  return { name: m.name, category: m.category as ManagerCategory, rarity: m.rarity, hair: m.hair };
}

function parseStation(raw: unknown): ShowcaseStation | null {
  if (!raw || typeof raw !== 'object') return null;
  const st = raw as Record<string, unknown>;
  if (!isInt(st.level, 0, 1_000_000)) return null;
  return { level: st.level, manager: parseManager(st.manager) };
}

/** Checks a friend's Schaufenster from the server; anything odd makes it null rather than half shown. */
export function parseShowcase(raw: unknown): Showcase | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1 || typeof o.city !== 'string' || !CITY_IDS.has(o.city)) return null;
  if (!Array.isArray(o.cities) || !Array.isArray(o.floors) || o.floors.length > BALANCE.floors.length) return null;
  const cities = o.cities.filter((c): c is CityId => typeof c === 'string' && CITY_IDS.has(c));
  const floors = o.floors.map(parseStation);
  const lift = parseStation(o.lift);
  const ship = parseStation(o.ship);
  if (floors.some((f) => !f) || !lift || !ship) return null;
  return { v: 1, city: o.city as CityId, cities: [...new Set(cities)], floors: floors as ShowcaseStation[], lift, ship };
}
