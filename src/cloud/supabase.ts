import { AUTH_STORAGE_KEY, CLOUD, type CloudProvider } from '../config/cloud';
import type { CloudBackend, CloudSummary, CloudUser, RemoteSave } from './backend';
import type {
  ClaimGiftsResult,
  ClaimResult,
  ContributeResult,
  FriendActionResult,
  HoldingData,
  HoldingResult,
  HoldingWeekResult,
  RequestResult,
  SayResult,
  SocialBackend,
  SocialData,
  VisitResult,
  WeekClaimResult,
  WeekContributeResult,
} from './social';

interface Row {
  data: string;
  summary: CloudSummary;
  updated_at: string;
}

/** Postgres unique violation: the player already has a row. */
const UNIQUE_VIOLATION = '23505';
/** PostgREST: no such function (supabase/005_konto.sql not run yet). */
const NO_FUNCTION = 'PGRST202';

function nameOf(meta: Record<string, unknown>, email: string | undefined): string {
  const pick = (k: string) => (typeof meta[k] === 'string' && (meta[k] as string).trim() ? (meta[k] as string).trim() : null);
  const claims = (meta.custom_claims ?? {}) as Record<string, unknown>;
  const global = typeof claims.global_name === 'string' ? claims.global_name : null;
  return global ?? pick('full_name') ?? pick('name') ?? pick('preferred_username') ?? pick('user_name') ?? email ?? 'Spieler';
}

/** Loaded on demand: the library only comes in when someone signs in or a session exists. */
export async function supabaseBackend(): Promise<CloudBackend> {
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(CLOUD.url, CLOUD.key, {
    auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true, storageKey: AUTH_STORAGE_KEY },
    // uploads may start while the page is being hidden: let them finish (the save is ~20 KB, below the 64 KB keepalive limit)
    global: { fetch: (input, init) => fetch(input, init?.method === 'PATCH' ? { ...init, keepalive: true } : init) },
  });
  const table = () => sb.from(CLOUD.table);
  const fail = (what: string, e: { message?: string } | null) => {
    if (e) throw new Error(`${what}: ${e.message ?? 'unbekannter Fehler'}`);
  };
  const call = async <T>(fn: string, args: Record<string, unknown>, what: string): Promise<T> => {
    const { data, error } = await sb.rpc(fn, args);
    fail(what, error);
    return data as T;
  };
  const social: SocialBackend = {
    async social(summary, showcase) {
      const { data, error } = await sb.rpc('cc_social', { p_summary: summary, p_showcase: showcase ?? null });
      // server still on 0.17 (supabase/006 not run yet): the friends list works without the Schaufenster
      if (error?.code === NO_FUNCTION) return call<SocialData>('cc_social', { p_summary: summary }, 'Freunde laden');
      fail('Freunde laden', error);
      return data as SocialData;
    },
    visit: (userId) => call<VisitResult>('cc_friend_visit', { p_user: userId }, 'Besuchen'),
    like: (userId) => call<FriendActionResult>('cc_friend_like', { p_user: userId }, 'Daumen hoch'),
    sendGift: (userId) => call<FriendActionResult>('cc_gift_send', { p_user: userId }, 'Geschenk senden'),
    claimGifts: () => call<ClaimGiftsResult>('cc_gift_claim', {}, 'Geschenke abholen'),
    async holdingWeek() {
      const { data, error } = await sb.rpc('cc_holding_week');
      if (error?.code === NO_FUNCTION) return null;
      fail('Wochenziel laden', error);
      return data as HoldingWeekResult;
    },
    weekContribute: (res, amount) => call<WeekContributeResult>('cc_week_contribute', { p_resource: res, p_amount: amount }, 'Zum Wochenziel beitragen'),
    weekClaim: () => call<WeekClaimResult>('cc_week_claim', {}, 'Belohnung abholen'),
    say: (code) => call<SayResult>('cc_holding_say', { p_code: code }, 'Nachricht senden'),
    claimName: (name) => call<ClaimResult>('cc_claim_name', { p_name: name }, 'Spielername festlegen'),
    request: (username) => call<RequestResult>('cc_friend_request', { p_username: username }, 'Anfrage senden'),
    answer: async (id, accept) => (await call<{ ok: boolean }>('cc_friend_answer', { p_id: id, p_accept: accept }, 'Anfrage beantworten')).ok,
    remove: async (userId) => (await call<{ ok: boolean }>('cc_friend_remove', { p_user: userId }, 'Freund entfernen')).ok,
    deleteProfile: async () => {
      await call('cc_profile_delete', {}, 'Profil löschen');
    },
    holding: () => call<HoldingData>('cc_holding', {}, 'Holding laden'),
    found: (name) => call<HoldingResult>('cc_holding_found', { p_name: name }, 'Holding gründen'),
    rename: (name) => call<HoldingResult>('cc_holding_rename', { p_name: name }, 'Holding umbenennen'),
    invite: (userId) => call<HoldingResult>('cc_holding_invite', { p_user: userId }, 'Einladen'),
    withdraw: (userId) => call<HoldingResult>('cc_holding_withdraw', { p_user: userId }, 'Einladung zurückziehen'),
    answerInvite: (holdingId, accept) => call<HoldingResult>('cc_holding_answer', { p_holding: holdingId, p_accept: accept }, 'Einladung beantworten'),
    leave: () => call<HoldingResult>('cc_holding_leave', {}, 'Holding verlassen'),
    kick: (userId) => call<HoldingResult>('cc_holding_kick', { p_user: userId }, 'Mitglied entfernen'),
    setRole: (userId, role) => call<HoldingResult>('cc_holding_role', { p_user: userId, p_role: role }, 'Rolle ändern'),
    transfer: (userId) => call<HoldingResult>('cc_holding_transfer', { p_user: userId }, 'Leitung übergeben'),
    disband: () => call<HoldingResult>('cc_holding_disband', {}, 'Holding auflösen'),
    contribute: (category, resource, amount) =>
      call<ContributeResult>('cc_holding_contribute', { p_category: category, p_resource: resource, p_amount: amount }, 'Beitragen'),
  };
  return {
    redirects: true,
    social,
    async session(): Promise<CloudUser | null> {
      const { data, error } = await sb.auth.getSession();
      fail('Anmeldung', error);
      const u = data.session?.user;
      if (!u) return null;
      return { id: u.id, name: nameOf(u.user_metadata ?? {}, u.email), provider: String(u.app_metadata?.provider ?? '') };
    },
    async signIn(provider: CloudProvider, redirectTo: string) {
      const { error } = await sb.auth.signInWithOAuth({ provider, options: { redirectTo } });
      fail('Anmeldung', error);
    },
    async signOut() {
      // only this device: other devices stay signed in
      const { error } = await sb.auth.signOut({ scope: 'local' });
      fail('Abmelden', error);
    },
    async fetch(userId: string): Promise<RemoteSave | null> {
      const { data, error } = await table().select('data, summary, updated_at').eq('user_id', userId).maybeSingle<Row>();
      fail('Cloud-Spielstand laden', error);
      return data ? { data: data.data, summary: data.summary, updatedAt: data.updated_at } : null;
    },
    async insert(userId, data, summary) {
      const res = await table().insert({ user_id: userId, data, summary }).select('updated_at').single<{ updated_at: string }>();
      if (res.error?.code === UNIQUE_VIOLATION) return null;
      fail('Cloud-Spielstand anlegen', res.error);
      return res.data!.updated_at;
    },
    async update(userId, data, summary, ifUpdatedAt) {
      const res = await table()
        .update({ data, summary, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('updated_at', ifUpdatedAt)
        .select('updated_at');
      fail('Cloud-Spielstand sichern', res.error);
      const rows = (res.data ?? []) as { updated_at: string }[];
      return rows.length ? rows[0].updated_at : null;
    },
    async remove(userId) {
      const { error } = await table().delete().eq('user_id', userId);
      fail('Cloud-Spielstand löschen', error);
    },
    async deleteAccount() {
      const { error } = await sb.rpc('cc_account_delete');
      if (error?.code === NO_FUNCTION) throw new Error('Konto löschen ist auf dem Server noch nicht eingerichtet. Bitte später erneut versuchen');
      fail('Konto löschen', error);
      // the account is gone: end the session on this device, even if the sign-out call itself fails
      await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
      try {
        localStorage.removeItem(AUTH_STORAGE_KEY);
      } catch {
        /* storage unavailable */
      }
    },
    async exportAccount() {
      const { data, error } = await sb.rpc('cc_account_export');
      if (error?.code === NO_FUNCTION) throw new Error('Der Datenexport ist auf dem Server noch nicht eingerichtet. Bitte später erneut versuchen');
      fail('Daten herunterladen', error);
      return data as Record<string, unknown>;
    },
  };
}
