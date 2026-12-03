import { AUTH_STORAGE_KEY, CLOUD, PROVIDER_NAME, type CloudProvider } from '../config/cloud';
import type { CloudBackend, CloudSummary, CloudUser, RemoteSave } from './backend';
import type { SocialBackend } from './social';

export type CloudStatus = 'unavailable' | 'signedOut' | 'connecting' | 'synced' | 'saving' | 'conflict' | 'error';

/** The game as the cloud sees it (GameStore in the app, a stub in tests). */
export interface CloudHost {
  /** The current save as stored on the device (JSON text of the envelope). */
  envelope(): string;
  summary(): CloudSummary;
  /** Replaces the running game with a cloud save. */
  load(text: string): void;
  /** False while another tab runs the game. */
  canSync(): boolean;
  /** Short message for the player. */
  notify(text: string, tone: 'good' | 'warn' | 'info'): void;
}

interface Meta {
  userId: string;
  /** updatedAt of the cloud row this device last wrote or loaded. */
  known: string | null;
}

export interface CloudOptions {
  available: boolean;
  /** Why the cloud is unavailable (shown in the settings). */
  reason?: string;
  redirectTo: string;
  storage?: Storage | null;
  /** Query and hash of the page, to notice an OAuth redirect. */
  location?: { search: string; hash: string };
  now?: () => number;
  /** Removes OAuth parameters from the address bar after sign-in. */
  cleanUrl?: () => void;
}

const META_KEY = 'cocoa-crown:cloud';

/** Does the address carry an OAuth answer (code or error)? */
export function hasAuthParams(loc: { search: string; hash: string }): boolean {
  return /[?&#](code|error|error_description|access_token)=/.test(`${loc.search}${loc.hash}`);
}

function authError(loc: { search: string; hash: string }): string | null {
  const params = new URLSearchParams(`${loc.search.replace(/^\?/, '')}&${loc.hash.replace(/^#/, '')}`);
  const e = params.get('error_description') ?? params.get('error');
  return e ? e.replace(/\+/g, ' ') : null;
}

/**
 * Keeps one cloud copy of the save per account (0.13.0). The device save stays
 * the primary copy: the game never waits for the network, and a failed upload
 * only means the cloud is a little behind. Conflicts are detected with the
 * row's updatedAt: an upload only goes through if nobody wrote in between.
 */
export class CloudSync {
  status: CloudStatus = 'signedOut';
  user: CloudUser | null = null;
  /** Wall time of the last successful upload or download. */
  lastSync: number | null = null;
  message: string | null = null;
  conflict: { local: CloudSummary; remote: RemoteSave } | null = null;

  private backend: CloudBackend | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private lastAttempt = 0;
  private busy: Promise<void> = Promise.resolve();

  constructor(
    private host: CloudHost,
    private loadBackend: () => Promise<CloudBackend>,
    private opts: CloudOptions,
  ) {
    if (!opts.available) {
      this.status = 'unavailable';
      this.message = opts.reason ?? null;
    }
  }

  /* ---------------- state for the UI ---------------- */

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  private changed(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  private set(status: CloudStatus, message: string | null = this.message): void {
    this.status = status;
    this.message = message;
    this.changed();
  }

  get providerName(): string {
    const p = this.user?.provider as CloudProvider | undefined;
    return (p && PROVIDER_NAME[p]) ?? this.user?.provider ?? '';
  }

  /* ---------------- meta on this device ---------------- */

  private now(): number {
    return this.opts.now?.() ?? Date.now();
  }

  private readMeta(): Meta | null {
    try {
      const raw = this.opts.storage?.getItem(META_KEY);
      return raw ? (JSON.parse(raw) as Meta) : null;
    } catch {
      return null;
    }
  }

  private writeMeta(meta: Meta | null): void {
    try {
      if (meta) this.opts.storage?.setItem(META_KEY, JSON.stringify(meta));
      else this.opts.storage?.removeItem(META_KEY);
    } catch {
      /* storage unavailable: worst case the next start asks once more */
    }
  }

  private hasStoredSession(): boolean {
    try {
      return !!this.opts.storage?.getItem(AUTH_STORAGE_KEY);
    } catch {
      return false;
    }
  }

  /** Serialises network work so two uploads never race each other. */
  private run(task: () => Promise<void>): Promise<void> {
    this.busy = this.busy.then(task, task).catch((e: unknown) => {
      this.lastAttempt = this.now();
      this.set('error', e instanceof Error ? `${e.message}. Neuer Versuch in Kürze.` : 'Verbindung fehlgeschlagen.');
    });
    return this.busy;
  }

  private async api(): Promise<CloudBackend> {
    this.backend ??= await this.loadBackend();
    return this.backend;
  }

  /** The friends functions of the server, once signed in. */
  async socialBackend(): Promise<SocialBackend | null> {
    if (!this.user) return null;
    return (await this.api()).social ?? null;
  }

  /* ---------------- lifecycle ---------------- */

  /** Called once after the game is loaded. Loads the library only if a session or an OAuth answer is there. */
  start(): Promise<void> {
    if (this.status === 'unavailable') return Promise.resolve();
    const loc = this.opts.location ?? { search: '', hash: '' };
    const fromRedirect = hasAuthParams(loc);
    if (!fromRedirect && !this.hasStoredSession()) {
      this.set('signedOut', null);
      return Promise.resolve();
    }
    const err = fromRedirect ? authError(loc) : null;
    return this.connect(err, fromRedirect);
  }

  private connect(redirectError: string | null, fromRedirect: boolean): Promise<void> {
    this.set('connecting', null);
    return this.run(async () => {
      const api = await this.api();
      let user: CloudUser | null = null;
      try {
        user = await api.session();
      } finally {
        if (fromRedirect) this.opts.cleanUrl?.();
      }
      if (!user) {
        this.user = null;
        this.set('signedOut', redirectError ? `Anmeldung fehlgeschlagen: ${redirectError}` : null);
        if (redirectError) this.host.notify('Anmeldung fehlgeschlagen.', 'warn');
        return;
      }
      this.user = user;
      if (fromRedirect) this.host.notify(`Angemeldet als ${user.name}.`, 'good');
      await this.reconcile();
    });
  }

  /** First contact after sign-in: compare the device save with the cloud copy. */
  private async reconcile(): Promise<void> {
    const api = await this.api();
    const user = this.user!;
    const remote = await api.fetch(user.id);
    const meta = this.readMeta();
    if (!remote) {
      const at = await api.insert(user.id, this.host.envelope(), this.host.summary());
      if (at === null) return this.reconcile(); // another device created it just now
      return this.synced(at);
    }
    if (meta?.userId === user.id && meta.known === remote.updatedAt) {
      // nobody else wrote since this device synced: just bring the cloud up to date
      return this.pushOver(remote.updatedAt);
    }
    const local = this.host.summary();
    if (local.playSeconds < CLOUD.freshGameSeconds && remote.summary.playSeconds >= local.playSeconds) {
      this.host.load(remote.data);
      this.host.notify('Cloud-Spielstand geladen.', 'good');
      return this.synced(remote.updatedAt);
    }
    this.conflict = { local, remote };
    this.lastAttempt = this.now();
    this.set('conflict', null);
  }

  private synced(at: string): void {
    this.writeMeta({ userId: this.user!.id, known: at });
    this.conflict = null;
    this.lastSync = this.now();
    this.lastAttempt = this.now();
    this.set('synced', null);
  }

  /** Writes the device save over the cloud row, if it is still at `at`. */
  private async pushOver(at: string): Promise<void> {
    const api = await this.api();
    this.set('saving');
    const next = await api.update(this.user!.id, this.host.envelope(), this.host.summary(), at);
    if (next) return this.synced(next);
    // someone wrote in between (another device): let the player decide
    const remote = await api.fetch(this.user!.id);
    if (!remote) {
      const created = await api.insert(this.user!.id, this.host.envelope(), this.host.summary());
      if (created) return this.synced(created);
      return this.reconcile();
    }
    this.conflict = { local: this.host.summary(), remote };
    this.lastAttempt = this.now();
    this.set('conflict', null);
  }

  /** Periodic upload; also retries after an error. */
  tick(): void {
    const due = this.now() - this.lastAttempt >= CLOUD.uploadEveryMs;
    if (!due || !this.user) return;
    if (this.status === 'synced') void this.upload();
    else if (this.status === 'error') void this.run(() => this.reconcile());
  }

  /** Upload now (manual button, page hidden, periodic). */
  upload(): Promise<void> {
    if (!this.user || this.status !== 'synced' || !this.host.canSync()) return Promise.resolve();
    this.lastAttempt = this.now();
    return this.run(async () => {
      const meta = this.readMeta();
      if (!meta?.known || meta.userId !== this.user!.id) return this.reconcile();
      await this.pushOver(meta.known);
    });
  }

  /** Try again after an error. */
  retry(): Promise<void> {
    if (!this.user) return this.start();
    return this.run(() => this.reconcile());
  }

  /** The player's answer to a conflict. */
  resolve(choice: 'cloud' | 'local'): Promise<void> {
    const c = this.conflict;
    if (!c || !this.user) return Promise.resolve();
    return this.run(async () => {
      if (choice === 'cloud') {
        this.host.load(c.remote.data);
        this.host.notify('Cloud-Spielstand geladen.', 'good');
        this.synced(c.remote.updatedAt);
      } else {
        await this.pushOver(c.remote.updatedAt);
        if (this.status === 'synced') this.host.notify('Dieser Spielstand ist jetzt in der Cloud.', 'good');
      }
    });
  }

  async signIn(provider: CloudProvider): Promise<void> {
    if (this.status === 'unavailable') return;
    this.set('connecting', null);
    try {
      const api = await this.api();
      await api.signIn(provider, this.opts.redirectTo);
      // a real sign-in leaves the page; the fake signs in on the spot
      if (!api.redirects) await this.connect(null, true);
    } catch (e) {
      this.set('signedOut', e instanceof Error ? e.message : 'Anmeldung fehlgeschlagen.');
    }
  }

  /** Signs out on this device; the game and its device save stay. Uploads once more first. */
  signOut(): Promise<void> {
    return this.run(async () => {
      if (this.status === 'synced' && this.host.canSync()) {
        const meta = this.readMeta();
        if (meta?.known && meta.userId === this.user?.id) {
          const next = await (await this.api()).update(this.user!.id, this.host.envelope(), this.host.summary(), meta.known).catch(() => null);
          if (next) this.lastSync = this.now();
        }
      }
      await (await this.api()).signOut();
      this.finishSignOut('Abgemeldet. Dein Spielstand bleibt auf diesem Gerät.');
    });
  }

  /**
   * Deletes the account and everything the server stores about it (0.17.0,
   * DSGVO Art. 17) and signs out. The game on this device stays; the caller
   * may reset it. Rejects with the reason if the server refused, and then
   * nothing changes here.
   */
  async deleteAccount(): Promise<void> {
    if (!this.user) throw new Error('Nicht angemeldet.');
    let failure: unknown = null;
    await this.run(async () => {
      try {
        await (await this.api()).deleteAccount();
      } catch (e) {
        failure = e;
        return;
      }
      this.finishSignOut('Dein Konto und alle Daten auf dem Server sind gelöscht.');
    });
    if (failure) throw failure;
  }

  /** Everything the server stores about the player, for the download (0.17.0, DSGVO Art. 15 and 20). */
  async exportAccount(): Promise<Record<string, unknown>> {
    if (!this.user) throw new Error('Nicht angemeldet.');
    return (await this.api()).exportAccount();
  }

  private finishSignOut(text: string): void {
    this.writeMeta(null);
    this.user = null;
    this.conflict = null;
    this.lastSync = null;
    this.set('signedOut', null);
    this.host.notify(text, 'info');
  }
}
