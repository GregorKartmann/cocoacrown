/** Notfall-Version 0.20.1: Spielstände aus 0.21 (Version 15) lassen sich laden. */
import { describe, expect, it } from 'vitest';
import { checksum, decodeSave, encodeSave, ROLLBACK_FROM, ROLLBACK_KEY, SaveError } from '../src/save/serialize';
import { D } from '../src/core/num';
import { SAVE_VERSION } from '../src/sim/init';
import { newGame } from './helpers';

function future(version: number, extra: Record<string, unknown>) {
  const s = newGame();
  s.money = D(123_456);
  const env = encodeSave(s, 1_000);
  const data = JSON.stringify({ ...JSON.parse(env.data), ...extra });
  return { s, env: { ...env, version, data, checksum: checksum(data) } };
}

describe('Notfall-Version 0.20.1', () => {
  it('liest einen Spielstand der Version 15 und lässt nur das Kontor weg', () => {
    expect(SAVE_VERSION).toBe(14);
    expect(ROLLBACK_FROM).toBe(15);
    const { s, env } = future(15, { kontor: { unlocked: true, floors: [{ level: 7 }] } });
    const back = decodeSave(env);
    expect(back.money.toString()).toBe(s.money.toString());
    expect(back.floors).toEqual(s.floors);
    expect(back.silvester).toEqual(s.silvester);
    expect('kontor' in back).toBe(false);
  });

  it('bewahrt den neuesten Spielstand aus 0.21 auf', () => {
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    };
    try {
      const a = future(15, { kontor: { n: 1 } }).env;
      const b = { ...future(15, { kontor: { n: 2 } }).env, savedAt: 2_000 };
      decodeSave(b);
      decodeSave(a);
      expect(JSON.parse(store.get(ROLLBACK_KEY)!).savedAt).toBe(2_000);
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it('noch neuere Spielstände werden weiter abgelehnt', () => {
    expect(() => decodeSave(future(16, {}).env)).toThrow(SaveError);
  });
});
