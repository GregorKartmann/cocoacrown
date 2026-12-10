/**
 * Save migrations. Each entry upgrades plain save data from version N to N+1.
 * Rules: never delete player progress, give new fields safe defaults, keep
 * migrations pure so they can be unit-tested with old fixtures.
 *
 * Version history
 *   1 – first public vertical slice (Manufaktur, 5 Etagen)
 *   2 – prestige "Marke verkaufen" (crowns), manager home stations, smooth tap time
 *   3 – floors 6–8 (appended locked), Rezeptlabor (research state; the lab
 *       opens right away if the 3rd floor already stands)
 *   4 – Erfolge, Tagesziele und Serie, Belohnungen; lifetime records for the
 *       achievements are taken from the current game (and the prestige best time)
 *   5 – Advent-Event „Lebkuchen-Manufaktur“: empty winter state (the season
 *       starts on the first load in November or December), Winterdeko on
 *   6 – Lieferverträge (board opens on the first load if the 2nd floor stands)
 *       and Kronen-Schatzkammer (no crowns spent yet)
 *   7 – floors 9 and 10 appended, locked
 *   8 – stats.records (Meilensteine): level records taken from the current
 *       game, everything else starts at zero
 *  11 – own factory per city (0.12.0): opened/current from the 0.11 tour,
 *       paused cities without a factory start fresh when visited; stars are
 *       re-earned with the square root of the crowns behind them (about one
 *       star per 250 crowns before), bonus ranks bought cheapest first
 *  10 – filialen.cities: cities already left (0.11.0 saves) count with an
 *       Ausbaugrad of 70 %, about what the 10th floor stands at
 *  12 – Holding-Stufen (0.16.0): no holding levels yet; they arrive with the
 *       next refresh from the server
 *  13 – Geschenke von Freunden (0.18.0): no gift boosts in stock yet; boost
 *       kind "gift" (older versions refuse such a save instead of breaking)
 *  14 – Feuerwerk-Werkstatt (0.20.0): a fresh Silvester event (decoded with
 *       defaults; the version keeps older apps from loading such a save)
 *  15 – Hafen-Kontor (0.21.0): a fresh Kontor. Only new keys: nothing of the
 *       Manufaktur changes, so the emergency build 0.20.1 reads such a save
 *       (and keeps it aside) should 0.21 have to be rolled back
 *   9 – Filialen (still in the Stammhaus, no stars), Meisterrezepte at rank 0
 *       (the Meisterbuch opens at once if the lab is complete), records for
 *       crowns, lab and treasury taken from the current game
 */
import { BALANCE } from '../config/balance';
import { RESEARCH } from '../config/research';
import { STAR_BONUSES, cityFor, starsFor } from '../config/filialen';

export type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

export const MIGRATIONS: Record<number, Migration> = {
  11: (d) => ({ ...d, holding: { levels: {}, name: null } }),
  12: (d) => ({ ...d, rewards: { ...((d.rewards as Record<string, unknown> | undefined) ?? {}), giftBoosts: 0 } }),
  13: (d) => ({ ...d, silvester: {} }),
  14: (d) => ({ ...d, kontor: {}, kontorInfo: {} }),
  1: (d) => {
    const stats = (d.stats ?? {}) as Record<string, unknown>;
    return {
      ...d,
      // A v1 player has never sold the brand: the current run started with the game.
      prestige: { crowns: 0, runs: 0, runStartEarned: '0', runStartPlay: 0, bestFloor5: null },
      managers: Array.isArray(d.managers) ? d.managers.map((m) => ({ ...(m as object), home: null })) : d.managers,
      stats,
    };
  },
  2: (d) => {
    const floors = Array.isArray(d.floors) ? [...(d.floors as Record<string, unknown>[])] : [];
    while (floors.length < 8) {
      floors.push({ unlocked: false, level: 1, progress: 0, running: false, buffer: '0', managerId: null, stalled: false, tapBudget: 6, rush: 0 });
    }
    const third = floors[2] as { unlocked?: boolean } | undefined;
    const prestige = (d.prestige ?? {}) as { runs?: number };
    // Starting credit: the Rezeptpunkte this run would have earned so far.
    const reached = (list: readonly { level: number }[], level: unknown) => list.filter((m) => typeof level === 'number' && m.level <= level).length;
    let points = 0;
    for (const f of floors as { unlocked?: boolean; level?: number }[]) if (f.unlocked) points += 1 + reached(BALANCE.floorMilestones, f.level);
    points += reached(BALANCE.lift.milestones, (d.lift as { level?: number } | undefined)?.level);
    points += reached(BALANCE.shipping.milestones, (d.ship as { level?: number } | undefined)?.level);
    points += Math.min(50, Number((d.quest as { index?: number } | undefined)?.index ?? 0) || 0);
    return {
      ...d,
      floors,
      research: { points, earned: points, ranks: {}, active: null, open: !!third?.unlocked || (prestige.runs ?? 0) > 0 },
    };
  },
  3: (d) => {
    const floors = (Array.isArray(d.floors) ? d.floors : []) as { unlocked?: boolean; level?: number }[];
    const open = floors.filter((f) => f.unlocked);
    const prestige = (d.prestige ?? {}) as { bestFloor5?: number | null; runs?: number };
    const reached5 = prestige.bestFloor5 !== null && prestige.bestFloor5 !== undefined;
    const stats = { ...((d.stats ?? {}) as Record<string, unknown>) };
    stats.maxFloorLevel = Math.max(1, ...open.map((f) => (typeof f.level === 'number' ? f.level : 1)));
    stats.maxFloors = Math.max(1, open.length, reached5 ? 5 : 0);
    // daily state is created on load (time zone of this device)
    return { ...d, stats, goals: { claimed: [] }, rewards: { freeHires: 0, goldenBeans: 0 } };
  },
  10: (d) => {
    const f = (d.filialen ?? {}) as Record<string, unknown>;
    const count = typeof f.count === 'number' ? Math.max(0, Math.floor(f.count)) : 0;
    const tour = Array.from({ length: count + 1 }, (_, k) => cityFor(k).id);
    const opened = [...new Set(tour)];
    const current = cityFor(count).id;
    // the crowns behind the old stars, spread over the cities left (one star was 250 crowns)
    const oldEarned = typeof f.earned === 'number' ? f.earned : 0;
    const crownsLeft: Record<string, number> = {};
    for (let k = 0; k < count; k++) crownsLeft[tour[k]] = (crownsLeft[tour[k]] ?? 0) + (oldEarned * 250) / count;
    const starsGiven: Record<string, number> = {};
    for (const [c, crowns] of Object.entries(crownsLeft)) starsGiven[c] = starsFor(crowns);
    const earned = Object.values(starsGiven).reduce((a, n) => a + n, 0);
    // keep the bought ranks as far as the new stars reach, cheapest ranks first
    const old = (f.ranks ?? {}) as Record<string, number>;
    const ranks: Record<string, number> = {};
    let budget = earned;
    for (;;) {
      let best: { id: string; cost: number } | null = null;
      for (const b of STAR_BONUSES) {
        const r = ranks[b.id] ?? 0;
        if (r >= Math.min(b.costs.length, old[b.id] ?? 0)) continue;
        const cost = b.costs[r];
        if (cost <= budget && (!best || cost < best.cost)) best = { id: b.id, cost };
      }
      if (!best) break;
      ranks[best.id] = (ranks[best.id] ?? 0) + 1;
      budget -= best.cost;
    }
    return { ...d, filialen: { ...f, count: opened.length - 1, opened, current, saved: {}, starsGiven, earned, stars: budget, ranks } };
  },
  9: (d) => {
    const f = (d.filialen ?? {}) as Record<string, unknown>;
    const count = typeof f.count === 'number' ? f.count : 0;
    const cities: Record<string, number> = {};
    for (let k = 0; k < count; k++) cities[cityFor(k).id] = 0.7;
    return { ...d, filialen: { ...f, cities } };
  },
  8: (d) => {
    const research = (d.research ?? {}) as Record<string, unknown>;
    const ranks = (research.ranks ?? {}) as Record<string, unknown>;
    const done = (id: string) => (typeof ranks[id] === 'number' ? (ranks[id] as number) : 0);
    let labRanks = 0;
    const branchDone = new Map<string, boolean>();
    for (const n of RESEARCH) {
      const r = Math.min(n.maxRank, done(n.id));
      labRanks += r;
      branchDone.set(n.branch, (branchDone.get(n.branch) ?? true) && r >= n.maxRank);
    }
    const labBranches = [...branchDone.values()].filter(Boolean).length;
    const prestige = (d.prestige ?? {}) as Record<string, unknown>;
    const treasury = (prestige.treasury ?? {}) as Record<string, unknown>;
    const treasuryRanks = Object.values(treasury).reduce<number>((a, v) => a + (typeof v === 'number' ? v : 0), 0);
    const stats = (d.stats ?? {}) as Record<string, unknown>;
    const records = (stats.records ?? {}) as Record<string, unknown>;
    return {
      ...d,
      research: { ...research, master: {}, masterOpen: labRanks === RESEARCH.reduce((a, n) => a + n.maxRank, 0) },
      filialen: { count: 0, stars: 0, earned: 0, ranks: {}, startEarned: '0' },
      stats: {
        ...stats,
        records: { ...records, maxCrowns: typeof prestige.crowns === 'number' ? prestige.crowns : 0, labRanks, labBranches, treasuryRanks },
      },
    };
  },
  7: (d) => {
    const floors = Array.isArray(d.floors) ? (d.floors as Record<string, unknown>[]) : [];
    const lvl = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(1, Math.floor(x)) : 1);
    const built = floors.map((f) => (f && f.unlocked ? lvl(f.level) : 0));
    const ranked = built.filter((l) => l > 0).sort((a, b) => b - a);
    const lift = (d.lift ?? {}) as Record<string, unknown>;
    const ship = (d.ship ?? {}) as Record<string, unknown>;
    const staffed = floors.filter((f) => f && f.unlocked && f.managerId).length + (lift.managerId ? 1 : 0) + (ship.managerId ? 1 : 0);
    const stats = (d.stats ?? {}) as Record<string, unknown>;
    const records = {
      floorBest: BALANCE.floors.map((_, i) => built[i] ?? 0),
      levelRank: BALANCE.floors.map((_, i) => ranked[i] ?? 0),
      liftBest: lvl(lift.level),
      shipBest: lvl(ship.level),
      bestIncome: 0,
      flowNow: 0,
      bestFlow: 0,
      bestSale: 0,
      bestFloor8: null,
      contractStreak: 0,
      bestContractStreak: 0,
      customers: [],
      maxStaffed: staffed,
    };
    return { ...d, stats: { ...stats, records } };
  },
  6: (d) => {
    const floors = Array.isArray(d.floors) ? [...(d.floors as Record<string, unknown>[])] : [];
    while (floors.length < 10) {
      floors.push({ unlocked: false, level: 1, progress: 0, running: false, buffer: '0', managerId: null, stalled: false, tapBudget: 6, rush: 0 });
    }
    return { ...d, floors };
  },
  5: (d) => {
    const prestige = { ...((d.prestige ?? {}) as Record<string, unknown>), spent: 0, treasury: {} };
    return { ...d, prestige };
  },
  4: (d) => {
    const settings = { ...((d.settings ?? {}) as Record<string, unknown>), winterDecor: true };
    return {
      ...d,
      settings,
      winter: {
        season: 0,
        stars: 0,
        earned: 0,
        floors: [0, 1, 2].map((i) => ({ built: i === 0, level: 1, progress: 0, running: false })),
        opened: [],
        claimed: [],
        shop: {},
        shopDay: {},
      },
    };
  },
};

export function migrate(
  data: Record<string, unknown>,
  from: number,
  to: number,
  migrations: Record<number, Migration> = MIGRATIONS,
): Record<string, unknown> {
  let d = data;
  for (let v = from; v < to; v++) {
    const m = migrations[v];
    if (!m) throw new Error(`Keine Migration von Version ${v} auf ${v + 1}.`);
    d = m(d);
  }
  return d;
}
