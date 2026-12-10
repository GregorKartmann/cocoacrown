import { BALANCE } from '../config/balance';
import { HOLDING_CATEGORIES, HOLDING_MAX_LEVEL } from '../config/holding';
import { D, deser, ser } from '../core/num';
import { SAVE_VERSION, defaultFilialen, defaultRecords, defaultSettings } from '../sim/init';
import { MASTER_IDS, type MasterId } from '../config/master';
import { CITIES, STAR_BONUSES, type CityId } from '../config/filialen';
import type { BuyMode, CitySave, ContractOffer, ContractsState, FilialenState, GameState, LiftPhase, Manager, ManagerBonus, ManagerCategory, Records, ResearchState, SilvesterState, StationId, VanPhase, WinterState } from '../sim/types';
import { migrate } from './migrations';
import { RESEARCH_BY_ID, RESEARCH_IDS, type ResearchId } from '../config/research';
import { defaultResearch } from '../sim/research';
import { ACHIEVEMENTS, DAILY_BY_ID } from '../config/goals';
import { localTimeZone } from '../sim/goals';
import { CLICKER, LAST_DOOR, SHOP } from '../config/winter';
import { CUSTOMER_BY_ID, type CustomerId } from '../config/contracts';
import { TREASURY_BY_ID, TREASURY_IDS, type TreasuryId } from '../config/treasury';
import type { GoalReward } from '../config/goals';
import { defaultContracts } from '../sim/contracts';
import { freshWinter } from '../sim/winter';
import { freshSilvester } from '../sim/silvester';
import { IGNITER, SILVESTER_DAYS, SILVESTER_SHOP } from '../config/silvester';
import { KONTOR_FLOORS, ROHSTOFF } from '../config/kontor';
import { freshKontor } from '../sim/kontor';
import type { KontorState } from '../sim/types';

const ACHIEVEMENT_IDS = new Set(ACHIEVEMENTS.map((a) => a.id));
function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
}

export const SAVE_FORMAT = 'cocoa-crown-save';

export interface SaveEnvelope {
  format: typeof SAVE_FORMAT;
  version: number;
  savedAt: number;
  checksum: string;
  data: string;
}

/** FNV-1a 32 bit. Detects truncated or hand-edited saves, not a security measure. */
export function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function toPlain(s: GameState): Record<string, unknown> {
  return {
    ...s,
    money: ser(s.money),
    floors: s.floors.map((f) => ({ ...f, buffer: ser(f.buffer) })),
    lift: { ...s.lift, cargo: ser(s.lift.cargo) },
    ship: { ...s.ship, depot: ser(s.ship.depot), vans: s.ship.vans.map((v) => ({ ...v, cargo: ser(v.cargo) })) },
    stats: {
      ...s.stats,
      totalEarned: ser(s.stats.totalEarned),
      records: { ...s.stats.records, floorBest: [...s.stats.records.floorBest], levelRank: [...s.stats.records.levelRank], customers: [...s.stats.records.customers] },
    },
    managers: s.managers.map((m) => ({ ...m, look: { ...m.look } })),
    boosts: s.boosts.map((b) => ({ ...b })),
    golden: { ...s.golden, active: s.golden.active ? { ...s.golden.active } : null },
    prestige: { ...s.prestige, runStartEarned: ser(s.prestige.runStartEarned), treasury: { ...s.prestige.treasury } },
    contracts: {
      ...s.contracts,
      offers: s.contracts.offers.map((o) => (o ? offerToPlain(o) : null)),
      slotAt: [...s.contracts.slotAt],
      active: s.contracts.active
        ? { ...offerToPlain(s.contracts.active), progress: ser(s.contracts.active.progress), remaining: s.contracts.active.remaining, status: s.contracts.active.status }
        : null,
    },
    research: { ...s.research, ranks: { ...s.research.ranks }, master: { ...s.research.master }, active: s.research.active ? { ...s.research.active } : null },
    filialen: {
      ...s.filialen,
      opened: [...s.filialen.opened],
      ranks: { ...s.filialen.ranks },
      cities: { ...s.filialen.cities },
      starsGiven: { ...s.filialen.starsGiven },
      saved: Object.fromEntries(Object.entries(s.filialen.saved).map(([k, c]) => [k, cityToPlain(c as CitySave)])),
      startEarned: ser(s.filialen.startEarned),
    },
    goals: { claimed: [...s.goals.claimed] },
    rewards: { ...s.rewards },
    holding: { levels: { ...s.holding.levels }, name: s.holding.name },
    daily: {
      ...s.daily,
      goals: s.daily.goals.map((g) => ({ ...g })),
      prevIds: [...s.daily.prevIds],
      floorsDone: [...s.daily.floorsDone],
      stationsTapped: [...s.daily.stationsTapped],
    },
    winter: {
      ...s.winter,
      floors: s.winter.floors.map((f) => ({ ...f })),
      opened: [...s.winter.opened],
      claimed: [...s.winter.claimed],
      shop: { ...s.winter.shop },
      shopDay: { ...s.winter.shopDay },
    },
    kontor: kontorToPlain(s.kontor),
    kontorInfo: { ...s.kontorInfo },
    silvester: {
      ...s.silvester,
      stations: s.silvester.stations.map((f) => ({ ...f })),
      opened: [...s.silvester.opened],
      claimed: [...s.silvester.claimed],
      shop: { ...s.silvester.shop },
      shopDay: { ...s.silvester.shopDay },
    },
  };
}

export function encodeSave(s: GameState, now = Date.now()): SaveEnvelope {
  const data = JSON.stringify(toPlain(s));
  return { format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: now, checksum: checksum(data), data };
}

export class SaveError extends Error {}

export function decodeSave(env: unknown): GameState {
  if (!env || typeof env !== 'object') throw new SaveError('Kein Spielstand gefunden.');
  const e = env as Partial<SaveEnvelope>;
  if (e.format !== SAVE_FORMAT) throw new SaveError('Unbekanntes Dateiformat.');
  if (typeof e.data !== 'string' || typeof e.checksum !== 'string') throw new SaveError('Spielstand unvollständig.');
  if (checksum(e.data) !== e.checksum) throw new SaveError('Prüfsumme stimmt nicht – Spielstand beschädigt.');
  let raw: unknown;
  try {
    raw = JSON.parse(e.data);
  } catch {
    throw new SaveError('Spielstand nicht lesbar.');
  }
  const version = typeof e.version === 'number' ? e.version : 0;
  if (version > SAVE_VERSION) throw new SaveError('Spielstand stammt aus einer neueren Spielversion.');
  const migrated = migrate(raw as Record<string, unknown>, version, SAVE_VERSION);
  return fromPlain(migrated);
}

/* ------------------------------------------------------------------------- */
/* Validation                                                                 */
/* ------------------------------------------------------------------------- */

type Obj = Record<string, unknown>;

function obj(v: unknown, what: string): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new SaveError(`Feld fehlt: ${what}`);
  return v as Obj;
}
function arr(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw new SaveError(`Liste fehlt: ${what}`);
  return v;
}
function num(v: unknown, what: string, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new SaveError(`Ungültiger Wert: ${what}`);
  return Math.min(max, Math.max(min, v));
}
function int(v: unknown, what: string, min: number, max: number): number {
  return Math.round(num(v, what, min, max));
}
/** Lifetime records (0.10.0); anything missing or broken falls back to the defaults. */
function decodeRecords(v: unknown): Records {
  const r = defaultRecords();
  if (!v || typeof v !== 'object' || Array.isArray(v)) return r;
  const o = v as Obj;
  const n = (x: unknown, d: number, max = Number.MAX_SAFE_INTEGER) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(0, x)) : d);
  const levels = (x: unknown, d: number[]) => (Array.isArray(x) ? d.map((dv, i) => Math.round(n(x[i], dv, 1e6))) : d);
  r.floorBest = levels(o.floorBest, r.floorBest);
  r.levelRank = levels(o.levelRank, r.levelRank);
  r.liftBest = Math.round(n(o.liftBest, 1, 1e6));
  r.shipBest = Math.round(n(o.shipBest, 1, 1e6));
  r.bestIncome = n(o.bestIncome, 0, 1e300);
  r.flowNow = n(o.flowNow, 0, 1e9);
  r.bestFlow = n(o.bestFlow, 0, 1e9);
  r.bestSale = Math.round(n(o.bestSale, 0));
  r.bestFloor8 = typeof o.bestFloor8 === 'number' && Number.isFinite(o.bestFloor8) ? Math.max(0, o.bestFloor8) : null;
  r.contractStreak = Math.round(n(o.contractStreak, 0));
  r.bestContractStreak = Math.round(n(o.bestContractStreak, 0));
  r.customers = Array.isArray(o.customers) ? [...new Set(o.customers.filter((c): c is string => typeof c === 'string' && c in CUSTOMER_BY_ID))] : [];
  r.maxStaffed = Math.round(n(o.maxStaffed, 0, 64));
  r.maxCrowns = Math.round(n(o.maxCrowns, 0));
  r.labRanks = Math.round(n(o.labRanks, 0, 1e6));
  r.labBranches = Math.round(n(o.labBranches, 0, 64));
  r.treasuryRanks = Math.round(n(o.treasuryRanks, 0, 1e6));
  return r;
}

function bool(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') throw new SaveError(`Ungültiger Wert: ${what}`);
  return v;
}
function str(v: unknown, what: string): string {
  if (typeof v !== 'string') throw new SaveError(`Ungültiger Text: ${what}`);
  return v;
}
function dec(v: unknown, what: string) {
  try {
    const d = deser(v);
    return d.lt(0) ? deser(0) : d;
  } catch {
    throw new SaveError(`Ungültige Zahl: ${what}`);
  }
}
function oneOf<T extends string>(v: unknown, allowed: readonly T[], what: string): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw new SaveError(`Ungültiger Wert: ${what}`);
  return v as T;
}

const STATIONS: StationId[] = ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'lift', 'ship'];
const CATEGORIES: ManagerCategory[] = ['floor', 'lift', 'ship'];
const BONUSES: ManagerBonus[] = ['speed', 'yield', 'cost', 'capacity', 'price'];
const LIFT_PHASES: LiftPhase[] = ['idle', 'up', 'stop', 'down', 'unload'];
const VAN_PHASES: VanPhase[] = ['dock', 'out', 'back'];

/**
 * The factory of one city: floors, lift, ship and managers (also used for
 * paused cities and, with 5 floors, for the Hafen-Kontor).
 */
function decodeFactory(o: Obj, count: number = BALANCE.floors.length) {
  const floorsRaw = arr(o.floors, 'floors');
  if (floorsRaw.length !== count) throw new SaveError('Etagenzahl passt nicht.');
  const maxLvl = BALANCE.floor.maxLevel;
  const floors = floorsRaw.map((fr, i) => {
    const f = obj(fr, `floors[${i}]`);
    return {
      unlocked: bool(f.unlocked, 'unlocked'),
      level: int(f.level, 'level', 1, maxLvl),
      progress: num(f.progress, 'progress', 0, 1),
      running: bool(f.running, 'running'),
      buffer: dec(f.buffer, 'buffer'),
      managerId: f.managerId === null ? null : str(f.managerId, 'managerId'),
      stalled: bool(f.stalled, 'stalled'),
      tapBudget: num(f.tapBudget ?? BALANCE.tap.maxPerSecond, 'tapBudget', 0, BALANCE.tap.maxPerSecond),
      rush: num(f.rush ?? 0, 'rush', 0, 1e6),
    };
  });
  if (!floors[0].unlocked) floors[0].unlocked = true;

  const l = obj(o.lift, 'lift');
  const lift = {
    level: int(l.level, 'lift.level', 1, BALANCE.lift.maxLevel),
    managerId: l.managerId === null ? null : str(l.managerId, 'lift.managerId'),
    phase: oneOf(l.phase, LIFT_PHASES, 'lift.phase'),
    pos: num(l.pos, 'lift.pos', 0, count),
    timer: num(l.timer, 'lift.timer', 0, 60),
    cargo: dec(l.cargo, 'lift.cargo'),
    request: bool(l.request, 'lift.request'),
    blocked: bool(l.blocked, 'lift.blocked'),
    tapBudget: num(l.tapBudget ?? BALANCE.tap.maxPerSecond, 'lift.tapBudget', 0, BALANCE.tap.maxPerSecond),
    rush: num(l.rush ?? 0, 'lift.rush', 0, 1e6),
  };

  const sh = obj(o.ship, 'ship');
  const ship = {
    level: int(sh.level, 'ship.level', 1, BALANCE.shipping.maxLevel),
    managerId: sh.managerId === null ? null : str(sh.managerId, 'ship.managerId'),
    vans: arr(sh.vans, 'ship.vans').slice(0, BALANCE.shipping.maxVans).map((vr, i) => {
      const v = obj(vr, `van[${i}]`);
      return { phase: oneOf(v.phase, VAN_PHASES, 'van.phase'), timer: num(v.timer, 'van.timer', 0, 600), cargo: dec(v.cargo, 'van.cargo') };
    }),
    depot: dec(sh.depot, 'ship.depot'),
    sinceDispatch: num(sh.sinceDispatch, 'ship.sinceDispatch', 0, 1e6),
    request: bool(sh.request, 'ship.request'),
    tapBudget: num(sh.tapBudget ?? BALANCE.tap.maxPerSecond, 'ship.tapBudget', 0, BALANCE.tap.maxPerSecond),
    rush: num(sh.rush ?? 0, 'ship.rush', 0, 1e6),
  };
  if (!ship.vans.length) ship.vans.push({ phase: 'dock', timer: 0, cargo: dec('0', 'van') });

  const managers: Manager[] = arr(o.managers, 'managers').map((mr, i) => {
    const m = obj(mr, `managers[${i}]`);
    const look = obj(m.look, 'look');
    return {
      id: str(m.id, 'manager.id'),
      name: str(m.name, 'manager.name'),
      category: oneOf(m.category, CATEGORIES, 'manager.category'),
      rarity: int(m.rarity, 'manager.rarity', 0, BALANCE.managers.rarities.length - 1),
      bonus: oneOf(m.bonus, BONUSES, 'manager.bonus'),
      look: { skin: int(look.skin, 'skin', 0, 9), hair: int(look.hair, 'hair', 0, 9), hairColor: int(look.hairColor, 'hairColor', 0, 9), accessory: int(look.accessory, 'acc', 0, 9) },
      assignedTo: m.assignedTo === null ? null : oneOf(m.assignedTo, STATIONS, 'manager.assignedTo'),
      home: m.home === null || m.home === undefined ? null : oneOf(m.home, STATIONS, 'manager.home'),
      skillActive: num(m.skillActive, 'skillActive', 0, 3600),
      skillCooldown: num(m.skillCooldown, 'skillCooldown', 0, 3600),
    };
  });

  return { floors, lift, ship, managers };
}

export function fromPlain(o: Obj): GameState {
  const { floors, lift, ship, managers } = decodeFactory(o);
  const hires = obj(o.hires, 'hires');
  const stats = obj(o.stats, 'stats');
  const golden = obj(o.golden, 'golden');
  const prestige = obj(o.prestige, 'prestige');
  const goalsRaw = obj(o.goals ?? {}, 'goals');
  const rewardsRaw = obj(o.rewards ?? {}, 'rewards');
  const dailyRaw = obj(o.daily ?? {}, 'daily');
  const research = obj(o.research ?? {}, 'research');
  const winterRaw = obj(o.winter ?? {}, 'winter');
  const silvesterRaw = obj(o.silvester ?? {}, 'silvester');
  const ranks = decodeRanks(research.ranks);
  const goldenActive = golden.active === null || golden.active === undefined ? null : obj(golden.active, 'golden.active');
  const settings = obj(o.settings ?? defaultSettings(), 'settings');
  const def = defaultSettings();
  const buyModes: BuyMode[] = [1, 10, 25, 100, 'max'];

  const s: GameState = {
    version: SAVE_VERSION,
    createdAt: num(o.createdAt, 'createdAt', 0),
    lastWallTime: num(o.lastWallTime, 'lastWallTime', 0),
    simTime: num(o.simTime, 'simTime', 0),
    money: dec(o.money, 'money'),
    floors,
    lift,
    ship,
    managers,
    hires: { floor: int(hires.floor, 'hires.floor', 0, 1e6), lift: int(hires.lift, 'hires.lift', 0, 1e6), ship: int(hires.ship, 'hires.ship', 0, 1e6) },
    nextManagerId: int(o.nextManagerId, 'nextManagerId', 1, 1e9),
    boosts: arr(o.boosts, 'boosts').map((br) => {
      const b = obj(br, 'boost');
      return {
        kind: oneOf(b.kind, ['rush', 'express', 'gift'] as const, 'boost.kind'),
        factor: num(b.factor, 'boost.factor', 1, 100),
        remaining: num(b.remaining, 'boost.remaining', 0, 86_400),
        total: num(b.total, 'boost.total', 0, 86_400),
      };
    }),
    golden: {
      nextIn: num(golden.nextIn, 'golden.nextIn', 0, 3600),
      active: goldenActive ? { remaining: num(goldenActive.remaining, 'g.remaining', 0, 60), seed: num(goldenActive.seed, 'g.seed', 0) } : null,
    },
    stats: {
      totalEarned: dec(stats.totalEarned, 'totalEarned'),
      batches: int(stats.batches, 'batches', 0, Number.MAX_SAFE_INTEGER),
      liftTrips: int(stats.liftTrips, 'liftTrips', 0, Number.MAX_SAFE_INTEGER),
      vanTrips: int(stats.vanTrips, 'vanTrips', 0, Number.MAX_SAFE_INTEGER),
      taps: int(stats.taps, 'taps', 0, Number.MAX_SAFE_INTEGER),
      goldenCaught: int(stats.goldenCaught, 'goldenCaught', 0, Number.MAX_SAFE_INTEGER),
      skillsUsed: int(stats.skillsUsed, 'skillsUsed', 0, Number.MAX_SAFE_INTEGER),
      managersHired: int(stats.managersHired, 'managersHired', 0, Number.MAX_SAFE_INTEGER),
      playSeconds: num(stats.playSeconds, 'playSeconds', 0),
      offlineSeconds: num(stats.offlineSeconds, 'offlineSeconds', 0),
      maxFloorLevel: int(stats.maxFloorLevel ?? 1, 'maxFloorLevel', 1, 1e6),
      maxFloors: int(stats.maxFloors ?? 1, 'maxFloors', 1, 64),
      records: decodeRecords(stats.records),
    },
    quest: { index: int(obj(o.quest, 'quest').index, 'quest.index', 0, 10000) },
    prestige: {
      crowns: int(prestige.crowns, 'prestige.crowns', 0, Number.MAX_SAFE_INTEGER),
      runs: int(prestige.runs, 'prestige.runs', 0, 1e9),
      runStartEarned: dec(prestige.runStartEarned, 'prestige.runStartEarned'),
      runStartPlay: num(prestige.runStartPlay, 'prestige.runStartPlay', 0),
      bestFloor5: prestige.bestFloor5 === null || prestige.bestFloor5 === undefined ? null : num(prestige.bestFloor5, 'prestige.bestFloor5', 0),
      spent: prestige.spent === undefined ? 0 : Math.min(int(prestige.spent, 'prestige.spent', 0, Number.MAX_SAFE_INTEGER), int(prestige.crowns, 'prestige.crowns', 0, Number.MAX_SAFE_INTEGER)),
      treasury: decodeTreasury(prestige.treasury),
    },
    research: {
      points: int(research.points ?? 0, 'research.points', 0, Number.MAX_SAFE_INTEGER),
      earned: int(research.earned ?? 0, 'research.earned', 0, Number.MAX_SAFE_INTEGER),
      ranks,
      active: decodeActive(research.active, ranks),
      open: typeof research.open === 'boolean' ? research.open : false,
      master: decodeMaster(research.master),
      masterOpen: typeof research.masterOpen === 'boolean' ? research.masterOpen : false,
    },
    filialen: decodeFilialen(o.filialen),
    goals: { claimed: strList(goalsRaw.claimed).filter((id) => ACHIEVEMENT_IDS.has(id)) },
    rewards: {
      freeHires: int(rewardsRaw.freeHires ?? 0, 'rewards.freeHires', 0, 1e6),
      goldenBeans: int(rewardsRaw.goldenBeans ?? 0, 'rewards.goldenBeans', 0, 1e6),
      giftBoosts: int(rewardsRaw.giftBoosts ?? 0, 'rewards.giftBoosts', 0, 1e6),
    },
    daily: {
      tz: typeof dailyRaw.tz === 'string' && dailyRaw.tz ? dailyRaw.tz : localTimeZone(),
      day: typeof dailyRaw.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dailyRaw.day) ? dailyRaw.day : '',
      goals: (Array.isArray(dailyRaw.goals) ? dailyRaw.goals : [])
        .map((g) => obj(g, 'daily.goal'))
        .filter((g) => typeof g.id === 'string' && DAILY_BY_ID[g.id as string])
        .slice(0, 3)
        .map((g) => ({
          id: g.id as string,
          target: num(g.target, 'daily.target', 1),
          progress: num(g.progress, 'daily.progress', 0),
          claimed: g.claimed === true,
        })),
      prevIds: strList(dailyRaw.prevIds),
      floorsDone: (Array.isArray(dailyRaw.floorsDone) ? dailyRaw.floorsDone : []).filter((x): x is number => Number.isInteger(x)),
      stationsTapped: strList(dailyRaw.stationsTapped),
      streak: int(dailyRaw.streak ?? 0, 'daily.streak', 0, 1e6),
      lastCompleteDay: typeof dailyRaw.lastCompleteDay === 'string' ? dailyRaw.lastCompleteDay : '',
      streakHireGiven: dailyRaw.streakHireGiven === true,
    },
    winter: decodeWinter(winterRaw),
    silvester: decodeSilvester(silvesterRaw),
    kontor: decodeKontor(o.kontor),
    kontorInfo: decodeKontorInfo(o.kontorInfo),
    contracts: decodeContracts(o.contracts),
    holding: decodeHolding(o.holding),
    rng: int(o.rng, 'rng', 0, 4294967295) >>> 0,
    settings: {
      notation: settings.notation === 'scientific' ? 'scientific' : 'short',
      sound: typeof settings.sound === 'boolean' ? settings.sound : def.sound,
      music: typeof settings.music === 'boolean' ? settings.music : def.music,
      haptics: typeof settings.haptics === 'boolean' ? settings.haptics : def.haptics,
      buyMode: buyModes.includes(settings.buyMode as BuyMode) ? (settings.buyMode as BuyMode) : def.buyMode,
      winterDecor: typeof settings.winterDecor === 'boolean' ? settings.winterDecor : def.winterDecor,
    },
  };
  repairReferences(s);
  return s;
}

function offerToPlain(o: ContractOffer): Record<string, unknown> {
  return {
    id: o.id,
    customer: o.customer,
    kind: o.kind,
    floor: o.floor,
    target: ser(o.target),
    seconds: o.seconds,
    pay: ser(o.pay),
    ruf: o.ruf,
    bonus: o.bonus ? { ...o.bonus } : null,
  };
}

function decodeBonus(v: unknown): GoalReward | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as Obj;
  if (b.kind !== 'recipePoints' && b.kind !== 'managerHireCredit' && b.kind !== 'goldenBean') return null;
  return { kind: b.kind, amount: int(b.amount, 'contract.bonus', 1, 1000) };
}

function decodeOffer(v: unknown): ContractOffer | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Obj;
  if (typeof o.customer !== 'string' || !(o.customer in CUSTOMER_BY_ID)) return null;
  const kind = o.kind === 'value' ? 'value' : 'units';
  return {
    id: int(o.id, 'contract.id', 0, Number.MAX_SAFE_INTEGER),
    customer: o.customer as CustomerId,
    kind,
    floor: kind === 'value' ? -1 : int(o.floor, 'contract.floor', 0, BALANCE.floors.length - 1),
    target: dec(o.target, 'contract.target'),
    seconds: num(o.seconds, 'contract.seconds', 1, 24 * 3600),
    pay: dec(o.pay, 'contract.pay'),
    ruf: int(o.ruf, 'contract.ruf', 0, 1000),
    bonus: decodeBonus(o.bonus),
  };
}

function decodeContracts(v: unknown): ContractsState {
  const c = defaultContracts();
  if (!v || typeof v !== 'object') return c;
  const o = v as Obj;
  c.open = o.open === true;
  c.ruf = o.ruf === undefined ? 0 : int(o.ruf, 'contracts.ruf', 0, Number.MAX_SAFE_INTEGER);
  c.nextId = o.nextId === undefined ? 1 : int(o.nextId, 'contracts.nextId', 1, Number.MAX_SAFE_INTEGER);
  c.delivered = o.delivered === undefined ? 0 : int(o.delivered, 'contracts.delivered', 0, Number.MAX_SAFE_INTEGER);
  c.failed = o.failed === undefined ? 0 : int(o.failed, 'contracts.failed', 0, Number.MAX_SAFE_INTEGER);
  const offers = Array.isArray(o.offers) ? o.offers : [];
  const slotAt = Array.isArray(o.slotAt) ? o.slotAt : [];
  c.offers = c.offers.map((_, k) => decodeOffer(offers[k]));
  c.slotAt = c.slotAt.map((_, k) => (slotAt[k] === undefined ? 0 : num(slotAt[k], 'contracts.slotAt', -1e12, 1e15)));
  const a = o.active && typeof o.active === 'object' ? (o.active as Obj) : null;
  const offer = a ? decodeOffer(a) : null;
  if (a && offer) {
    const status = a.status === 'delivered' || a.status === 'failed' ? a.status : 'active';
    c.active = {
      ...offer,
      progress: dec(a.progress, 'contract.progress'),
      remaining: num(a.remaining, 'contract.remaining', 0, 24 * 3600),
      status,
    };
  }
  return c;
}

function decodeMaster(v: unknown): Record<MasterId, number> {
  const out = defaultResearch().master;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  const o = v as Obj;
  for (const id of MASTER_IDS) out[id] = o[id] === undefined ? 0 : int(o[id], `research.master.${id}`, 0, 1e6);
  return out;
}

function decodeFilialen(v: unknown): FilialenState {
  const f = defaultFilialen();
  if (!v || typeof v !== 'object' || Array.isArray(v)) return f;
  const o = v as Obj;
  const ids = new Set(CITIES.map((c) => c.id as string));
  const opened = (Array.isArray(o.opened) ? o.opened : []).filter((x): x is CityId => typeof x === 'string' && ids.has(x));
  f.opened = ['stammhaus', ...[...new Set(opened)].filter((c) => c !== 'stammhaus')];
  f.count = f.opened.length - 1;
  f.current = typeof o.current === 'string' && f.opened.includes(o.current as CityId) ? (o.current as CityId) : f.opened[f.opened.length - 1];
  const saved = o.saved && typeof o.saved === 'object' && !Array.isArray(o.saved) ? (o.saved as Obj) : {};
  for (const id of f.opened) if (id !== f.current && saved[id] !== undefined && saved[id] !== null) f.saved[id] = decodeCity(saved[id], id);
  const given = o.starsGiven && typeof o.starsGiven === 'object' && !Array.isArray(o.starsGiven) ? (o.starsGiven as Obj) : {};
  for (const c of CITIES) if (given[c.id] !== undefined) f.starsGiven[c.id] = int(given[c.id], `filialen.starsGiven.${c.id}`, 0, 1e9);
  f.stars = int(o.stars ?? 0, 'filialen.stars', 0, 1e9);
  f.earned = Math.max(f.stars, int(o.earned ?? 0, 'filialen.earned', 0, 1e9));
  const ranks = o.ranks && typeof o.ranks === 'object' && !Array.isArray(o.ranks) ? (o.ranks as Obj) : {};
  for (const b of STAR_BONUSES) {
    const r = ranks[b.id];
    if (r !== undefined) f.ranks[b.id] = int(r, `filialen.${b.id}`, 0, b.costs.length);
  }
  f.startEarned = o.startEarned === undefined ? D(0) : dec(o.startEarned, 'filialen.startEarned');
  const cities = o.cities && typeof o.cities === 'object' && !Array.isArray(o.cities) ? (o.cities as Obj) : {};
  for (const c of CITIES) {
    const g = cities[c.id];
    if (typeof g === 'number' && Number.isFinite(g)) f.cities[c.id] = Math.max(0, Math.min(1, g));
  }
  return f;
}

function decodeRanks(v: unknown): Record<ResearchId, number> {
  const raw = obj(v ?? {}, 'research.ranks');
  const ranks = defaultResearch().ranks;
  for (const id of RESEARCH_IDS) ranks[id] = raw[id] === undefined ? 0 : int(raw[id], `research.${id}`, 0, RESEARCH_BY_ID[id].maxRank);
  return ranks;
}

function decodeActive(v: unknown, ranks: Record<ResearchId, number>): ResearchState['active'] {
  if (v === null || v === undefined) return null;
  const a = obj(v, 'research.active');
  const id = a.id as string;
  const ok = (RESEARCH_IDS.includes(id as ResearchId) && ranks[id as ResearchId] < RESEARCH_BY_ID[id as ResearchId].maxRank) || MASTER_IDS.includes(id as MasterId);
  if (!ok) return null;
  return { id: id as ResearchId | MasterId, remaining: num(a.remaining, 'research.remaining', 0, 1e7), total: num(a.total, 'research.total', 1, 1e7) };
}

/** A paused city (0.12.0). */
function decodeCity(v: unknown, id: string): CitySave {
  const o = obj(v, `filialen.saved.${id}`);
  const { floors, lift, ship, managers } = decodeFactory(o);
  const hires = obj(o.hires ?? {}, 'city.hires');
  const ranks = decodeRanks(o.ranks);
  return {
    money: dec(o.money, 'city.money'),
    floors,
    lift,
    ship,
    managers,
    hires: { floor: int(hires.floor ?? 0, 'city.hires', 0, 1e6), lift: int(hires.lift ?? 0, 'city.hires', 0, 1e6), ship: int(hires.ship ?? 0, 'city.hires', 0, 1e6) },
    crowns: int(o.crowns ?? 0, 'city.crowns', 0, Number.MAX_SAFE_INTEGER),
    spent: int(o.spent ?? 0, 'city.spent', 0, Number.MAX_SAFE_INTEGER),
    treasury: decodeTreasury(o.treasury),
    earned: dec(o.earned ?? '0', 'city.earned'),
    runEarned: dec(o.runEarned ?? '0', 'city.runEarned'),
    runPlay: num(o.runPlay ?? 0, 'city.runPlay', 0),
    ranks,
    active: decodeActive(o.active, ranks),
    ...(o.kontor !== undefined ? { kontor: decodeKontor(o.kontor) } : {}),
  };
}

/** Hafen-Kontor (0.21.0); an empty object (migration from v14) is a fresh one. */
function decodeKontor(v: unknown): KontorState {
  const o = obj(v ?? {}, 'kontor');
  if (o.floors === undefined) return freshKontor();
  const { floors, lift, ship, managers } = decodeFactory(o, KONTOR_FLOORS.length);
  const hires = obj(o.hires ?? {}, 'kontor.hires');
  return {
    floors,
    lift,
    ship,
    managers,
    hires: { floor: int(hires.floor ?? 0, 'kontor.hires', 0, 1e6), lift: int(hires.lift ?? 0, 'kontor.hires', 0, 1e6), ship: int(hires.ship ?? 0, 'kontor.hires', 0, 1e6) },
    nextManagerId: int(o.nextManagerId ?? 1, 'kontor.nextManagerId', 1, Number.MAX_SAFE_INTEGER),
    delivered: dec(o.delivered ?? '0', 'kontor.delivered'),
    earned: dec(o.earned ?? '0', 'kontor.earned'),
    taler: dec(o.taler ?? '0', 'kontor.taler'),
  };
}

function kontorToPlain(k: KontorState): Record<string, unknown> {
  return { ...factoryToPlain(k), hires: { ...k.hires }, nextManagerId: k.nextManagerId, delivered: ser(k.delivered), earned: ser(k.earned), taler: ser(k.taler) };
}

function decodeKontorInfo(v: unknown): GameState['kontorInfo'] {
  const o = obj(v ?? {}, 'kontorInfo');
  return { seen: o.seen === undefined ? false : bool(o.seen, 'kontorInfo.seen'), bestLevel: o.bestLevel === undefined ? 0 : int(o.bestLevel, 'kontorInfo.bestLevel', 0, ROHSTOFF.maxLevel) };
}

/** The parts of a factory that hold big numbers, as plain JSON. */
function factoryToPlain(x: Pick<GameState, 'floors' | 'lift' | 'ship' | 'managers'>) {
  return {
    floors: x.floors.map((f) => ({ ...f, buffer: ser(f.buffer) })),
    lift: { ...x.lift, cargo: ser(x.lift.cargo) },
    ship: { ...x.ship, depot: ser(x.ship.depot), vans: x.ship.vans.map((v) => ({ ...v, cargo: ser(v.cargo) })) },
    managers: x.managers.map((m) => ({ ...m, look: { ...m.look } })),
  };
}

function cityToPlain(c: CitySave): Record<string, unknown> {
  return {
    ...c,
    ...factoryToPlain(c),
    ...(c.kontor ? { kontor: kontorToPlain(c.kontor) } : {}),
    money: ser(c.money),
    hires: { ...c.hires },
    treasury: { ...c.treasury },
    earned: ser(c.earned),
    runEarned: ser(c.runEarned),
    ranks: { ...c.ranks },
    active: c.active ? { ...c.active } : null,
  };
}

function decodeTreasury(v: unknown): Partial<Record<TreasuryId, number>> {
  const out: Partial<Record<TreasuryId, number>> = {};
  if (!v || typeof v !== 'object') return out;
  const t = v as Obj;
  for (const id of TREASURY_IDS) if (t[id] !== undefined) out[id] = int(t[id], `treasury.${id}`, 0, TREASURY_BY_ID[id].costs.length);
  return out;
}

function dayList(v: unknown, last = LAST_DOOR): number[] {
  const out: number[] = [];
  if (!Array.isArray(v)) return out;
  for (const x of v) if (Number.isInteger(x) && x >= 1 && x <= last && !out.includes(x)) out.push(x);
  return out;
}

/** Feuerwerk-Werkstatt (0.20.0); anything missing starts fresh. */
function decodeSilvester(w: Obj): SilvesterState {
  const fresh = freshSilvester(0);
  const raw = Array.isArray(w.stations) ? w.stations : [];
  const stations = fresh.stations.map((def, i) => {
    const f = raw[i] && typeof raw[i] === 'object' ? (raw[i] as Obj) : {};
    return {
      built: i === 0 ? true : f.built === true,
      level: f.level === undefined ? def.level : int(f.level, 'silvester.level', 1, 10000),
      progress: f.progress === undefined ? 0 : num(f.progress, 'silvester.progress', 0, 1),
      running: f.running === true,
    };
  });
  const shopRaw = w.shop && typeof w.shop === 'object' && !Array.isArray(w.shop) ? (w.shop as Obj) : {};
  const dayRaw = w.shopDay && typeof w.shopDay === 'object' && !Array.isArray(w.shopDay) ? (w.shopDay as Obj) : {};
  const shop: Record<string, number> = {};
  const shopDay: Record<string, number> = {};
  for (const item of SILVESTER_SHOP) {
    if (shopRaw[item.id] !== undefined) shop[item.id] = int(shopRaw[item.id], 'silvester.shop', 0, item.max);
    if (dayRaw[item.id] !== undefined) shopDay[item.id] = int(dayRaw[item.id], 'silvester.shopDay', 0, SILVESTER_DAYS);
  }
  const claimed = dayList(w.claimed, SILVESTER_DAYS);
  const opened = dayList(w.opened, SILVESTER_DAYS);
  for (const d of claimed) if (!opened.includes(d)) opened.push(d);
  return {
    season: w.season === undefined ? 0 : int(w.season, 'silvester.season', 0, 9999),
    sparks: w.sparks === undefined ? 0 : num(w.sparks, 'silvester.sparks', 0, 1e300),
    earned: w.earned === undefined ? 0 : num(w.earned, 'silvester.earned', 0, 1e300),
    stations,
    opened,
    claimed,
    shop,
    shopDay,
    igniter: w.igniter === undefined ? 0 : int(w.igniter, 'silvester.igniter', 0, IGNITER.prices.length),
  };
}

function decodeWinter(w: Obj): WinterState {
  const fresh = freshWinter(0);
  const floorsRaw = Array.isArray(w.floors) ? w.floors : [];
  const floors = fresh.floors.map((def, i) => {
    const f = floorsRaw[i] && typeof floorsRaw[i] === 'object' ? (floorsRaw[i] as Obj) : {};
    return {
      built: i === 0 ? true : f.built === true,
      level: f.level === undefined ? def.level : int(f.level, 'winter.level', 1, 10000),
      progress: f.progress === undefined ? 0 : num(f.progress, 'winter.progress', 0, 1),
      running: f.running === true,
    };
  });
  const shopRaw = w.shop && typeof w.shop === 'object' && !Array.isArray(w.shop) ? (w.shop as Obj) : {};
  const dayRaw = w.shopDay && typeof w.shopDay === 'object' && !Array.isArray(w.shopDay) ? (w.shopDay as Obj) : {};
  const shop: Record<string, number> = {};
  const shopDay: Record<string, number> = {};
  for (const item of SHOP) {
    if (shopRaw[item.id] !== undefined) shop[item.id] = int(shopRaw[item.id], 'winter.shop', 0, item.max);
    if (dayRaw[item.id] !== undefined) shopDay[item.id] = int(dayRaw[item.id], 'winter.shopDay', 0, LAST_DOOR);
  }
  const claimed = dayList(w.claimed);
  const opened = dayList(w.opened);
  for (const d of claimed) if (!opened.includes(d)) opened.push(d);
  return {
    season: w.season === undefined ? 0 : int(w.season, 'winter.season', 0, 9999),
    stars: w.stars === undefined ? 0 : num(w.stars, 'winter.stars', 0, 1e300),
    earned: w.earned === undefined ? 0 : num(w.earned, 'winter.earned', 0, 1e300),
    floors,
    opened,
    claimed,
    shop,
    shopDay,
    clicker: w.clicker === undefined ? 0 : int(w.clicker, 'winter.clicker', 0, CLICKER.prices.length),
  };
}

/** Makes manager ↔ station links consistent even if a save was edited. */
export function repairReferences(s: GameState): void {
  const byId = new Map(s.managers.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const fix = (id: string | null, station: StationId): string | null => {
    if (!id) return null;
    const m = byId.get(id);
    if (!m || seen.has(id) || m.assignedTo !== station) return null;
    seen.add(id);
    return id;
  };
  s.floors.forEach((f, i) => {
    f.managerId = f.unlocked ? fix(f.managerId, `f${i}` as StationId) : null;
  });
  s.lift.managerId = fix(s.lift.managerId, 'lift');
  s.ship.managerId = fix(s.ship.managerId, 'ship');
  for (const m of s.managers) if (!seen.has(m.id)) m.assignedTo = null;
}

/** Holding levels (0.16.0): only the four categories, whole numbers 0–10. */
function decodeHolding(raw: unknown): GameState['holding'] {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const levelsRaw = o.levels && typeof o.levels === 'object' ? (o.levels as Record<string, unknown>) : {};
  const levels: GameState['holding']['levels'] = {};
  for (const cat of HOLDING_CATEGORIES) {
    const v = levelsRaw[cat];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) levels[cat] = Math.min(HOLDING_MAX_LEVEL, Math.floor(v));
  }
  return { levels, name: typeof o.name === 'string' ? o.name.slice(0, 40) : null };
}
