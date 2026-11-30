/**
 * Cloud save via Supabase (0.13.0).
 *
 * The URL and the publishable key are meant for the browser: every request
 * runs as the signed-in player, and the row level security policies on
 * `public.saves` only allow access to the player's own row. Secret keys and
 * the provider client secrets live in the Supabase dashboard, never here.
 */
export const CLOUD = {
  url: 'https://clfmdtarrgcjnloxrfbo.supabase.co',
  key: 'sb_publishable_DN26aZjHHmuvHwNXd7hPDA_8YbdW31D',
  table: 'saves',
  /** Upload while playing at most this often. */
  uploadEveryMs: 120_000,
  /** OAuth redirects only work where Supabase allows them (Authentication → URL Configuration). */
  hosts: ['gregorkartmann.github.io', 'localhost', '127.0.0.1'],
  /** A local game below this much play time is replaced by the cloud save without asking. */
  freshGameSeconds: 600,
} as const;

/** localStorage key of the Supabase session (set explicitly so the game can see a session without loading the library). */
export const AUTH_STORAGE_KEY = 'cocoa-crown:auth';

export type CloudProvider = 'google' | 'discord';

export const PROVIDER_NAME: Record<CloudProvider, string> = { google: 'Google', discord: 'Discord' };
