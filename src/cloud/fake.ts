import { AUTH_STORAGE_KEY, type CloudProvider } from '../config/cloud';
import type { CloudBackend, CloudSummary, CloudUser, RemoteSave } from './backend';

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
}

export function fakeServer(): FakeServer {
  return { rows: {}, session: null, clock: Date.UTC(2026, 10, 30, 12), calls: [], failNext: 0 };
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
  return {
    redirects: false,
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
