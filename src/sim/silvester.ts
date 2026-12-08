/**
 * Silvester-Event „Feuerwerk-Werkstatt“ (0.20.0): calendar from 27 December to
 * 6 January, mini factory, Glücksbringer, Funkenmarkt, Zündautomat.
 *
 * Built like the Advent (sim/winter.ts), but on its own state, so the running
 * Advent stays untouched. Dates are read with the local Date getters; the
 * season is the year in which the event starts (27 December).
 */
import { BALANCE } from '../config/balance';
import {
  CHARMS,
  IGNITER,
  SILVESTER_DAYS,
  SILVESTER_MANAGER_NAME,
  SILVESTER_PERK_LABEL,
  SILVESTER_SHOP,
  SILVESTER_START_DAY,
  SILVESTER_STATIONS,
  SILVESTER_VISIBLE_UNTIL,
  type Charm,
  type CharmReward,
  type SilvesterPerk,
  type SilvesterShopItem,
} from '../config/silvester';
import { WINTER_MILESTONE, WINTER_OFFLINE_HOURS, WINTER_OFFLINE_HOURS_PERK } from '../config/winter';
import { grantReward } from './goals';
import type { GameState, Manager, SilvesterState, WinterFloorState } from './types';
import { WINTER_TAP } from './winter';

/* ------------------------------------------------------------------------- */
/* Calendar                                                                    */
/* ------------------------------------------------------------------------- */

export type SilvesterPhase =
  | { kind: 'off' }
  /** Event day `day` (1 = 27 December … 11 = 6 January); earlier Glücksbringer can still be collected. */
  | { kind: 'active'; season: number; day: number; endsAt: number }
  /** 7–10 January: the results stay visible. */
  | { kind: 'ended'; season: number };

export function silvesterPhase(now: number): SilvesterPhase {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  if (m === 11 && day >= SILVESTER_START_DAY) return { kind: 'active', season: y, day: day - SILVESTER_START_DAY + 1, endsAt: silvesterEnd(y) };
  const inJanuary = SILVESTER_DAYS - (31 - SILVESTER_START_DAY + 1);
  if (m === 0 && day <= inJanuary) return { kind: 'active', season: y - 1, day: 31 - SILVESTER_START_DAY + 1 + day, endsAt: silvesterEnd(y - 1) };
  if (m === 0 && day <= SILVESTER_VISIBLE_UNTIL) return { kind: 'ended', season: y - 1 };
  return { kind: 'off' };
}

/** Local midnight that ends the event (start of 7 January after the season). */
export function silvesterEnd(season: number): number {
  return new Date(season, 11, SILVESTER_START_DAY + SILVESTER_DAYS).getTime();
}

/** Calendar date of event day `day`. */
export function charmDate(season: number, day: number): Date {
  return new Date(season, 11, SILVESTER_START_DAY - 1 + day);
}

/** "31.12." for event day 5. */
export function charmDateLabel(day: number): string {
  const d = charmDate(2000, day);
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

export function silvesterRunning(p: SilvesterPhase): boolean {
  return p.kind === 'active';
}

export function silvesterVisible(p: SilvesterPhase): boolean {
  return p.kind !== 'off';
}

/** Milliseconds to local midnight (next Glücksbringer, or the turn of the year on day 5). */
export function msToMidnight(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - now;
}

/* ------------------------------------------------------------------------- */
/* State                                                                       */
/* ------------------------------------------------------------------------- */

function freshStation(i: number): WinterFloorState {
  return { built: i === 0, level: 1, progress: 0, running: false };
}

export function freshSilvester(season = 0): SilvesterState {
  return { season, sparks: 0, earned: 0, stations: SILVESTER_STATIONS.map((_, i) => freshStation(i)), opened: [], claimed: [], shop: {}, shopDay: {}, igniter: 0 };
}

/** A new season starts with a fresh workshop; the Feuerwerksmeisterin and all paid rewards stay. */
export function syncSilvester(s: GameState, p: SilvesterPhase): boolean {
  if (p.kind !== 'active' || s.silvester.season === p.season) return false;
  s.silvester = freshSilvester(p.season);
  return true;
}

/* ------------------------------------------------------------------------- */
/* Perks (from the collected Glücksbringer)                                    */
/* ------------------------------------------------------------------------- */

const CHARM_BY_DAY = new Map(CHARMS.map((c) => [c.day, c]));

export function charm(day: number): Charm | undefined {
  return CHARM_BY_DAY.get(day);
}

export function hasSilvesterPerk(s: GameState, perk: SilvesterPerk): boolean {
  return s.silvester.claimed.some((day) => CHARM_BY_DAY.get(day)?.rewards.some((r) => r.kind === 'perk' && r.perk === perk));
}

const AUTO_PERK: SilvesterPerk[] = ['auto0', 'auto1', 'auto2'];
const BUILD_PERK: (SilvesterPerk | null)[] = [null, 'station1', 'station2'];

export function charmOfPerk(perk: SilvesterPerk): number {
  return CHARMS.find((c) => c.rewards.some((r) => r.kind === 'perk' && r.perk === perk))?.day ?? 0;
}
export const stationBuildDay = (i: number) => (BUILD_PERK[i] ? charmOfPerk(BUILD_PERK[i]!) : 0);
export const stationAutoDay = (i: number) => charmOfPerk(AUTO_PERK[i]);

export function stationAvailable(s: GameState, i: number): boolean {
  const p = BUILD_PERK[i];
  return p === null || hasSilvesterPerk(s, p);
}

export function stationAuto(s: GameState, i: number): boolean {
  return hasSilvesterPerk(s, AUTO_PERK[i]);
}

export function sparkMultiplier(s: GameState): number {
  return 1 + (hasSilvesterPerk(s, 'mehr25') ? 0.25 : 0) + (hasSilvesterPerk(s, 'mehr50') ? 0.5 : 0);
}

/* ------------------------------------------------------------------------- */
/* Feuerwerk-Werkstatt                                                         */
/* ------------------------------------------------------------------------- */

/** Funken of one batch of station i (×2 every 25 levels, like the Advent). */
export function batchSparks(s: GameState, i: number, level = s.silvester.stations[i].level): number {
  const def = SILVESTER_STATIONS[i];
  return Math.round(def.base * level * 2 ** Math.floor(level / WINTER_MILESTONE) * sparkMultiplier(s));
}

export function stationUpgradeCost(s: GameState, i: number): number {
  const def = SILVESTER_STATIONS[i];
  return Math.ceil(def.cost * def.growth ** (s.silvester.stations[i].level - 1));
}

export function igniterTaps(s: GameState): number {
  const lvl = Math.max(0, Math.min(IGNITER.perSecond.length, s.silvester.igniter));
  return lvl > 0 ? IGNITER.perSecond[lvl - 1] : 0;
}

export function igniterPrice(s: GameState): number | null {
  return IGNITER.prices[s.silvester.igniter] ?? null;
}

export function buyIgniter(s: GameState, p: SilvesterPhase): boolean {
  const price = igniterPrice(s);
  if (price === null || !sparkMarketOpen(s, p) || s.silvester.sparks < price) return false;
  s.silvester.sparks -= price;
  s.silvester.igniter += 1;
  return true;
}

/** Funken per second of all built stations if they ran without pause. */
export function sparksPerSecond(s: GameState, autoOnly = false): number {
  const taps = igniterTaps(s) * WINTER_TAP;
  let sum = 0;
  s.silvester.stations.forEach((f, i) => {
    if (!f.built || (autoOnly && !stationAuto(s, i) && taps <= 0)) return;
    sum += batchSparks(s, i) * (1 / SILVESTER_STATIONS[i].cycle + taps);
  });
  return sum;
}

export type SilvesterTap = 'started' | 'boosted' | 'nothing';

export function tapStation(s: GameState, i: number, p: SilvesterPhase): SilvesterTap {
  const f = s.silvester.stations[i];
  if (!silvesterRunning(p) || !f?.built) return 'nothing';
  if (!f.running) {
    f.running = true;
    f.progress = 0;
    return 'started';
  }
  f.progress = Math.min(0.999, f.progress + WINTER_TAP);
  return 'boosted';
}

export interface SilvesterTick {
  sparks: number;
  batches: number[];
}

export function advanceSilvester(s: GameState, seconds: number): SilvesterTick {
  const out: SilvesterTick = { sparks: 0, batches: [0, 0, 0] };
  if (seconds <= 0) return out;
  const taps = igniterTaps(s) * WINTER_TAP;
  s.silvester.stations.forEach((f, i) => {
    if (!f.built) return;
    const auto = stationAuto(s, i) || taps > 0;
    if (!f.running) {
      if (!auto) return;
      f.running = true;
    }
    f.progress += seconds / SILVESTER_STATIONS[i].cycle + seconds * taps;
    if (f.progress < 1) return;
    let n: number;
    if (auto) {
      n = Math.floor(f.progress);
      f.progress -= n;
    } else {
      n = 1;
      f.progress = 0;
      f.running = false;
    }
    out.batches[i] = n;
    out.sparks += n * batchSparks(s, i);
  });
  s.silvester.sparks += out.sparks;
  s.silvester.earned += out.sparks;
  return out;
}

export function upgradeStation(s: GameState, i: number, p: SilvesterPhase): boolean {
  const f = s.silvester.stations[i];
  if (!silvesterRunning(p) || !f?.built) return false;
  const cost = stationUpgradeCost(s, i);
  if (s.silvester.sparks < cost) return false;
  s.silvester.sparks -= cost;
  f.level += 1;
  return true;
}

export function buildStation(s: GameState, i: number, p: SilvesterPhase): boolean {
  const f = s.silvester.stations[i];
  if (!silvesterRunning(p) || !f || f.built || !stationAvailable(s, i)) return false;
  const cost = SILVESTER_STATIONS[i].build;
  if (s.silvester.sparks < cost) return false;
  s.silvester.sparks -= cost;
  f.built = true;
  return true;
}

export function silvesterOfflineHours(s: GameState): number {
  return hasSilvesterPerk(s, 'offline') ? WINTER_OFFLINE_HOURS_PERK : WINTER_OFFLINE_HOURS;
}

/** Credits an absence: only the part inside the season, capped by the event's offline hours. */
export function creditSilvesterAbsence(s: GameState, from: number, to: number): SilvesterTick {
  const empty: SilvesterTick = { sparks: 0, batches: [0, 0, 0] };
  if (!s.silvester.season) return empty;
  const start = new Date(s.silvester.season, 11, SILVESTER_START_DAY).getTime();
  const seconds = Math.min(Math.max(0, Math.min(to, silvesterEnd(s.silvester.season)) - Math.max(from, start)) / 1000, silvesterOfflineHours(s) * 3600);
  return seconds > 0 ? advanceSilvester(s, seconds) : empty;
}

/* ------------------------------------------------------------------------- */
/* Glücksbringer                                                               */
/* ------------------------------------------------------------------------- */

export type CharmState = 'locked' | 'available' | 'open' | 'claimed';

export function charmState(s: GameState, day: number, p: SilvesterPhase): CharmState {
  if (s.silvester.claimed.includes(day)) return 'claimed';
  if (s.silvester.opened.includes(day)) return p.kind === 'active' ? 'open' : 'locked';
  if (p.kind === 'active' && day <= p.day) return 'available';
  return 'locked';
}

export function charmsWaiting(s: GameState, p: SilvesterPhase): number {
  if (p.kind !== 'active' || s.silvester.season !== p.season) return 0;
  let n = 0;
  for (let d = 1; d <= Math.min(p.day, SILVESTER_DAYS); d++) if (!s.silvester.claimed.includes(d)) n++;
  return n;
}

export function openCharm(s: GameState, day: number, p: SilvesterPhase): boolean {
  if (charmState(s, day, p) !== 'available') return false;
  s.silvester.opened.push(day);
  return true;
}

export interface CharmPayout {
  rewards: CharmReward[];
  manager: Manager | null;
}

export function claimCharm(s: GameState, day: number, p: SilvesterPhase): CharmPayout | null {
  if (charmState(s, day, p) !== 'open') return null;
  const c = CHARM_BY_DAY.get(day);
  if (!c) return null;
  s.silvester.claimed.push(day);
  let manager: Manager | null = null;
  for (const r of c.rewards) {
    const m = applyCharmReward(s, r);
    if (m) manager = m;
  }
  return { rewards: c.rewards, manager };
}

function applyCharmReward(s: GameState, r: CharmReward): Manager | null {
  switch (r.kind) {
    case 'stars':
      s.silvester.sparks += r.amount;
      s.silvester.earned += r.amount;
      return null;
    case 'recipePoints':
    case 'managerHireCredit':
    case 'goldenBean':
      grantReward(s, r);
      return null;
    case 'meisterin':
      return grantSilvesterManager(s);
    default:
      return null; // perks are read from the collected Glücksbringer
  }
}

export function isSilvesterManager(m: Pick<Manager, 'name'>): boolean {
  return m.name === SILVESTER_MANAGER_NAME;
}

/**
 * Stella Funkenflug joins the cocoa factory as a legendary lift manager
 * (faster trips). Who already has her gets a free hire instead.
 */
export function grantSilvesterManager(s: GameState): Manager | null {
  if (s.managers.some(isSilvesterManager)) {
    s.rewards.freeHires += 1;
    return null;
  }
  const m: Manager = {
    id: `m${s.nextManagerId++}`,
    name: SILVESTER_MANAGER_NAME,
    category: 'lift',
    rarity: BALANCE.managers.rarities.length - 1,
    bonus: 'speed',
    look: { skin: 0, hair: 0, hairColor: 0, accessory: 0 },
    assignedTo: null,
    home: null,
    skillActive: 0,
    skillCooldown: 0,
  };
  s.managers.push(m);
  s.stats.managersHired += 1;
  return m;
}

/* ------------------------------------------------------------------------- */
/* Funkenmarkt                                                                 */
/* ------------------------------------------------------------------------- */

export function sparkMarketOpen(s: GameState, p: SilvesterPhase): boolean {
  return p.kind === 'active' && hasSilvesterPerk(s, 'markt');
}

export function sparkShopBought(s: GameState, id: SilvesterShopItem['id']): number {
  return s.silvester.shop[id] ?? 0;
}

export function sparkShopPrice(s: GameState, item: SilvesterShopItem): number {
  return Math.round(item.price * item.growth ** sparkShopBought(s, item.id));
}

export type SparkStock = 'available' | 'today' | 'soldOut' | 'closed';

export function sparkShopStock(s: GameState, item: SilvesterShopItem, p: SilvesterPhase): SparkStock {
  if (sparkShopBought(s, item.id) >= item.max) return 'soldOut';
  if (!sparkMarketOpen(s, p)) return 'closed';
  if (p.kind === 'active' && s.silvester.shopDay[item.id] === p.day) return 'today';
  return 'available';
}

export function buySparkItem(s: GameState, id: SilvesterShopItem['id'], p: SilvesterPhase): SilvesterShopItem | null {
  const item = SILVESTER_SHOP.find((x) => x.id === id);
  if (!item || p.kind !== 'active' || sparkShopStock(s, item, p) !== 'available') return null;
  const price = sparkShopPrice(s, item);
  if (s.silvester.sparks < price) return null;
  s.silvester.sparks -= price;
  s.silvester.shop[id] = sparkShopBought(s, id) + 1;
  s.silvester.shopDay[id] = p.day;
  applyCharmReward(s, item.reward);
  return item;
}

/** Extra Funken per collected daily goal (from Silvester until the event ends). */
export function dailyGoalSparks(s: GameState, p: SilvesterPhase): number {
  if (p.kind !== 'active' || s.silvester.season !== p.season || !hasSilvesterPerk(s, 'tagesziele')) return 0;
  return Math.max(150, Math.round((sparksPerSecond(s) * 600) / 50) * 50);
}

export function charmRewardLabel(r: CharmReward): string {
  switch (r.kind) {
    case 'stars':
      return `${r.amount.toLocaleString('de-DE')} Funken`;
    case 'recipePoints':
      return `${r.amount} Rezeptpunkte`;
    case 'goldenBean':
      return r.amount === 1 ? 'Goldene Bohne' : `${r.amount} Goldene Bohnen`;
    case 'managerHireCredit':
      return r.amount === 1 ? 'Manager kostenlos' : `${r.amount} Manager kostenlos`;
    case 'meisterin':
      return SILVESTER_MANAGER_NAME;
    case 'perk':
      return SILVESTER_PERK_LABEL[r.perk];
  }
}
