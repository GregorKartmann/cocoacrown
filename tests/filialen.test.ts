import { describe, expect, it } from 'vitest';
import { CITIES, FILIALE, STAR_BONUSES, cityBonus, cityFactor, cityFor, cityGrade, starFactor, starValue } from '../src/config/filialen';
import { MASTER, masterCost } from '../src/config/master';
import { RESEARCH } from '../src/config/research';
import { D } from '../src/core/num';
import { checksum, decodeSave, encodeSave, toPlain } from '../src/save/serialize';
import { buyStarBonus, filialeReady, openFiliale, sellBrand, starsOnOpening, unlockFloor } from '../src/sim/actions';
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
  it('öffnen erst mit der 10. Etage; ein Stern je 250 Kronen', () => {
    const s = newGame();
    expect(filialeReady(s)).toBe(false);
    expect(openFiliale(s)).toBe(0);
    expect(s.filialen.count).toBe(0);
    const t = tenFloors(2100);
    expect(filialeReady(t)).toBe(true);
    expect(starsOnOpening(t)).toBe(Math.floor((2100 + crownsAvailable(t)) / FILIALE.crownsPerStar));
  });

  it('Umzug: Geld, Etagen, Kronen, Schatzkammer neu; Sterne, Erfolge, Rekorde bleiben', () => {
    const s = tenFloors(2100);
    s.prestige.treasury = { startkapital: 3 };
    s.prestige.spent = 40;
    s.goals.claimed = ['floor_10'];
    s.stats.totalEarned = D(1e22);
    s.prestige.runStartEarned = D(1e22);
    const stars = openFiliale(s);
    expect(stars).toBe(8);
    expect(s.filialen).toMatchObject({ count: 1, stars: 8, earned: 8 });
    expect(s.filialen.startEarned.eq(1e22)).toBe(true);
    expect(s.prestige.crowns).toBe(0);
    expect(s.prestige.spent).toBe(0);
    expect(s.prestige.treasury).toEqual({});
    expect(s.prestige.runs).toBe(12);
    expect(s.floors.filter((f) => f.unlocked).length).toBe(1);
    expect(s.money.lt(1e6)).toBe(true);
    expect(s.goals.claimed).toEqual(['floor_10']);
    expect(s.stats.records.maxCrowns).toBe(2100);
    expect(s.stats.records.treasuryRanks).toBe(3);
    expect(cityFor(s.filialen.count).id).toBe('bruessel');
    expect(starFactor(s)).toBeCloseTo(1.4, 9);
  });

  it('Kronen zählen in der neuen Stadt von vorn, mit Kronenprägung mehr', () => {
    const s = tenFloors(2000);
    s.stats.totalEarned = D(1e22);
    s.prestige.runStartEarned = D(1e22);
    openFiliale(s);
    expect(crownsAvailable(s)).toBe(0);
    // the first ~1e9 € in Brüssel give the same crowns as in a fresh game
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

  it('Belegschaft und Rezeptarchiv bestimmen, was mitzieht', () => {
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
  });

  it('ohne Boni bleibt kein Manager und kein Forschungsrang, laufende Forschung wird erstattet', () => {
    const s = tenFloors(2000);
    giveManager(s, 'floor', 'f0');
    s.research.open = true;
    s.research.points = 5;
    expect(startResearch(s, 'schnellere_zyklen')).toBe(true);
    const left = s.research.points;
    openFiliale(s);
    expect(s.managers.length).toBe(0);
    expect(s.research.active).toBeNull();
    expect(s.research.points).toBe(left + RESEARCH[0].cost[0]);
    expect(Object.values(s.research.ranks).every((r) => r === 0)).toBe(true);
    expect(s.research.open).toBe(true);
  });

  it('Städte: Stammhaus, Brüssel, Zürich, Wien, dann wieder Brüssel', () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => cityFor(n).id)).toEqual(['stammhaus', 'bruessel', 'zuerich', 'wien', 'bruessel', 'zuerich']);
    for (const c of CITIES) {
      expect(c.map[0]).toBeGreaterThan(0.05);
      expect(c.map[0]).toBeLessThan(0.95);
    }
  });

  it('Erfolge für Kronen, Labor und Schatzkammer überstehen den Umzug', () => {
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
    s.filialen.count = 4; // back in Brüssel
    s.filialen.cities = { stammhaus: 1, bruessel: 1, zuerich: 1, wien: 1 };
    expect(cityFor(4).id).toBe('bruessel');
    expect(cityFactor(s)).toBeCloseTo(1 + 3 * FILIALE.cityBonusMax, 9);
    // leave Brüssel again with less: the better grade stays
    const t = tenFloors(2000);
    t.filialen.count = 4;
    t.filialen.cities = { bruessel: 0.9 };
    setLevels(t, [100, 100, 100, 50, 50, 50, 50, 50, 10, 5]);
    t.stats.totalEarned = D(1e21);
    openFiliale(t);
    expect(t.filialen.cities.bruessel).toBe(0.9);
    expect(cityFor(t.filialen.count).id).toBe('zuerich');
  });

  it('Spielstand v9 → v10: schon verlassene Städte zählen mit 70 %', () => {
    const s = newGame();
    s.filialen.count = 2;
    const plain = toPlain(s) as Record<string, unknown>;
    const f = { ...(plain.filialen as Record<string, unknown>) };
    delete f.cities;
    plain.filialen = f;
    plain.version = 9;
    const data = JSON.stringify(plain);
    const back = decodeSave({ format: 'cocoa-crown-save', version: 9, savedAt: 1, checksum: checksum(data), data });
    expect(back.filialen.cities).toEqual({ stammhaus: 0.7, bruessel: 0.7 });
    expect(cityFactor(back)).toBeCloseTo(1 + 2 * cityBonus(0.7), 9);
    const again = decodeSave(encodeSave(back));
    expect(again.filialen.cities).toEqual(back.filialen.cities);
  });
});
