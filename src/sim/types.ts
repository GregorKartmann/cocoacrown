import type { Decimal } from '../core/num';
import type { ResearchId } from '../config/research';
import type { Notation } from '../core/format';
import type { CustomerId } from '../config/contracts';
import type { GoalReward } from '../config/goals';
import type { TreasuryId } from '../config/treasury';
import type { CityId, StarBonusId } from '../config/filialen';
import type { MasterId } from '../config/master';

export type FloorStationId = 'f0' | 'f1' | 'f2' | 'f3' | 'f4' | 'f5' | 'f6' | 'f7' | 'f8' | 'f9';
export type StationId = FloorStationId | 'lift' | 'ship';
export type ManagerCategory = 'floor' | 'lift' | 'ship';
export type ManagerBonus = 'speed' | 'yield' | 'cost' | 'capacity' | 'price';
export type BuyMode = 1 | 10 | 25 | 100 | 'max';

export interface ManagerLook {
  skin: number;
  hair: number;
  hairColor: number;
  accessory: number;
}

export interface Manager {
  id: string;
  name: string;
  category: ManagerCategory;
  /** Index into BALANCE.managers.rarities. */
  rarity: number;
  bonus: ManagerBonus;
  look: ManagerLook;
  assignedTo: StationId | null;
  /** Station the manager worked at before the last brand sale; rejoins it when it is rebuilt. */
  home: StationId | null;
  /** Seconds the active skill is still running. */
  skillActive: number;
  /** Seconds until the skill can be used again. */
  skillCooldown: number;
}

export interface FloorState {
  unlocked: boolean;
  level: number;
  /** 0..1 progress of the current cycle. */
  progress: number;
  running: boolean;
  /** Goods value waiting in the intermediate storage. */
  buffer: Decimal;
  managerId: string | null;
  stalled: boolean;
  tapBudget: number;
  /** Seconds of extra running time earned by taps, paid out smoothly. */
  rush: number;
}

export type LiftPhase = 'idle' | 'up' | 'stop' | 'down' | 'unload';

export interface LiftState {
  level: number;
  managerId: string | null;
  phase: LiftPhase;
  /** Vertical position in floors: 0 = ground, 1 = first production floor. */
  pos: number;
  timer: number;
  cargo: Decimal;
  /** A tap asked for a dispatch (manual mode). */
  request: boolean;
  /** Depot was full while unloading. */
  blocked: boolean;
  tapBudget: number;
  /** Seconds of extra running time earned by taps, paid out smoothly. */
  rush: number;
}

export type VanPhase = 'dock' | 'out' | 'back';

export interface VanState {
  phase: VanPhase;
  timer: number;
  cargo: Decimal;
}

export interface ShipState {
  level: number;
  managerId: string | null;
  vans: VanState[];
  /** Goods value waiting in the Versandlager. */
  depot: Decimal;
  sinceDispatch: number;
  request: boolean;
  tapBudget: number;
  /** Seconds of extra running time earned by taps, paid out smoothly. */
  rush: number;
}

/** rush and express come from the golden bean, gift from friends (0.18.0). */
export type BoostKind = 'rush' | 'express' | 'gift';

export interface Boost {
  kind: BoostKind;
  factor: number;
  remaining: number;
  total: number;
}

export interface GoldenState {
  nextIn: number;
  active: { remaining: number; seed: number } | null;
}

export interface Stats {
  totalEarned: Decimal;
  batches: number;
  liftTrips: number;
  vanTrips: number;
  taps: number;
  goldenCaught: number;
  skillsUsed: number;
  managersHired: number;
  playSeconds: number;
  offlineSeconds: number;
  /** Lifetime records for achievements (kept through the brand sale). */
  maxFloorLevel: number;
  maxFloors: number;
  records: Records;
}

/** More lifetime records for the 0.10.0 milestones (all survive the brand sale). */
export interface Records {
  /** Best level ever per floor (index = floor). */
  floorBest: number[];
  /** levelRank[k] = best level that k + 1 floors held at the same time. */
  levelRank: number[];
  liftBest: number;
  shipBest: number;
  /** Highest income per second (€) seen during active play, capped at 1e300. */
  bestIncome: number;
  /** Seconds of the current stretch in which production, lift and vans are within 10 %. */
  flowNow: number;
  bestFlow: number;
  /** Most crowns from a single brand sale. */
  bestSale: number;
  /** Fastest time (s) from a brand sale to the 8th floor. */
  bestFloor8: number | null;
  /** Contracts collected in a row without a missed deadline. */
  contractStreak: number;
  bestContractStreak: number;
  /** Customers that received at least one contract. */
  customers: string[];
  /** Most stations run by a manager at the same time. */
  maxStaffed: number;
  /** Values that a new Filiale resets, kept for the achievements (0.11.0). */
  maxCrowns: number;
  labRanks: number;
  labBranches: number;
  treasuryRanks: number;
}

export interface PrestigeState {
  /** Crowns owned; each adds BALANCE.prestige.perCrown to income, forever. */
  crowns: number;
  /** Number of brand sales so far. */
  runs: number;
  /** Lifetime earnings and play time when the current run started. */
  runStartEarned: Decimal;
  runStartPlay: number;
  /** Fastest time (s) from a run start to the 5th floor, if reached. */
  bestFloor5: number | null;
  /** Crowns spent in the Kronen-Schatzkammer (their income bonus stays). */
  spent: number;
  /** Treasury ranks bought. */
  treasury: Partial<Record<TreasuryId, number>>;
}

/** A customer's offer on the contract board (see sim/contracts.ts). */
export interface ContractOffer {
  id: number;
  customer: CustomerId;
  /** 'units': units of floor `floor`; 'value': goods value sold (€), floor −1. */
  kind: 'units' | 'value';
  floor: number;
  target: Decimal;
  /** Deadline in game seconds. */
  seconds: number;
  pay: Decimal;
  ruf: number;
  bonus: GoalReward | null;
}

export interface ActiveContract extends ContractOffer {
  progress: Decimal;
  /** Game seconds left (runs on while the game is closed). */
  remaining: number;
  status: 'active' | 'delivered' | 'failed';
}

export interface ContractsState {
  open: boolean;
  ruf: number;
  /** Fixed slots; null = a new offer is on its way. */
  offers: (ContractOffer | null)[];
  /** Per slot: simTime of the next new offer (empty slot) or of the rewrite (old offer). */
  slotAt: number[];
  active: ActiveContract | null;
  nextId: number;
  delivered: number;
  failed: number;
}

export interface ResearchState {
  /** Unspent Rezeptpunkte. */
  points: number;
  /** Rezeptpunkte earned in total (statistics). */
  earned: number;
  ranks: Record<ResearchId, number>;
  /** The one research in progress (seconds left of its total). */
  active: { id: ResearchId | MasterId; remaining: number; total: number } | null;
  /** The lab opened (3rd floor built once); stays open after a brand sale. */
  open: boolean;
  /** Meisterrezepte (0.11.0): ranks without a top, kept through everything. */
  master: Record<MasterId, number>;
  /** The Meisterbuch opened (whole lab researched once); stays open. */
  masterOpen: boolean;
}

/** Filialen (0.11.0): the second prestige layer. */
/** A paused city's factory (0.12.0): everything that belongs to one city. */
export interface CitySave {
  money: Decimal;
  floors: FloorState[];
  lift: LiftState;
  ship: ShipState;
  managers: Manager[];
  hires: { floor: number; lift: number; ship: number };
  crowns: number;
  spent: number;
  treasury: Partial<Record<TreasuryId, number>>;
  /** Earnings made in this city, in total and in its current run. */
  earned: Decimal;
  runEarned: Decimal;
  /** Play seconds of the city's current run. */
  runPlay: number;
  ranks: Record<ResearchId, number>;
  /** Lab work that pauses with the city. */
  active: { id: ResearchId | MasterId; remaining: number; total: number } | null;
  /** The city's Hafen-Kontor (0.21.0; missing in saves of older cities: starts fresh). */
  kontor?: KontorState;
}

/**
 * Hafen-Kontor (0.21.0), the second works: floors, winch and trains run on the
 * Manufaktur's engine (sim/kontor.ts gives it a view of the state). Managers
 * here belong to the Kontor only.
 */
export interface KontorState {
  floors: FloorState[];
  lift: LiftState;
  ship: ShipState;
  managers: Manager[];
  hires: { floor: number; lift: number; ship: number };
  nextManagerId: number;
  /** Goods value delivered to the Manufaktur in this run (drives the Rohstoffbonus). */
  delivered: Decimal;
  /** Money (€) the trains brought in this run. */
  earned: Decimal;
  /**
   * Kontor-Kasse (0.21.1): Taler the trains earn; the Kontor's upgrades,
   * floors and managers are paid with these, not with the Manufaktur's money.
   */
  taler: Decimal;
}

export interface FilialenState {
  /** Filialen opened so far (0 = still in the Stammhaus); = opened.length − 1. */
  count: number;
  /** Cities opened, in order (the Stammhaus first). */
  opened: CityId[];
  /** The city the player is in. */
  current: CityId;
  /** Paused cities. */
  saved: Partial<Record<CityId, CitySave>>;
  /** Stars each city's crowns have paid out so far. */
  starsGiven: Partial<Record<CityId, number>>;
  /** Unspent Filialsterne. */
  stars: number;
  /** Stars ever earned (each adds income). */
  earned: number;
  ranks: Partial<Record<StarBonusId, number>>;
  /** Lifetime earnings when the current city opened (crowns count from here). */
  startEarned: Decimal;
  /** Best Ausbaugrad (0..1) each city was left with (0.11.1); other cities keep delivering. */
  cities: Partial<Record<CityId, number>>;
}

export interface DailyGoalState {
  id: string;
  target: number;
  progress: number;
  claimed: boolean;
}

export interface DailyState {
  /** IANA time zone saved when the game started; days change at local midnight there. */
  tz: string;
  /** Calendar day (YYYY-MM-DD) of the current offer, '' before the first one. */
  day: string;
  goals: DailyGoalState[];
  /** Goal ids of the previous offer (not repeated the next day when possible). */
  prevIds: string[];
  /** Per-day sets for the "distinct" goals. */
  floorsDone: number[];
  stationsTapped: string[];
  /** Days in a row with all three goals done; last such day. */
  streak: number;
  lastCompleteDay: string;
  /** The 3-day reward of the current streak was given. */
  streakHireGiven: boolean;
}

export interface WinterFloorState {
  built: boolean;
  level: number;
  /** 0..1 progress of the current batch. */
  progress: number;
  running: boolean;
}

/** Advent-Event „Lebkuchen-Manufaktur“ of one season (see sim/winter.ts). */
export interface WinterState {
  /** Year of the season this state belongs to (0 = never played). */
  season: number;
  /** Zimtsterne to spend, and earned in this season. */
  stars: number;
  earned: number;
  floors: WinterFloorState[];
  /** Advent doors opened, and collected (perks and decoration follow from these). */
  opened: number[];
  claimed: number[];
  /** Wintermarkt purchases per item, and the December day of the last one. */
  shop: Record<string, number>;
  shopDay: Record<string, number>;
  /** Level of the Autoklicker from the Wintermarkt (0 = none, up to 5). */
  clicker: number;
}

/** Silvester-Event „Feuerwerk-Werkstatt“ of one season (see sim/silvester.ts, 0.20.0). */
export interface SilvesterState {
  /** Year in which the season starts (27 December); 0 = never played. */
  season: number;
  /** Funken to spend, and earned in this season. */
  sparks: number;
  earned: number;
  stations: WinterFloorState[];
  /** Glücksbringer (days 1–11) opened and collected. */
  opened: number[];
  claimed: number[];
  /** Funkenmarkt purchases per item, and the event day of the last one. */
  shop: Record<string, number>;
  shopDay: Record<string, number>;
  /** Level of the Zündautomat (0 = none, up to 5). */
  igniter: number;
}

export interface Settings {
  notation: Notation;
  sound: boolean;
  music: boolean;
  haptics: boolean;
  buyMode: BuyMode;
  /** Winter decoration in the tower during December. */
  winterDecor: boolean;
}

export interface GameState {
  /** Save schema version (see save/migrations.ts). */
  version: number;
  createdAt: number;
  /** Wall clock (ms) up to which the simulation has been advanced. */
  lastWallTime: number;
  simTime: number;
  money: Decimal;
  floors: FloorState[];
  lift: LiftState;
  ship: ShipState;
  managers: Manager[];
  hires: Record<ManagerCategory, number>;
  nextManagerId: number;
  boosts: Boost[];
  golden: GoldenState;
  stats: Stats;
  quest: { index: number };
  prestige: PrestigeState;
  research: ResearchState;
  filialen: FilialenState;
  /** Achievements whose reward was claimed. */
  goals: { claimed: string[] };
  /** Rewards waiting to be used: free manager hires and redeemable golden beans. */
  rewards: { freeHires: number; goldenBeans: number; /** Gift boosts from friends waiting to be started (0.18.0). */ giftBoosts: number };
  daily: DailyState;
  winter: WinterState;
  silvester: SilvesterState;
  /** Hafen-Kontor of the current city (0.21.0, save version 15). */
  kontor: KontorState;
  /** Player-wide Kontor facts: intro seen, best Rohstoffbonus level reached. */
  kontorInfo: { seen: boolean; bestLevel: number };
  /** Only on the Kontor's view of the state (sim/kontor.ts), never saved. */
  werk?: 'kontor';
  contracts: ContractsState;
  /** Levels of the player's holding (0.16.0), kept with the save so the bonuses also work offline. */
  holding: { levels: Partial<Record<'produktion' | 'logistik' | 'vertrieb' | 'forschung', number>>; name: string | null };
  rng: number;
  settings: Settings;
}

export type SimEvent =
  | { type: 'batch'; floor: number; value: Decimal }
  | { type: 'brandSold'; crowns: number }
  | { type: 'researchDone'; id: ResearchId | MasterId; rank: number }
  | { type: 'contractDelivered'; customer: CustomerId }
  | { type: 'contractFailed'; customer: CustomerId }
  | { type: 'liftLoad'; floor: number; value: Decimal }
  | { type: 'liftUnload'; value: Decimal }
  | { type: 'vanDepart'; van: number; value: Decimal }
  | { type: 'sale'; van: number; value: Decimal }
  | { type: 'goldenSpawn' }
  | { type: 'goldenExpire' }
  | { type: 'boostEnd'; kind: BoostKind }
  | { type: 'skillEnd'; managerId: string };

export interface SimContext {
  /** Collects events for visuals; null when running headless/offline. */
  events: SimEvent[] | null;
  /** The Hafen-Kontor's events (0.21.0); null or missing = not collected. */
  kontorEvents?: SimEvent[] | null;
  /** Offline catch-up: no golden beans, no taps. */
  offline: boolean;
  /** Optional accounting used for the offline report. */
  report?: OfflineAccumulator;
}

export interface OfflineAccumulator {
  earned: Decimal;
  produced: Decimal;
  floorStallSeconds: number[];
  liftBlockedSeconds: number;
  liftIdleSeconds: number;
  vansIdleSeconds: number;
  researchDone: (ResearchId | MasterId)[];
}
