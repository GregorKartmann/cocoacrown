/** 0.21.0: Hafen-Kontor, das zweite Werk (sim/kontor.ts, config/kontor.ts). */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { KONTOR_FLOORS, KONTOR_HIRE, KONTOR_LIFT, ROHSTOFF } from '../src/config/kontor';
import { D } from '../src/core/num';
import { buyUpgrade, hireManager, openFiliale, quoteUpgrade, sellBrand, switchCity, tapStation, unlockFloor } from '../src/sim/actions';
import { step } from '../src/sim/sim';
import { floorStats, liftStats, managerHireCost, shipStats } from '../src/sim/formulas';
import { kontorUnlocked, kontorView, rohstoffFactor, rohstoffLevel, rohstoffLevelFor, rohstoffThreshold } from '../src/sim/kontor';
import { simulateOffline } from '../src/sim/offline';
import { MIGRATIONS } from '../src/save/migrations';
import { checksum, decodeSave, encodeSave } from '../src/save/serialize';
import { SAVE_VERSION } from '../src/sim/init';
import type { GameState, SimEvent } from '../src/sim/types';
import { automateAll, giveManager, newGame, run } from './helpers';

/** A game after its first brand sale: the Kontor is open. */
function afterSale(): GameState {
  const s = newGame();
  s.prestige.runs = 1;
  s.prestige.crowns = 0;
  return s;
}

describe('Hafen-Kontor: Freischaltung und Grundlauf', () => {
  it('ist vor dem ersten Markenverkauf zu und läuft dann nicht mit', () => {
    const s = newGame();
    expect(kontorUnlocked(s)).toBe(false);
    expect(s.kontor.floors).toHaveLength(KONTOR_FLOORS.length);
    const k = kontorView(s);
    automateAll(k);
    run(s, 30);
    expect(s.kontor.floors[0].buffer.eq(0)).toBe(true);
    expect(s.kontor.delivered.eq(0)).toBe(true);
  });

  it('nach dem Markenverkauf: Etage, Winde und Güterzug bringen Geld und Rohkakao', () => {
    const s = afterSale();
    expect(kontorUnlocked(s)).toBe(true);
    const k = kontorView(s);
    expect(k.werk).toBe('kontor');
    expect(k.floors).toBe(s.kontor.floors);
    // the Kontor's money is its own Kontor-Kasse (Taler, 0.21.1)
    expect(k.money).toBe(s.kontor.taler);
    k.money = D(5);
    expect(s.kontor.taler.toNumber()).toBe(5);
    expect(s.money.toNumber()).toBe(0);
    s.kontor.taler = D(0);
    automateAll(k);
    expect(s.managers).toHaveLength(0); // Kontor managers are the Kontor's
    expect(s.kontor.managers).toHaveLength(3);
    const before = s.money;
    run(s, 60);
    expect(s.kontor.delivered.gt(0)).toBe(true);
    expect(s.kontor.earned.gt(0)).toBe(true);
    expect(s.kontor.taler.eq(s.kontor.delivered)).toBe(true); // no price bonus: 1 Taler per goods value
    expect(s.money.sub(before).eq(s.kontor.earned)).toBe(true);
    expect(s.stats.totalEarned.eq(s.kontor.earned)).toBe(true);
    // the Manufaktur's own contracts and records did not see the Kontor
    expect(s.stats.records.floorBest[0]).toBe(1);
  });

  it('Kontor-Ereignisse landen in eigener Liste', () => {
    const s = afterSale();
    automateAll(kontorView(s));
    const events: SimEvent[] = [];
    const kontorEvents: SimEvent[] = [];
    const ctx = { events, offline: false, kontorEvents };
    for (let i = 0; i < 400; i++) {
      // the Manufaktur stands still (no managers), the Kontor runs
      step(s, 0.05, ctx);
    }
    expect(kontorEvents.some((e) => e.type === 'batch')).toBe(true);
    expect(events.some((e) => e.type === 'batch')).toBe(false);
  });

  it('eigene Zahlen: Etagenwert, Winde, Upgrade- und Managerpreise', () => {
    const s = afterSale();
    const k = kontorView(s);
    expect(floorStats(k, 0).batch.toNumber()).toBe(KONTOR_FLOORS[0].baseUnits * KONTOR_FLOORS[0].unitValue);
    expect(floorStats(s, 0).batch.toNumber()).toBe(BALANCE.floors[0].baseUnits * BALANCE.floors[0].unitValue);
    expect(liftStats(k).capacity.toNumber()).toBe(KONTOR_LIFT.baseCapacity);
    s.money = D(1e6);
    expect(quoteUpgrade(k, 'lift', 1).cost.toNumber()).toBe(KONTOR_LIFT.baseCost);
    expect(quoteUpgrade(k, 'lift', 1).affordable).toBe(false); // the Manufaktur's money does not count
    expect(quoteUpgrade(s, 'lift', 1).cost.toNumber()).toBe(BALANCE.lift.baseCost);
    expect(managerHireCost(k, 'floor').toNumber()).toBe(KONTOR_HIRE.baseCost.floor);
    expect(hireManager(k, 'floor')).toBeNull();
    s.kontor.taler = D(1e6);
    const m = hireManager(k, 'floor');
    expect(m).not.toBeNull();
    expect(s.kontor.managers).toHaveLength(1);
    expect(s.kontor.hires.floor).toBe(1);
    expect(s.hires.floor).toBe(0);
    expect(s.kontor.taler.toNumber()).toBe(1e6 - KONTOR_HIRE.baseCost.floor);
    expect(s.money.toNumber()).toBe(1e6);
  });

  it('Etagen bauen und aufwerten im Kontor ändert die Manufaktur nicht', () => {
    const s = afterSale();
    const k = kontorView(s);
    s.kontor.taler = D(1e8);
    expect(unlockFloor(k, 1)).toBe(true);
    expect(s.kontor.floors[1].unlocked).toBe(true);
    expect(s.floors[1].unlocked).toBe(false);
    expect(s.kontor.taler.toNumber()).toBe(1e8 - KONTOR_FLOORS[1].unlockCost);
    expect(buyUpgrade(k, 'f0', 10)).toBe(10);
    expect(s.kontor.floors[0].level).toBe(11);
    expect(s.floors[0].level).toBe(1);
    expect(s.stats.maxFloorLevel).toBe(1);
    expect(s.contracts.open).toBe(false);
    expect(tapStation(k, 'f1')).toBe('started');
    expect(s.kontor.floors[1].running).toBe(true);
  });

  it('der Güterzug zahlt Taler ohne Boni, das Geld dazu mit dem Kronenbonus', () => {
    const s = afterSale();
    s.prestige.crowns = 10;
    const k = kontorView(s);
    expect(shipStats(k).priceFactor).toBe(1);
    automateAll(k);
    run(s, 60);
    expect(s.kontor.earned.div(s.kontor.taler).toNumber()).toBeCloseTo(1 + 10 * BALANCE.prestige.perCrown);
  });
});

describe('Hafen-Kontor: Rohstoffbonus', () => {
  it('Stufen je Zehnfaches der Liefermenge, +15 % Produktion der Manufaktur je Stufe', () => {
    expect(ROHSTOFF).toMatchObject({ step: 10, perLevel: 0.15 });
    expect(rohstoffLevelFor(D(ROHSTOFF.firstAt - 1))).toBe(0);
    expect(rohstoffLevelFor(D(ROHSTOFF.firstAt))).toBe(1);
    expect(rohstoffLevelFor(D(ROHSTOFF.firstAt * 10 - 1))).toBe(1);
    expect(rohstoffLevelFor(D(ROHSTOFF.firstAt * 10))).toBe(2);
    expect(rohstoffLevelFor(rohstoffThreshold(7))).toBe(7);
    expect(rohstoffLevelFor(rohstoffThreshold(7).mul(0.999))).toBe(6);
    const s = afterSale();
    const base = floorStats(s, 0).batch;
    s.kontor.delivered = rohstoffThreshold(5);
    expect(rohstoffLevel(s)).toBe(5);
    expect(rohstoffFactor(s)).toBeCloseTo(1.75);
    expect(floorStats(s, 0).batch.div(base).toNumber()).toBeCloseTo(1.75);
    // the Kontor's own floors are not boosted by it
    expect(floorStats(kontorView(s), 0).batch.toNumber()).toBe(KONTOR_FLOORS[0].baseUnits * KONTOR_FLOORS[0].unitValue);
  });

  it('die beste Stufe merkt sich das Spiel', () => {
    const s = afterSale();
    const k = kontorView(s);
    automateAll(k);
    s.kontor.taler = D(1e9);
    for (const st of ['f0', 'lift', 'ship'] as const) buyUpgrade(k, st, 25);
    run(s, 120);
    expect(rohstoffLevel(s)).toBeGreaterThanOrEqual(1);
    expect(s.kontorInfo.bestLevel).toBe(rohstoffLevel(s));
  });
});

describe('Hafen-Kontor: Markenverkauf, Städte, Offline', () => {
  it('Markenverkauf: Kontor startet neu, Manager bleiben (Etage 2–5 kehren zurück)', () => {
    const s = afterSale();
    const k = kontorView(s);
    s.kontor.taler = D(1e9);
    unlockFloor(k, 1);
    const m0 = giveManager(k, 'floor', 'f0');
    const m1 = giveManager(k, 'floor', 'f1');
    giveManager(k, 'lift', 'lift');
    buyUpgrade(k, 'f0', 25);
    s.kontor.delivered = D(1e6);
    // make a sale possible
    s.stats.totalEarned = D(1e12);
    expect(sellBrand(s)).toBeGreaterThan(0);
    expect(s.kontor.floors[0].level).toBe(1);
    expect(s.kontor.floors[1].unlocked).toBe(false);
    expect(s.kontor.delivered.eq(0)).toBe(true);
    expect(s.kontor.taler.eq(0)).toBe(true);
    expect(s.kontor.managers).toHaveLength(3);
    expect(s.kontor.floors[0].managerId).toBe(m0.id);
    expect(s.kontor.managers.find((m) => m.id === m1.id)!.home).toBe('f1');
    s.kontor.taler = D(1e9);
    unlockFloor(kontorView(s), 1);
    expect(s.kontor.floors[1].managerId).toBe(m1.id);
  });

  it('neue Stadt: eigenes Kontor; zurück in der alten Stadt geht es dort weiter', () => {
    const s = afterSale();
    s.money = D(1e30);
    for (let i = 1; i < 10; i++) {
      s.prestige.crowns = 5000;
      unlockFloor(s, i);
    }
    const k = kontorView(s);
    s.kontor.taler = D(1e9);
    buyUpgrade(k, 'f0', 10);
    const home = s.filialen.current;
    const next = openFiliale(s);
    expect(next).not.toBeNull();
    expect(s.kontor.floors[0].level).toBe(1);
    // back home: the Kontor of the Stammhaus is there again
    expect(switchCity(s, home)).toBe(true);
    expect(s.kontor.floors[0].level).toBe(11);
  });

  it('läuft offline mit und zählt zum Verdienst', () => {
    const s = afterSale();
    automateAll(kontorView(s));
    const r = simulateOffline(s, 600);
    expect(r.kontorEarned.gt(0)).toBe(true);
    expect(r.earned.gte(r.kontorEarned)).toBe(true);
  });
});

describe('Hafen-Kontor: Spielstand (Version 15)', () => {
  it('bleibt beim Speichern erhalten', () => {
    const s = afterSale();
    const k = kontorView(s);
    automateAll(k);
    s.kontor.taler = D(1e8);
    unlockFloor(k, 1);
    run(s, 20);
    s.kontorInfo.seen = true;
    const back = decodeSave(encodeSave(s, 1));
    expect(SAVE_VERSION).toBe(15);
    expect(back.kontor.floors.map((f) => [f.unlocked, f.level])).toEqual(s.kontor.floors.map((f) => [f.unlocked, f.level]));
    expect(back.kontor.managers).toEqual(s.kontor.managers);
    expect(back.kontor.delivered.toString()).toBe(s.kontor.delivered.toString());
    expect(back.kontor.taler.toString()).toBe(s.kontor.taler.toString());
    expect(back.kontor.lift.managerId).toBe(s.kontor.lift.managerId);
    expect(back.kontorInfo).toEqual({ seen: true, bestLevel: s.kontorInfo.bestLevel });
  });

  it('ältere Stände (v14) bekommen ein frisches Kontor', () => {
    const migrated = MIGRATIONS[14]({ version: 14 });
    expect(migrated).toEqual({ version: 14, kontor: {}, kontorInfo: {} });
    const s = newGame();
    const env = encodeSave(s, 1);
    const data = JSON.parse(env.data);
    delete data.kontor;
    delete data.kontorInfo;
    const text = JSON.stringify(data);
    const back = decodeSave({ ...env, version: 14, data: text, checksum: checksum(text) });
    expect(back.kontor.floors).toHaveLength(KONTOR_FLOORS.length);
    expect(back.kontorInfo).toEqual({ seen: false, bestLevel: 0 });
  });

  it('nur neue Schlüssel: alles der Manufaktur bleibt, wie 0.20 es kennt', () => {
    const s = afterSale();
    automateAll(kontorView(s));
    run(s, 10);
    const plain = JSON.parse(encodeSave(s, 1).data);
    expect(plain.werk).toBeUndefined();
    expect(plain.managers).toEqual([]);
    expect(plain.floors).toHaveLength(BALANCE.floors.length);
    expect(Object.keys(plain).filter((key) => key.startsWith('kontor')).sort()).toEqual(['kontor', 'kontorInfo']);
  });
});
