import { BALANCE } from '../config/balance';
import { D } from '../core/num';
import { defaultDaily } from './goals';
import { defaultResearch } from './research';
import { freshWinter } from './winter';
import { freshSilvester } from './silvester';
import { freshKontor } from './kontor';
import { defaultContracts } from './contracts';
import { randomSeed } from './rng';
import type { FilialenState, FloorState, GameState, LiftState, PrestigeState, Records, Settings, ShipState } from './types';

/**
 * v2: prestige ("Marke verkaufen"), manager home stations, smooth tap time.
 * v3: floors 6–8, Rezeptlabor (research).
 * v4: Erfolge, Tagesziele mit Serie, Belohnungen (kostenlose Einstellung, Goldene Bohne).
 * v5: Advent-Event „Lebkuchen-Manufaktur“ (winter state), Winterdeko-Einstellung.
 * v6: Lieferverträge (contracts), Kronen-Schatzkammer (prestige.spent/treasury).
 * v7: Etagen 9 und 10 (Skulpturen-Atelier, Schokoladen-Galerie).
 * v8: Meilensteine (stats.records for the Platin/Diamant achievements).
 * v9: Filialen, Meisterrezepte (research.master), more records.
 * v10: Filialbonus (filialen.cities: Ausbaugrad of the cities left behind).
 * v11: own factory per city (filialen.opened/current/saved/starsGiven).
 * v15: Hafen-Kontor (kontor, kontorInfo; only added keys, so the emergency
 *      build 0.20.1 can still read such a save).
 */
export const SAVE_VERSION = 15;

export function defaultSettings(): Settings {
  return { notation: 'short', sound: true, music: true, haptics: true, buyMode: 1, winterDecor: true };
}

export function freshFloors(): FloorState[] {
  return BALANCE.floors.map((_, i) => ({
    unlocked: i === 0,
    level: 1,
    progress: 0,
    running: false,
    buffer: D(0),
    managerId: null,
    stalled: false,
    tapBudget: BALANCE.tap.maxPerSecond,
    rush: 0,
  }));
}

export function freshLift(): LiftState {
  return {
    level: 1,
    managerId: null,
    phase: 'idle',
    pos: 0,
    timer: 0,
    cargo: D(0),
    request: false,
    blocked: false,
    tapBudget: BALANCE.tap.maxPerSecond,
    rush: 0,
  };
}

export function freshShip(): ShipState {
  return {
    level: 1,
    managerId: null,
    vans: [{ phase: 'dock', timer: 0, cargo: D(0) }],
    depot: D(0),
    sinceDispatch: 999,
    request: false,
    tapBudget: BALANCE.tap.maxPerSecond,
    rush: 0,
  };
}

export function defaultRecords(): Records {
  return {
    floorBest: BALANCE.floors.map((_, i) => (i === 0 ? 1 : 0)),
    levelRank: BALANCE.floors.map((_, i) => (i === 0 ? 1 : 0)),
    liftBest: 1,
    shipBest: 1,
    bestIncome: 0,
    flowNow: 0,
    bestFlow: 0,
    bestSale: 0,
    bestFloor8: null,
    contractStreak: 0,
    bestContractStreak: 0,
    customers: [],
    maxStaffed: 0,
    maxCrowns: 0,
    labRanks: 0,
    labBranches: 0,
    treasuryRanks: 0,
  };
}

export function defaultFilialen(): FilialenState {
  return { count: 0, opened: ['stammhaus'], current: 'stammhaus', saved: {}, starsGiven: {}, stars: 0, earned: 0, ranks: {}, startEarned: D(0), cities: {} };
}

export function defaultPrestige(): PrestigeState {
  return { crowns: 0, runs: 0, runStartEarned: D(0), runStartPlay: 0, bestFloor5: null, spent: 0, treasury: {} };
}

export function createGame(now = Date.now(), seed = randomSeed(), settings: Settings = defaultSettings()): GameState {
  return {
    version: SAVE_VERSION,
    createdAt: now,
    lastWallTime: now,
    simTime: 0,
    money: D(BALANCE.startMoney),
    floors: freshFloors(),
    lift: freshLift(),
    ship: freshShip(),
    managers: [],
    hires: { floor: 0, lift: 0, ship: 0 },
    nextManagerId: 1,
    boosts: [],
    golden: { nextIn: BALANCE.golden.firstSpawn, active: null },
    stats: {
      totalEarned: D(0),
      batches: 0,
      liftTrips: 0,
      vanTrips: 0,
      taps: 0,
      goldenCaught: 0,
      skillsUsed: 0,
      managersHired: 0,
      playSeconds: 0,
      offlineSeconds: 0,
      maxFloorLevel: 1,
      maxFloors: 1,
      records: defaultRecords(),
    },
    quest: { index: 0 },
    prestige: defaultPrestige(),
    research: defaultResearch(),
    filialen: defaultFilialen(),
    goals: { claimed: [] },
    rewards: { freeHires: 0, goldenBeans: 0, giftBoosts: 0 },
    daily: defaultDaily(),
    winter: freshWinter(),
    silvester: freshSilvester(),
    kontor: freshKontor(),
    kontorInfo: { seen: false, bestLevel: 0 },
    contracts: defaultContracts(),
    holding: { levels: {}, name: null },
    rng: seed >>> 0,
    settings: { ...settings },
  };
}
