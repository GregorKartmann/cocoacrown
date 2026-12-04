/** 0.18.0: gift boosts from friends in the game: stock, speed, stacking, save. */
import { describe, expect, it } from 'vitest';
import { GIFT } from '../src/config/friends';
import { addGiftBoosts, startGiftBoost } from '../src/sim/actions';
import { floorStatsAt, liftStatsAt, shipStatsAt } from '../src/sim/formulas';
import { MIGRATIONS } from '../src/save/migrations';
import { decodeSave, encodeSave } from '../src/save/serialize';
import { newGame, run } from './helpers';

describe('Geschenk-Boost (0.18.0)', () => {
  it('kommt in den Vorrat und verdoppelt beim Start das Tempo von Etagen, Aufzug und Lieferwagen', () => {
    const s = newGame();
    const before = { floor: floorStatsAt(s, 0, 10).cycle, lift: liftStatsAt(s, 5), ship: shipStatsAt(s, 5) };
    expect(startGiftBoost(s)).toBe(false);
    addGiftBoosts(s, 2);
    expect(s.rewards.giftBoosts).toBe(2);
    expect(startGiftBoost(s)).toBe(true);
    expect(s.rewards.giftBoosts).toBe(1);
    expect(s.boosts).toEqual([{ kind: 'gift', factor: GIFT.factor, remaining: GIFT.duration, total: GIFT.duration }]);
    expect(floorStatsAt(s, 0, 10).cycle).toBeCloseTo(before.floor / GIFT.factor, 6);
    expect(JSON.stringify(liftStatsAt(s, 5))).not.toEqual(JSON.stringify(before.lift));
    expect(JSON.stringify(shipStatsAt(s, 5))).not.toEqual(JSON.stringify(before.ship));
  });

  it('ein zweiter verlängert den laufenden, ohne den Faktor zu erhöhen; danach endet er', () => {
    const s = newGame();
    addGiftBoosts(s, 2);
    startGiftBoost(s);
    run(s, 100);
    startGiftBoost(s);
    expect(s.boosts).toHaveLength(1);
    expect(s.boosts[0].factor).toBe(GIFT.factor);
    expect(s.boosts[0].remaining).toBeCloseTo(2 * GIFT.duration - 100, 0);
    expect(s.rewards.giftBoosts).toBe(0);
    expect(startGiftBoost(s)).toBe(false);
  });

  it('Spielstand: Vorrat und laufender Boost bleiben erhalten (Version 13); alte Stände bekommen einen leeren Vorrat', () => {
    const s = newGame();
    addGiftBoosts(s, 3);
    startGiftBoost(s);
    for (let i = 0; i < 9; i++) startGiftBoost(s);
    const back = decodeSave(encodeSave(s, Date.now()));
    expect(back.rewards.giftBoosts).toBe(0);
    expect(back.boosts[0]).toMatchObject({ kind: 'gift', remaining: 3 * GIFT.duration });
    expect(MIGRATIONS[12]({ rewards: { freeHires: 1, goldenBeans: 2 } })).toEqual({ rewards: { freeHires: 1, goldenBeans: 2, giftBoosts: 0 } });
  });
});
