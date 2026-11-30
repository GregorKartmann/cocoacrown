import type { CloudSummary } from './backend';
import { claimError, requestMessage, type SocialData } from './social';
import type { CloudSync } from './sync';

/** How often the friends list refreshes on its own (for new requests and the friends' progress). */
export const FRIENDS_REFRESH_MS = 5 * 60_000;

/**
 * Friends (0.14.0): player name, requests and the list. Lives next to the
 * cloud sync and needs a signed-in account; without one everything is empty.
 */
export class Friends {
  data: SocialData | null = null;
  loading = false;
  error: string | null = null;
  /** Last answer to an action, shown under the search field. */
  notice: { text: string; good: boolean } | null = null;
  lastFetch = 0;

  private listeners = new Set<() => void>();
  private version = 0;
  private userId: string | null = null;

  constructor(
    private cloud: CloudSync,
    private summary: () => CloudSummary,
    private now: () => number = () => Date.now(),
  ) {
    cloud.subscribe(() => {
      const id = cloud.user?.id ?? null;
      if (id === this.userId) return;
      this.userId = id;
      this.data = null;
      this.error = null;
      this.notice = null;
      this.lastFetch = 0;
      this.changed();
      if (id) void this.refresh();
    });
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  private changed(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  get signedIn(): boolean {
    return !!this.cloud.user;
  }

  /** Open requests to the player (for the dot on the menu button). */
  get incoming(): number {
    return this.data?.incoming.length ?? 0;
  }

  private async api() {
    const b = await this.cloud.socialBackend();
    if (!b) throw new Error('Nicht angemeldet');
    return b;
  }

  /** Reloads the list and reports the player's progress; Discord players get their name on the first visit. */
  async refresh(): Promise<void> {
    if (!this.cloud.user) return;
    this.loading = true;
    this.changed();
    try {
      const api = await this.api();
      let data = await api.social(this.summary());
      if (!data.me && data.provider === 'discord' && data.discord) {
        const r = await api.claimName(null);
        if (r.ok) data = await api.social(this.summary());
      }
      this.data = data;
      this.error = null;
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Freunde konnten nicht geladen werden.';
    } finally {
      this.lastFetch = this.now();
      this.loading = false;
      this.changed();
    }
  }

  tick(): void {
    if (this.cloud.user && !this.loading && this.now() - this.lastFetch >= FRIENDS_REFRESH_MS) void this.refresh();
  }

  /** Sets the player name; returns an error text or null. */
  async claimName(name: string): Promise<string | null> {
    try {
      const r = await (await this.api()).claimName(name);
      if (!r.ok) return claimError(r);
      await this.refresh();
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Fehlgeschlagen.';
    }
  }

  async request(name: string): Promise<boolean> {
    const n = name.trim();
    if (!n) return false;
    try {
      const r = await (await this.api()).request(n);
      this.notice = requestMessage(r, n.toLowerCase());
      if (r.ok) await this.refresh();
      else this.changed();
      return r.ok;
    } catch (e) {
      this.notice = { text: e instanceof Error ? e.message : 'Fehlgeschlagen.', good: false };
      this.changed();
      return false;
    }
  }

  private async act(task: (api: Awaited<ReturnType<Friends['api']>>) => Promise<unknown>): Promise<void> {
    try {
      await task(await this.api());
    } catch (e) {
      this.notice = { text: e instanceof Error ? e.message : 'Fehlgeschlagen.', good: false };
    }
    await this.refresh();
  }

  answer(id: number, accept: boolean): Promise<void> {
    return this.act((api) => api.answer(id, accept));
  }

  remove(userId: string): Promise<void> {
    return this.act((api) => api.remove(userId));
  }

  deleteProfile(): Promise<void> {
    return this.act((api) => api.deleteProfile());
  }
}
