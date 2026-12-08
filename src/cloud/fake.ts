import { AUTH_STORAGE_KEY, type CloudProvider } from '../config/cloud';
import type { CloudBackend, CloudSummary, CloudUser, RemoteSave } from './backend';
import { HOLDING_MAX_LEVEL, HOLDING_RESOURCE, stageNeeds, type HoldingCategory, type HoldingLevels, type HoldingResource } from '../config/holding';
import { HOLDING_MAX, HOLDING_NAME_RULE, VIZE_MAX, type ClaimResult, type HoldingData, type HoldingResult, type HoldingRole, type RequestResult, type SocialBackend, type SocialData } from './social';
import { GIFT } from '../config/friends';
import { QUICK_MESSAGES, weekResource, weekTargets } from '../config/holdingWeek';
import type { Showcase } from './showcase';

interface FakeProfile {
  username: string;
  provider: string;
  summary: Partial<CloudSummary>;
  seen: string;
  showcase?: Showcase | null;
}

/** Gifts and thumbs (supabase/006_freunde_besuch.sql); the fake's day is the UTC date of its clock. */
interface FakeGift {
  sender: string;
  recipient: string;
  day: string;
  at: number;
  claimed: number | null;
}

interface FakeLike {
  liker: string;
  owner: string;
  day: string;
  at: number;
}

interface FakeHolding {
  id: string;
  name: string;
  at: string;
  levels?: HoldingLevels;
  progress?: Partial<Record<HoldingCategory, Partial<Record<HoldingResource, number>>>>;
  gifts?: { user: string; category: HoldingCategory | 'woche'; resource: HoldingResource; amount: number; at: number }[];
  /** 0.19.0: weekly goals (Monday → progress and when each medal was reached) and the Pinnwand. */
  weeks?: Record<string, { progress: number; reached: (number | null)[] }>;
  messages?: { user: string; code: number; at: number }[];
  members: { user: string; role: HoldingRole; at: string }[];
  invites: { user: string; by: string; at: string }[];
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
  /** Holdings, with the same rules as supabase/003_holding.sql. */
  holdings: FakeHolding[];
  gifts: FakeGift[];
  likes: FakeLike[];
  /** 0.19.0: medals taken, "user|week|tier". */
  weekClaims: string[];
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
    holdings: [],
    gifts: [],
    likes: [],
    weekClaims: [],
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
  const today = () => new Date(server.clock).toISOString().slice(0, 10);
  const friends = (a: string, b: string) => pair(a, b)?.status === 'accepted' && !!server.profiles[a] && !!server.profiles[b];
  const social: SocialBackend = {
    async social(summary, showcase): Promise<SocialData> {
      call('social');
      const uid = me();
      const own = server.profiles[uid];
      const keep = server.clock - GIFT.keepDays * 86_400_000;
      server.gifts = server.gifts.filter((g) => g.at >= keep);
      server.likes = server.likes.filter((l) => l.at >= keep);
      if (own && summary) {
        own.summary = summary;
        own.seen = stamp();
      }
      if (own && showcase) own.showcase = showcase;
      persist();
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
        gifts: server.gifts
          .filter((g) => g.recipient === uid && g.claimed === null && server.profiles[g.sender])
          .map((g) => ({ from: server.profiles[g.sender].username, at: new Date(g.at).toISOString() })),
        received_today: server.gifts.filter((g) => g.recipient === uid && g.day === today()).length,
        sent_today: server.gifts.filter((g) => g.sender === uid && g.day === today()).map((g) => g.recipient),
        liked_today: server.likes.filter((l) => l.liker === uid && l.day === today()).map((l) => l.owner),
        likes_today: server.likes
          .filter((l) => l.owner === uid && l.day === today() && server.profiles[l.liker])
          .map((l) => ({ username: server.profiles[l.liker].username, at: new Date(l.at).toISOString() })),
      };
    },
    async visit(userId) {
      call('visit');
      const uid = me();
      if (!friends(uid, userId)) return { ok: false, error: 'not_friend' };
      const p = server.profiles[userId];
      return {
        ok: true,
        username: p.username,
        summary: p.summary,
        showcase: p.showcase ?? null,
        seen: p.seen,
        liked: server.likes.some((l) => l.liker === uid && l.owner === userId && l.day === today()),
        gifted: server.gifts.some((g) => g.sender === uid && g.recipient === userId && g.day === today()),
        likes_today: server.likes.filter((l) => l.owner === userId && l.day === today()).length,
      };
    },
    async like(userId) {
      call('like');
      const uid = me();
      if (!friends(uid, userId)) return { ok: false, error: 'not_friend' };
      if (server.likes.some((l) => l.liker === uid && l.owner === userId && l.day === today())) return { ok: false, error: 'already' };
      server.likes.push({ liker: uid, owner: userId, day: today(), at: server.clock });
      persist();
      return { ok: true };
    },
    async sendGift(userId) {
      call('sendGift');
      const uid = me();
      if (!friends(uid, userId)) return { ok: false, error: 'not_friend' };
      if (server.gifts.some((g) => g.sender === uid && g.recipient === userId && g.day === today())) return { ok: false, error: 'already' };
      if (server.gifts.filter((g) => g.recipient === userId && g.day === today()).length >= GIFT.dailyReceive) return { ok: false, error: 'full' };
      server.gifts.push({ sender: uid, recipient: userId, day: today(), at: server.clock, claimed: null });
      persist();
      return { ok: true };
    },
    async claimGifts() {
      call('claimGifts');
      const uid = me();
      const waiting = server.gifts.filter((g) => g.recipient === uid && g.claimed === null);
      for (const g of waiting) g.claimed = server.clock;
      persist();
      const from = waiting.map((g) => server.profiles[g.sender]?.username).filter((n): n is string => !!n).sort();
      return { ok: true, count: from.length, from };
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
    ...fakeHolding(server, me, persist, stamp, call),
    async deleteProfile() {
      call('deleteProfile');
      const uid = me();
      leaveHolding(server, uid);
      for (const h of server.holdings) h.invites = h.invites.filter((i) => i.user !== uid);
      server.friendships = server.friendships.filter((x) => x.requester !== uid && x.addressee !== uid);
      server.gifts = server.gifts.filter((g) => g.sender !== uid && g.recipient !== uid);
      server.likes = server.likes.filter((l) => l.liker !== uid && l.owner !== uid);
      server.weekClaims = server.weekClaims.filter((c) => !c.startsWith(`${uid}|`));
      for (const h of server.holdings) h.messages = h.messages?.filter((m) => m.user !== uid);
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
    async deleteAccount() {
      call('deleteAccount');
      const uid = me();
      // like supabase/005_konto.sql: leave the holding, then everything that hangs on the account goes
      leaveHolding(server, uid);
      for (const h of server.holdings) {
        h.invites = h.invites.filter((i) => i.user !== uid).map((i) => (i.by === uid ? { ...i, by: '' } : i));
        h.gifts = h.gifts?.filter((g) => g.user !== uid);
      }
      server.friendships = server.friendships.filter((x) => x.requester !== uid && x.addressee !== uid);
      server.gifts = server.gifts.filter((g) => g.sender !== uid && g.recipient !== uid);
      server.likes = server.likes.filter((l) => l.liker !== uid && l.owner !== uid);
      server.weekClaims = server.weekClaims.filter((c) => !c.startsWith(`${uid}|`));
      for (const h of server.holdings) h.messages = h.messages?.filter((m) => m.user !== uid);
      delete server.profiles[uid];
      delete server.rows[uid];
      server.session = null;
      storage?.removeItem(AUTH_STORAGE_KEY);
      persist();
    },
    async exportAccount() {
      call('exportAccount');
      const uid = me();
      const h = holdingOf(server, uid);
      const other = (f: FakeFriendship) => (f.requester === uid ? f.addressee : f.requester);
      return {
        konto: { id: uid, name: server.session!.name, anbieter: server.session!.provider },
        profil: server.profiles[uid]
          ? { spielername: server.profiles[uid].username, fortschritt_fuer_freunde: server.profiles[uid].summary, schaufenster: server.profiles[uid].showcase ?? null }
          : null,
        geschenke_an_dich: server.gifts.filter((g) => g.recipient === uid).map((g) => ({ von: server.profiles[g.sender]?.username ?? '?', abgeholt: g.claimed !== null })),
        daumen_an_dich: server.likes.filter((l) => l.owner === uid).map((l) => ({ von: server.profiles[l.liker]?.username ?? '?' })),
        cloud_spielstand: server.rows[uid] ? { uebersicht: server.rows[uid].summary, gesichert_am: server.rows[uid].updatedAt, daten: server.rows[uid].data } : null,
        freundschaften: server.friendships
          .filter((f) => f.requester === uid || f.addressee === uid)
          .map((f) => ({ mit: server.profiles[other(f)]?.username ?? '?', status: f.status === 'accepted' ? 'befreundet' : 'angefragt' })),
        holding: h ? { name: h.name, rolle: h.members.find((m) => m.user === uid)!.role } : null,
        holding_beitraege: (h?.gifts ?? []).filter((g) => g.user === uid).map((g) => ({ kategorie: g.category, ressource: g.resource, menge: g.amount })),
      };
    },
  };
}

/* ---------------- holdings (0.15.0) ---------------- */

const roleOrder = (r: HoldingRole) => (r === 'gruender' ? 0 : r === 'vize' ? 1 : 2);

function holdingOf(server: FakeServer, uid: string) {
  return server.holdings.find((h) => h.members.some((m) => m.user === uid)) ?? null;
}

/** Like cc_holding_remove_member: a leaving founder hands over, the last one out dissolves. */
function leaveHolding(server: FakeServer, uid: string): string | null {
  const h = holdingOf(server, uid);
  if (!h) return null;
  const m = h.members.find((x) => x.user === uid)!;
  h.members = h.members.filter((x) => x !== m);
  if (m.role !== 'gruender') return null;
  const heir = [...h.members].sort((a, b) => (a.role === 'vize' ? 0 : 1) - (b.role === 'vize' ? 0 : 1) || a.at.localeCompare(b.at))[0];
  if (!heir) {
    server.holdings = server.holdings.filter((x) => x !== h);
    return null;
  }
  heir.role = 'gruender';
  return server.profiles[heir.user]?.username ?? null;
}

function fakeHolding(
  server: FakeServer,
  me: () => string,
  persist: () => void,
  stamp: () => string,
  call: (n: string) => void,
): Pick<
  SocialBackend,
  'holding' | 'found' | 'rename' | 'invite' | 'withdraw' | 'answerInvite' | 'leave' | 'kick' | 'setRole' | 'transfer' | 'disband' | 'contribute' | 'holdingWeek' | 'weekContribute' | 'weekClaim' | 'say'
> {
  /** Monday of the fake clock's week (UTC), YYYY-MM-DD. */
  const monday = (offsetWeeks = 0) => {
    const d = new Date(server.clock);
    const back = (d.getUTCDay() + 6) % 7;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back + offsetWeeks * 7)).toISOString().slice(0, 10);
  };
  const joinedAt = (h: FakeHolding, uid: string) => Date.parse(h.members.find((m) => m.user === uid)?.at ?? '1970-01-01');
  const claimableFor = (h: FakeHolding, uid: string) =>
    [monday(-1), monday()].flatMap((w) =>
      (h.weeks?.[w]?.reached ?? [])
        .map((at, i) => ({ week: w, tier: i + 1, at }))
        .filter((x) => x.at !== null && x.at >= joinedAt(h, uid) && !server.weekClaims.includes(`${uid}|${x.week}|${x.tier}`))
        .map(({ week, tier }) => ({ week, tier })),
    );
  const norm = (n: string) => n.trim().replace(/\s+/g, ' ');
  const valid = (n: string) => n.length >= 3 && n.length <= 24 && HOLDING_NAME_RULE.test(n);
  const friends = (a: string, b: string) => server.friendships.some((f) => f.status === 'accepted' && ((f.requester === a && f.addressee === b) || (f.requester === b && f.addressee === a)));
  const done = (r: HoldingResult): HoldingResult => {
    persist();
    return r;
  };
  const mine = (uid: string) => {
    const h = holdingOf(server, uid);
    return h ? { h, m: h.members.find((x) => x.user === uid)! } : null;
  };
  return {
    async holding(): Promise<HoldingData> {
      call('holding');
      const uid = me();
      const invites = server.holdings
        .flatMap((h) => h.invites.filter((i) => i.user === uid).map((i) => ({ h, i })))
        .map(({ h, i }) => ({ holding_id: h.id, name: h.name, members: h.members.length, by: server.profiles[i.by]?.username ?? null, at: i.at }));
      const x = mine(uid);
      if (!x) return { holding: null, invites };
      const { h, m } = x;
      const name = (id: string) => server.profiles[id]?.username ?? '?';
      const lead = m.role === 'gruender' || m.role === 'vize';
      return {
        holding: {
          id: h.id,
          name: h.name,
          created_at: h.at,
          role: m.role,
          members: [...h.members]
            .sort((a, b) => roleOrder(a.role) - roleOrder(b.role) || a.at.localeCompare(b.at))
            .map((y) => ({ user_id: y.user, username: name(y.user), provider: server.profiles[y.user]?.provider ?? '', role: y.role, joined_at: y.at, summary: server.profiles[y.user]?.summary ?? {}, seen: server.profiles[y.user]?.seen ?? null })),
          invited: h.invites.map((i) => ({ user_id: i.user, username: name(i.user), at: i.at })),
          levels: { ...(h.levels ?? {}) },
          progress: JSON.parse(JSON.stringify(h.progress ?? {})),
          totals: [...new Set((h.gifts ?? []).map((g) => g.user))]
            .map((user) => ({
              user_id: user,
              username: name(user),
              given: (h.gifts ?? []).filter((g) => g.user === user).reduce<Partial<Record<HoldingResource, number>>>((a, g) => ({ ...a, [g.resource]: (a[g.resource] ?? 0) + g.amount }), {}),
            }))
            .sort((a, b) => a.username.localeCompare(b.username)),
          today: (h.gifts ?? [])
            .filter((g) => g.user === uid && g.at > server.clock - 86400_000)
            .reduce<Partial<Record<HoldingResource, number>>>((a, g) => ({ ...a, [g.resource]: (a[g.resource] ?? 0) + g.amount }), {}),
          log: [...(h.gifts ?? [])]
            .reverse()
            .slice(0, 12)
            .map((g) => ({ username: name(g.user), category: g.category, resource: g.resource, amount: g.amount, at: new Date(g.at).toISOString() })),
          invitable: lead
            ? Object.keys(server.profiles)
                .filter((id) => id !== uid && friends(uid, id) && !holdingOf(server, id) && !h.invites.some((i) => i.user === id))
                .map((id) => ({ user_id: id, username: name(id) }))
                .sort((a, b) => a.username.localeCompare(b.username))
            : [],
        },
        invites,
      };
    },
    async found(raw) {
      call('found');
      const uid = me();
      const n = norm(raw);
      if (!server.profiles[uid]) return { ok: false, error: 'no_profile' };
      if (holdingOf(server, uid)) return { ok: false, error: 'in_holding' };
      if (!valid(n)) return { ok: false, error: 'invalid' };
      if (server.holdings.some((h) => h.name.toLowerCase() === n.toLowerCase())) return { ok: false, error: 'taken' };
      const at = stamp();
      server.holdings.push({ id: `h-${server.nextId++}`, name: n, at, members: [{ user: uid, role: 'gruender', at }], invites: [] });
      for (const h of server.holdings) h.invites = h.invites.filter((i) => i.user !== uid);
      return done({ ok: true, name: n });
    },
    async rename(raw) {
      call('rename');
      const x = mine(me());
      const n = norm(raw);
      if (!x || x.m.role !== 'gruender') return { ok: false, error: 'not_allowed' };
      if (!valid(n)) return { ok: false, error: 'invalid' };
      if (server.holdings.some((h) => h !== x.h && h.name.toLowerCase() === n.toLowerCase())) return { ok: false, error: 'taken' };
      x.h.name = n;
      return done({ ok: true, name: n });
    },
    async invite(user) {
      call('invite');
      const uid = me();
      const x = mine(uid);
      if (!x || x.m.role === 'mitglied') return { ok: false, error: 'not_allowed' };
      if (!friends(uid, user)) return { ok: false, error: 'not_friend' };
      if (holdingOf(server, user)) return { ok: false, error: 'in_holding' };
      if (x.h.invites.some((i) => i.user === user)) return { ok: false, error: 'already_invited' };
      if (x.h.members.length >= HOLDING_MAX) return { ok: false, error: 'full' };
      if (x.h.invites.length >= HOLDING_MAX) return { ok: false, error: 'too_many_invites' };
      x.h.invites.push({ user, by: uid, at: stamp() });
      return done({ ok: true });
    },
    async withdraw(user) {
      call('withdraw');
      const x = mine(me());
      if (!x || x.m.role === 'mitglied') return { ok: false, error: 'not_allowed' };
      x.h.invites = x.h.invites.filter((i) => i.user !== user);
      return done({ ok: true });
    },
    async answerInvite(holdingId, accept) {
      call('answerInvite');
      const uid = me();
      const h = server.holdings.find((y) => y.id === holdingId);
      if (!h || !h.invites.some((i) => i.user === uid)) return { ok: false, error: 'no_invite' };
      if (!accept) {
        h.invites = h.invites.filter((i) => i.user !== uid);
        return done({ ok: true });
      }
      if (holdingOf(server, uid)) return { ok: false, error: 'in_holding' };
      if (h.members.length >= HOLDING_MAX) return { ok: false, error: 'full' };
      h.members.push({ user: uid, role: 'mitglied', at: stamp() });
      for (const y of server.holdings) y.invites = y.invites.filter((i) => i.user !== uid);
      return done({ ok: true });
    },
    async leave() {
      call('leave');
      const uid = me();
      if (!holdingOf(server, uid)) return { ok: false, error: 'not_member' };
      return done({ ok: true, heir: leaveHolding(server, uid) });
    },
    async kick(user) {
      call('kick');
      const uid = me();
      const x = mine(uid);
      const them = x?.h.members.find((y) => y.user === user);
      if (!x || !them || user === uid || !(x.m.role === 'gruender' || (x.m.role === 'vize' && them.role === 'mitglied'))) return { ok: false, error: 'not_allowed' };
      x.h.members = x.h.members.filter((y) => y !== them);
      return done({ ok: true });
    },
    async setRole(user, role) {
      call('setRole');
      const uid = me();
      const x = mine(uid);
      const them = x?.h.members.find((y) => y.user === user);
      if (!x || !them || x.m.role !== 'gruender' || user === uid) return { ok: false, error: 'not_allowed' };
      if (role === 'vize' && them.role !== 'vize' && x.h.members.filter((y) => y.role === 'vize').length >= VIZE_MAX) return { ok: false, error: 'too_many_vize' };
      them.role = role;
      return done({ ok: true });
    },
    async transfer(user) {
      call('transfer');
      const uid = me();
      const x = mine(uid);
      const them = x?.h.members.find((y) => y.user === user);
      if (!x || !them || x.m.role !== 'gruender' || user === uid) return { ok: false, error: 'not_allowed' };
      them.role = 'gruender';
      x.m.role = 'vize';
      return done({ ok: true });
    },
    async contribute(category, resource, amount) {
      call('contribute');
      const uid = me();
      if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000) return { ok: false, error: 'invalid_amount' };
      const x = mine(uid);
      if (!x) return { ok: false, error: 'not_member' };
      const h = x.h;
      if (!['produktion', 'logistik', 'vertrieb', 'forschung'].includes(category)) return { ok: false, error: 'invalid_category' };
      let lvl = h.levels?.[category] ?? 0;
      if (lvl >= HOLDING_MAX_LEVEL) return { ok: false, error: 'max_level' };
      const needs = stageNeeds(category, lvl + 1);
      const need = needs[resource];
      if (!need) return { ok: false, error: 'not_needed' };
      const prog = { ...(h.progress?.[category] ?? {}) };
      const have = prog[resource] ?? 0;
      if (have >= need) return { ok: false, error: 'stage_full' };
      const cap = HOLDING_RESOURCE[resource].perDay;
      const used = server.holdings
        .flatMap((y) => y.gifts ?? [])
        .filter((g) => g.user === uid && g.resource === resource && g.at > server.clock - 86400_000)
        .reduce((a, g) => a + g.amount, 0);
      if (used >= cap || (resource === 'manager' && used + amount > cap)) return { ok: false, error: 'daily_limit', left: Math.max(cap - used, 0) };
      const accepted = resource === 'manager' ? amount : Math.min(amount, need - have, cap - used);
      server.clock += 1000;
      h.gifts = [...(h.gifts ?? []), { user: uid, category, resource, amount: accepted, at: server.clock }];
      prog[resource] = have + accepted;
      const up = Object.entries(needs).every(([r, n]) => (prog[r as HoldingResource] ?? 0) >= (n ?? 0));
      h.progress = { ...(h.progress ?? {}) };
      h.levels = { ...(h.levels ?? {}) };
      if (up) {
        lvl += 1;
        h.levels[category] = lvl;
        delete h.progress[category];
      } else h.progress[category] = prog;
      persist();
      return { ok: true, accepted, level: lvl, up };
    },
    async holdingWeek() {
      call('holdingWeek');
      const uid = me();
      const x = mine(uid);
      if (!x) return { ok: false, error: 'not_member' };
      const h = x.h;
      const w = monday();
      const res = weekResource(w);
      const wk = h.weeks?.[w];
      h.messages = (h.messages ?? []).filter((m) => m.at >= server.clock - 7 * 86_400_000);
      return {
        ok: true,
        week: w,
        ends: new Date(Date.parse(`${monday(1)}T00:00:00Z`)).toISOString(),
        resource: res,
        next_resource: weekResource(monday(1)),
        members: h.members.length,
        targets: weekTargets(res, h.members.length),
        progress: wk?.progress ?? 0,
        reached: (wk?.reached ?? [null, null, null]).map((t) => (t === null ? null : new Date(t).toISOString())),
        claimable: claimableFor(h, uid),
        messages: [...h.messages]
          .sort((a, b) => b.at - a.at)
          .slice(0, 30)
          .map((m) => ({ username: server.profiles[m.user]?.username ?? '?', code: m.code, at: new Date(m.at).toISOString() })),
      };
    },
    async weekContribute(res, amount) {
      call('weekContribute');
      const uid = me();
      if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000) return { ok: false, error: 'invalid_amount' };
      const x = mine(uid);
      if (!x) return { ok: false, error: 'not_member' };
      const h = x.h;
      const w = monday();
      const current = weekResource(w);
      if (res !== current) return { ok: false, error: 'wrong_resource', resource: current };
      const t = weekTargets(current, h.members.length);
      h.weeks = { ...(h.weeks ?? {}) };
      const wk = h.weeks[w] ?? { progress: 0, reached: [null, null, null] };
      if (wk.progress >= t[2]) return { ok: false, error: 'week_full' };
      const cap = HOLDING_RESOURCE[res].perDay;
      const used = server.holdings
        .flatMap((y) => y.gifts ?? [])
        .filter((g) => g.user === uid && g.resource === res && g.at > server.clock - 86400_000)
        .reduce((a, g) => a + g.amount, 0);
      if (used >= cap || (res === 'manager' && used + amount > cap)) return { ok: false, error: 'daily_limit', left: Math.max(cap - used, 0) };
      const accepted = res === 'manager' ? amount : Math.min(amount, t[2] - wk.progress, cap - used);
      server.clock += 1000;
      h.gifts = [...(h.gifts ?? []), { user: uid, category: 'woche', resource: res, amount: accepted, at: server.clock }];
      const total = wk.progress + accepted;
      let up = 0;
      const reached = wk.reached.map((at, i) => {
        if (at === null && total >= t[i]) {
          up = i + 1;
          return server.clock;
        }
        return at;
      });
      h.weeks[w] = { progress: total, reached };
      persist();
      return { ok: true, accepted, progress: total, up };
    },
    async weekClaim() {
      call('weekClaim');
      const uid = me();
      const x = mine(uid);
      if (!x) return { ok: false, error: 'not_member' };
      const claimed = claimableFor(x.h, uid);
      server.weekClaims.push(...claimed.map((c) => `${uid}|${c.week}|${c.tier}`));
      persist();
      return { ok: true, claimed };
    },
    async say(code) {
      call('say');
      const uid = me();
      if (!Number.isInteger(code) || code < 0 || code >= QUICK_MESSAGES.length) return { ok: false, error: 'invalid_code' };
      const x = mine(uid);
      if (!x) return { ok: false, error: 'not_member' };
      const mineMsgs = (x.h.messages ?? []).filter((m) => m.user === uid);
      if (mineMsgs.some((m) => m.at > server.clock - 10_000) || mineMsgs.filter((m) => m.at > server.clock - 3_600_000).length >= 20) return { ok: false, error: 'too_fast' };
      server.clock += 1000;
      x.h.messages = [...(x.h.messages ?? []), { user: uid, code, at: server.clock }];
      persist();
      return { ok: true };
    },
    async disband() {
      call('disband');
      const x = mine(me());
      if (!x || x.m.role !== 'gruender') return { ok: false, error: 'not_allowed' };
      server.holdings = server.holdings.filter((h) => h !== x.h);
      return done({ ok: true });
    },
  };
}
