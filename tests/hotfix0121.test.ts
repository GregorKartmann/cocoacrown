import { describe, expect, it } from 'vitest';
import { D } from '../src/core/num';
import { activateAllSkills, buyStarBonus, openFiliale, readySkills, sellBrand, switchCity, unlockFloor } from '../src/sim/actions';
import { crownsAvailable, earningsForCrowns, earningsToCrowns, earningsToNextCrown, nextCrownAt } from '../src/sim/formulas';
import { giveManager, newGame } from './helpers';

describe('0.12.1: Kronen-Anzeige je Stadt', () => {
  it('die nächste Krone braucht in einer frischen Stadt nur ihren eigenen Umsatz, nicht den Gesamtumsatz', () => {
    const s = newGame();
    s.money = D(1e30);
    s.prestige.crowns = 5000;
    s.prestige.runs = 12;
    s.prestige.bestFloor5 = 300;
    for (let i = 1; i < 10; i++) unlockFloor(s, i);
    s.prestige.crowns = 2100;
    s.stats.totalEarned = D(7.63e20); // lots earned in earlier cities
    s.prestige.runStartEarned = D(7.6e20);
    openFiliale(s);
    switchCity(s, 'stammhaus');
    switchCity(s, 'bruessel');
    // the old display showed this lifetime total – the real gap is tiny
    expect(nextCrownAt(s).toNumber()).toBeGreaterThan(7e20);
    expect(earningsToNextCrown(s).toNumber()).toBe(1e7);
    // floor 9 (750 crowns) in this city: one sale after ~2.8e17 city earnings
    const need9 = earningsToCrowns(s, 750);
    expect(need9.toNumber()).toBeCloseTo(earningsForCrowns(750).toNumber(), -10);
    expect(need9.toNumber()).toBeLessThan(1e18);
    s.stats.totalEarned = s.stats.totalEarned.add(need9);
    expect(crownsAvailable(s)).toBeGreaterThanOrEqual(750);
    expect(earningsToCrowns(s, 750).toNumber()).toBe(0);
    // with Kronenprägung far less is needed
    s.stats.totalEarned = s.stats.totalEarned.sub(need9);
    s.filialen.stars = 30;
    for (let i = 0; i < 4; i++) buyStarBonus(s, 'kronenpraegung');
    const with80 = earningsToCrowns(s, 750);
    expect(with80.lt(need9.div(10))).toBe(true);
    s.stats.totalEarned = s.stats.totalEarned.add(with80);
    expect(crownsAvailable(s)).toBeGreaterThanOrEqual(750);
  });

  it('zählt eigene Kronen und frühere Verkäufe der Stadt mit', () => {
    const s = newGame();
    s.prestige.bestFloor5 = 300;
    s.stats.totalEarned = D(1e14);
    sellBrand(s);
    const owned = s.prestige.crowns;
    expect(owned).toBeGreaterThan(50);
    const gap = earningsToCrowns(s, 750);
    s.stats.totalEarned = s.stats.totalEarned.add(gap);
    expect(owned + crownsAvailable(s)).toBeGreaterThanOrEqual(750);
    s.stats.totalEarned = s.stats.totalEarned.sub(gap.div(1.01));
    expect(owned + crownsAvailable(s)).toBeLessThan(750);
  });
});

describe('0.12.1: alle Fähigkeiten auf einmal', () => {
  it('startet jede bereite Fähigkeit von Managern an einer Station', () => {
    const s = newGame();
    const free = giveManager(s, 'floor', 'f0');
    const a = giveManager(s, 'floor', 'f0'); // takes over Etage 1, the first one is free again
    const b = giveManager(s, 'lift', 'lift');
    const c = giveManager(s, 'ship', 'ship');
    expect(free.assignedTo).toBeNull();
    c.skillCooldown = 100;
    expect(readySkills(s).map((m) => m.id)).toEqual([a.id, b.id]);
    const started = activateAllSkills(s);
    expect(started.map((m) => m.id)).toEqual([a.id, b.id]);
    expect(a.skillActive).toBeGreaterThan(0);
    expect(b.skillActive).toBeGreaterThan(0);
    expect(free.skillActive).toBe(0);
    expect(s.stats.skillsUsed).toBe(2);
    expect(activateAllSkills(s)).toEqual([]);
  });
});
