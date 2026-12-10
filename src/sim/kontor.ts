/**
 * Hafen-Kontor (0.21.0): state, the Kontor's view of the game state and the
 * Rohstoffbonus. See config/kontor.ts for the idea and the numbers.
 *
 * The Kontor runs on the Manufaktur's engine: `kontorView(s)` is the game
 * state with floors, lift, ship, managers and money swapped for the Kontor's
 * own (reads and writes of those go to `s.kontor`; its money is the
 * Kontor-Kasse in Taler since 0.21.1), everything else – boosts,
 * statistics, rewards – to `s`. Formulas, sim and actions look at
 * `s.werk === 'kontor'` where the Kontor differs: its own numbers, no
 * Manufaktur-only bonuses (lab, cities, treasury), no contracts or records.
 */
import { BALANCE } from '../config/balance';
import { KONTOR_FLOORS, KONTOR_UNLOCK_RUNS, ROHSTOFF } from '../config/kontor';
import { D, Decimal } from '../core/num';
import type { FloorState, GameState, KontorState, Manager } from './types';

const VIEW_KEYS = new Set<PropertyKey>(['floors', 'lift', 'ship', 'managers', 'hires', 'nextManagerId']);
/** Keys of the view that read another key of the Kontor: its money is the Kontor-Kasse (0.21.1). */
const RENAMED: Record<PropertyKey, string> = { money: 'taler' };

export function isKontor(s: GameState): boolean {
  return s.werk === 'kontor';
}

const BASE = Symbol('base');

/** The game state behind a Kontor view (the state itself otherwise). */
export function baseState(s: GameState): GameState {
  return (s as unknown as Record<symbol, GameState | undefined>)[BASE] ?? s;
}

/** The game state as the Kontor's engine sees it (a live view, not a copy). */
export function kontorView(s: GameState): GameState {
  if (s.werk === 'kontor') return s;
  return new Proxy(s, {
    get(target, key) {
      if (key === 'werk') return 'kontor';
      if (key === BASE) return target;
      if (VIEW_KEYS.has(key)) return (target.kontor as unknown as Record<PropertyKey, unknown>)[key];
      if (key in RENAMED) return (target.kontor as unknown as Record<PropertyKey, unknown>)[RENAMED[key]];
      return (target as unknown as Record<PropertyKey, unknown>)[key];
    },
    set(target, key, value) {
      if (key === 'werk' || key === BASE) return true;
      if (VIEW_KEYS.has(key)) (target.kontor as unknown as Record<PropertyKey, unknown>)[key] = value;
      else if (key in RENAMED) (target.kontor as unknown as Record<PropertyKey, unknown>)[RENAMED[key]] = value;
      else (target as unknown as Record<PropertyKey, unknown>)[key] = value;
      return true;
    },
    has(target, key) {
      return key === 'werk' || key in target;
    },
  });
}

export function freshKontorFloors(): FloorState[] {
  return KONTOR_FLOORS.map((_, i) => ({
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

export function freshKontor(managers: Manager[] = [], hires = { floor: 0, lift: 0, ship: 0 }, nextManagerId = 1): KontorState {
  return {
    floors: freshKontorFloors(),
    lift: { level: 1, managerId: null, phase: 'idle', pos: 0, timer: 0, cargo: D(0), request: false, blocked: false, tapBudget: BALANCE.tap.maxPerSecond, rush: 0 },
    ship: { level: 1, managerId: null, vans: [{ phase: 'dock', timer: 0, cargo: D(0) }], depot: D(0), sinceDispatch: 999, request: false, tapBudget: BALANCE.tap.maxPerSecond, rush: 0 },
    managers,
    hires: { ...hires },
    nextManagerId,
    delivered: D(0),
    earned: D(0),
    taler: D(0),
  };
}

/** Opens after the first brand sale (in every city from then on). */
export function kontorUnlocked(s: GameState): boolean {
  return s.prestige.runs >= KONTOR_UNLOCK_RUNS;
}

/**
 * A new run (brand sale): floors, winch and trains start over; managers stay.
 * The ones on floors 2–5 remember their floor and come back when it is
 * rebuilt, as in the Manufaktur.
 */
export function restartKontor(s: GameState): void {
  const k = s.kontor;
  for (const m of k.managers) {
    if (m.assignedTo && m.assignedTo !== 'f0' && m.assignedTo !== 'lift' && m.assignedTo !== 'ship') {
      m.home = m.assignedTo;
      m.assignedTo = null;
    }
    m.skillActive = 0;
    m.skillCooldown = 0;
  }
  const next = freshKontor(k.managers, k.hires, k.nextManagerId);
  for (const m of next.managers) {
    if (m.assignedTo === 'f0') next.floors[0].managerId = m.id;
    else if (m.assignedTo === 'lift') next.lift.managerId = m.id;
    else if (m.assignedTo === 'ship') next.ship.managerId = m.id;
  }
  s.kontor = next;
}

/* ------------------------------------------------------------------------- */
/* Rohstoffbonus                                                               */
/* ------------------------------------------------------------------------- */

/** Level reached with this much delivered (0 below the first threshold). */
export function rohstoffLevelFor(delivered: Decimal): number {
  if (delivered.lt(ROHSTOFF.firstAt)) return 0;
  const n = Math.floor(delivered.div(ROHSTOFF.firstAt).log10() / Math.log10(ROHSTOFF.step) + 1e-9) + 1;
  return Math.min(ROHSTOFF.maxLevel, n);
}

export function rohstoffLevel(s: GameState): number {
  return rohstoffLevelFor(s.kontor.delivered);
}

/** Delivered value needed for level n (n ≥ 1). */
export function rohstoffThreshold(n: number): Decimal {
  return D(ROHSTOFF.firstAt).mul(D(ROHSTOFF.step).pow(n - 1));
}

/** Yield multiplier for every Manufaktur floor. */
export function rohstoffFactor(s: GameState): number {
  return 1 + ROHSTOFF.perLevel * rohstoffLevel(s);
}

/** Progress (0..1) towards the next level, on a log scale like the levels themselves. */
export function rohstoffProgress(s: GameState): number {
  const n = rohstoffLevel(s);
  if (n >= ROHSTOFF.maxLevel) return 1;
  const d = s.kontor.delivered;
  if (d.lte(0)) return 0;
  const from = n === 0 ? 0 : Math.log10(rohstoffThreshold(n).toNumber());
  const to = Math.log10(rohstoffThreshold(n + 1).toNumber());
  const at = d.log10();
  if (n === 0) return Math.max(0, Math.min(1, at / to));
  return Math.max(0, Math.min(1, (at - from) / (to - from)));
}

/**
 * A train's cargo arrived at the Manufaktur: the Taler go to the Kontor-Kasse,
 * the money (Taler × crown bonus) to the player, the goods count for the
 * Rohstoffbonus. `s` may be the Kontor's view or the state.
 */
export function noteDelivery(s: GameState, goods: Decimal, taler: Decimal, money: Decimal): void {
  const b = baseState(s);
  const k = b.kontor;
  k.taler = k.taler.add(taler);
  k.delivered = k.delivered.add(goods);
  k.earned = k.earned.add(money);
  b.money = b.money.add(money);
  b.stats.totalEarned = b.stats.totalEarned.add(money);
  const level = rohstoffLevelFor(k.delivered);
  if (level > b.kontorInfo.bestLevel) b.kontorInfo.bestLevel = level;
}
