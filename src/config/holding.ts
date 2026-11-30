/**
 * Holding-Stufen (0.16.0): four categories, each levelled together by the
 * members of a holding. Every stage needs a little more of two resources;
 * every level gives all members a small bonus.
 *
 * The stage table is also stored in Supabase (supabase/004_holding_stufen.sql);
 * tests/sql.test.ts checks that both agree.
 */
import type { GameState } from '../sim/types';

export const HOLDING_CATEGORIES = ['produktion', 'logistik', 'vertrieb', 'forschung'] as const;
export type HoldingCategory = (typeof HOLDING_CATEGORIES)[number];

export const HOLDING_RESOURCES = ['anteile', 'manager', 'rezeptpunkte', 'bohnen', 'kronen'] as const;
export type HoldingResource = (typeof HOLDING_RESOURCES)[number];

export const HOLDING_MAX_LEVEL = 10;

/** Round to numbers that read well: whole below 20, steps of 5 below 100, two significant digits above. */
export function nice(x: number): number {
  if (x < 20) return Math.max(1, Math.round(x));
  if (x < 100) return Math.round(x / 5) * 5;
  const p = 10 ** (Math.floor(Math.log10(x)) - 1);
  return Math.round(x / p) * p;
}

const geo = (base: number, growth: number) => (level: number) => nice(base * growth ** (level - 1));
/** Golden beans are rare: none for the first two stages, then a handful. */
const BEANS = [0, 0, 1, 1, 2, 2, 3, 4, 5, 6];
const beans = (level: number) => BEANS[level - 1] ?? 0;

export interface HoldingCategoryDef {
  id: HoldingCategory;
  name: string;
  icon: string;
  /** Bonus per level, as a share (0.02 = 2 %). */
  perLevel: number;
  bonusText: (share: number) => string;
  needs: Partial<Record<HoldingResource, (level: number) => number>>;
}

const pct = (x: number) => `${Math.round(x * 100)} %`;

export const HOLDING_CATEGORY: Record<HoldingCategory, HoldingCategoryDef> = {
  produktion: {
    id: 'produktion',
    name: 'Produktion',
    icon: 'holding/kategorien/produktion',
    perLevel: 0.02,
    bonusText: (x) => `+${pct(x)} Produktionstempo`,
    needs: { anteile: geo(60, 1.55), manager: geo(3, 1.45) },
  },
  logistik: {
    id: 'logistik',
    name: 'Logistik',
    icon: 'holding/kategorien/logistik',
    perLevel: 0.02,
    bonusText: (x) => `+${pct(x)} Ladung für Aufzug und Lieferwagen`,
    needs: { anteile: geo(60, 1.55), bohnen: beans },
  },
  vertrieb: {
    id: 'vertrieb',
    name: 'Vertrieb',
    icon: 'holding/kategorien/vertrieb',
    perLevel: 0.02,
    bonusText: (x) => `+${pct(x)} Verkaufspreis`,
    needs: { anteile: geo(60, 1.55), kronen: geo(20, 1.55) },
  },
  forschung: {
    id: 'forschung',
    name: 'Forschung',
    icon: 'holding/kategorien/forschung',
    perLevel: 0.03,
    bonusText: (x) => `−${pct(x)} Forschungsdauer`,
    needs: { rezeptpunkte: geo(40, 1.55), bohnen: beans },
  },
};

export interface HoldingResourceDef {
  id: HoldingResource;
  name: string;
  /** Singular for counts of one. */
  one: string;
  icon: string;
  /** Most a player can give per resource within 24 hours (also checked by the server). */
  perDay: number;
}

export const HOLDING_RESOURCE: Record<HoldingResource, HoldingResourceDef> = {
  anteile: { id: 'anteile', name: 'Anteile', one: 'Anteil', icon: 'holding/anteile', perDay: 600 },
  manager: { id: 'manager', name: 'Manager-Punkte', one: 'Manager-Punkt', icon: 'oberflaeche/manager', perDay: 40 },
  rezeptpunkte: { id: 'rezeptpunkte', name: 'Rezeptpunkte', one: 'Rezeptpunkt', icon: 'forschung/forschungsmarke', perDay: 800 },
  bohnen: { id: 'bohnen', name: 'Goldene Bohnen', one: 'Goldene Bohne', icon: 'produkte/goldene_kakaobohne', perDay: 10 },
  kronen: { id: 'kronen', name: 'Kronen', one: 'Krone', icon: 'oberflaeche/krone', perDay: 400 },
};

/** A manager is worth this many points by rarity (Gewöhnlich, Selten, Episch, Legendär). */
export const MANAGER_POINTS = [1, 2, 4, 8];

/** One share costs a minute of the player's best income so far, at least of this much per second. */
export const SHARE_MIN_INCOME = 100;
export const SHARE_SECONDS = 60;

/** What stage `level` (1–10) of a category needs; resources with 0 are left out. */
export function stageNeeds(cat: HoldingCategory, level: number): Partial<Record<HoldingResource, number>> {
  const out: Partial<Record<HoldingResource, number>> = {};
  if (level < 1 || level > HOLDING_MAX_LEVEL) return out;
  for (const [res, f] of Object.entries(HOLDING_CATEGORY[cat].needs) as [HoldingResource, (l: number) => number][]) {
    const n = f(level);
    if (n > 0) out[res] = n;
  }
  return out;
}

export type HoldingLevels = Partial<Record<HoldingCategory, number>>;

export function holdingLevel(s: GameState, cat: HoldingCategory): number {
  const l = s.holding?.levels?.[cat] ?? 0;
  return Math.max(0, Math.min(HOLDING_MAX_LEVEL, Math.floor(l)));
}

/** Multiplier from the holding for a category (research: a duration factor below 1). */
export function holdingFactor(s: GameState, cat: HoldingCategory): number {
  const share = HOLDING_CATEGORY[cat].perLevel * holdingLevel(s, cat);
  return cat === 'forschung' ? 1 - share : 1 + share;
}
