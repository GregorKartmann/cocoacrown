import { describe, expect, it } from 'vitest';
import { CLICKER } from '../src/config/winter';
import { checksum, decodeSave, encodeSave } from '../src/save/serialize';
import { advanceWinter, buyClicker, clickerPrice, clickerTaps, starsPerSecond, WINTER_TAP, type AdventPhase } from '../src/sim/winter';
import { newGame } from './helpers';

const active = (day = 5): AdventPhase => ({ kind: 'active', season: 2026, day }) as AdventPhase;

function december(day = 5) {
  const s = newGame();
  s.winter.season = 2026;
  s.winter.claimed = [1]; // door 1: market
  s.winter.opened = [1];
  return { s, p: active(day) };
}

describe('Autoklicker (0.16.1)', () => {
  it('fünf Stufen von 100.000 bis 1,5 Mrd. Zimtsternen, nur auf dem offenen Wintermarkt', () => {
    expect(CLICKER.prices).toEqual([100_000, 3_000_000, 25_000_000, 200_000_000, 1_500_000_000]);
    for (let i = 1; i < 5; i++) expect(CLICKER.prices[i]).toBeGreaterThanOrEqual(CLICKER.prices[i - 1] * 7);
    const { s, p } = december();
    s.winter.stars = 99_999;
    expect(buyClicker(s, p)).toBe(false);
    s.winter.stars = 2e9;
    s.winter.claimed = [];
    expect(buyClicker(s, p)).toBe(false); // market not open yet
    s.winter.claimed = [1];
    for (let lvl = 1; lvl <= 5; lvl++) {
      const price = clickerPrice(s)!;
      const before = s.winter.stars;
      expect(buyClicker(s, p)).toBe(true);
      expect(before - s.winter.stars).toBe(price);
      expect(s.winter.clicker).toBe(lvl);
      expect(clickerTaps(s)).toBe(CLICKER.perSecond[lvl - 1]);
    }
    expect(clickerPrice(s)).toBeNull();
    expect(buyClicker(s, p)).toBe(false);
    expect(s.winter.stars).toBe(2e9 - CLICKER.prices.reduce((a, b) => a + b, 0));
  });

  it('tippt auch stehende Etagen an und treibt laufende an', () => {
    const { s } = december();
    // without perks the bakery stands still
    expect(advanceWinter(s, 10).stars).toBe(0);
    s.winter.clicker = 1;
    const t = advanceWinter(s, 30);
    // 30 s: 30/3 cycles + 30 taps × 0.15 = 14.5 batches of 1 star
    expect(t.batches[0]).toBe(14);
    expect(s.winter.floors[0].running).toBe(true);
    expect(starsPerSecond(s)).toBeCloseTo(1 / 3 + WINTER_TAP, 9);
    expect(starsPerSecond(s, true)).toBeCloseTo(1 / 3 + WINTER_TAP, 9);
    s.winter.clicker = 5;
    expect(starsPerSecond(s)).toBeCloseTo(1 / 3 + 5 * WINTER_TAP, 9);
  });

  it('bleibt im Spielstand; alte Spielstände haben keinen', () => {
    const { s } = december();
    s.winter.clicker = 3;
    expect(decodeSave(encodeSave(s)).winter.clicker).toBe(3);
    const old = newGame();
    const env = encodeSave(old);
    const plain = JSON.parse(env.data);
    delete plain.winter.clicker;
    const data = JSON.stringify(plain);
    expect(decodeSave({ ...env, data, checksum: checksum(data) }).winter.clicker).toBe(0);
  });
});
