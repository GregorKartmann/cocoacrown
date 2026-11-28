import { describe, expect, it } from 'vitest';
import { CITIES, FILIALE, STAR_BONUSES, cityBonus, cityFactor, cityGrade, crownsForNextStar, currentCity, starFactor, starValue, starsFor, syncStars } from '../src/config/filialen';
import { MASTER, masterCost } from '../src/config/master';
import { RESEARCH } from '../src/config/research';
import { D } from '../src/core/num';
import { checksum, decodeSave, encodeSave, toPlain } from '../src/save/serialize';
import { buyStarBonus, filialeReady, openFiliale, sellBrand, switchCity, unlockFloor } from '../src/sim/actions';
import { claimAchievement } from '../src/sim/goals';
import { crownsAvailable, liftStats, shipStats, analyzeFlow } from '../src/sim/formulas';
import { advanceResearch, masterRank, startMaster, startResearch, whyNotMaster } from '../src/sim/research';
import type { GameState } from '../src/sim/types';
import { giveManager, newGame } from './helpers';

/** A run with all ten floors and `crowns` crowns. */
function tenFloors(crowns: number): GameState {
  const s = newGame();
  s.money = D(1e30);
  s.prestige.crowns = 5000; // past the crown seals of floors 9 and 10
  s.prestige.runs = 12;
  s.prestige.bestFloor5 = 300;
  for (let i = 1; i < 10; i++) expect(unlockFloor(s, i)).toBe(true);
  s.prestige.crowns = crowns;
  return s;
}

function completeLab(s: GameState) {
  for (const n of RESEARCH) s.research.ranks[n.id] = n.maxRank;
}

describe('Filialen', () => {
  it('öffnen erst mit der 10. Etage; Sterne wachsen mit der Wurzel der Kronen', () => {
    const s = newGame();
    expect(filialeReady(s)).toBe(false);
    expect(openFiliale(s)).toBeNull();
    expect(s.filialen.opened).toEqual(['stammhaus']);
    expect(filialeReady(tenFloors(2100))).toBe(true);
    expect([0, 31, 32, 2000, 8000, 279500].map(starsFor)).toEqual([0, 0, 1, 8, 16, 94]);
  });

  it('Sterne kommen aus den Kronen der Stadt, sobald Etage 10 einmal stand', () => {
    const s = newGame();
    s.prestige.crowns = 2000;
    expect(syncStars(s)).toBe(0); // Filialen not open yet
    s.stats.maxFloors = 10;
    expect(syncStars(s)).toBe(8);
    expect(syncStars(s)).toBe(0);
    s.prestige.crowns = 2600;
    expect(syncStars(s)).toBe(1);
    expect(s.filialen).toMatchObject({ stars: 9, earned: 9, starsGiven: { stammhaus: 9 } });
    expect(crownsForNextStar(s)).toBe(Math.ceil(100 * FILIALE.crownsPerStarSquared));
  });

  it('Eröffnen: neue Stadt bei null, die alte pausiert mit allem', () => {
    const s = tenFloors(2100);
    s.prestige.treasury = { startkapital: 3 };
    s.prestige.spent = 40;
    s.goals.claimed = ['floor_10'];
    s.stats.totalEarned = D(1e22);
    s.prestige.runStartEarned = D(1e22);
    const money = s.money;
    expect(openFiliale(s)).toBe('bruessel');
    expect(s.filialen).toMatchObject({ count: 1, opened: ['stammhaus', 'bruessel'], current: 'bruessel', stars: 8, earned: 8 });
    expect(s.filialen.startEarned.eq(1e22)).toBe(true);
    expect(s.prestige).toMatchObject({ crowns: 0, spent: 0, treasury: {}, runs: 12 });
    expect(s.floors.filter((f) => f.unlocked).length).toBe(1);
    expect(s.money.lt(1e6)).toBe(true);
    const home = s.filialen.saved.stammhaus!;
    expect(home.crowns).toBe(2100);
    expect(home.treasury).toEqual({ startkapital: 3 });
    expect(home.floors.filter((f) => f.unlocked).length).toBe(10);
    expect(home.money.eq(money)).toBe(true);
    expect(s.goals.claimed).toEqual(['floor_10']);
    expect(s.stats.records.maxCrowns).toBe(2100);
    expect(s.stats.records.treasuryRanks).toBe(3);
    expect(currentCity(s).id).toBe('bruessel');
    expect(starFactor(s)).toBeCloseTo(1.4, 9);
  });

  it('Zurückwechseln: die Stadt macht genau dort weiter, nichts lief im Hintergrund', () => {
    const s = tenFloors(2100);
    s.floors[3].level = 77;
    s.stats.totalEarned = D(1e21);
    s.prestige.runStartEarned = D(5e20);
    s.stats.playSeconds = 1000;
    s.prestige.runStartPlay = 400;
    const pendingHome = crownsAvailable(s);
    openFiliale(s);
    // play in Brüssel: earnings and time pass there only
    s.stats.totalEarned = s.stats.totalEarned.add(1e12);
    s.stats.playSeconds += 3600;
    s.prestige.crowns = 40;
    s.floors[0].level = 33;
    expect(switchCity(s, 'stammhaus')).toBe(true);
    expect(currentCity(s).id).toBe('stammhaus');
    expect(s.floors[3].level).toBe(77);
    expect(s.floors.filter((f) => f.unlocked).length).toBe(10);
    expect(s.prestige.crowns).toBe(2100);
    expect(s.stats.playSeconds - s.prestige.runStartPlay).toBe(600);
    expect(crownsAvailable(s)).toBe(pendingHome);
    // and Brüssel waits as it was
    const br = s.filialen.saved.bruessel!;
    expect(br.crowns).toBe(40);
    expect(br.floors[0].level).toBe(33);
    expect(switchCity(s, 'bruessel')).toBe(true);
    expect(s.floors[0].level).toBe(33);
    expect(s.prestige.crowns).toBe(40);
    expect(switchCity(s, 'bruessel')).toBe(false);
    expect(switchCity(s, 'wien')).toBe(false);
  });

  it('Kronen zählen in der neuen Stadt von vorn, mit Kronenprägung mehr', () => {
    const s = tenFloors(2000);
    s.stats.totalEarned = D(1e22);
    s.prestige.runStartEarned = D(1e22);
    openFiliale(s);
    expect(crownsAvailable(s)).toBe(0);
    s.stats.totalEarned = s.stats.totalEarned.add(1e9);
    const fresh = newGame();
    fresh.stats.totalEarned = D(1e9);
    expect(crownsAvailable(s)).toBe(crownsAvailable(fresh));
    expect(crownsAvailable(s)).toBeGreaterThan(0);
    s.filialen.stars = 10;
    expect(buyStarBonus(s, 'kronenpraegung')).toBe(true);
    expect(buyStarBonus(s, 'kronenpraegung')).toBe(true);
    expect(starValue(s, 'kronenpraegung')).toBeCloseTo(0.4, 9);
    expect(crownsAvailable(s)).toBe(Math.floor(crownsAvailable(fresh) * 1.4 + 1e-9));
    s.prestige.bestFloor5 = 100;
    const gained = sellBrand(s);
    expect(gained).toBeGreaterThan(0);
    expect(s.prestige.crowns).toBe(gained);
  });

  it('Stern-Boni kosten Sterne, haben Höchstränge und wirken', () => {
    const s = newGame();
    s.filialen.stars = 200;
    const lift0 = liftStats(s).capacity;
    const ship0 = shipStats(s).capacity;
    expect(buyStarBonus(s, 'lieferflotte')).toBe(true);
    expect(liftStats(s).capacity.div(lift0).toNumber()).toBeCloseTo(1.25, 6);
    expect(shipStats(s).capacity.div(ship0).toNumber()).toBeCloseTo(1.25, 6);
    const m0 = s.money;
    expect(buyStarBonus(s, 'gruenderkapital')).toBe(true);
    expect(s.money.sub(m0).toNumber()).toBe(1e6);
    for (const b of STAR_BONUSES) {
      while (buyStarBonus(s, b.id)) {
        /* buy out */
      }
      expect(s.filialen.ranks[b.id]).toBe(b.costs.length);
    }
    const before = s.filialen.stars;
    expect(buyStarBonus(s, 'belegschaft')).toBe(false);
    expect(s.filialen.stars).toBe(before);
  });

  it('Belegschaft und Rezeptarchiv bestimmen, was in die neue Stadt mitkommt', () => {
    const s = tenFloors(2000);
    for (let i = 0; i < 10; i++) giveManager(s, 'floor', `f${i}` as never, 'speed', i % 4);
    giveManager(s, 'lift', 'lift');
    completeLab(s);
    s.filialen.stars = 8;
    buyStarBonus(s, 'belegschaft'); // 4 managers
    buyStarBonus(s, 'rezeptarchiv'); // a third of the lab
    openFiliale(s);
    expect(s.managers.length).toBe(4);
    expect(s.managers.every((m) => m.rarity >= 2)).toBe(true);
    expect(s.hires.floor + s.hires.lift + s.hires.ship).toBe(4);
    for (const n of RESEARCH) expect(s.research.ranks[n.id]).toBe(Math.floor(n.maxRank / 3));
    expect(s.stats.records.labBranches).toBe(4);
    // the Stammhaus keeps all of its managers and its whole lab
    const home = s.filialen.saved.stammhaus!;
    expect(home.managers.length).toBe(11);
    expect(RESEARCH.every((n) => home.ranks[n.id] === n.maxRank)).toBe(true);
    const ids = new Set([...home.managers, ...s.managers].map((m) => m.id));
    expect(ids.size).toBe(15);
  });

  it('ohne Boni startet die neue Stadt ohne Manager und Forschung; die laufende Forschung pausiert mit ihrer Stadt', () => {
    const s = tenFloors(2000);
    giveManager(s, 'floor', 'f0');
    s.research.open = true;
    s.research.points = 5;
    expect(startResearch(s, 'schnellere_zyklen')).toBe(true);
    openFiliale(s);
    expect(s.managers.length).toBe(0);
    expect(s.research.active).toBeNull();
    expect(Object.values(s.research.ranks).every((r) => r === 0)).toBe(true);
    expect(s.research.open).toBe(true);
    switchCity(s, 'stammhaus');
    expect(s.research.active?.id).toBe('schnellere_zyklen');
    expect(s.managers.length).toBe(1);
  });

  it('vier Städte: danach gibt es keine neue mehr', () => {
    const s = tenFloors(2000);
    s.prestige.crowns = 5000;
    for (const id of ['bruessel', 'zuerich', 'wien']) {
      for (let i = 1; i < 10; i++) unlockFloor(s, i);
      expect(openFiliale(s)).toBe(id);
      s.money = D(1e30);
      s.prestige.crowns = 5000;
    }
    for (let i = 1; i < 10; i++) unlockFloor(s, i);
    expect(filialeReady(s)).toBe(false);
    expect(openFiliale(s)).toBeNull();
    expect(s.filialen.opened).toEqual(['stammhaus', 'bruessel', 'zuerich', 'wien']);
    for (const c of CITIES) {
      expect(c.map[0]).toBeGreaterThan(0.05);
      expect(c.map[0]).toBeLessThan(0.95);
    }
  });

  it('Erfolge für Kronen, Labor und Schatzkammer überstehen den Wechsel', () => {
    const s = tenFloors(1600);
    completeLab(s);
    s.prestige.treasury = { startkapital: 5, startetagen: 5, startaufzug: 5, startlager: 5, startmanager: 2, offline_zeit: 2 };
    openFiliale(s);
    expect(s.prestige.crowns).toBe(0);
    expect(claimAchievement(s, 'crowns_1500')).not.toBeNull();
    expect(claimAchievement(s, 'lab_all')).not.toBeNull();
  });
});

describe('Meisterrezepte', () => {
  it('öffnen erst mit komplettem Labor, kosten mehr je Rang und wirken', () => {
    const s = newGame();
    s.research.open = true;
    s.research.points = 10000;
    expect(whyNotMaster(s, 'edelkakao')).toBe('closed');
    completeLab(s);
    // the last lab rank completing opens the book
    s.research.ranks.premiumsortiment -= 1;
    expect(startResearch(s, 'premiumsortiment')).toBe(true);
    advanceResearch(s, 1e6, null);
    expect(s.research.masterOpen).toBe(true);
    const price0 = analyzeFlow(s).priceFactor;
    expect(startMaster(s, 'edelkakao')).toBe(true);
    expect(startMaster(s, 'feinconche')).toBe(false); // lab busy
    advanceResearch(s, 1e6, null);
    expect(masterRank(s, 'edelkakao')).toBe(1);
    expect(analyzeFlow(s).priceFactor / price0).toBeCloseTo(1.03, 9);
    expect(masterCost(0)).toBe(8);
    expect(masterCost(10)).toBeGreaterThan(masterCost(9));
  });

  it('bleiben beim Markenverkauf und beim Umzug', () => {
    const s = tenFloors(2000);
    completeLab(s);
    s.research.masterOpen = true;
    for (const m of MASTER) s.research.master[m.id] = 3;
    s.stats.totalEarned = D(1e25);
    openFiliale(s);
    expect(MASTER.every((m) => s.research.master[m.id] === 3)).toBe(true);
    expect(s.research.masterOpen).toBe(true);
  });
});

describe('Spielstand v9', () => {
  it('migriert v8: Stammhaus ohne Sterne, Meisterbuch offen bei komplettem Labor', () => {
    const s = tenFloors(900);
    completeLab(s);
    s.prestige.treasury = { startkapital: 2 };
    const plain = toPlain(s) as Record<string, unknown>;
    delete plain.filialen;
    const research = { ...(plain.research as Record<string, unknown>) };
    delete research.master;
    delete research.masterOpen;
    plain.research = research;
    const stats = { ...(plain.stats as Record<string, unknown>) };
    const rec = { ...(stats.records as Record<string, unknown>) };
    for (const k of ['maxCrowns', 'labRanks', 'labBranches', 'treasuryRanks']) delete rec[k];
    plain.stats = { ...stats, records: rec };
    plain.version = 8;
    const data = JSON.stringify(plain);
    const back = decodeSave({ format: 'cocoa-crown-save', version: 8, savedAt: 1, checksum: checksum(data), data });
    expect(back.filialen.count).toBe(0);
    expect(back.filialen.startEarned.eq(0)).toBe(true);
    expect(back.research.masterOpen).toBe(true);
    expect(back.research.master.edelkakao).toBe(0);
    expect(back.stats.records.maxCrowns).toBe(900);
    expect(back.stats.records.labBranches).toBe(4);
    expect(back.stats.records.treasuryRanks).toBe(2);
  });

  it('Speichern und Laden behält Filialen und Meisterrezepte', () => {
    const s = tenFloors(2000);
    s.stats.totalEarned = D(3e21);
    openFiliale(s);
    buyStarBonus(s, 'lieferflotte');
    s.research.master.kuehlkette = 4;
    s.research.masterOpen = true;
    s.research.active = { id: 'doppelform', remaining: 100, total: 1800 };
    const again = decodeSave(encodeSave(s));
    expect(again.filialen.count).toBe(1);
    expect(again.filialen.stars).toBe(s.filialen.stars);
    expect(again.filialen.ranks).toEqual({ lieferflotte: 1 });
    expect(again.filialen.startEarned.eq(s.filialen.startEarned)).toBe(true);
    expect(again.research.master.kuehlkette).toBe(4);
    expect(again.research.active?.id).toBe('doppelform');
  });
});

describe('Filialbonus (0.11.1)', () => {
  const setLevels = (s: GameState, lv: number[]) => lv.forEach((l, i) => (s.floors[i].level = l));

  it('Ausbaugrad: zehn Etagen, jede zählt bis Level 100', () => {
    const s = tenFloors(2000);
    setLevels(s, [150, 120, 100, 100, 100, 100, 100, 100, 50, 10]);
    expect(cityGrade(s)).toBeCloseTo(0.86, 9);
    expect(cityBonus(0.86)).toBeCloseTo(FILIALE.cityBonusMax * 0.86 * 0.86, 9);
    expect(cityBonus(1)).toBe(FILIALE.cityBonusMax);
    expect(cityBonus(1.5)).toBe(FILIALE.cityBonusMax);
    expect(cityGrade(newGame())).toBeCloseTo(0.001, 9);
  });

  it('die verlassene Stadt liefert weiter, die aktuelle nicht', () => {
    const s = tenFloors(2000);
    setLevels(s, [100, 100, 100, 100, 100, 100, 100, 100, 100, 100]);
    expect(cityFactor(s)).toBe(1);
    s.stats.totalEarned = D(1e21);
    openFiliale(s);
    expect(s.filialen.cities.stammhaus).toBe(1);
    expect(cityFactor(s)).toBeCloseTo(1 + FILIALE.cityBonusMax, 9);
    // it lands in the sale price
    const before = analyzeFlow(s).priceFactor;
    s.filialen.cities.stammhaus = 0;
    expect(analyzeFlow(s).priceFactor).toBeLessThan(before);
  });

  it('kleiner Vorteil: höchstens +30 % aus drei anderen Städten; Rückkehr zählt den besseren Ausbau', () => {
    const s = newGame();
    s.filialen.opened = ['stammhaus', 'bruessel', 'zuerich', 'wien'];
    s.filialen.current = 'bruessel';
    s.filialen.cities = { stammhaus: 1, bruessel: 1, zuerich: 1, wien: 1 };
    expect(cityFactor(s)).toBeCloseTo(1 + 3 * FILIALE.cityBonusMax, 9);
    // a city keeps its best grade when it is left again with less
    const t = tenFloors(2000);
    setLevels(t, [100, 100, 100, 100, 100, 100, 100, 100, 100, 90]);
    t.stats.totalEarned = D(1e21);
    openFiliale(t);
    expect(t.filialen.cities.stammhaus).toBeCloseTo(0.99, 9);
    switchCity(t, 'stammhaus');
    t.floors[9].level = 20;
    switchCity(t, 'bruessel');
    expect(t.filialen.cities.stammhaus).toBeCloseTo(0.99, 9);
    // and improves it when it is built further
    switchCity(t, 'stammhaus');
    t.floors[9].level = 100;
    switchCity(t, 'bruessel');
    expect(t.filialen.cities.stammhaus).toBe(1);
  });

  it('Spielstand v9 → v10 → v11: schon verlassene Städte zählen mit 70 %', () => {
    const s = newGame();
    const plain = toPlain(s) as Record<string, unknown>;
    plain.filialen = { count: 2, stars: 3, earned: 16, ranks: { kronenpraegung: 1 }, startEarned: '0' };
    plain.version = 9;
    const data = JSON.stringify(plain);
    const back = decodeSave({ format: 'cocoa-crown-save', version: 9, savedAt: 1, checksum: checksum(data), data });
    expect(back.filialen.cities).toEqual({ stammhaus: 0.7, bruessel: 0.7 });
    expect(back.filialen.opened).toEqual(['stammhaus', 'bruessel', 'zuerich']);
    expect(back.filialen.current).toBe('zuerich');
    expect(cityFactor(back)).toBeCloseTo(1 + 2 * cityBonus(0.7), 9);
    const again = decodeSave(encodeSave(back));
    expect(again.filialen.cities).toEqual(back.filialen.cities);
  });
});

describe('Spielstand v11 (eigene Fabrik je Stadt)', () => {
  it('rechnet alte Sterne mit der Wurzel neu und kauft Boni günstigste zuerst nach', () => {
    const s = newGame();
    const plain = toPlain(s) as Record<string, unknown>;
    // like the 0.11 save from the report: 1.118 stars from the Stammhaus, all bonuses bought
    const ranks = Object.fromEntries(STAR_BONUSES.map((b) => [b.id, b.costs.length]));
    plain.filialen = { count: 1, stars: 1004, earned: 1118, ranks, startEarned: '0', cities: { stammhaus: 0.7 } };
    plain.version = 10;
    const data = JSON.stringify(plain);
    const back = decodeSave({ format: 'cocoa-crown-save', version: 10, savedAt: 1, checksum: checksum(data), data });
    const f = back.filialen;
    expect(f.earned).toBe(94);
    expect(f.starsGiven).toEqual({ stammhaus: 94 });
    expect(f.current).toBe('bruessel');
    expect(f.opened).toEqual(['stammhaus', 'bruessel']);
    const spent = STAR_BONUSES.reduce((a, b) => a + b.costs.slice(0, f.ranks[b.id] ?? 0).reduce((x, y) => x + y, 0), 0);
    expect(spent + f.stars).toBe(94);
    expect(spent).toBeGreaterThan(80);
    // the Stammhaus has no factory from that save: switching there starts it fresh
    expect(f.saved.stammhaus).toBeUndefined();
    expect(switchCity(back, 'stammhaus')).toBe(true);
    expect(back.floors.filter((x) => x.unlocked).length).toBe(1);
  });

  it('Speichern und Laden behält pausierte Städte vollständig', () => {
    const s = tenFloors(2000);
    s.floors[5].level = 66;
    giveManager(s, 'floor', 'f2', 'price', 3);
    s.stats.totalEarned = D(1e21);
    openFiliale(s);
    const again = decodeSave(encodeSave(s));
    const home = again.filialen.saved.stammhaus!;
    expect(home.floors[5].level).toBe(66);
    expect(home.managers.length).toBe(1);
    expect(home.crowns).toBe(2000);
    expect(home.earned.eq(s.filialen.saved.stammhaus!.earned)).toBe(true);
    expect(again.filialen.current).toBe('bruessel');
    switchCity(again, 'stammhaus');
    expect(again.floors[5].level).toBe(66);
    expect(again.managers[0].bonus).toBe('price');
  });
});
