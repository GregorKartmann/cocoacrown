/**
 * 0.17.0: account deletion and data export (supabase/005_konto.sql) against
 * a local Postgres (PGlite). The auth stand-in here mirrors the Supabase
 * tables the functions touch: identities and sessions hang on auth.users
 * with "on delete cascade", audit log entries are not linked to the user.
 */
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import SAVES_SQL from '../supabase/001_saves.sql?raw';
import FRIENDS_SQL from '../supabase/002_freunde.sql?raw';
import HOLDING_SQL from '../supabase/003_holding.sql?raw';
import STAGES_SQL from '../supabase/004_holding_stufen.sql?raw';
import KONTO_SQL from '../supabase/005_konto.sql?raw';

const AUTH_STUB = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz,
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create table auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  identity_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);
create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  refreshed_at timestamp,
  user_agent text,
  ip inet,
  refresh_token_hmac_key text
);
create table auth.audit_log_entries (
  id uuid primary key default gen_random_uuid(),
  payload json,
  ip_address varchar(64) not null default '',
  created_at timestamptz default now()
);
create table auth.flow_state (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  provider_access_token text
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
`;

const U = {
  gregor: '00000000-0000-0000-0000-00000000000a',
  anna: '00000000-0000-0000-0000-00000000000b',
  ben: '00000000-0000-0000-0000-00000000000c',
};

let db: PGlite;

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

async function rpc(user: string, fn: string, args = '', params: unknown[] = []): Promise<Record<string, unknown>> {
  const rows = await as<{ r: Record<string, unknown> }>(user, `select public.${fn}(${args}) as r`, params);
  return rows[0].r;
}

async function count(sql: string): Promise<number> {
  return Number((await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n);
}

/** Gregor founded "Kakao & Co" with Anna as deputy; both are friends, Ben is invited and has a pending request to Gregor. */
beforeEach(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  await db.exec(`
    insert into auth.users (id, email, last_sign_in_at, raw_app_meta_data, raw_user_meta_data) values
      ('${U.gregor}', 'gregor@example.com', now(), '{"provider":"discord","providers":["discord"]}', '{"full_name":"gregor_k","avatar_url":"https://cdn.example/a.png"}'),
      ('${U.anna}', 'anna@example.com', now(), '{"provider":"google","providers":["google"]}', '{"full_name":"Anna Beispiel"}'),
      ('${U.ben}', 'ben@example.com', now(), '{"provider":"google","providers":["google"]}', '{}');
    insert into auth.identities (user_id, provider, identity_data) values
      ('${U.gregor}', 'discord', '{"email":"gregor@example.com","full_name":"gregor_k"}'),
      ('${U.anna}', 'google', '{"email":"anna@example.com"}');
    insert into auth.sessions (user_id, user_agent, ip, refresh_token_hmac_key) values
      ('${U.gregor}', 'Mozilla/5.0 (iPhone)', '203.0.113.7', 'geheim'),
      ('${U.anna}', 'Mozilla/5.0 (Android)', '198.51.100.2', 'auch-geheim');
    insert into auth.audit_log_entries (payload, ip_address) values
      ('{"actor_id":"${U.gregor}","action":"login","actor_username":"gregor@example.com"}', '203.0.113.7'),
      ('{"actor_id":"${U.gregor}","action":"token_refreshed"}', '203.0.113.7'),
      ('{"actor_id":"${U.anna}","action":"login"}', '198.51.100.2');
    insert into auth.flow_state (user_id, provider_access_token) values ('${U.gregor}', 'tok'), ('${U.anna}', 'tok2');
  `);
  await db.exec(SAVES_SQL);
  await db.exec(FRIENDS_SQL);
  await db.exec(HOLDING_SQL);
  await db.exec(STAGES_SQL);
  await db.exec(KONTO_SQL);

  await rpc(U.gregor, 'cc_claim_name');
  await rpc(U.anna, 'cc_claim_name', '$1', ['anna.b']);
  await rpc(U.ben, 'cc_claim_name', '$1', ['ben']);
  await rpc(U.gregor, 'cc_friend_request', '$1', ['anna.b']);
  await rpc(U.anna, 'cc_friend_request', '$1', ['gregor_k']);
  await rpc(U.ben, 'cc_friend_request', '$1', ['gregor_k']);
  await as(U.gregor, `insert into public.saves (user_id, data, summary) values ($1, '{"v":12}', '{"city":"Brüssel"}')`, [U.gregor]);
  await db.exec(`
    insert into public.holdings (id, name, levels, progress) values
      ('11111111-1111-1111-1111-111111111111', 'Kakao & Co', '{"produktion":2}', '{"produktion":{"anteile":30}}');
    insert into public.holding_members (user_id, holding_id, role, joined_at) values
      ('${U.gregor}', '11111111-1111-1111-1111-111111111111', 'gruender', now() - interval '2 days'),
      ('${U.anna}', '11111111-1111-1111-1111-111111111111', 'vize', now() - interval '1 day');
    insert into public.holding_invites (holding_id, user_id, invited_by) values
      ('11111111-1111-1111-1111-111111111111', '${U.ben}', '${U.gregor}');
    insert into public.holding_contributions (holding_id, user_id, category, resource, amount) values
      ('11111111-1111-1111-1111-111111111111', '${U.gregor}', 'produktion', 'anteile', 60),
      ('11111111-1111-1111-1111-111111111111', '${U.anna}', 'produktion', 'anteile', 30);
  `);
});

describe('Supabase-SQL 0.17.0: Daten herunterladen', () => {
  it('enthält alles zum eigenen Konto, aber keine Schlüssel und nichts von anderen Konten', async () => {
    const e = await rpc(U.gregor, 'cc_account_export');
    expect(e.konto).toMatchObject({ id: U.gregor, email: 'gregor@example.com', anbieter: { provider: 'discord' } });
    expect(e.anmeldungen).toEqual([expect.objectContaining({ anbieter: 'discord' })]);
    expect(e.sitzungen).toEqual([expect.objectContaining({ geraet: 'Mozilla/5.0 (iPhone)', ip_adresse: '203.0.113.7' })]);
    expect(e.profil).toMatchObject({ spielername: 'gregor_k', anbieter: 'discord' });
    expect(e.cloud_spielstand).toMatchObject({ uebersicht: { city: 'Brüssel' }, daten: '{"v":12}' });
    expect(e.freundschaften).toEqual([
      expect.objectContaining({ mit: 'anna.b', status: 'befreundet', angefragt_von: 'dir' }),
      expect.objectContaining({ mit: 'ben', status: 'angefragt', angefragt_von: 'der anderen Person' }),
    ]);
    expect(e.holding).toMatchObject({ name: 'Kakao & Co', rolle: 'gruender' });
    expect(e.holding_einladungen_von_dir).toEqual([expect.objectContaining({ holding: 'Kakao & Co', an: 'ben' })]);
    expect(e.holding_einladungen_an_dich).toEqual([]);
    expect(e.holding_beitraege).toEqual([expect.objectContaining({ ressource: 'anteile', menge: 60 })]);
    const text = JSON.stringify(e);
    expect(text).not.toContain('geheim');
    expect(text).not.toContain('anna@example.com');
    expect(text).not.toContain('198.51.100.2');
  });

  it('Ben sieht seine Einladung, aber nicht Gregors Daten', async () => {
    const e = await rpc(U.ben, 'cc_account_export');
    expect(e.holding).toBeNull();
    expect(e.cloud_spielstand).toBeNull();
    expect(e.holding_einladungen_an_dich).toEqual([expect.objectContaining({ holding: 'Kakao & Co', von: 'gregor_k' })]);
    expect(JSON.stringify(e)).not.toContain('gregor@example.com');
  });
});

describe('Supabase-SQL 0.17.0: Konto löschen', () => {
  it('löscht Konto, Anmeldungen, Sitzungen, Protokolle und alle Spieldaten; die Holding bleibt mit neuem Gründer', async () => {
    expect(await rpc(U.gregor, 'cc_account_delete')).toEqual({ ok: true, heir: 'anna.b' });
    const g = `'${U.gregor}'`;
    expect(await count(`auth.users where id = ${g}`)).toBe(0);
    expect(await count(`auth.identities where user_id = ${g}`)).toBe(0);
    expect(await count(`auth.sessions where user_id = ${g}`)).toBe(0);
    expect(await count(`auth.flow_state where user_id = ${g}`)).toBe(0);
    expect(await count(`auth.audit_log_entries where payload ->> 'actor_id' = ${g}`)).toBe(0);
    expect(await count(`public.saves where user_id = ${g}`)).toBe(0);
    expect(await count(`public.profiles where user_id = ${g}`)).toBe(0);
    expect(await count(`public.friendships where ${g} in (requester, addressee)`)).toBe(0);
    expect(await count(`public.holding_members where user_id = ${g}`)).toBe(0);
    expect(await count(`public.holding_contributions where user_id = ${g}`)).toBe(0);
    // what belongs to the others stays
    expect(await count(`auth.users`)).toBe(2);
    expect(await count(`auth.sessions`)).toBe(1);
    expect(await count(`auth.audit_log_entries`)).toBe(1);
    expect(await count(`public.holding_contributions`)).toBe(1);
    const h = (await rpc(U.anna, 'cc_holding')).holding as { role: string; members: { username: string }[]; invited: unknown[] };
    expect(h.role).toBe('gruender');
    expect(h.members.map((m) => m.username)).toEqual(['anna.b']);
    expect(h.invited).toHaveLength(1); // Ben's invitation stays, without the inviter
    const row = (await db.query<{ levels: unknown; progress: unknown }>(`select levels, progress from public.holdings`)).rows[0];
    expect(row).toEqual({ levels: { produktion: 2 }, progress: { produktion: { anteile: 30 } } });
    // Ben's request went with Gregor's account; Anna's friends list is empty
    expect(((await rpc(U.anna, 'cc_social', 'null')).friends as unknown[]).length).toBe(0);
  });

  it('das letzte Mitglied löscht sein Konto: die Holding wird aufgelöst', async () => {
    await rpc(U.anna, 'cc_holding_leave');
    expect(await rpc(U.gregor, 'cc_account_delete')).toEqual({ ok: true, heir: null });
    expect(await count('public.holdings')).toBe(0);
    expect(await count('public.holding_invites')).toBe(0);
  });

  it('ohne Holding und ohne Profil geht es auch; danach gibt es nichts mehr zu exportieren', async () => {
    const solo = '00000000-0000-0000-0000-0000000000ff';
    await db.exec(`insert into auth.users (id, email) values ('${solo}', 'solo@example.com')`);
    expect(await rpc(solo, 'cc_account_delete')).toEqual({ ok: true, heir: null });
    expect(await count(`auth.users where id = '${solo}'`)).toBe(0);
    const e = await rpc(solo, 'cc_account_export');
    expect(e.konto).toBeNull();
    expect(e.profil).toBeNull();
  });

  it('funktioniert auch, wenn Supabase die Audit-Tabelle nicht hat', async () => {
    await db.exec('drop table auth.audit_log_entries; drop table auth.flow_state');
    expect(await rpc(U.anna, 'cc_account_delete')).toMatchObject({ ok: true });
    expect(await count(`auth.users where id = '${U.anna}'`)).toBe(0);
  });

  it('Gäste dürfen weder löschen noch exportieren; niemand löscht ein fremdes Konto', async () => {
    await expect(as(null, 'select public.cc_account_delete()')).rejects.toThrow(/permission denied/);
    await expect(as(null, 'select public.cc_account_export()')).rejects.toThrow(/permission denied/);
    await expect(as(U.gregor, `delete from auth.users where id = $1`, [U.anna])).rejects.toThrow(/permission denied/);
    expect(await count('auth.users')).toBe(3);
  });
});
