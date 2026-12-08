/**
 * 0.19.0: Holding-Woche (supabase/007_holding_woche.sql) against a local
 * Postgres (PGlite): weekly resource in turn, Bronze/Silber/Gold, taking the
 * medals once, the Pinnwand.
 */
import type { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import { WEEK_RESOURCES, WEEK_TARGETS, weekResource, weekTargets } from '../src/config/holdingWeek';
import { U, as, count, freshDb, rpc, runMigrations } from './sqlHelpers';

let db: PGlite;
let res: string;
let monday: string;
const H = '11111111-1111-1111-1111-111111111111';

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

/** Gregor founded "Kakao & Co" two days ago, Anna joined yesterday; Ben is in no holding. */
beforeEach(async () => {
  db = await freshDb();
  await db.exec(`
    insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
      ('${U.gregor}', '{"provider":"discord"}', '{"full_name":"gregor_k"}'),
      ('${U.anna}', '{"provider":"google"}', '{}'),
      ('${U.ben}', '{"provider":"google"}', '{}');
  `);
  await runMigrations();
  await rpc(U.gregor, 'cc_claim_name');
  await rpc(U.anna, 'cc_claim_name', '$1', ['anna.b']);
  await rpc(U.ben, 'cc_claim_name', '$1', ['ben']);
  await db.exec(`
    insert into public.holdings (id, name) values ('${H}', 'Kakao & Co');
    insert into public.holding_members (user_id, holding_id, role, joined_at) values
      ('${U.gregor}', '${H}', 'gruender', now() - interval '2 days'),
      ('${U.anna}', '${H}', 'vize', now() - interval '1 day');
  `);
  const r = await q<{ res: string; w: string }>(`select public.cc_week_resource(public.cc_week_start()) as res, public.cc_week_start()::text as w`);
  res = r[0].res;
  monday = r[0].w;
});

describe('Supabase-SQL 0.19.0: Wochenziel', () => {
  it('Ressource reihum ab dem 7.12.2026, Ziele wie im Spiel', async () => {
    for (const [week, expected] of [
      ['2026-11-30', 'manager'],
      ['2026-12-07', 'rezeptpunkte'],
      ['2026-12-14', 'anteile'],
      ['2026-12-21', 'kronen'],
      ['2026-12-28', 'manager'],
      ['2027-01-04', 'rezeptpunkte'],
    ]) {
      expect((await q<{ r: string }>(`select public.cc_week_resource($1::date) as r`, [week]))[0].r).toBe(expected);
      expect(weekResource(week)).toBe(expected);
    }
    for (const r of WEEK_RESOURCES)
      for (const n of [1, 3, 7, 15]) {
        const sql = (await q<{ t: number[] }>(`select public.cc_week_targets($1, $2) as t`, [r, n]))[0].t;
        expect(sql).toEqual(weekTargets(r, n));
        expect(sql[0]).toBe(WEEK_TARGETS[r][0] * Math.max(3, n));
      }
  });

  it('Mitglieder sehen Woche, Ressource, Ziele und Fortschritt; Außenstehende nicht', async () => {
    const w = await rpc(U.anna, 'cc_holding_week');
    expect(w).toMatchObject({ ok: true, week: monday, resource: res, members: 2, targets: weekTargets(res as never, 2), progress: 0, reached: [null, null, null], claimable: [], messages: [] });
    expect(Date.parse(w.ends as string) - Date.parse(`${monday}T00:00:00Z`)).toBeGreaterThan(6 * 86400_000);
    expect(await rpc(U.ben, 'cc_holding_week')).toEqual({ ok: false, error: 'not_member' });
  });

  it('nur die Ressource der Woche; gebucht wie ein Stufen-Beitrag, mit demselben Tageslimit', async () => {
    const other = WEEK_RESOURCES.find((r) => r !== res)!;
    expect(await rpc(U.anna, 'cc_week_contribute', '$1, $2', [other, 5])).toEqual({ ok: false, error: 'wrong_resource', resource: res });
    expect(await rpc(U.ben, 'cc_week_contribute', '$1, $2', [res, 5])).toEqual({ ok: false, error: 'not_member' });
    const cap = (await q<{ per_day: number }>(`select per_day from public.holding_limits where resource = $1`, [res]))[0].per_day;
    // a stage gift of the same resource uses up most of the day
    await db.exec(`insert into public.holding_contributions (holding_id, user_id, category, resource, amount) values ('${H}', '${U.anna}', 'forschung', '${res}', ${cap - 3})`);
    if (res === 'manager') {
      expect(await rpc(U.anna, 'cc_week_contribute', '$1, $2', [res, 4])).toEqual({ ok: false, error: 'daily_limit', left: 3 });
      expect(await rpc(U.anna, 'cc_week_contribute', '$1, $2', [res, 2])).toEqual({ ok: true, accepted: 2, progress: 2, up: 0 });
    } else {
      expect(await rpc(U.anna, 'cc_week_contribute', '$1, $2', [res, 10])).toEqual({ ok: true, accepted: 3, progress: 3, up: 0 });
      expect(await rpc(U.anna, 'cc_week_contribute', '$1, $2', [res, 10])).toEqual({ ok: false, error: 'daily_limit', left: 0 });
    }
    const log = (await rpc(U.gregor, 'cc_holding')).holding as { log: { category: string }[]; today: Record<string, number> };
    expect(log.log[0].category).toBe('woche');
  });

  it('Bronze, Silber, Gold; danach ist die Woche voll', async () => {
    const t = weekTargets(res as never, 2);
    await db.exec(`insert into public.holding_weeks (holding_id, week, progress) values ('${H}', '${monday}', ${t[0] - 1})`);
    expect(await rpc(U.gregor, 'cc_week_contribute', '$1, $2', [res, 1])).toMatchObject({ ok: true, accepted: 1, up: 1 });
    await db.exec(`update public.holding_weeks set progress = ${t[2] - 1}`);
    expect(await rpc(U.gregor, 'cc_week_contribute', '$1, $2', [res, 1])).toMatchObject({ ok: true, accepted: 1, up: 3 });
    const w = await rpc(U.anna, 'cc_holding_week');
    expect((w.reached as (string | null)[]).every((x) => x !== null)).toBe(true);
    expect(await rpc(U.anna, 'cc_week_contribute', '$1, $2', [res, 1])).toEqual({ ok: false, error: 'week_full' });
    // Silber was skipped by the jump but counts as reached
    expect(w.claimable).toEqual([1, 2, 3].map((tier) => ({ week: monday, tier })));
  });

  it('jede Medaille nur einmal; wer später beitritt, bekommt die schon erreichten nicht', async () => {
    const t = weekTargets(res as never, 2);
    await db.exec(`insert into public.holding_weeks (holding_id, week, progress) values ('${H}', '${monday}', ${t[0] - 1})`);
    await rpc(U.gregor, 'cc_week_contribute', '$1, $2', [res, 1]);
    expect(await rpc(U.anna, 'cc_week_claim')).toEqual({ ok: true, claimed: [{ week: monday, tier: 1 }] });
    expect(await rpc(U.anna, 'cc_week_claim')).toEqual({ ok: true, claimed: [] });
    expect((await rpc(U.anna, 'cc_holding_week')).claimable).toEqual([]);
    // Ben joins now: Bronze was reached before
    await db.exec(`insert into public.holding_members (user_id, holding_id, role) values ('${U.ben}', '${H}', 'mitglied')`);
    expect((await rpc(U.ben, 'cc_holding_week')).claimable).toEqual([]);
    expect(await rpc(U.ben, 'cc_week_claim')).toEqual({ ok: true, claimed: [] });
    // Anna moves to another holding that has Bronze too: same week, same medal, no second reward
    await db.exec(`
      insert into public.holdings (id, name) values ('22222222-2222-2222-2222-222222222222', 'Nougat AG');
      update public.holding_members set holding_id = '22222222-2222-2222-2222-222222222222', joined_at = now() - interval '3 days' where user_id = '${U.anna}';
      insert into public.holding_weeks (holding_id, week, progress, bronze_at) values ('22222222-2222-2222-2222-222222222222', '${monday}', 999, now());
    `);
    expect(await rpc(U.anna, 'cc_week_claim')).toEqual({ ok: true, claimed: [] });
  });

  it('die Medaillen der Vorwoche lassen sich noch abholen, ältere nicht', async () => {
    await db.exec(`
      insert into public.holding_weeks (holding_id, week, progress, bronze_at, silber_at) values
        ('${H}', '${monday}'::date - 7, 500, now() - interval '30 hours', now() - interval '10 hours'),
        ('${H}', '${monday}'::date - 14, 500, now() - interval '30 hours', null);
    `);
    const last = (await q<{ d: string }>(`select ('${monday}'::date - 7)::text as d`))[0].d;
    expect((await rpc(U.gregor, 'cc_holding_week')).claimable).toEqual([
      { week: last, tier: 1 },
      { week: last, tier: 2 },
    ]);
    // Anna joined a day ago: only Silber came after that
    expect(await rpc(U.anna, 'cc_week_claim')).toEqual({ ok: true, claimed: [{ week: last, tier: 2 }] });
  });
});

describe('Supabase-SQL 0.19.0: Pinnwand', () => {
  it('feste Sätze, höchstens einer alle 10 Sekunden, neueste zuerst, nach 7 Tagen weg', async () => {
    expect(await rpc(U.gregor, 'cc_holding_say', '$1', [1])).toEqual({ ok: true });
    expect(await rpc(U.gregor, 'cc_holding_say', '$1', [2])).toEqual({ ok: false, error: 'too_fast' });
    expect(await rpc(U.anna, 'cc_holding_say', '$1', [12])).toEqual({ ok: false, error: 'invalid_code' });
    expect(await rpc(U.anna, 'cc_holding_say', '$1', [-1])).toEqual({ ok: false, error: 'invalid_code' });
    expect(await rpc(U.ben, 'cc_holding_say', '$1', [0])).toEqual({ ok: false, error: 'not_member' });
    await db.exec(`update public.holding_messages set created_at = created_at - interval '1 minute'`);
    expect(await rpc(U.anna, 'cc_holding_say', '$1', [0])).toEqual({ ok: true });
    const m = (await rpc(U.gregor, 'cc_holding_week')).messages as { username: string; code: number }[];
    expect(m.map((x) => [x.username, x.code])).toEqual([
      ['anna.b', 0],
      ['gregor_k', 1],
    ]);
    await db.exec(`update public.holding_messages set created_at = created_at - interval '8 days' where code = 1`);
    expect(((await rpc(U.gregor, 'cc_holding_week')).messages as unknown[]).length).toBe(1);
    expect(await count('public.holding_messages')).toBe(1);
  });

  it('höchstens 20 Nachrichten pro Stunde', async () => {
    for (let i = 0; i < 20; i++) {
      expect(await rpc(U.gregor, 'cc_holding_say', '$1', [i % 12])).toEqual({ ok: true });
      await db.exec(`update public.holding_messages set created_at = created_at - interval '11 seconds'`);
    }
    expect(await rpc(U.gregor, 'cc_holding_say', '$1', [0])).toEqual({ ok: false, error: 'too_fast' });
  });
});

describe('Supabase-SQL 0.19.0: Datenschutz', () => {
  it('Tabellen nur über die Funktionen; Export, Spielername löschen und Konto löschen', async () => {
    for (const t of ['holding_weeks', 'holding_week_claims', 'holding_messages'])
      await expect(as(U.gregor, `select * from public.${t}`)).rejects.toThrow(/permission denied/);
    await expect(as(U.gregor, `select public.cc_week_targets('anteile', 3)`)).rejects.toThrow(/permission denied/);
    const t = weekTargets(res as never, 2);
    await db.exec(`insert into public.holding_weeks (holding_id, week, progress) values ('${H}', '${monday}', ${t[0] - 1})`);
    await rpc(U.gregor, 'cc_week_contribute', '$1, $2', [res, 1]);
    await rpc(U.gregor, 'cc_week_claim');
    await rpc(U.gregor, 'cc_holding_say', '$1', [9]);
    const e = await rpc(U.gregor, 'cc_account_export');
    expect(e.holding_wochenbelohnungen).toEqual([expect.objectContaining({ woche: monday, medaille: 'Bronze' })]);
    expect(e.holding_nachrichten).toEqual([expect.objectContaining({ holding: 'Kakao & Co', nachricht_nr: 9 })]);
    expect(e.holding_beitraege).toEqual([expect.objectContaining({ kategorie: 'woche', menge: 1 })]);
    await rpc(U.gregor, 'cc_profile_delete');
    expect(await count('public.holding_messages')).toBe(0);
    expect(await count('public.holding_week_claims')).toBe(0);
    // the holding keeps its week with Anna as founder
    expect(await count('public.holding_weeks')).toBe(1);
    await rpc(U.anna, 'cc_holding_say', '$1', [0]);
    expect(await rpc(U.anna, 'cc_account_delete')).toMatchObject({ ok: true });
    expect(await count('public.holding_messages')).toBe(0);
  });
});
