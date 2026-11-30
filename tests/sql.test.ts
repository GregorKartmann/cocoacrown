/**
 * The Supabase SQL files run against a local Postgres (PGlite) with a small
 * stand-in for Supabase's auth schema, so the functions and row level
 * security are tested before anyone pastes them into the dashboard.
 */
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import SAVES_SQL from '../supabase/001_saves.sql?raw';
import FRIENDS_SQL from '../supabase/002_freunde.sql?raw';

const AUTH_STUB = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (
  id uuid primary key,
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
-- like Supabase: new tables and functions in public are granted to the API roles
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
`;

const U = {
  gregor: '00000000-0000-0000-0000-00000000000a',
  anna: '00000000-0000-0000-0000-00000000000b',
  ben: '00000000-0000-0000-0000-00000000000c',
  dora: '00000000-0000-0000-0000-00000000000d',
};

let db: PGlite;

/** Runs a query as a signed-in player (role authenticated, like PostgREST does). */
async function as<T = Record<string, unknown>>(user: string | null, query: string, params: unknown[] = []): Promise<T[]> {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? '']);
  await db.exec(user ? 'set role authenticated' : 'set role anon');
  try {
    return (await db.query<T>(query, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

async function rpc(user: string, fn: string, args: string, params: unknown[] = []): Promise<Record<string, unknown>> {
  const rows = await as<{ r: Record<string, unknown> }>(user, `select public.${fn}(${args}) as r`, params);
  return rows[0].r;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  await db.exec(`
    insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
      ('${U.gregor}', '{"provider":"discord"}', '{"name":"gregor_k#0","full_name":"gregor_k","custom_claims":{"global_name":"Gregor"}}'),
      ('${U.anna}', '{"provider":"google"}', '{"full_name":"Anna Beispiel","email":"anna@example.com"}'),
      ('${U.ben}', '{"provider":"discord"}', '{"name":"Ben Legacy#1234","full_name":"Ben Legacy"}'),
      ('${U.dora}', '{"provider":"google"}', '{}');
  `);
  await db.exec(SAVES_SQL);
  await db.exec(FRIENDS_SQL);
});

describe('Supabase-SQL 0.14.0: Spielernamen und Freunde', () => {
  it('Discord-Spieler bekommen ihren Discord-Namen, Google-Spieler wählen', async () => {
    expect(await rpc(U.gregor, 'cc_claim_name', '$1', ['egal'])).toEqual({ ok: true, username: 'gregor_k', provider: 'discord', locked: true });
    expect(await rpc(U.anna, 'cc_claim_name', '$1', ['A'])).toEqual({ ok: false, error: 'invalid' });
    expect(await rpc(U.anna, 'cc_claim_name', '$1', ['Gregor_K'])).toEqual({ ok: false, error: 'taken' });
    expect(await rpc(U.anna, 'cc_claim_name', 'null')).toEqual({ ok: false, error: 'missing', discord: null });
    expect(await rpc(U.anna, 'cc_claim_name', '$1', ['  Anna.B '])).toEqual({ ok: true, username: 'anna.b', provider: 'google', locked: false });
    // a legacy Discord name with spaces cannot be used: Ben chooses one
    expect(await rpc(U.ben, 'cc_claim_name', 'null')).toMatchObject({ ok: false, error: 'missing' });
    expect(await rpc(U.ben, 'cc_claim_name', '$1', ['ben'])).toMatchObject({ ok: true, username: 'ben', locked: false });
  });

  it('ein schon vergebener Discord-Name: der Discord-Spieler wählt selbst', async () => {
    const other = '00000000-0000-0000-0000-0000000000ee';
    await db.exec(`insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values ('${other}', '{"provider":"discord"}', '{"full_name":"anna.b","name":"anna.b#0"}')`);
    expect(await rpc(other, 'cc_claim_name', 'null')).toEqual({ ok: false, error: 'discord_taken', discord: 'anna.b' });
    expect(await rpc(other, 'cc_claim_name', '$1', ['anna_echt'])).toMatchObject({ ok: true, username: 'anna_echt', locked: false });
    await db.exec(`delete from auth.users where id = '${other}'`);
    expect((await db.query(`select count(*)::int as n from public.profiles where username = 'anna_echt'`)).rows[0]).toEqual({ n: 0 });
  });

  it('Anfrage, Annahme, gegenseitige Anfrage, Fehlerfälle', async () => {
    expect(await rpc(U.dora, 'cc_friend_request', '$1', ['gregor_k'])).toEqual({ ok: false, error: 'no_profile' });
    expect(await rpc(U.anna, 'cc_friend_request', '$1', ['niemand'])).toEqual({ ok: false, error: 'not_found' });
    expect(await rpc(U.anna, 'cc_friend_request', '$1', ['ANNA.B'])).toEqual({ ok: false, error: 'self' });
    expect(await rpc(U.anna, 'cc_friend_request', '$1', [' Gregor_K '])).toEqual({ ok: true, accepted: false });
    expect(await rpc(U.anna, 'cc_friend_request', '$1', ['gregor_k'])).toEqual({ ok: false, error: 'already_sent' });
    const g = await rpc(U.gregor, 'cc_social', 'null');
    expect(g.me).toEqual({ username: 'gregor_k', provider: 'discord' });
    const incoming = g.incoming as { id: number; username: string }[];
    expect(incoming.map((x) => x.username)).toEqual(['anna.b']);
    // only the addressee can accept
    expect(await rpc(U.anna, 'cc_friend_answer', '$1, true', [incoming[0].id])).toEqual({ ok: false });
    expect(await rpc(U.gregor, 'cc_friend_answer', '$1, true', [incoming[0].id])).toEqual({ ok: true });
    expect(await rpc(U.anna, 'cc_friend_request', '$1', ['gregor_k'])).toEqual({ ok: false, error: 'already_friends' });
    // Ben asks Gregor, Gregor asks Ben back: that accepts
    expect(await rpc(U.ben, 'cc_friend_request', '$1', ['gregor_k'])).toEqual({ ok: true, accepted: false });
    expect(await rpc(U.gregor, 'cc_friend_request', '$1', ['ben'])).toEqual({ ok: true, accepted: true });
    const friends = (await rpc(U.gregor, 'cc_social', 'null')).friends as { username: string }[];
    expect(friends.map((f) => f.username)).toEqual(['anna.b', 'ben']);
  });

  it('Übersicht speichert den Fortschritt, Freunde sehen ihn, Fremde nicht', async () => {
    const summary = { city: 'Brüssel', floors: 7, crowns: 820, stars: 8, cities: 2, playSeconds: 90000 };
    await rpc(U.gregor, 'cc_social', '$1::jsonb', [JSON.stringify(summary)]);
    const anna = await rpc(U.anna, 'cc_social', 'null');
    const g = (anna.friends as { username: string; summary: unknown; email?: string }[]).find((f) => f.username === 'gregor_k')!;
    expect(g.summary).toEqual(summary);
    expect(JSON.stringify(anna)).not.toContain('@'); // no e-mail addresses
    // Dora (not a friend) sees nothing of anyone through the tables
    await rpc(U.dora, 'cc_claim_name', '$1', ['dora']);
    expect(await as(U.dora, 'select * from public.profiles where user_id <> $1', [U.dora])).toEqual([]);
    expect(await as(U.dora, 'select * from public.friendships')).toEqual([]);
    expect((await as(U.anna, 'select username from public.profiles')).map((r) => r.username)).toEqual(['anna.b']);
    // too large summaries are ignored
    await rpc(U.gregor, 'cc_social', '$1::jsonb', [JSON.stringify({ junk: 'x'.repeat(5000) })]);
    expect((await rpc(U.anna, 'cc_social', 'null')).friends).toEqual(expect.arrayContaining([expect.objectContaining({ username: 'gregor_k', summary })]));
  });

  it('niemand schreibt direkt in die Tabellen; Gäste dürfen die Funktionen nicht aufrufen', async () => {
    await expect(as(U.anna, `insert into public.friendships (requester, addressee, status) values ($1, $2, 'accepted')`, [U.anna, U.dora])).rejects.toThrow();
    // with Supabase's default grants an update is allowed by privileges but row level security lets it touch nothing
    expect(await as(U.anna, `update public.profiles set username = 'x_x' where user_id = $1 returning user_id`, [U.anna])).toEqual([]);
    expect(await as(U.anna, `delete from public.friendships returning id`)).toEqual([]);
    expect(await as(U.anna, `update public.saves set data = 'x' returning user_id`)).toEqual([]);
    await expect(as(null, `select public.cc_social(null)`)).rejects.toThrow(/permission denied/);
    await expect(as(null, `select public.cc_friend_request('ben')`)).rejects.toThrow(/permission denied/);
    await expect(as(U.anna, `select public.cc_discord_name('{}'::jsonb)`)).rejects.toThrow(/permission denied/);
  });

  it('Entfernen, Ablehnen, Zurückziehen und Profil löschen', async () => {
    expect(await rpc(U.dora, 'cc_friend_request', '$1', ['anna.b'])).toEqual({ ok: true, accepted: false });
    const req = ((await rpc(U.anna, 'cc_social', 'null')).incoming as { id: number }[])[0];
    expect(await rpc(U.anna, 'cc_friend_answer', '$1, false', [req.id])).toEqual({ ok: true });
    expect((await rpc(U.dora, 'cc_social', 'null')).outgoing).toEqual([]);
    expect(await rpc(U.dora, 'cc_friend_request', '$1', ['ben'])).toEqual({ ok: true, accepted: false });
    expect(await rpc(U.dora, 'cc_friend_remove', '$1', [U.ben])).toEqual({ ok: true }); // withdraw
    expect(await rpc(U.anna, 'cc_friend_remove', '$1', [U.gregor])).toEqual({ ok: true });
    expect(((await rpc(U.gregor, 'cc_social', 'null')).friends as { username: string }[]).map((f) => f.username)).toEqual(['ben']);
    expect(await rpc(U.ben, 'cc_profile_delete', '')).toEqual({ ok: true });
    expect((await rpc(U.gregor, 'cc_social', 'null')).friends).toEqual([]);
    expect(await rpc(U.ben, 'cc_social', 'null')).toMatchObject({ me: null, provider: 'discord', discord: null });
  });
});
