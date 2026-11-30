import { AUTH_STORAGE_KEY, type CloudProvider } from '../config/cloud';
import type { CloudBackend, CloudSummary, CloudUser, RemoteSave } from './backend';
import type { ClaimResult, RequestResult, SocialBackend, SocialData } from './social';

interface FakeProfile {
  username: string;
  provider: string;
  summary: Partial<CloudSummary>;
  seen: string;
}

interface FakeFriendship {
  id: number;
  requester: string;
  addressee: string;
  status: 'pending' | 'accepted';
  at: string;
}

/**
 * In-memory server for unit tests and the browser tests (`?debug&cloudfake`).
 * With a Storage it survives reloads, like the real session and table would.
 */
export interface FakeServer {
  rows: Record<string, RemoteSave>;
  session: CloudUser | null;
  clock: number;
  calls: string[];
  /** Makes the next n requests fail like a dropped connection. */
  failNext: number;
  /** Friends data, with the same rules as supabase/002_freunde.sql. */
  profiles: Record<string, FakeProfile>;
  friendships: FakeFriendship[];
  nextId: number;
  /** Discord names the "sign-in" carries, by user id. */
  discord: Record<string, string>;
}

export function fakeServer(): FakeServer {
  return {
    rows: {},
    session: null,
    clock: Date.UTC(2026, 10, 30, 12),
    calls: [],
    failNext: 0,
    profiles: {},
    friendships: [],
    nextId: 1,
    discord: { 'u-discord': 'testspielerin' },
  };
}

const KEY = 'cocoa-crown:fakecloud';

export function storedFakeServer(storage: Storage): FakeServer {
  try {
    const raw = storage.getItem(KEY);
    if (raw) return { ...fakeServer(), ...(JSON.parse(raw) as FakeServer) };
  } catch {
    /* fresh */
  }
  return fakeServer();
}

export function fakeBackend(server: FakeServer, storage?: Storage, userFor: (p: CloudProvider) => CloudUser = (p) => ({ id: `u-${p}`, name: 'Testspielerin', provider: p })): CloudBackend {
  const persist = () => storage?.setItem(KEY, JSON.stringify(server));
  const call = (name: string) => {
    // with a Storage the "server" is shared like a real one: re-read what other pages wrote
    if (storage) Object.assign(server, storedFakeServer(storage));
    server.calls.push(name);
    if (server.failNext > 0) {
      server.failNext--;
      persist();
      throw new Error('Netzwerkfehler');
    }
  };
  const stamp = () => new Date((server.clock += 1000)).toISOString();
  const me = () => {
    if (!server.session) throw new Error('not signed in');
    return server.session.id;
  };
  const pair = (a: string, b: string) => server.friendships.find((f) => (f.requester === a && f.addressee === b) || (f.requester === b && f.addressee === a));
  const player = (id: string) => ({ user_id: id, username: server.profiles[id].username, provider: server.profiles[id].provider });
  const nameTaken = (name: string, uid: string) => Object.entries(server.profiles).some(([id, p]) => p.username === name && id !== uid);
  const social: SocialBackend = {
    async social(summary): Promise<SocialData> {
      call('social');
      const uid = me();
      const own = server.profiles[uid];
      if (own && summary) {
        own.summary = summary;
        own.seen = stamp();
        persist();
      }
      const provider = server.session!.provider as string;
      if (!own) return { me: null, provider, discord: provider === 'discord' ? (server.discord[uid] ?? null) : null, friends: [], incoming: [], outgoing: [] };
      const mine = server.friendships.filter((f) => f.requester === uid || f.addressee === uid);
      const other = (f: FakeFriendship) => (f.requester === uid ? f.addressee : f.requester);
      return {
        me: { username: own.username, provider: own.provider },
        provider: own.provider,
        friends: mine
          .filter((f) => f.status === 'accepted' && server.profiles[other(f)])
          .map((f) => ({ ...player(other(f)), summary: server.profiles[other(f)].summary, seen: server.profiles[other(f)].seen, since: f.at }))
          .sort((a, b) => a.username.localeCompare(b.username)),
        incoming: mine.filter((f) => f.status === 'pending' && f.addressee === uid && server.profiles[f.requester]).map((f) => ({ ...player(f.requester), id: f.id, at: f.at })),
        outgoing: mine.filter((f) => f.status === 'pending' && f.requester === uid && server.profiles[f.addressee]).map((f) => ({ ...player(f.addressee), id: f.id, at: f.at })),
      };
    },
    async claimName(name): Promise<ClaimResult> {
      call('claimName');
      const uid = me();
      const provider = server.session!.provider as string;
      const dname = provider === 'discord' ? (server.discord[uid] ?? null) : null;
      let wanted: string;
      let locked = false;
      if (dname && !nameTaken(dname, uid)) {
        wanted = dname;
        locked = true;
      } else {
        wanted = (name ?? '').trim().toLowerCase();
        if (!wanted) return { ok: false, error: dname ? 'discord_taken' : 'missing', discord: dname };
        if (!/^[a-z0-9_.]{3,20}$/.test(wanted)) return { ok: false, error: 'invalid' };
        if (nameTaken(wanted, uid)) return { ok: false, error: 'taken' };
      }
      server.profiles[uid] = { username: wanted, provider, summary: server.profiles[uid]?.summary ?? {}, seen: stamp() };
      persist();
      return { ok: true, username: wanted, provider, locked };
    },
    async request(username): Promise<RequestResult> {
      call('request');
      const uid = me();
      if (!server.profiles[uid]) return { ok: false, error: 'no_profile' };
      const target = Object.keys(server.profiles).find((id) => server.profiles[id].username === username.trim().toLowerCase());
      if (!target) return { ok: false, error: 'not_found' };
      if (target === uid) return { ok: false, error: 'self' };
      const f = pair(uid, target);
      if (f?.status === 'accepted') return { ok: false, error: 'already_friends' };
      if (f && f.requester === uid) return { ok: false, error: 'already_sent' };
      if (f) {
        f.status = 'accepted';
        persist();
        return { ok: true, accepted: true };
      }
      if (server.friendships.filter((x) => x.requester === uid && x.status === 'pending').length >= 20) return { ok: false, error: 'too_many_pending' };
      server.friendships.push({ id: server.nextId++, requester: uid, addressee: target, status: 'pending', at: stamp() });
      persist();
      return { ok: true, accepted: false };
    },
    async answer(id, accept) {
      call('answer');
      const uid = me();
      const f = server.friendships.find((x) => x.id === id && x.addressee === uid && x.status === 'pending');
      if (!f) return false;
      if (accept) f.status = 'accepted';
      else server.friendships = server.friendships.filter((x) => x !== f);
      persist();
      return true;
    },
    async remove(userId) {
      call('remove');
      const uid = me();
      const f = pair(uid, userId);
      if (!f) return false;
      server.friendships = server.friendships.filter((x) => x !== f);
      persist();
      return true;
    },
    async deleteProfile() {
      call('deleteProfile');
      const uid = me();
      server.friendships = server.friendships.filter((x) => x.requester !== uid && x.addressee !== uid);
      delete server.profiles[uid];
      persist();
    },
  };
  return {
    redirects: false,
    social,
    async session() {
      call('session');
      return server.session;
    },
    async signIn(provider) {
      call('signIn');
      server.session = userFor(provider);
      storage?.setItem(AUTH_STORAGE_KEY, 'fake-session'); // like supabase-js keeps its session
      persist();
    },
    async signOut() {
      call('signOut');
      server.session = null;
      storage?.removeItem(AUTH_STORAGE_KEY);
      persist();
    },
    async fetch(userId) {
      call('fetch');
      return server.rows[userId] ? { ...server.rows[userId] } : null;
    },
    async insert(userId, data, summary: CloudSummary) {
      call('insert');
      if (server.rows[userId]) return null;
      const updatedAt = stamp();
      server.rows[userId] = { data, summary, updatedAt };
      persist();
      return updatedAt;
    },
    async update(userId, data, summary, ifUpdatedAt) {
      call('update');
      const row = server.rows[userId];
      if (!row || row.updatedAt !== ifUpdatedAt) return null;
      const updatedAt = stamp();
      server.rows[userId] = { data, summary, updatedAt };
      persist();
      return updatedAt;
    },
    async remove(userId) {
      call('remove');
      delete server.rows[userId];
      persist();
    },
  };
}
