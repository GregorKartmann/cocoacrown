/**
 * The Supabase SQL files run against a local Postgres (PGlite) with a small
 * stand-in for Supabase's auth schema, so the functions and row level
 * security are tested before anyone pastes them into the dashboard.
 */
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import SAVES_SQL from '../supabase/001_saves.sql?raw';
import FRIENDS_SQL from '../supabase/002_freunde.sql?raw';
import HOLDING_SQL from '../supabase/003_holding.sql?raw';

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
  await db.exec(HOLDING_SQL); // the friends tests must still pass with 0.15.0 applied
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

/* ------------------------------------------------------------------ */

const P = Object.fromEntries(['gina', 'hugo', 'ida', 'jan', 'kai', 'lena', 'max', 'nina', 'otto', 'paul', 'quin', 'rosa', 'sam', 'tom', 'uwe', 'vera', 'wim'].map((n, i) => [n, `10000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`]));

describe('Supabase-SQL 0.15.0: Holding', () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(AUTH_STUB);
    const values = Object.values(P).map((id) => `('${id}', '{"provider":"google"}', '{}')`).join(',');
    await db.exec(`insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values ${values}`);
    await db.exec(SAVES_SQL);
    await db.exec(FRIENDS_SQL);
    await db.exec(HOLDING_SQL);
    for (const [n, id] of Object.entries(P)) await rpc(id, 'cc_claim_name', '$1', [n]);
    // gina is friends with everyone, hugo with ida
    for (const [n, id] of Object.entries(P)) if (n !== 'gina') await rpc(P.gina, 'cc_friend_request', '$1', [n]).then(() => rpc(id, 'cc_friend_request', '$1', ['gina']));
    await rpc(P.hugo, 'cc_friend_request', '$1', ['ida']);
    await rpc(P.ida, 'cc_friend_request', '$1', ['hugo']);
  });

  const holding = async (u: string) => (await rpc(u, 'cc_holding', '')) as { holding: null | Record<string, any>; invites: Record<string, any>[] }; // eslint-disable-line @typescript-eslint/no-explicit-any

  it('gründen: Name prüfen, nur einmal, Gründer-Rolle', async () => {
    expect(await rpc(P.gina, 'cc_holding_found', '$1', ['x'])).toEqual({ ok: false, error: 'invalid' });
    expect(await rpc(P.gina, 'cc_holding_found', '$1', ['Böse <script>'])).toEqual({ ok: false, error: 'invalid' });
    const r = await rpc(P.gina, 'cc_holding_found', '$1', ['  Kakao   & Co. ']);
    expect(r).toMatchObject({ ok: true, name: 'Kakao & Co.' });
    expect(await rpc(P.gina, 'cc_holding_found', '$1', ['Zweite'])).toEqual({ ok: false, error: 'in_holding' });
    expect(await rpc(P.hugo, 'cc_holding_found', '$1', ['kakao & co.'])).toEqual({ ok: false, error: 'taken' });
    expect(await rpc(P.hugo, 'cc_holding_found', '$1', ['Süße Werke'])).toMatchObject({ ok: true, name: 'Süße Werke' });
    const g = await holding(P.gina);
    expect(g.holding).toMatchObject({ name: 'Kakao & Co.', role: 'gruender' });
    expect(g.holding!.members.map((m: { username: string; role: string }) => [m.username, m.role])).toEqual([['gina', 'gruender']]);
  });

  it('einladen nur von Freunden, annehmen, ablehnen, nur eine Holding', async () => {
    expect(await rpc(P.hugo, 'cc_holding_invite', '$1', [P.jan])).toEqual({ ok: false, error: 'not_friend' });
    expect(await rpc(P.gina, 'cc_holding_invite', '$1', [P.hugo])).toEqual({ ok: false, error: 'in_holding' });
    expect(await rpc(P.gina, 'cc_holding_invite', '$1', [P.ida])).toEqual({ ok: true });
    expect(await rpc(P.gina, 'cc_holding_invite', '$1', [P.ida])).toEqual({ ok: false, error: 'already_invited' });
    expect(await rpc(P.hugo, 'cc_holding_invite', '$1', [P.ida])).toEqual({ ok: true });
    const ida = await holding(P.ida);
    expect(ida.holding).toBeNull();
    expect(ida.invites.map((i) => [i.name, i.by, i.members])).toEqual([
      ['Kakao & Co.', 'gina', 1],
      ['Süße Werke', 'hugo', 1],
    ]);
    // a member cannot invite; invitable lists only friends without a holding
    expect((await holding(P.gina)).holding!.invitable.map((f: { username: string }) => f.username)).not.toContain('ida');
    expect(await rpc(P.ida, 'cc_holding_answer', '$1, true', [ida.invites[1].holding_id])).toEqual({ ok: true });
    expect((await holding(P.ida)).invites).toEqual([]); // the other invitation is gone
    expect(await rpc(P.ida, 'cc_holding_answer', '$1, true', [ida.invites[0].holding_id])).toEqual({ ok: false, error: 'no_invite' });
    expect((await holding(P.hugo)).holding!.members.length).toBe(2);
    await rpc(P.gina, 'cc_holding_invite', '$1', [P.jan]);
    expect(await rpc(P.jan, 'cc_holding_answer', '$1, false', [(await holding(P.jan)).invites[0].holding_id])).toEqual({ ok: true });
    expect((await holding(P.gina)).holding!.invited).toEqual([]);
  });

  it('Rollen: höchstens drei Vize, Vize entfernt nur Mitglieder, Gründer übergibt', async () => {
    const hid = (await holding(P.gina)).holding!.id;
    for (const n of ['jan', 'kai', 'lena', 'max', 'nina']) {
      await rpc(P.gina, 'cc_holding_invite', '$1', [P[n]]);
      await rpc(P[n], 'cc_holding_answer', '$1, true', [hid]);
    }
    expect(await rpc(P.jan, 'cc_holding_invite', '$1', [P.otto])).toEqual({ ok: false, error: 'not_allowed' });
    for (const n of ['jan', 'kai', 'lena']) expect(await rpc(P.gina, 'cc_holding_role', '$1, $2', [P[n], 'vize'])).toEqual({ ok: true });
    expect(await rpc(P.gina, 'cc_holding_role', '$1, $2', [P.max, 'vize'])).toEqual({ ok: false, error: 'too_many_vize' });
    expect(await rpc(P.gina, 'cc_holding_role', '$1, $2', [P.max, 'gruender'])).toEqual({ ok: false, error: 'not_allowed' });
    expect(await rpc(P.jan, 'cc_holding_role', '$1, $2', [P.max, 'vize'])).toEqual({ ok: false, error: 'not_allowed' });
    expect(await rpc(P.jan, 'cc_holding_kick', '$1', [P.kai])).toEqual({ ok: false, error: 'not_allowed' });
    expect(await rpc(P.jan, 'cc_holding_kick', '$1', [P.nina])).toEqual({ ok: true });
    expect(await rpc(P.hugo, 'cc_holding_kick', '$1', [P.max])).toEqual({ ok: false, error: 'not_allowed' });
    // a deputy may invite friends of their own (jan is only friends with gina here)
    expect(await rpc(P.jan, 'cc_holding_invite', '$1', [P.otto])).toEqual({ ok: false, error: 'not_friend' });
    expect(await rpc(P.gina, 'cc_holding_transfer', '$1', [P.max])).toEqual({ ok: true });
    const roles = Object.fromEntries((await holding(P.max)).holding!.members.map((m: { username: string; role: string }) => [m.username, m.role]));
    expect(roles).toMatchObject({ max: 'gruender', gina: 'vize', jan: 'vize' });
    expect(await rpc(P.gina, 'cc_holding_disband', '')).toEqual({ ok: false, error: 'not_allowed' });
    expect(await rpc(P.max, 'cc_holding_rename', '$1', ['Süße Werke'])).toEqual({ ok: false, error: 'taken' });
    expect(await rpc(P.max, 'cc_holding_rename', '$1', ['Max & Freunde'])).toEqual({ ok: true, name: 'Max & Freunde' });
  });

  it('höchstens 15 Mitglieder', async () => {
    const h = (await holding(P.max)).holding!;
    await rpc(P.max, 'cc_holding_transfer', '$1', [P.gina]); // gina has the friends
    const free = ['nina', 'otto', 'paul', 'quin', 'rosa', 'sam', 'tom', 'uwe', 'vera', 'wim'];
    let joined = h.members.length;
    for (const n of free) {
      const r = await rpc(P.gina, 'cc_holding_invite', '$1', [P[n]]);
      if (joined < 15) {
        expect(r).toEqual({ ok: true });
        expect(await rpc(P[n], 'cc_holding_answer', '$1, true', [h.id])).toEqual({ ok: true });
        joined++;
      } else expect(r).toEqual({ ok: false, error: 'full' });
    }
    expect((await holding(P.gina)).holding!.members.length).toBe(15);
  });

  it('austreten: Gründer gibt an den dienstältesten Vize ab, der Letzte löst auf', async () => {
    const before = (await holding(P.gina)).holding!;
    expect(before.role).toBe('gruender');
    const r = await rpc(P.gina, 'cc_holding_leave', '');
    expect(r).toMatchObject({ ok: true });
    const after = (await holding(P.jan)).holding!;
    const founder = after.members.find((m: { role: string }) => m.role === 'gruender');
    expect(founder.username).toBe(r.heir);
    expect(['jan', 'kai', 'lena', 'max']).toContain(r.heir);
    // Hugo's two-person holding: Ida leaves, Hugo leaves, holding gone
    expect(await rpc(P.ida, 'cc_holding_leave', '')).toEqual({ ok: true, heir: null });
    expect(await rpc(P.hugo, 'cc_holding_leave', '')).toEqual({ ok: true, heir: null });
    expect((await db.query(`select count(*)::int as n from public.holdings where name = 'Süße Werke'`)).rows[0]).toEqual({ n: 0 });
    expect(await rpc(P.hugo, 'cc_holding_leave', '')).toEqual({ ok: false, error: 'not_member' });
  });

  it('gelöschtes Gründer-Konto: die Holding bekommt beim nächsten Abruf einen neuen Gründer; Profil löschen verlässt die Holding', async () => {
    const h = (await holding(P.jan)).holding!;
    const founder = h.members.find((m: { role: string }) => m.role === 'gruender');
    await db.exec(`delete from auth.users where id = '${founder.user_id}'`);
    const again = (await holding(P.tom)).holding!;
    expect(again.members.filter((m: { role: string }) => m.role === 'gruender').length).toBe(1);
    expect(again.members.length).toBe(h.members.length - 1);
    expect(await rpc(P.tom, 'cc_profile_delete', '')).toEqual({ ok: true });
    expect((await holding(P.uwe)).holding!.members.map((m: { username: string }) => m.username)).not.toContain('tom');
  });

  it('Tabellen sind von außen nicht lesbar, Gäste dürfen nichts', async () => {
    expect(await as(P.uwe, 'select * from public.holdings')).toEqual([]);
    expect(await as(P.uwe, 'select user_id from public.holding_members')).toEqual([{ user_id: P.uwe }]);
    expect(await as(P.uwe, 'select * from public.holding_invites')).toEqual([]);
    expect(await as(P.uwe, `update public.holding_members set role = 'gruender' returning user_id`)).toEqual([]);
    await expect(as(null, 'select public.cc_holding()')).rejects.toThrow(/permission denied/);
    await expect(as(P.uwe, `select public.cc_holding_remove_member('${P.vera}')`)).rejects.toThrow(/permission denied/);
  });
});
