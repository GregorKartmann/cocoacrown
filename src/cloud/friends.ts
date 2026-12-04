import type { Decimal } from '../core/num';
import { HOLDING_CATEGORY, HOLDING_RESOURCE, type HoldingCategory, type HoldingLevels, type HoldingResource } from '../config/holding';
import { sharedSummary, type CloudSummary } from './backend';
import { claimError, contributeError, holdingError, requestMessage, type FriendActionResult, type HoldingData, type HoldingResult, type SocialBackend, type SocialData, type VisitResult } from './social';
import type { Showcase } from './showcase';
import { GIFT } from '../config/friends';

/** What the holding needs from the running game (GameStore in the app, a stub in tests). */
export interface HoldingGame {
  /** How much of a resource the player can give right now (shares: how many they can pay for). */
  available(res: HoldingResource): number;
  /** Price of one share. */
  sharePrice(): Decimal;
  /** Takes what the server accepted from the game (a manager by id). */
  pay(res: HoldingResource, amount: number, managerId?: string): void;
  /** Keeps the holding levels in the save (bonuses) and announces new levels. */
  setLevels(levels: HoldingLevels, name: string | null): void;
  /** 0.18.0: what friends see when they visit. */
  showcase?(): Showcase;
  /** 0.18.0: picked-up gifts go into the boost stock. */
  addGiftBoosts?(n: number): void;
  /** Short message at the bottom of the screen. */
  toast?(text: string, tone: 'good' | 'warn' | 'info' | 'gold'): void;
}
import type { CloudSync } from './sync';

/** How often the friends list refreshes on its own (for new requests and the friends' progress). */
export const FRIENDS_REFRESH_MS = 5 * 60_000;

/**
 * Friends (0.14.0): player name, requests and the list. Lives next to the
 * cloud sync and needs a signed-in account; without one everything is empty.
 */
export class Friends {
  data: SocialData | null = null;
  /** The player's holding and invitations (0.15.0). */
  holding: HoldingData | null = null;
  /** Last answer to a holding action. */
  holdingNotice: { text: string; good: boolean } | null = null;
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
    public game: HoldingGame | null = null,
  ) {
    cloud.subscribe(() => {
      const id = cloud.user?.id ?? null;
      if (id === this.userId) return;
      this.userId = id;
      this.data = null;
      this.holding = null;
      this.holdingNotice = null;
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

  /** Open friend requests, holding invitations and waiting gifts (for the dot on the menu button). */
  get incoming(): number {
    return (this.data?.incoming.length ?? 0) + (this.holding?.invites.length ?? 0) + (this.data?.gifts?.length ?? 0);
  }

  /** Server functions, for the holding actions. */
  socialApi(): Promise<SocialBackend> {
    return this.api();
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
      const showcase = this.game?.showcase?.() ?? null;
      let data = await api.social(sharedSummary(this.summary()), showcase);
      if (!data.me && data.provider === 'discord' && data.discord) {
        const r = await api.claimName(null);
        if (r.ok) data = await api.social(sharedSummary(this.summary()), showcase);
      }
      this.data = data;
      this.holding = data.me ? await api.holding() : null;
      if (data.me) this.game?.setLevels(this.holding?.holding?.levels ?? {}, this.holding?.holding?.name ?? null);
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

  private say(text: string, good: boolean): void {
    if (this.game?.toast) this.game.toast(text, good ? 'good' : 'warn');
    else {
      this.notice = { text, good };
      this.changed();
    }
  }

  /** A friend's Schaufenster (0.18.0). Visits are not recorded. */
  async visit(userId: string): Promise<VisitResult | { ok: false; error: 'failed'; message: string }> {
    try {
      return await (await this.api()).visit(userId);
    } catch (e) {
      return { ok: false, error: 'failed', message: e instanceof Error ? e.message : 'Besuch fehlgeschlagen.' };
    }
  }

  /** One thumbs up per friend and day. */
  async like(userId: string, name: string): Promise<boolean> {
    return this.friendAction(name, (api) => api.like(userId), {
      ok: `Daumen hoch für ${name}.`,
      already: `Du hast ${name} heute schon einen Daumen dagelassen.`,
      full: '',
    });
  }

  /** One gift (a boost) per friend and day; a player receives at most GIFT.dailyReceive a day. */
  async sendGift(userId: string, name: string): Promise<boolean> {
    return this.friendAction(name, (api) => api.sendGift(userId), {
      ok: `Geschenk an ${name} geschickt.`,
      already: `Du hast ${name} heute schon etwas geschenkt.`,
      full: `${name} hat heute schon ${GIFT.dailyReceive} Geschenke bekommen. Morgen wieder.`,
    });
  }

  private async friendAction(
    name: string,
    task: (api: SocialBackend) => Promise<FriendActionResult>,
    text: { ok: string; already: string; full: string },
  ): Promise<boolean> {
    let ok = false;
    try {
      const r = await task(await this.api());
      ok = r.ok;
      if (r.ok) this.say(text.ok, true);
      else this.say(r.error === 'not_friend' ? `Du bist nicht mehr mit ${name} befreundet.` : text[r.error], false);
    } catch (e) {
      this.say(e instanceof Error ? e.message : 'Fehlgeschlagen.', false);
    }
    await this.refresh();
    return ok;
  }

  /**
   * Picks up all waiting gifts: the server marks them, then they go into the
   * game's boost stock.
   */
  async claimGifts(): Promise<number> {
    let n = 0;
    try {
      const r = await (await this.api()).claimGifts();
      n = r.count;
      if (n > 0) {
        this.game?.addGiftBoosts?.(n);
        this.say(`${n === 1 ? 'Ein Geschenk-Boost' : `${n} Geschenk-Boosts`} von ${r.from.join(', ')} im Vorrat.`, true);
      }
    } catch (e) {
      this.say(e instanceof Error ? e.message : 'Abholen fehlgeschlagen.', false);
    }
    await this.refresh();
    return n;
  }

  /**
   * Gives to the holding (0.16.0). The game pays only after the server has
   * booked the gift, and only as much as it accepted.
   */
  async contribute(cat: HoldingCategory, res: HoldingResource, amount: number, managerId?: string): Promise<boolean> {
    const game = this.game;
    const rdef = HOLDING_RESOURCE[res];
    if (!game) return false;
    if (!Number.isInteger(amount) || amount < 1 || (res !== 'manager' && amount > game.available(res))) {
      this.holdingNotice = { text: `Dafür reichen deine ${rdef.name} nicht.`, good: false };
      this.changed();
      return false;
    }
    let ok = false;
    try {
      const r = await (await this.api()).contribute(cat, res, amount);
      if (r.ok) {
        ok = true;
        game.pay(res, r.accepted, managerId);
        const c = HOLDING_CATEGORY[cat];
        const what = res === 'manager' ? `Manager (${r.accepted} ${r.accepted === 1 ? 'Punkt' : 'Punkte'})` : `${r.accepted.toLocaleString('de-DE')} ${r.accepted === 1 ? rdef.one : rdef.name}`;
        this.holdingNotice = {
          text: r.up ? `${what} für ${c.name}: Stufe ${r.level} erreicht, ${c.bonusText(c.perLevel * r.level)} für alle.` : `Danke! ${what} für ${c.name}.`,
          good: true,
        };
      } else this.holdingNotice = { text: contributeError(r, rdef.name), good: false };
    } catch (e) {
      this.holdingNotice = { text: e instanceof Error ? e.message : 'Fehlgeschlagen.', good: false };
    }
    await this.refresh();
    return ok;
  }
}

/** Runs a holding action (0.15.0): reports its outcome in holdingNotice and reloads. */
export async function holdingAction(f: Friends, task: (api: SocialBackend) => Promise<HoldingResult>, success?: (r: Extract<HoldingResult, { ok: true }>) => string): Promise<boolean> {
  let ok = false;
  try {
    const api = await f.socialApi();
    const r = await task(api);
    ok = r.ok;
    f.holdingNotice = r.ok ? (success ? { text: success(r), good: true } : null) : { text: holdingError(r.error), good: false };
  } catch (e) {
    f.holdingNotice = { text: e instanceof Error ? e.message : 'Fehlgeschlagen.', good: false };
  }
  await f.refresh();
  return ok;
}
