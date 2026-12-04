/**
 * 0.18.0: Schaufenster, thumbs up and daily gifts (supabase/006_freunde_besuch.sql)
 * against a local Postgres (PGlite).
 */
import type { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import { U, as, count, freshDb, rpc, runMigrations } from './sqlHelpers';

let db: PGlite;

const SHOWCASE = { v: 1, city: 'bruessel', cities: ['stammhaus', 'bruessel'], floors: [{ level: 42, manager: null }], lift: { level: 10, manager: null }, ship: { level: 8, manager: null } };

/** Gregor and Anna are friends; Ben knows nobody. */
beforeEach(async () => {
  db = await freshDb();
  await db.exec(`
    insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
      ('${U.gregor}', 'gregor@example.com', '{"provider":"discord"}', '{"full_name":"gregor_k"}'),
      ('${U.anna}', 'anna@example.com', '{"provider":"google"}', '{}'),
      ('${U.ben}', 'ben@example.com', '{"provider":"google"}', '{}');
  `);
  await runMigrations();
  await rpc(U.gregor, 'cc_claim_name');
  await rpc(U.anna, 'cc_claim_name', '$1', ['anna.b']);
  await rpc(U.ben, 'cc_claim_name', '$1', ['ben']);
  await rpc(U.gregor, 'cc_friend_request', '$1', ['anna.b']);
  await rpc(U.anna, 'cc_friend_request', '$1', ['gregor_k']);
});

/** Moves all gifts and thumbs `days` days into the past. */
const age = (days: number) =>
  db.exec(`
    update public.friend_gifts set day = day - ${days}, created_at = created_at - interval '${days} days';
    update public.friend_likes set day = day - ${days}, created_at = created_at - interval '${days} days';
  `);

describe('Supabase-SQL 0.18.0: Schaufenster', () => {
  it('Freunde sehen das Schaufenster, andere nicht; Besuche werden nicht gespeichert', async () => {
    await rpc(U.gregor, 'cc_social', '$1, $2', [{ city: 'Brüssel', floors: 1 }, SHOWCASE]);
    const v = await rpc(U.anna, 'cc_friend_visit', '$1', [U.gregor]);
    expect(v).toMatchObject({ ok: true, username: 'gregor_k', summary: { city: 'Brüssel' }, showcase: SHOWCASE, liked: false, gifted: false, likes_today: 0 });
    expect(await rpc(U.ben, 'cc_friend_visit', '$1', [U.gregor])).toEqual({ ok: false, error: 'not_friend' });
    expect(await count('public.friend_likes')).toBe(0);
  });

  it('ein zu großes oder kaputtes Schaufenster wird nicht gespeichert; alte Aufrufe nur mit Übersicht gehen weiter', async () => {
    await rpc(U.gregor, 'cc_social', '$1, $2', [null, SHOWCASE]);
    await rpc(U.gregor, 'cc_social', '$1, $2', [null, { pad: 'x'.repeat(7000) }]);
    await rpc(U.gregor, 'cc_social', '$1, $2', [null, [1, 2, 3]]);
    await as(U.gregor, `select public.cc_social(p_summary => '{"city":"Wien"}'::jsonb)`);
    const v = await rpc(U.anna, 'cc_friend_visit', '$1', [U.gregor]);
    expect(v.showcase).toEqual(SHOWCASE);
    expect(v.summary).toEqual({ city: 'Wien' });
  });
});

describe('Supabase-SQL 0.18.0: Daumen hoch', () => {
  it('einmal pro Freund und Tag; der Besuchte sieht, wer heute da war', async () => {
    expect(await rpc(U.anna, 'cc_friend_like', '$1', [U.gregor])).toEqual({ ok: true });
    expect(await rpc(U.anna, 'cc_friend_like', '$1', [U.gregor])).toEqual({ ok: false, error: 'already' });
    expect(await rpc(U.ben, 'cc_friend_like', '$1', [U.gregor])).toEqual({ ok: false, error: 'not_friend' });
    const g = await rpc(U.gregor, 'cc_social', 'null');
    expect(g.likes_today).toEqual([expect.objectContaining({ username: 'anna.b' })]);
    expect((await rpc(U.anna, 'cc_social', 'null')).liked_today).toEqual([U.gregor]);
    expect(await rpc(U.anna, 'cc_friend_visit', '$1', [U.gregor])).toMatchObject({ liked: true, likes_today: 1 });
    // next day: again possible, yesterday's thumb no longer counts for today
    await age(1);
    expect((await rpc(U.gregor, 'cc_social', 'null')).likes_today).toEqual([]);
    expect(await rpc(U.anna, 'cc_friend_like', '$1', [U.gregor])).toEqual({ ok: true });
  });
});

describe('Supabase-SQL 0.18.0: Geschenke', () => {
  it('einmal pro Freund und Tag, abholen gibt die Zahl und die Absender', async () => {
    expect(await rpc(U.anna, 'cc_gift_send', '$1', [U.gregor])).toEqual({ ok: true });
    expect(await rpc(U.anna, 'cc_gift_send', '$1', [U.gregor])).toEqual({ ok: false, error: 'already' });
    expect(await rpc(U.ben, 'cc_gift_send', '$1', [U.gregor])).toEqual({ ok: false, error: 'not_friend' });
    expect(await rpc(U.anna, 'cc_gift_send', '$1', [U.anna])).toEqual({ ok: false, error: 'not_friend' });
    const g = await rpc(U.gregor, 'cc_social', 'null');
    expect(g.gifts).toEqual([expect.objectContaining({ from: 'anna.b' })]);
    expect(g.received_today).toBe(1);
    expect((await rpc(U.anna, 'cc_social', 'null')).sent_today).toEqual([U.gregor]);
    expect(await rpc(U.gregor, 'cc_gift_claim')).toEqual({ ok: true, count: 1, from: ['anna.b'] });
    expect(await rpc(U.gregor, 'cc_gift_claim')).toEqual({ ok: true, count: 0, from: [] });
    expect((await rpc(U.gregor, 'cc_social', 'null')).gifts).toEqual([]);
    // a gift of yesterday does not block today's
    await age(1);
    expect(await rpc(U.anna, 'cc_gift_send', '$1', [U.gregor])).toEqual({ ok: true });
  });

  it('höchstens 10 Geschenke am Tag für denselben Spieler', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 11; i++) {
      const id = `00000000-0000-0000-0001-${String(i).padStart(12, '0')}`;
      ids.push(id);
      await db.exec(`insert into auth.users (id) values ('${id}')`);
      await rpc(id, 'cc_claim_name', '$1', [`fan${i}`]);
      await rpc(id, 'cc_friend_request', '$1', ['gregor_k']);
      await rpc(U.gregor, 'cc_friend_request', '$1', [`fan${i}`]);
    }
    for (let i = 0; i < 10; i++) expect(await rpc(ids[i], 'cc_gift_send', '$1', [U.gregor])).toEqual({ ok: true });
    expect(await rpc(ids[10], 'cc_gift_send', '$1', [U.gregor])).toEqual({ ok: false, error: 'full' });
    // claiming does not make room for more today
    await rpc(U.gregor, 'cc_gift_claim');
    expect(await rpc(ids[10], 'cc_gift_send', '$1', [U.gregor])).toEqual({ ok: false, error: 'full' });
    expect((await rpc(U.gregor, 'cc_social', 'null')).received_today).toBe(10);
  });

  it('nach 7 Tagen sind Geschenke und Daumen weg, auch nicht abgeholte', async () => {
    await rpc(U.anna, 'cc_gift_send', '$1', [U.gregor]);
    await rpc(U.anna, 'cc_friend_like', '$1', [U.gregor]);
    await age(6);
    await rpc(U.ben, 'cc_social', 'null');
    expect(await count('public.friend_gifts')).toBe(1);
    await age(2);
    await rpc(U.ben, 'cc_social', 'null');
    expect(await count('public.friend_gifts')).toBe(0);
    expect(await count('public.friend_likes')).toBe(0);
  });
});

describe('Supabase-SQL 0.18.0: Datenschutz', () => {
  it('die Tabellen sind nur über die Funktionen erreichbar', async () => {
    await rpc(U.anna, 'cc_gift_send', '$1', [U.gregor]);
    await expect(as(U.gregor, 'select * from public.friend_gifts')).rejects.toThrow(/permission denied/);
    await expect(as(U.gregor, 'select * from public.friend_likes')).rejects.toThrow(/permission denied/);
    await expect(as(U.gregor, `insert into public.friend_gifts (sender, recipient) values ($1, $2)`, [U.anna, U.gregor])).rejects.toThrow(/permission denied/);
    await expect(as(null, `select public.cc_gift_send($1)`, [U.gregor])).rejects.toThrow(/permission denied/);
    await expect(as(U.gregor, `select public.cc_are_friends($1, $2)`, [U.gregor, U.anna])).rejects.toThrow(/permission denied/);
  });

  it('Spielernamen löschen und Konto löschen entfernen Geschenke und Daumen; der Export listet sie', async () => {
    await rpc(U.anna, 'cc_gift_send', '$1', [U.gregor]);
    await rpc(U.gregor, 'cc_gift_send', '$1', [U.anna]);
    await rpc(U.anna, 'cc_friend_like', '$1', [U.gregor]);
    await rpc(U.gregor, 'cc_social', '$1, $2', [null, SHOWCASE]);
    const e = await rpc(U.gregor, 'cc_account_export');
    expect(e.profil).toMatchObject({ schaufenster: SHOWCASE });
    expect(e.geschenke_an_dich).toEqual([expect.objectContaining({ von: 'anna.b', abgeholt_am: null })]);
    expect(e.geschenke_von_dir).toEqual([expect.objectContaining({ an: 'anna.b', abgeholt: false })]);
    expect(e.daumen_an_dich).toEqual([expect.objectContaining({ von: 'anna.b' })]);
    expect(e.daumen_von_dir).toEqual([]);

    await rpc(U.anna, 'cc_profile_delete');
    expect(await count('public.friend_gifts')).toBe(0);
    expect(await count('public.friend_likes')).toBe(0);

    await rpc(U.anna, 'cc_claim_name', '$1', ['anna.b']);
    await rpc(U.anna, 'cc_friend_request', '$1', ['gregor_k']);
    await rpc(U.gregor, 'cc_friend_request', '$1', ['anna.b']);
    await rpc(U.anna, 'cc_gift_send', '$1', [U.gregor]);
    expect(await rpc(U.gregor, 'cc_account_delete')).toMatchObject({ ok: true });
    expect(await count('public.friend_gifts')).toBe(0);
  });
});
