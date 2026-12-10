import { BALANCE } from '../config/balance';
import type { ResearchId } from '../config/research';
import type { MasterId } from '../config/master';
import type { CityId, StarBonusId } from '../config/filialen';
import { startMaster, startResearch } from '../sim/research';
import type { DailyMetric, GoalReward } from '../config/goals';
import { ACHIEVEMENTS } from '../config/goals';
import * as G from '../sim/goals';
import { D, Decimal } from '../core/num';
import * as A from '../sim/actions';
import { analyzeFlow } from '../sim/formulas';
import { createGame, defaultSettings } from '../sim/init';
import { catchUp, type OfflineReport } from '../sim/offline';
import { step } from '../sim/sim';
import type { BuyMode, GameState, ManagerCategory, Settings, SimEvent, StationId } from '../sim/types';
import { SaveManager, exportSaveText, importSaveText } from '../save/storage';
import * as W from '../sim/winter';
import * as S from '../sim/silvester';
import type { SilvesterShopItem } from '../config/silvester';
import * as C from '../sim/contracts';
import * as T from '../sim/treasury';
import type { CustomerId } from '../config/contracts';
import type { TreasuryId } from '../config/treasury';
import type { ShopItem } from '../config/winter';
import { eventNow } from './clock';
import { HOLDING_CATEGORIES, HOLDING_CATEGORY, MANAGER_POINTS, SHARE_MIN_INCOME, SHARE_SECONDS, type HoldingLevels, type HoldingResource } from '../config/holding';
import { crownsFree } from '../sim/treasury';
import { GIFT } from '../config/friends';
import { formatDuration } from '../core/format';
import { kontorUnlocked, kontorView, rohstoffLevel } from '../sim/kontor';

/** The works on screen (0.21.0): the Manufaktur or the Hafen-Kontor. */
export type Werk = 'manufaktur' | 'kontor';

export type UiEvent =
  | { type: 'toast'; text: string; tone?: 'info' | 'good' | 'warn' | 'gold' }
  | { type: 'unlock'; floor: number; werk?: Werk }
  | { type: 'upgrade'; station: StationId; levels: number; milestone: boolean; werk?: Werk }
  | { type: 'werk'; werk: Werk }
  | { type: 'rohstoff'; level: number }
  | { type: 'golden'; reward: A.GoldenReward }
  | { type: 'quest'; reward: number }
  | { type: 'hire'; managerId: string }
  | { type: 'skill'; managerId: string; station: StationId }
  | { type: 'skillAll'; count: number }
  | { type: 'tap'; station: StationId; result: A.TapResult }
  | { type: 'brandSold'; crowns: number }
  | { type: 'researchDone'; id: ResearchId | MasterId; rank: number }
  | { type: 'researchStarted'; id: ResearchId | MasterId }
  | { type: 'achievement'; id: string }
  | { type: 'dailyGoal'; id: string }
  | { type: 'dailyDay'; streak: number; rewards: GoalReward[] }
  | { type: 'claimed'; reward: GoalReward }
  | { type: 'claimedAll'; count: number; text: string }
  | { type: 'newDay' }
  | { type: 'winterBatch'; floor: number; stars: number }
  | { type: 'winterTap'; floor: number; result: W.WinterTap }
  | { type: 'winterUpgrade'; floor: number; milestone: boolean }
  | { type: 'winterBuilt'; floor: number }
  | { type: 'doorOpened'; day: number }
  | { type: 'doorClaimed'; day: number; managerId: string | null }
  | { type: 'winterBought'; id: ShopItem['id'] }
  | { type: 'winterStars'; amount: number; reason: 'daily' | 'offline' }
  | { type: 'adventDay'; day: number }
  | { type: 'silvesterBatch'; station: number; sparks: number }
  | { type: 'silvesterTap'; station: number; result: S.SilvesterTap }
  | { type: 'silvesterUpgrade'; station: number; milestone: boolean }
  | { type: 'silvesterBuilt'; station: number }
  | { type: 'charmOpened'; day: number }
  | { type: 'charmClaimed'; day: number; managerId: string | null }
  | { type: 'sparkBought'; id: SilvesterShopItem['id'] }
  | { type: 'sparks'; amount: number; reason: 'daily' | 'offline' }
  | { type: 'silvesterDay'; day: number }
  | { type: 'contractsOpen' }
  | { type: 'contractAccepted'; customer: CustomerId }
  | { type: 'contractDelivered'; customer: CustomerId }
  | { type: 'contractFailed'; customer: CustomerId }
  | { type: 'contractClosed'; payout: C.ContractPayout | null }
  | { type: 'treasuryBought'; id: TreasuryId; rank: number }
  | { type: 'filialeOpened'; city: CityId; stars: number }
  | { type: 'citySwitched'; city: CityId; stars: number }
  | { type: 'starBought'; id: StarBonusId; rank: number }
  | { type: 'fail'; station?: StationId };

/** Rolling window of real sales for the "€/s" display. */
class IncomeTracker {
  private buckets: Decimal[] = Array.from({ length: 20 }, () => D(0));
  private head = 0;
  private bucketTime = 0;
  private filled = 1;
  add(v: Decimal) {
    this.buckets[this.head] = this.buckets[this.head].add(v);
  }
  tick(dt: number) {
    this.bucketTime += dt;
    while (this.bucketTime >= 1) {
      this.bucketTime -= 1;
      this.head = (this.head + 1) % this.buckets.length;
      this.buckets[this.head] = D(0);
      this.filled = Math.min(this.buckets.length, this.filled + 1);
    }
  }
  rate(): Decimal {
    let sum = D(0);
    for (const b of this.buckets) sum = sum.add(b);
    const span = Math.max(1, this.filled - 1 + this.bucketTime);
    return sum.div(span);
  }
  reset() {
    this.buckets = this.buckets.map(() => D(0));
    this.filled = 1;
    this.bucketTime = 0;
  }
}

const AUTOSAVE_MS = 15000;
/** Larger gaps are treated as an absence (catch-up path). */
const MAX_FRAME_GAP_MS = 3000;

/**
 * Owns the game state and the fixed-step loop. Rendering and React only read
 * from here and call the action methods; nothing outside mutates the state.
 */
export class GameStore {
  state: GameState;
  /** Sim events since the renderer last drained them. */
  simEvents: SimEvent[] = [];
  /** The Hafen-Kontor's sim events (0.21.0). */
  kontorEvents: SimEvent[] = [];
  /** The works shown and acted on (0.21.0); not saved, the game opens in the Manufaktur. */
  werk: Werk = 'manufaktur';
  private kv: { base: GameState; view: GameState } | null = null;
  private lastRohstoff = -1;
  uiEvents: UiEvent[] = [];
  offlineReport: OfflineReport | null = null;
  /** Fraction of a sim step not yet simulated (for visual extrapolation). */
  alpha = 0;
  income = new IncomeTracker();
  /** Taler per second of the Hafen-Kontor's trains (0.21.1). */
  kontorIncome = new IncomeTracker();
  saveError: string | null = null;
  blockedByOtherTab = false;

  private acc = 0;
  private lastPerf = 0;
  private listeners = new Set<() => void>();
  private uiListeners = new Set<(e: UiEvent) => void>();
  private version = 0;
  private lastNotify = 0;
  private lastSave = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  /** Achievements already announced (claimable ones at load are not re-announced). */
  private announced = new Set<string>();
  private lastGoalCheck = 0;
  /** Phase of the Advent event on the device's local calendar. */
  advent: W.AdventPhase;
  /** Phase of the Silvester event (0.20.0). */
  silvester: S.SilvesterPhase;

  constructor(
    state: GameState,
    private saves: SaveManager | null,
  ) {
    this.state = state;
    for (const a of G.claimableAchievements(state)) this.announced.add(a.id);
    G.refreshDaily(state, Date.now());
    this.advent = W.adventPhase(eventNow());
    W.syncSeason(state, this.advent);
    this.silvester = S.silvesterPhase(eventNow());
    S.syncSilvester(state, this.silvester);
    C.checkContractsOpen(state);
    C.refreshBoard(state);
  }

  /* ---------------- lifecycle ---------------- */

  /** Called once after loading: credit the time since the last save. */
  resume(now = Date.now()): void {
    const from = this.state.lastWallTime;
    const contract = this.state.contracts.active?.status;
    const report = catchUp(this.state, now);
    this.creditWinter(from, now);
    this.creditSilvester(from, now);
    this.announceContract(contract);
    if (report && report.awaySeconds >= BALANCE.offline.reportThresholdSeconds && report.earned.gt(0)) this.offlineReport = report;
    this.lastPerf = performance.now();
    this.acc = 0;
    this.persist(true);
  }

  start(): void {
    this.running = true;
    this.lastPerf = performance.now();
  }

  stop(): void {
    this.running = false;
  }

  /** Advance by real time. Called from the render ticker every frame. */
  frame(nowPerf = performance.now()): void {
    if (!this.running || this.blockedByOtherTab) return;
    const gap = nowPerf - this.lastPerf;
    this.lastPerf = nowPerf;
    if (gap > MAX_FRAME_GAP_MS || gap < 0) {
      // Device slept or tab was frozen without a visibility event.
      this.handleAbsence();
      return;
    }
    this.acc += gap / 1000;
    const dt = BALANCE.dt;
    const ctx = { events: this.simEvents, offline: false, kontorEvents: this.kontorEvents };
    let n = 0;
    while (this.acc >= dt && n < 20) {
      step(this.state, dt, ctx);
      this.income.tick(dt);
      this.kontorIncome.tick(dt);
      this.acc -= dt;
      n++;
    }
    if (n === 20) this.acc = 0;
    if (n > 0) {
      this.bumpDaily('activeSeconds', n * dt);
      if (W.eventRunning(this.advent)) this.tickWinter(n * dt);
      if (S.silvesterRunning(this.silvester)) this.tickSilvester(n * dt);
    }
    if (nowPerf - this.lastGoalCheck > 1000) {
      this.checkGoals(nowPerf);
      this.checkRohstoff();
    }
    this.alpha = this.acc / dt;
    // Wall clock of the simulated present (used for offline credit).
    this.state.lastWallTime = Date.now() - this.acc * 1000;
    if (nowPerf - this.lastSave > AUTOSAVE_MS) this.persist(false);
    if (nowPerf - this.lastNotify > 100) this.notify();
  }

  /** Visibility returned or long freeze: credit the elapsed time like offline time. */
  handleAbsence(): void {
    const from = this.state.lastWallTime;
    const contract = this.state.contracts.active?.status;
    const report = catchUp(this.state, Date.now());
    this.announceContract(contract);
    this.refreshAdvent();
    this.creditWinter(from, Date.now());
    this.creditSilvester(from, Date.now());
    if (G.refreshDaily(this.state, Date.now())) this.emit({ type: 'newDay' });
    this.acc = 0;
    this.lastPerf = performance.now();
    this.income.reset();
    if (report && report.awaySeconds >= BALANCE.offline.reportThresholdSeconds && report.earned.gt(0)) {
      this.offlineReport = report;
    }
    this.persist(true);
    this.notify(true);
  }

  onHidden(): void {
    // Simulate up to now so the save carries the exact wall time, then save
    // both asynchronously (IndexedDB) and synchronously (emergency copy).
    this.frame(performance.now());
    if (this.saves && !this.blockedByOtherTab) this.saves.saveSync(this.state);
    this.persist(true);
  }

  /* ---------------- persistence ---------------- */

  persist(immediate: boolean): void {
    if (!this.saves || this.blockedByOtherTab) return;
    const doSave = () => {
      this.saveTimer = null;
      this.lastSave = performance.now();
      // Keep the synchronous copy in step with every save so it can never be
      // an older state that would credit offline time a second time.
      this.saves!.saveSync(this.state);
      this.saves!
        .save(this.state)
        .then(() => (this.saveError = null))
        .catch((e) => {
          this.saveError = e instanceof Error ? e.message : String(e);
        });
    };
    if (immediate) {
      if (this.saveTimer) clearTimeout(this.saveTimer);
      doSave();
    } else if (!this.saveTimer) {
      this.saveTimer = setTimeout(doSave, 800);
    }
  }

  exportSave(): string {
    this.state.lastWallTime = Date.now();
    return exportSaveText(this.state);
  }

  importSave(text: string): void {
    const s = importSaveText(text);
    // Never credit offline time for the imported file's age twice: start now.
    s.lastWallTime = Date.now();
    s.settings = { ...this.state.settings };
    this.state = s;
    W.syncSeason(this.state, this.advent);
    S.syncSilvester(this.state, this.silvester);
    this.saves?.saveSync(this.state);
    this.simEvents = [];
    this.income.reset();
    this.persist(true);
    this.emit({ type: 'toast', text: 'Spielstand importiert.', tone: 'good' });
    this.notify(true);
  }

  /**
   * Replaces the game with a save from the cloud (0.13.0). Unlike a file import
   * the time since that save was written counts as offline time: the player was
   * away from that game, on whatever device.
   */
  loadCloudSave(text: string): void {
    const s = importSaveText(text);
    s.settings = { ...this.state.settings };
    this.state = s;
    for (const a of G.claimableAchievements(s)) this.announced.add(a.id);
    G.refreshDaily(s, Date.now());
    W.syncSeason(this.state, this.advent);
    S.syncSilvester(this.state, this.silvester);
    C.checkContractsOpen(s);
    C.refreshBoard(s);
    this.simEvents = [];
    this.income.reset();
    this.offlineReport = null;
    if (!this.blockedByOtherTab) this.resume();
    this.notify(true);
  }

  /* ---------------- holding (0.16.0) ---------------- */

  /** One share costs a minute of the best income so far (never less than SHARE_MIN_INCOME per second). */
  sharePrice(): Decimal {
    const flow = analyzeFlow(this.state).income;
    const best = D(Math.max(SHARE_MIN_INCOME, this.state.stats.records.bestIncome));
    return Decimal.max(best, flow).mul(SHARE_SECONDS).floor();
  }

  holdingAvailable(res: HoldingResource): number {
    const s = this.state;
    switch (res) {
      case 'anteile':
        return Math.floor(Math.min(1e9, s.money.div(this.sharePrice()).toNumber()));
      case 'manager':
        return s.managers.reduce((a, m) => a + MANAGER_POINTS[m.rarity], 0);
      case 'rezeptpunkte':
        return s.research.points;
      case 'bohnen':
        return s.rewards.goldenBeans;
      case 'kronen':
        return crownsFree(s);
    }
  }

  /** Takes a gift to the holding from the game, after the server booked it. */
  holdingPay(res: HoldingResource, amount: number, managerId?: string): void {
    const s = this.state;
    if (res === 'anteile') s.money = Decimal.max(0, s.money.sub(this.sharePrice().mul(amount)));
    else if (res === 'manager' && managerId) {
      A.assignManager(s, managerId, null);
      s.managers = s.managers.filter((m) => m.id !== managerId);
    } else if (res === 'rezeptpunkte') s.research.points = Math.max(0, s.research.points - amount);
    else if (res === 'bohnen') s.rewards.goldenBeans = Math.max(0, s.rewards.goldenBeans - amount);
    else if (res === 'kronen') s.prestige.crowns = Math.max(s.prestige.spent, s.prestige.crowns - amount);
    this.persist(true);
    this.notify(true);
  }

  /** Holding levels from the server: kept in the save for the bonuses; new levels are announced. */
  setHoldingLevels(levels: HoldingLevels, name: string | null): void {
    const h = this.state.holding;
    for (const c of HOLDING_CATEGORIES) {
      const now = levels[c] ?? 0;
      const before = h.levels[c] ?? 0;
      if (now > before && h.name === name && name) {
        const def = HOLDING_CATEGORY[c];
        this.emit({ type: 'toast', text: `${name}: ${def.name} Stufe ${now}, ${def.bonusText(def.perLevel * now)}`, tone: 'gold' });
      }
    }
    const changed = HOLDING_CATEGORIES.some((c) => (levels[c] ?? 0) !== (h.levels[c] ?? 0)) || h.name !== name;
    if (!changed) return;
    this.state.holding = { levels: Object.fromEntries(HOLDING_CATEGORIES.filter((c) => (levels[c] ?? 0) > 0).map((c) => [c, levels[c]])), name };
    this.income.reset();
    this.persist(false);
    this.notify(true);
  }

  resetGame(): void {
    const settings = this.state.settings;
    this.state = createGame(Date.now(), undefined, settings);
    W.syncSeason(this.state, this.advent);
    S.syncSilvester(this.state, this.silvester);
    this.saves?.saveSync(this.state);
    this.simEvents = [];
    this.income.reset();
    this.offlineReport = null;
    this.persist(true);
    this.notify(true);
  }

  /* ---------------- subscriptions ---------------- */

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  notify(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastNotify < 100) return;
    this.lastNotify = now;
    this.version++;
    for (const l of this.listeners) l();
  }

  onUiEvent(fn: (e: UiEvent) => void): () => void {
    this.uiListeners.add(fn);
    return () => this.uiListeners.delete(fn);
  }

  emit(e: UiEvent): void {
    this.uiEvents.push(e);
    for (const l of this.uiListeners) l(e);
  }

  /* ---------------- Hafen-Kontor (0.21.0) ---------------- */

  /** The state of the works on screen: the game state, or the Kontor's view of it. */
  get view(): GameState {
    if (this.werk !== 'kontor' || !kontorUnlocked(this.state)) return this.state;
    return this.kontor;
  }

  /** The Kontor's view of the current state (also while the Manufaktur is shown). */
  get kontor(): GameState {
    if (!this.kv || this.kv.base !== this.state) this.kv = { base: this.state, view: kontorView(this.state) };
    return this.kv.view;
  }

  /** The works on screen: 'kontor' only once it is open. */
  get shownWerk(): Werk {
    return this.werk === 'kontor' && kontorUnlocked(this.state) ? 'kontor' : 'manufaktur';
  }

  setWerk(w: Werk): boolean {
    if (w === 'kontor' && !kontorUnlocked(this.state)) return false;
    if (w === this.werk) return true;
    this.werk = w;
    this.emit({ type: 'werk', werk: w });
    this.notify(true);
    return true;
  }

  /** First visit: the Kontorvorsteherin has introduced the Kontor. */
  markKontorSeen(): void {
    if (this.state.kontorInfo.seen) return;
    this.state.kontorInfo.seen = true;
    this.persist(false);
    this.notify(true);
  }

  /** A new Rohstoffbonus level is announced once. */
  private checkRohstoff(): void {
    const n = kontorUnlocked(this.state) ? rohstoffLevel(this.state) : 0;
    if (this.lastRohstoff >= 0 && n > this.lastRohstoff) this.emit({ type: 'rohstoff', level: n });
    this.lastRohstoff = n;
  }

  /** Sim events of the works on screen; both lists are emptied and booked (income, daily goals). */
  drainSimEvents(): SimEvent[] {
    const kontor = this.kontorEvents;
    this.kontorEvents = [];
    for (const e of kontor) if (e.type === 'sale') this.kontorIncome.add(e.value);
    const shown = this.shownWerk === 'kontor';
    const ev = this.simEvents;
    this.simEvents = [];
    if (shown) {
      this.book(ev);
      return kontor;
    }
    this.book(ev);
    return ev;
  }

  private book(ev: SimEvent[]): void {
    for (const e of ev) {
      if (e.type === 'sale') {
        this.income.add(e.value);
        this.bumpDaily('activeVanTrips', 1);
        this.bumpDaily('activeValueShipped', e.value.toNumber());
      } else if (e.type === 'batch') {
        this.bumpDaily('activeBatches', 1);
        this.bumpDaily('distinctActiveBatchFloors', 1, e.floor);
      } else if (e.type === 'liftUnload') this.bumpDaily('activeLiftTrips', 1);
      else if (e.type === 'researchDone') {
        this.emit({ type: 'researchDone', id: e.id, rank: e.rank });
        this.persist(false);
      } else if (e.type === 'contractDelivered' || e.type === 'contractFailed') {
        this.emit({ type: e.type, customer: e.customer });
        this.persist(false);
      }
    }
  }

  /* ---------------- actions ---------------- */

  tap(station: StationId): A.TapResult {
    const kontor = this.shownWerk === 'kontor';
    const r = A.tapStation(this.view, station, { events: kontor ? this.kontorEvents : this.simEvents, offline: false });
    this.emit({ type: 'tap', station, result: r });
    if (r === 'started' || r === 'boosted') {
      this.bumpDaily('acceptedActionTaps', 1);
      this.bumpDaily('distinctManualStations', 1, station);
      if (r === 'started' && station.startsWith('f')) this.bumpDaily('manualBatchStarts', 1);
    }
    if (r === 'nothing' && station === 'lift') this.emit({ type: 'toast', text: 'Keine Ware zum Abholen.', tone: 'info' });
    if (r === 'nothing' && station === 'ship') this.emit({ type: 'toast', text: kontor ? 'Die Verladehalle ist leer.' : 'Das Versandlager ist leer.', tone: 'info' });
    this.notify(true);
    return r;
  }

  buy(station: StationId, mode: BuyMode): number {
    const s = this.view;
    const before = levelOf(s, station);
    const n = A.buyUpgrade(s, station, mode);
    if (n > 0) {
      const after = levelOf(s, station);
      this.emit({ type: 'upgrade', station, levels: n, milestone: crossedMilestone(station, before, after), werk: this.shownWerk });
      this.bumpDaily(station.startsWith('f') ? 'paidProductionLevels' : 'paidLogisticsLevels', n);
      this.persist(false);
    } else this.emit({ type: 'fail', station });
    this.notify(true);
    return n;
  }

  unlock(floor: number): boolean {
    const ok = A.unlockFloor(this.view, floor);
    if (ok) {
      this.emit({ type: 'unlock', floor, werk: this.shownWerk });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  hire(category: ManagerCategory, assignTo?: StationId): string | null {
    const s = this.view;
    const m = A.hireManager(s, category);
    if (!m) {
      this.emit({ type: 'fail' });
      this.notify(true);
      return null;
    }
    if (assignTo) A.assignManager(s, m.id, assignTo);
    this.emit({ type: 'hire', managerId: m.id });
    this.persist(true);
    this.notify(true);
    return m.id;
  }

  assign(managerId: string, station: StationId | null): void {
    A.assignManager(this.view, managerId, station);
    this.persist(false);
    this.notify(true);
  }

  /** Fires every ready manager skill at once (0.12.1). */
  skillAll(): number {
    const started = A.activateAllSkills(this.view);
    if (started.length) {
      this.bumpDaily('activeManagerSkills', started.length);
      this.emit({ type: 'skillAll', count: started.length });
      this.persist(false);
    }
    this.notify(true);
    return started.length;
  }

  skill(managerId: string): boolean {
    const s = this.view;
    const ok = A.activateSkill(s, managerId);
    const m = s.managers.find((x) => x.id === managerId);
    if (ok && m?.assignedTo) this.emit({ type: 'skill', managerId, station: m.assignedTo });
    if (ok) this.bumpDaily('activeManagerSkills', 1);
    this.notify(true);
    return ok;
  }

  golden(): A.GoldenReward | null {
    const r = A.catchGolden(this.state);
    if (r) {
      this.emit({ type: 'golden', reward: r });
      this.persist(false);
    }
    this.notify(true);
    return r;
  }

  /* ---------------- goals ---------------- */

  private bumpDaily(metric: DailyMetric, amount: number, key?: string | number): void {
    const b = G.bumpDaily(this.state, metric, amount, key);
    for (const id of b.completed) this.emit({ type: 'dailyGoal', id });
    if (b.dayDone) {
      this.emit({ type: 'dailyDay', streak: this.state.daily.streak, rewards: b.streakRewards });
      this.persist(false);
    }
  }

  /** New calendar day and newly reached achievements (about once a second). */
  private checkGoals(nowPerf: number): void {
    this.lastGoalCheck = nowPerf;
    this.refreshAdvent();
    this.refreshContracts();
    if (G.refreshDaily(this.state, Date.now())) {
      this.emit({ type: 'newDay' });
      this.persist(false);
    }
    for (const a of ACHIEVEMENTS) {
      if (this.announced.has(a.id) || G.isClaimed(this.state, a.id) || !G.achievementReached(this.state, a)) continue;
      this.announced.add(a.id);
      this.emit({ type: 'achievement', id: a.id });
    }
  }

  claimAchievement(id: string): boolean {
    const r = G.claimAchievement(this.state, id);
    if (r) {
      this.emit({ type: 'claimed', reward: r });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return !!r;
  }

  /** Collects every reached achievement at once; returns how many. */
  claimAllAchievements(): number {
    const list = G.claimableAchievements(this.state);
    const sum = { recipePoints: 0, managerHireCredit: 0, goldenBean: 0 };
    for (const a of list) {
      const r = G.claimAchievement(this.state, a.id);
      if (r) sum[r.kind] += r.amount;
    }
    if (list.length) {
      const parts = [
        sum.recipePoints && `${sum.recipePoints} Rezeptpunkte`,
        sum.goldenBean && `${sum.goldenBean} ${sum.goldenBean === 1 ? 'Goldene Bohne' : 'Goldene Bohnen'}`,
        sum.managerHireCredit && `${sum.managerHireCredit}× Manager kostenlos`,
      ].filter(Boolean);
      this.emit({ type: 'claimedAll', count: list.length, text: parts.join(' · ') });
      this.persist(false);
    }
    this.notify(true);
    return list.length;
  }

  claimDaily(index: number): boolean {
    const r = G.claimDaily(this.state, index);
    if (r) {
      this.emit({ type: 'claimed', reward: r });
      const stars = W.dailyGoalStars(this.state, this.advent);
      if (stars > 0) {
        this.state.winter.stars += stars;
        this.state.winter.earned += stars;
        this.emit({ type: 'winterStars', amount: stars, reason: 'daily' });
      }
      const sparks = S.dailyGoalSparks(this.state, this.silvester);
      if (sparks > 0) {
        this.state.silvester.sparks += sparks;
        this.state.silvester.earned += sparks;
        this.emit({ type: 'sparks', amount: sparks, reason: 'daily' });
      }
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return !!r;
  }

  /** Gift boosts picked up from friends go into the stock (0.18.0). */
  addGiftBoosts(n: number): void {
    if (!(n > 0)) return;
    A.addGiftBoosts(this.state, n);
    this.persist(false);
    this.notify(true);
  }

  /** Rewards of the holding's weekly goal (0.19.0) into the reward stock. */
  addHoldingRewards(r: { giftBoosts: number; goldenBeans: number; freeHires: number }): void {
    const ok = (n: number) => Number.isInteger(n) && n > 0;
    if (ok(r.giftBoosts)) this.state.rewards.giftBoosts += r.giftBoosts;
    if (ok(r.goldenBeans)) this.state.rewards.goldenBeans += r.goldenBeans;
    if (ok(r.freeHires)) this.state.rewards.freeHires += r.freeHires;
    this.persist(false);
    this.notify(true);
  }

  /** Starts one gift boost from the stock; another one while it runs adds its time. */
  startGiftBoost(): boolean {
    const ok = A.startGiftBoost(this.state);
    if (ok) {
      const b = this.state.boosts.find((x) => x.kind === 'gift');
      this.emit({ type: 'toast', text: `Geschenk-Boost: ${GIFT.factor}× Tempo für Etagen, Aufzug und Lieferwagen, noch ${formatDuration(Math.ceil(b?.remaining ?? GIFT.duration))}`, tone: 'gold' });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  /** Uses a golden bean from the reward inventory. */
  redeemBean(): A.GoldenReward | null {
    const r = A.redeemGoldenBean(this.state);
    if (r) {
      this.emit({ type: 'golden', reward: r });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return r;
  }

  /** Starts the next rank of a research node (costs Rezeptpunkte). */
  research(id: ResearchId): boolean {
    const ok = startResearch(this.state, id);
    if (ok) {
      this.emit({ type: 'researchStarted', id });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  /** Opens the next city (see actions.openFiliale). */
  openFiliale(): CityId | null {
    const stars = this.state.filialen.earned;
    const city = A.openFiliale(this.state);
    if (city) {
      this.income.reset();
      this.emit({ type: 'filialeOpened', city, stars: this.state.filialen.earned - stars });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return city;
  }

  /** Switches to a city opened before (see actions.switchCity). */
  switchCity(id: CityId): boolean {
    const stars = this.state.filialen.earned;
    const ok = A.switchCity(this.state, id);
    if (ok) {
      this.income.reset();
      this.emit({ type: 'citySwitched', city: id, stars: this.state.filialen.earned - stars });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  buyStarBonus(id: StarBonusId): boolean {
    const ok = A.buyStarBonus(this.state, id);
    if (ok) {
      this.emit({ type: 'starBought', id, rank: this.state.filialen.ranks[id] ?? 0 });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  /** Starts the next rank of a Meisterrezept. */
  startMaster(id: MasterId): boolean {
    const ok = startMaster(this.state, id);
    if (ok) {
      this.emit({ type: 'researchStarted', id });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  /** "Marke verkaufen": crowns for a fresh start (see actions.sellBrand). */
  sellBrand(): number {
    const crowns = A.sellBrand(this.state);
    if (crowns > 0) {
      this.income.reset();
      this.emit({ type: 'brandSold', crowns });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return crowns;
  }

  claimQuest(): number {
    const r = A.claimQuest(this.state);
    if (r > 0) {
      this.emit({ type: 'quest', reward: r });
      this.persist(false);
    }
    this.notify(true);
    return r;
  }

  setSettings(patch: Partial<Settings>): void {
    this.state.settings = { ...this.state.settings, ...patch };
    this.persist(false);
    this.notify(true);
  }

  dismissOffline(): void {
    this.offlineReport = null;
    this.notify(true);
  }

  /** Flow of the works on screen. */
  flow() {
    return analyzeFlow(this.view);
  }

  /* ---------------- Lieferverträge ---------------- */

  /** A contract finished during an absence (the offline simulation sends no events). */
  private announceContract(before: string | undefined): void {
    const a = this.state.contracts.active;
    if (before !== 'active' || !a || a.status === 'active') return;
    this.emit({ type: a.status === 'delivered' ? 'contractDelivered' : 'contractFailed', customer: a.customer });
  }

  /** Opens the board when the 2nd floor stands and keeps its offers filled. */
  refreshContracts(): void {
    if (C.checkContractsOpen(this.state)) {
      this.emit({ type: 'contractsOpen' });
      this.persist(false);
    }
    if (C.refreshBoard(this.state)) this.notify(true);
  }

  acceptContract(slot: number): boolean {
    const a = C.acceptContract(this.state, slot);
    if (a) {
      this.emit({ type: 'contractAccepted', customer: a.customer });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return !!a;
  }

  declineOffer(slot: number): boolean {
    const ok = C.declineOffer(this.state, slot);
    if (ok) this.persist(false);
    this.notify(true);
    return ok;
  }

  cancelContract(): boolean {
    const ok = C.cancelContract(this.state);
    if (ok) this.persist(false);
    this.notify(true);
    return ok;
  }

  /** Collects a delivered contract (or clears a failed one). */
  closeContract(): C.ContractPayout | null {
    const had = this.state.contracts.active;
    if (!had || had.status === 'active') {
      this.emit({ type: 'fail' });
      return null;
    }
    const p = C.closeContract(this.state);
    if (p) this.bumpDaily('contractsDelivered', 1);
    this.emit({ type: 'contractClosed', payout: p });
    this.persist(true);
    this.notify(true);
    return p;
  }

  /* ---------------- Kronen-Schatzkammer ---------------- */

  buyTreasury(id: TreasuryId): boolean {
    const ok = T.buyTreasury(this.state, id);
    if (ok) {
      this.emit({ type: 'treasuryBought', id, rank: T.treasuryRank(this.state, id) });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  /* ---------------- Advent-Event ---------------- */

  /** Re-reads the calendar; starts a new season and announces a new door (and the Silvester event, 0.20.0). */
  refreshAdvent(): void {
    this.refreshSilvester();
    const before = this.advent;
    const p = W.adventPhase(eventNow());
    this.advent = p;
    const reset = W.syncSeason(this.state, p);
    const changed = reset || before.kind !== p.kind || (before.kind === 'active' && p.kind === 'active' && before.day !== p.day);
    if (!changed) return;
    if (p.kind === 'active' && (before.kind !== 'active' || before.day !== p.day)) this.emit({ type: 'adventDay', day: p.day });
    this.persist(false);
    this.notify(true);
  }

  private creditWinter(from: number, to: number): void {
    if (!W.eventRunning(this.advent)) return;
    const off = eventNow() - Date.now();
    const t = W.creditWinterAbsence(this.state, from + off, to + off);
    if (t.stars > 0 && (to - from) / 1000 >= BALANCE.offline.reportThresholdSeconds) this.emit({ type: 'winterStars', amount: t.stars, reason: 'offline' });
  }

  private tickWinter(seconds: number): void {
    const t = W.advanceWinter(this.state, seconds);
    if (t.stars <= 0) return;
    t.batches.forEach((n, floor) => {
      if (n > 0) this.emit({ type: 'winterBatch', floor, stars: n * W.batchStars(this.state, floor) });
    });
  }

  winterTap(floor: number): W.WinterTap {
    const r = W.tapWinterFloor(this.state, floor, this.advent);
    this.emit({ type: 'winterTap', floor, result: r });
    this.notify(true);
    return r;
  }

  winterUpgrade(floor: number): boolean {
    const before = this.state.winter.floors[floor]?.level ?? 0;
    const ok = W.upgradeWinterFloor(this.state, floor, this.advent);
    if (ok) {
      const after = this.state.winter.floors[floor].level;
      this.emit({ type: 'winterUpgrade', floor, milestone: W.nextDoubling(before) <= after });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  winterBuild(floor: number): boolean {
    const ok = W.buildWinterFloor(this.state, floor, this.advent);
    if (ok) {
      this.emit({ type: 'winterBuilt', floor });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  openDoor(day: number): boolean {
    const ok = W.openDoor(this.state, day, this.advent);
    if (ok) {
      this.emit({ type: 'doorOpened', day });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  claimDoor(day: number): W.DoorPayout | null {
    const r = W.claimDoor(this.state, day, this.advent);
    if (r) {
      this.emit({ type: 'doorClaimed', day, managerId: r.manager?.id ?? null });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return r;
  }

  /** Next level of the Autoklicker for the Lebkuchen-Manufaktur (0.16.1). */
  buyClicker(): boolean {
    const ok = W.buyClicker(this.state, this.advent);
    if (ok) {
      const lvl = this.state.winter.clicker;
      this.emit({ type: 'toast', text: `Autoklicker Stufe ${lvl}: ${W.clickerTaps(this.state)}× pro Sekunde auf jede Etage`, tone: 'gold' });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  /* ---------------- Silvester-Event (0.20.0) ---------------- */

  private refreshSilvester(): void {
    const before = this.silvester;
    const p = S.silvesterPhase(eventNow());
    this.silvester = p;
    const reset = S.syncSilvester(this.state, p);
    const newDay = p.kind === 'active' && (before.kind !== 'active' || before.day !== p.day);
    if (!reset && !newDay && before.kind === p.kind) return;
    if (newDay && p.kind === 'active') this.emit({ type: 'silvesterDay', day: p.day });
    this.persist(false);
    this.notify(true);
  }

  private creditSilvester(from: number, to: number): void {
    if (!S.silvesterRunning(this.silvester)) return;
    const off = eventNow() - Date.now();
    const t = S.creditSilvesterAbsence(this.state, from + off, to + off);
    if (t.sparks > 0 && (to - from) / 1000 >= BALANCE.offline.reportThresholdSeconds) this.emit({ type: 'sparks', amount: t.sparks, reason: 'offline' });
  }

  private tickSilvester(seconds: number): void {
    const t = S.advanceSilvester(this.state, seconds);
    if (t.sparks <= 0) return;
    t.batches.forEach((n, station) => {
      if (n > 0) this.emit({ type: 'silvesterBatch', station, sparks: n * S.batchSparks(this.state, station) });
    });
  }

  silvesterTap(station: number): S.SilvesterTap {
    const r = S.tapStation(this.state, station, this.silvester);
    this.emit({ type: 'silvesterTap', station, result: r });
    this.notify(true);
    return r;
  }

  silvesterUpgrade(station: number): boolean {
    const before = this.state.silvester.stations[station]?.level ?? 0;
    const ok = S.upgradeStation(this.state, station, this.silvester);
    if (ok) {
      const after = this.state.silvester.stations[station].level;
      this.emit({ type: 'silvesterUpgrade', station, milestone: W.nextDoubling(before) <= after });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  silvesterBuild(station: number): boolean {
    const ok = S.buildStation(this.state, station, this.silvester);
    if (ok) {
      this.emit({ type: 'silvesterBuilt', station });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  openCharm(day: number): boolean {
    const ok = S.openCharm(this.state, day, this.silvester);
    if (ok) {
      this.emit({ type: 'charmOpened', day });
      this.persist(false);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  claimCharm(day: number): S.CharmPayout | null {
    const r = S.claimCharm(this.state, day, this.silvester);
    if (r) {
      this.emit({ type: 'charmClaimed', day, managerId: r.manager?.id ?? null });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return r;
  }

  buyIgniter(): boolean {
    const ok = S.buyIgniter(this.state, this.silvester);
    if (ok) {
      this.emit({ type: 'toast', text: `Zündautomat Stufe ${this.state.silvester.igniter}: ${S.igniterTaps(this.state)}× pro Sekunde auf jede Station`, tone: 'gold' });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return ok;
  }

  buySparks(id: SilvesterShopItem['id']): boolean {
    const item = S.buySparkItem(this.state, id, this.silvester);
    if (item) {
      this.emit({ type: 'sparkBought', id });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return !!item;
  }

  buyWinter(id: ShopItem['id']): boolean {
    const item = W.buyShopItem(this.state, id, this.advent);
    if (item) {
      this.emit({ type: 'winterBought', id });
      this.persist(true);
    } else this.emit({ type: 'fail' });
    this.notify(true);
    return !!item;
  }
}

export function levelOf(s: GameState, station: StationId): number {
  if (station === 'lift') return s.lift.level;
  if (station === 'ship') return s.ship.level;
  return s.floors[Number(station.slice(1))].level;
}

function crossedMilestone(station: StationId, before: number, after: number): boolean {
  const list: readonly { level: number }[] =
    station === 'lift' ? BALANCE.lift.milestones : station === 'ship' ? BALANCE.shipping.milestones : BALANCE.floorMilestones;
  return list.some((m) => m.level > before && m.level <= after);
}

export function newStateWithDefaults(): GameState {
  return createGame(Date.now(), undefined, defaultSettings());
}
