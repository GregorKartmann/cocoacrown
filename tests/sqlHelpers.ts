/**
 * Shared PGlite set-up for the SQL tests of 0.17.0 and later: a stand-in for
 * Supabase's auth schema (users, identities and sessions with "on delete
 * cascade", audit log entries without a link to the user) and Supabase's
 * default privileges, plus helpers to call functions as a given user.
 */
import { PGlite } from '@electric-sql/pglite';
import SAVES_SQL from '../supabase/001_saves.sql?raw';
import FRIENDS_SQL from '../supabase/002_freunde.sql?raw';
import HOLDING_SQL from '../supabase/003_holding.sql?raw';
import STAGES_SQL from '../supabase/004_holding_stufen.sql?raw';
import KONTO_SQL from '../supabase/005_konto.sql?raw';
import BESUCH_SQL from '../supabase/006_freunde_besuch.sql?raw';
import WOCHE_SQL from '../supabase/007_holding_woche.sql?raw';

export const MIGRATIONS = [SAVES_SQL, FRIENDS_SQL, HOLDING_SQL, STAGES_SQL, KONTO_SQL, BESUCH_SQL, WOCHE_SQL];

export const AUTH_STUB = `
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

export const db = { pg: null as unknown as PGlite };

export const U = {
  gregor: '00000000-0000-0000-0000-00000000000a',
  anna: '00000000-0000-0000-0000-00000000000b',
  ben: '00000000-0000-0000-0000-00000000000c',
};


export async function as<T = Record<string, unknown>>(user: string | null, query: string, params: unknown[] = []): Promise<T[]> {
  await db.pg.exec('reset role');
  await db.pg.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? '']);
  await db.pg.exec(user ? 'set role authenticated' : 'set role anon');
  try {
    return (await db.pg.query<T>(query, params)).rows;
  } finally {
    await db.pg.exec('reset role');
  }
}

export async function rpc(user: string, fn: string, args = '', params: unknown[] = []): Promise<Record<string, unknown>> {
  const rows = await as<{ r: Record<string, unknown> }>(user, `select public.${fn}(${args}) as r`, params);
  return rows[0].r;
}

export async function count(sql: string): Promise<number> {
  return Number((await db.pg.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n);
}


/** A fresh database with the auth stand-in (no SQL files yet). */
export async function freshDb(): Promise<PGlite> {
  db.pg = new PGlite();
  await db.pg.exec(AUTH_STUB);
  return db.pg;
}

/** Runs the first `files` SQL files (all by default). */
export async function runMigrations(files = MIGRATIONS.length): Promise<void> {
  for (const sql of MIGRATIONS.slice(0, files)) await db.pg.exec(sql);
}
