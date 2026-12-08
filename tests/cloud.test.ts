import { describe, expect, it } from 'vitest';
import { AUTH_STORAGE_KEY, CLOUD } from '../src/config/cloud';
import type { CloudSummary } from '../src/cloud/backend';
import { fakeBackend, fakeServer, type FakeServer } from '../src/cloud/fake';
import { CloudSync, hasAuthParams, type CloudHost } from '../src/cloud/sync';

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

/** A device: its game is just a text plus play time. */
class Device implements CloudHost {
  text: string;
  play: number;
  loads = 0;
  blocked = false;
  notes: string[] = [];
  constructor(text: string, play: number) {
    this.text = text;
    this.play = play;
  }
  envelope() {
    return this.text;
  }
  summary(): CloudSummary {
    return { app: '0.13.0', savedAt: 0, playSeconds: this.play, city: 'Stammhaus', floors: 3, crowns: 0, stars: 0, cities: 1 };
  }
  load(text: string) {
    this.text = text;
    this.play = Number(text.split(':')[1] ?? 0);
    this.loads++;
  }
  canSync() {
    return !this.blocked;
  }
  notify(text: string) {
    this.notes.push(text);
  }
}

let clock = 1_000_000;
function setup(server: FakeServer, dev: Device, storage = new MemStorage(), search = '') {
  let urlCleaned = false;
  const sync = new CloudSync(dev, async () => fakeBackend(server), {
    available: true,
    redirectTo: 'https://example.test/',
    storage,
    location: { search, hash: '' },
    now: () => clock,
    cleanUrl: () => (urlCleaned = true),
  });
  return { sync, storage, cleaned: () => urlCleaned };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('Cloud-Spielstand', () => {
  it('lädt die Bibliothek ohne Sitzung gar nicht erst und ist abgemeldet', async () => {
    const server = fakeServer();
    let loaded = 0;
    const sync = new CloudSync(new Device('a:100', 100), async () => (loaded++, fakeBackend(server)), {
      available: true,
      redirectTo: '/',
      storage: new MemStorage(),
      location: { search: '', hash: '' },
    });
    await sync.start();
    expect(sync.status).toBe('signedOut');
    expect(loaded).toBe(0);
    expect(hasAuthParams({ search: '?code=abc', hash: '' })).toBe(true);
    expect(hasAuthParams({ search: '?debug', hash: '' })).toBe(false);
  });

  it('erste Anmeldung: der Gerätestand kommt in die Cloud', async () => {
    const server = fakeServer();
    const dev = new Device('a:5000', 5000);
    const { sync } = setup(server, dev);
    await sync.signIn('google');
    expect(sync.status).toBe('synced');
    expect(sync.user?.name).toBe('Testspielerin');
    expect(sync.providerName).toBe('Google');
    expect(server.rows['u-google'].data).toBe('a:5000');
    expect(dev.notes).toContain('Angemeldet als Testspielerin.');
  });

  it('sichert regelmäßig und beim Verlassen, nur wenn niemand dazwischen geschrieben hat', async () => {
    const server = fakeServer();
    const dev = new Device('a:5000', 5000);
    const { sync } = setup(server, dev);
    await sync.signIn('discord');
    dev.text = 'a:5100';
    sync.tick(); // not due yet
    await settle();
    expect(server.rows['u-discord'].data).toBe('a:5000');
    clock += CLOUD.uploadEveryMs;
    sync.tick();
    await sync.upload(); // waits for the queued work
    expect(server.rows['u-discord'].data).toBe('a:5100');
    // another device writes in between
    server.rows['u-discord'] = { ...server.rows['u-discord'], data: 'b:9000', summary: { ...dev.summary(), playSeconds: 9000 }, updatedAt: 'other' };
    dev.text = 'a:5200';
    await sync.upload();
    expect(sync.status).toBe('conflict');
    expect(server.rows['u-discord'].data).toBe('b:9000');
    expect(sync.conflict?.remote.summary.playSeconds).toBe(9000);
  });

  it('Konflikt: Cloud laden oder Gerätestand behalten', async () => {
    const server = fakeServer();
    server.rows['u-google'] = { data: 'b:9000', summary: { ...new Device('', 9000).summary() }, updatedAt: 't1' };
    const dev = new Device('a:7000', 7000);
    const { sync } = setup(server, dev);
    await sync.signIn('google');
    expect(sync.status).toBe('conflict');
    await sync.resolve('cloud');
    expect(dev.text).toBe('b:9000');
    expect(dev.loads).toBe(1);
    expect(sync.status).toBe('synced');
    // and the other way round on a second device
    const dev2 = new Device('c:12000', 12000);
    const s2 = setup(server, dev2).sync;
    await s2.signIn('google');
    expect(s2.status).toBe('conflict');
    await s2.resolve('local');
    expect(s2.status).toBe('synced');
    expect(server.rows['u-google'].data).toBe('c:12000');
    expect(dev2.loads).toBe(0);
    // the first device notices on its next upload
    dev.text = 'b:9100';
    await sync.upload();
    expect(sync.status).toBe('conflict');
  });

  it('neues Gerät mit frischem Spiel lädt den Cloud-Stand ohne Nachfrage', async () => {
    const server = fakeServer();
    server.rows['u-google'] = { data: 'b:9000', summary: { ...new Device('', 9000).summary() }, updatedAt: 't1' };
    const dev = new Device('new:120', 120);
    const { sync } = setup(server, dev);
    await sync.signIn('google');
    expect(sync.status).toBe('synced');
    expect(dev.text).toBe('b:9000');
    expect(dev.notes).toContain('Cloud-Spielstand geladen.');
  });

  it('nach dem Neustart: Sitzung aus dem Speicher, kein Konflikt mit dem eigenen Stand', async () => {
    const server = fakeServer();
    const dev = new Device('a:5000', 5000);
    const first = setup(server, dev);
    await first.sync.signIn('google');
    first.storage.setItem(AUTH_STORAGE_KEY, 'session'); // what supabase-js keeps
    dev.text = 'a:5600';
    const again = setup(server, dev, first.storage);
    await again.sync.start();
    expect(again.sync.status).toBe('synced');
    expect(server.rows['u-google'].data).toBe('a:5600');
  });

  it('OAuth-Rückkehr: Adresse wird aufgeräumt, Fehler werden gemeldet', async () => {
    const server = fakeServer();
    server.session = { id: 'u-google', name: 'Gregor', provider: 'google' };
    const dev = new Device('a:5000', 5000);
    const ok = setup(server, dev, new MemStorage(), '?code=xyz');
    await ok.sync.start();
    expect(ok.cleaned()).toBe(true);
    expect(ok.sync.status).toBe('synced');
    expect(dev.notes).toContain('Angemeldet als Gregor.');
    const failed = setup(fakeServer(), new Device('a:1', 1), new MemStorage(), '?error=access_denied&error_description=Abgebrochen');
    await failed.sync.start();
    expect(failed.sync.status).toBe('signedOut');
    expect(failed.sync.message).toBe('Anmeldung fehlgeschlagen: Abgebrochen');
    expect(failed.cleaned()).toBe(true);
  });

  it('Verbindungsfehler: Spiel läuft weiter, später neuer Versuch', async () => {
    const server = fakeServer();
    const dev = new Device('a:5000', 5000);
    const { sync } = setup(server, dev);
    await sync.signIn('google');
    server.failNext = 1;
    dev.text = 'a:5050';
    clock += CLOUD.uploadEveryMs;
    await sync.upload();
    expect(sync.status).toBe('error');
    expect(sync.message).toContain('Netzwerkfehler');
    clock += CLOUD.uploadEveryMs;
    sync.tick();
    await sync.upload();
    await settle();
    expect(sync.status).toBe('synced');
    expect(server.rows['u-google'].data).toBe('a:5050');
  });

  it('kein Upload aus einem blockierten zweiten Tab; Abmelden sichert vorher', async () => {
    const server = fakeServer();
    const dev = new Device('a:5000', 5000);
    const { sync, storage } = setup(server, dev);
    await sync.signIn('google');
    dev.blocked = true;
    dev.text = 'a:6000';
    await sync.upload();
    expect(server.rows['u-google'].data).toBe('a:5000');
    dev.blocked = false;
    await sync.signOut();
    expect(server.rows['u-google'].data).toBe('a:6000');
    expect(sync.status).toBe('signedOut');
    expect(storage.getItem('cocoa-crown:cloud')).toBeNull();
    expect(dev.text).toBe('a:6000');
  });

  it('Konto löschen entfernt alles auf dem Server und meldet ab; das Spiel auf dem Gerät bleibt', async () => {
    const server = fakeServer();
    const dev = new Device('a:5000', 5000);
    const { sync, storage } = setup(server, dev);
    await sync.signIn('google');
    const api = await sync.socialBackend();
    await api!.claimName('gregor');
    expect(await sync.exportAccount()).toMatchObject({
      konto: { id: 'u-google' },
      profil: { spielername: 'gregor' },
      cloud_spielstand: { daten: 'a:5000' },
    });
    await sync.deleteAccount();
    expect(server.rows['u-google']).toBeUndefined();
    expect(server.profiles['u-google']).toBeUndefined();
    expect(server.session).toBeNull();
    expect(sync.status).toBe('signedOut');
    expect(sync.user).toBeNull();
    expect(storage.getItem('cocoa-crown:cloud')).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(dev.text).toBe('a:5000');
    // signed out: nothing more goes to the server
    const before = server.calls.length;
    await sync.upload();
    await expect(sync.exportAccount()).rejects.toThrow('Nicht angemeldet');
    expect(server.calls.length).toBe(before);
  });

  it('lehnt der Server das Löschen ab, bleibt alles wie es war', async () => {
    const server = fakeServer();
    const dev = new Device('a:5000', 5000);
    const { sync } = setup(server, dev);
    await sync.signIn('google');
    server.failNext = 1;
    await expect(sync.deleteAccount()).rejects.toThrow('Netzwerkfehler');
    expect(sync.user?.id).toBe('u-google');
    expect(server.rows['u-google']).toBeDefined();
  });

  it('in der Vorschau nicht verfügbar', async () => {
    const sync = new CloudSync(new Device('a:1', 1), async () => fakeBackend(fakeServer()), {
      available: false,
      reason: 'nur in der App',
      redirectTo: '/',
    });
    await sync.start();
    await sync.signIn('google');
    expect(sync.status).toBe('unavailable');
    expect(sync.message).toBe('nur in der App');
  });
});

describe('Cloud-Spielstand im Spiel', () => {
  it('lädt einen Cloud-Stand und behält die Einstellungen des Geräts', async () => {
    const { GameStore } = await import('../src/game/GameStore');
    const { createGame } = await import('../src/sim/init');
    const { summaryOf } = await import('../src/cloud/index');
    const { D } = await import('../src/core/num');
    const a = new GameStore(createGame(Date.now() - 7200_000), null);
    a.state.money = D(5e9);
    for (let f = 1; f < 4; f++) a.unlock(f);
    a.state.stats.playSeconds = 4000;
    a.state.lastWallTime = Date.now() - 3600_000;
    const text = JSON.stringify(JSON.parse(a.exportSave())); // like the cloud row
    const b = new GameStore(createGame(), null);
    b.state.settings.sound = false;
    b.loadCloudSave(text);
    expect(b.state.floors.filter((f) => f.unlocked).length).toBe(4);
    expect(b.state.settings.sound).toBe(false);
    expect(b.state.stats.playSeconds).toBeGreaterThanOrEqual(4000);
    const sum = summaryOf(b);
    expect(sum).toMatchObject({ city: 'Stammhaus', floors: 4, cities: 1 });
    expect(sum.app).toMatch(/^0\.\d+\.\d+$/);
    expect(text.length).toBeLessThan(2_000_000);
  });
});

describe('Freunde (0.14.0)', () => {
  async function signedIn(server: FakeServer, provider: 'google' | 'discord', play = 5000) {
    const dev = new Device(`${provider}:${play}`, play);
    const { sync } = setup(server, dev);
    const { Friends } = await import('../src/cloud/friends');
    const friends = new Friends(sync, () => dev.summary(), () => clock);
    await sync.signIn(provider);
    await settle();
    // the cloud listener starts a refresh; wait for it
    for (let i = 0; i < 5 && friends.loading; i++) await settle();
    await friends.refresh();
    return { sync, friends, dev };
  }

  it('Discord-Spieler bekommen ihren Namen automatisch, Google-Spieler wählen einen', async () => {
    const server = fakeServer();
    const d = await signedIn(server, 'discord');
    expect(d.friends.data?.me).toEqual({ username: 'testspielerin', provider: 'discord' });
    server.session = null;
    const g = await signedIn(server, 'google');
    expect(g.friends.data?.me).toBeNull();
    expect(await g.friends.claimName('X')).toContain('3 bis 20 Zeichen');
    expect(await g.friends.claimName('testspielerin')).toBe('Diesen Namen hat schon jemand.');
    expect(await g.friends.claimName('Gregor')).toBeNull();
    expect(g.friends.data?.me?.username).toBe('gregor');
  });

  it('Anfrage über den Namen, Annahme auf der anderen Seite, Fortschritt sichtbar', async () => {
    const server = fakeServer();
    const d = await signedIn(server, 'discord');
    server.session = null;
    const g = await signedIn(server, 'google', 7200);
    await g.friends.claimName('gregor');
    expect(await g.friends.request('niemand')).toBe(false);
    expect(g.friends.notice?.text).toContain('Niemand heißt');
    expect(await g.friends.request('TestSpielerin')).toBe(true);
    expect(g.friends.notice).toEqual({ text: 'Anfrage an testspielerin gesendet.', good: true });
    expect(g.friends.data?.outgoing.map((r) => r.username)).toEqual(['testspielerin']);
    // the Discord player (same fake server) sees and accepts it
    server.session = { id: 'u-discord', name: 'Testspielerin', provider: 'discord' };
    await d.friends.refresh();
    expect(d.friends.incoming).toBe(1);
    await d.friends.answer(d.friends.data!.incoming[0].id, true);
    expect(d.friends.data?.friends.map((f) => f.username)).toEqual(['gregor']);
    expect(d.friends.data?.friends[0].summary.playSeconds).toBe(7200);
    // and removes it again
    await d.friends.remove(d.friends.data!.friends[0].user_id);
    expect(d.friends.data?.friends).toEqual([]);
  });

  it('abgemeldet: keine Daten; Abmelden leert die Liste', async () => {
    const server = fakeServer();
    const d = await signedIn(server, 'discord');
    expect(d.friends.data).not.toBeNull();
    await d.sync.signOut();
    await settle();
    expect(d.friends.data).toBeNull();
    expect(d.friends.signedIn).toBe(false);
  });
});

describe('Holding (0.15.0)', () => {
  it('gründen, einladen, beitreten, Rollen, austreten über den Test-Server', async () => {
    const server = fakeServer();
    const { Friends, holdingAction } = await import('../src/cloud/friends');
    const as = async (provider: 'google' | 'discord', name?: string) => {
      server.session = null;
      const dev = new Device(`${provider}:1000`, 1000);
      const { sync } = setup(server, dev);
      const f = new Friends(sync, () => dev.summary(), () => clock);
      await sync.signIn(provider);
      for (let i = 0; i < 5 && f.loading; i++) await settle();
      if (name) await f.claimName(name);
      await f.refresh();
      return f;
    };
    const d = await as('discord');
    const g = await as('google', 'gregor');
    // friends first
    await g.request('testspielerin');
    server.session = { id: 'u-discord', name: 'T', provider: 'discord' };
    await d.refresh();
    await d.answer(d.data!.incoming[0].id, true);
    expect(await holdingAction(d, (api) => api.found('A'))).toBe(false);
    expect(d.holdingNotice?.text).toContain('3 bis 24 Zeichen');
    expect(await holdingAction(d, (api) => api.found('Kakao & Co.'), (r) => `${r.name} ist gegründet.`)).toBe(true);
    expect(d.holdingNotice).toEqual({ text: 'Kakao & Co. ist gegründet.', good: true });
    expect(d.holding?.holding?.role).toBe('gruender');
    expect(d.holding?.holding?.invitable.map((x) => x.username)).toEqual(['gregor']);
    await holdingAction(d, (api) => api.invite('u-google'));
    // Gregor sees the invitation (and the dot counts it) and joins
    server.session = { id: 'u-google', name: 'G', provider: 'google' };
    await g.refresh();
    expect(g.incoming).toBe(1);
    expect(await holdingAction(g, (api) => api.answerInvite(g.holding!.invites[0].holding_id, true))).toBe(true);
    expect(g.holding?.holding?.members.map((m) => [m.username, m.role])).toEqual([
      ['testspielerin', 'gruender'],
      ['gregor', 'mitglied'],
    ]);
    expect(await holdingAction(g, (api) => api.kick('u-discord'))).toBe(false);
    expect(g.holdingNotice?.text).toContain('nur der Gründer');
    // the founder leaves: Gregor leads
    server.session = { id: 'u-discord', name: 'T', provider: 'discord' };
    expect(await holdingAction(d, (api) => api.leave(), (r) => `weiter: ${r.heir}`)).toBe(true);
    expect(d.holdingNotice?.text).toBe('weiter: gregor');
    expect(d.holding?.holding).toBeNull();
    server.session = { id: 'u-google', name: 'G', provider: 'google' };
    await g.refresh();
    expect(g.holding?.holding?.role).toBe('gruender');
  });
});

describe('Holding-Stufen (0.16.0)', () => {
  it('Beiträge: der Server nimmt nur, was die Stufe braucht; das Spiel zahlt genau das; Stufe hoch mit Meldung', async () => {
    const server = fakeServer();
    const { Friends, holdingAction } = await import('../src/cloud/friends');
    const { D } = await import('../src/core/num');
    const stock: Record<string, number> = { anteile: 1000, manager: 0, rezeptpunkte: 500, bohnen: 3, kronen: 50 };
    const paid: [string, number, string | undefined][] = [];
    const levelsSeen: unknown[] = [];
    const game = {
      available: (r: string) => stock[r],
      sharePrice: () => D(6000),
      pay: (r: string, n: number, id?: string) => {
        paid.push([r, n, id]);
        stock[r] -= n;
      },
      setLevels: (l: unknown) => levelsSeen.push(l),
    };
    const dev = new Device('a:1000', 1000);
    const { sync } = setup(server, dev);
    const f = new Friends(sync, () => dev.summary(), () => clock, game as never);
    await sync.signIn('discord');
    for (let i = 0; i < 5 && f.loading; i++) await settle();
    await f.refresh();
    await holdingAction(f, (api) => api.found('Kakao AG'));
    expect(f.holding?.holding?.levels).toEqual({});
    // more than the stage needs: 60 accepted, 60 paid
    expect(await f.contribute('produktion', 'anteile', 500)).toBe(true);
    expect(paid).toEqual([['anteile', 60, undefined]]);
    expect(f.holdingNotice).toEqual({ text: 'Danke! 60 Anteile für Produktion.', good: true });
    expect(f.holding?.holding?.progress).toEqual({ produktion: { anteile: 60 } });
    // not enough in stock: nothing is sent
    expect(await f.contribute('vertrieb', 'kronen', 80)).toBe(false);
    expect(f.holdingNotice?.text).toBe('Dafür reichen deine Kronen nicht.');
    // a legendary manager completes the stage
    expect(await f.contribute('produktion', 'manager', 8, 'm-7')).toBe(true);
    expect(paid[1]).toEqual(['manager', 8, 'm-7']);
    expect(f.holdingNotice?.text).toBe('Manager (8 Punkte) für Produktion: Stufe 1 erreicht, +2 % Produktionstempo für alle.');
    expect(f.holding?.holding?.levels).toEqual({ produktion: 1 });
    expect(levelsSeen[levelsSeen.length - 1]).toEqual({ produktion: 1 });
    expect(f.holding?.holding?.totals).toEqual([{ user_id: 'u-discord', username: 'testspielerin', given: { anteile: 60, manager: 8 } }]);
    expect(f.holding?.holding?.today).toEqual({ anteile: 60, manager: 8 });
    expect(f.holding?.holding?.log?.[0]).toMatchObject({ username: 'testspielerin', resource: 'manager', amount: 8, category: 'produktion' });
    // beans are not needed before stage 3 of Logistik
    expect(await f.contribute('logistik', 'bohnen', 1)).toBe(false);
    expect(f.holdingNotice?.text).toBe('Goldene Bohnen braucht diese Stufe nicht.');
    // leaving the holding clears the bonus levels
    await holdingAction(f, (api) => api.leave());
    expect(levelsSeen[levelsSeen.length - 1]).toEqual({});
  });

  it('Boni wirken im Spiel; der Spielstand behält die Stufen', async () => {
    const { createGame } = await import('../src/sim/init');
    const { R } = await import('../src/sim/research');
    const { encodeSave, decodeSave } = await import('../src/save/serialize');
    const { holdingFactor, stageNeeds } = await import('../src/config/holding');
    const s = createGame();
    const base = { speed: R.floorSpeed(s), price: R.price(s), cap: R.coldChain(s), time: R.researchTime(s) };
    s.holding = { levels: { produktion: 3, logistik: 2, vertrieb: 10, forschung: 5 }, name: 'Kakao AG' };
    expect(R.floorSpeed(s) / base.speed).toBeCloseTo(1.06, 9);
    expect(R.coldChain(s) / base.cap).toBeCloseTo(1.04, 9);
    expect(R.price(s) / base.price).toBeCloseTo(1.2, 9);
    expect(R.researchTime(s) / base.time).toBeCloseTo(0.85, 9);
    expect(holdingFactor(s, 'forschung')).toBeCloseTo(0.85, 9);
    const back = decodeSave(encodeSave(s));
    expect(back.holding).toEqual({ levels: { produktion: 3, logistik: 2, vertrieb: 10, forschung: 5 }, name: 'Kakao AG' });
    // stages grow: each needs more than the one before
    for (const c of ['produktion', 'logistik', 'vertrieb', 'forschung'] as const)
      for (let l = 2; l <= 10; l++) for (const [r, n] of Object.entries(stageNeeds(c, l))) expect(n).toBeGreaterThanOrEqual((stageNeeds(c, l - 1) as Record<string, number>)[r] ?? 0);
  });

  it('GameStore: Anteile kosten eine Minute des besten Einkommens, Abgaben verschwinden aus dem Spiel', async () => {
    const { GameStore } = await import('../src/game/GameStore');
    const { createGame } = await import('../src/sim/init');
    const { D } = await import('../src/core/num');
    const store = new GameStore(createGame(), null);
    const s = store.state;
    s.stats.records.bestIncome = 2_000_000;
    expect(store.sharePrice().toNumber()).toBe(120_000_000);
    s.money = D(1e9);
    expect(store.holdingAvailable('anteile')).toBe(8);
    store.holdingPay('anteile', 5);
    expect(s.money.toNumber()).toBe(1e9 - 600_000_000);
    s.research.points = 50;
    store.holdingPay('rezeptpunkte', 30);
    expect(s.research.points).toBe(20);
    s.rewards.goldenBeans = 2;
    store.holdingPay('bohnen', 1);
    expect(s.rewards.goldenBeans).toBe(1);
    s.prestige.crowns = 100;
    s.prestige.spent = 40;
    expect(store.holdingAvailable('kronen')).toBe(60);
    store.holdingPay('kronen', 25);
    expect(s.prestige.crowns).toBe(75);
    // a manager leaves its station and the roster
    store.state.rewards.freeHires = 1;
    const id = store.hire('floor', 'f0') as string;
    expect(s.floors[0].managerId).toBe(id);
    store.holdingPay('manager', 1, id);
    expect(s.managers.find((m) => m.id === id)).toBeUndefined();
    expect(s.floors[0].managerId).toBeNull();
    // a new level is announced once
    const toasts: string[] = [];
    store.onUiEvent((e) => e.type === 'toast' && toasts.push(e.text));
    store.setHoldingLevels({ produktion: 1 }, 'Kakao AG');
    store.setHoldingLevels({ produktion: 2 }, 'Kakao AG');
    store.setHoldingLevels({ produktion: 2 }, 'Kakao AG');
    expect(toasts).toEqual(['Kakao AG: Produktion Stufe 2, +4 % Produktionstempo']);
    expect(s.holding.levels).toEqual({ produktion: 2 });
  });
});

describe('Freunde besuchen und beschenken (0.18.0)', () => {
  it('Schaufenster, Daumen, Geschenk; Abholen füllt den Boost-Vorrat im Spiel', async () => {
    const server = fakeServer();
    const { Friends } = await import('../src/cloud/friends');
    const { createGame } = await import('../src/sim/init');
    const { showcaseOf } = await import('../src/cloud/showcase');
    const { D } = await import('../src/core/num');
    const state = createGame(0);
    state.floors[1].unlocked = true;
    state.floors[1].level = 12;
    const said: string[] = [];
    let stock = 0;
    const game = {
      available: () => 0,
      sharePrice: () => D(1),
      pay: () => undefined,
      setLevels: () => undefined,
      showcase: () => showcaseOf(state),
      addGiftBoosts: (n: number) => (stock += n),
      toast: (t: string) => said.push(t),
    };
    const as = async (provider: 'google' | 'discord', name?: string) => {
      server.session = null;
      const dev = new Device(`${provider}:1000`, 1000);
      const { sync } = setup(server, dev);
      const f = new Friends(sync, () => dev.summary(), () => clock, game);
      await sync.signIn(provider);
      for (let i = 0; i < 5 && f.loading; i++) await settle();
      if (name) await f.claimName(name);
      await f.refresh();
      return f;
    };
    const d = await as('discord');
    const g = await as('google', 'gregor');
    await g.request('testspielerin');
    server.session = { id: 'u-discord', name: 'T', provider: 'discord' };
    await d.refresh();
    await d.answer(d.data!.incoming[0].id, true);

    // Testspielerin visits Gregor: his Schaufenster came with his last refresh
    const v = await d.visit('u-google');
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.username).toBe('gregor');
    expect(v.showcase).toMatchObject({ v: 1, city: 'stammhaus', floors: [{ level: 1 }, { level: 12 }] });
    expect(await d.like('u-google', 'gregor')).toBe(true);
    expect(await d.like('u-google', 'gregor')).toBe(false);
    expect(said[said.length - 1]).toBe('Du hast gregor heute schon einen Daumen dagelassen.');
    expect(await d.sendGift('u-google', 'gregor')).toBe(true);
    expect(d.data?.sent_today).toEqual(['u-google']);
    expect(d.data?.liked_today).toEqual(['u-google']);

    // Gregor sees gift and thumb, the dot counts the gift; picking up fills the stock
    server.session = { id: 'u-google', name: 'G', provider: 'google' };
    await g.refresh();
    expect(g.data?.gifts).toEqual([expect.objectContaining({ from: 'testspielerin' })]);
    expect(g.data?.likes_today).toEqual([expect.objectContaining({ username: 'testspielerin' })]);
    expect(g.incoming).toBe(1);
    expect(await g.claimGifts()).toBe(1);
    expect(stock).toBe(1);
    expect(said[said.length - 1]).toBe('Ein Geschenk-Boost von testspielerin im Vorrat.');
    expect(g.data?.gifts).toEqual([]);
    expect(g.incoming).toBe(0);
    expect(await g.claimGifts()).toBe(0);
    expect(stock).toBe(1);
  });

  it('kaputte Schaufenster aus dem Netz werden nicht angezeigt', async () => {
    const { parseShowcase, showcaseOf } = await import('../src/cloud/showcase');
    const { createGame } = await import('../src/sim/init');
    const good = showcaseOf(createGame(0));
    expect(parseShowcase(JSON.parse(JSON.stringify(good)))).toEqual(good);
    expect(parseShowcase(null)).toBeNull();
    expect(parseShowcase({ ...good, city: 'atlantis' })).toBeNull();
    expect(parseShowcase({ ...good, floors: [{ level: -1, manager: null }] })).toBeNull();
    expect(parseShowcase({ ...good, floors: new Array(20).fill({ level: 1, manager: null }) })).toBeNull();
    const odd = parseShowcase({ ...good, lift: { level: 3, manager: { name: 'x'.repeat(80), category: 'lift', rarity: 0, hair: 0 } } });
    expect(odd?.lift.manager).toBeNull();
    expect(parseShowcase({ ...good, cities: ['stammhaus', 'stammhaus', 'atlantis'] })?.cities).toEqual(['stammhaus']);
  });
});

describe('Holding-Woche (0.19.0)', () => {
  it('Wochenziel: beitragen, Bronze erreichen, Belohnung einmal abholen, Pinnwand', async () => {
    const server = fakeServer();
    server.clock = Date.UTC(2026, 11, 8, 12); // week of 7 December: Rezeptpunkte
    const { Friends, holdingAction } = await import('../src/cloud/friends');
    const { weekTargets } = await import('../src/config/holdingWeek');
    const paid: [string, number][] = [];
    const rewards: unknown[] = [];
    const game = {
      available: () => 10_000,
      sharePrice: () => ({}) as never,
      pay: (res: string, n: number) => paid.push([res, n]),
      setLevels: () => undefined,
      addRewards: (r: unknown) => rewards.push(r),
    };
    const as = async (provider: 'google' | 'discord', name?: string) => {
      server.session = null;
      const dev = new Device(`${provider}:1000`, 1000);
      const { sync } = setup(server, dev);
      const f = new Friends(sync, () => dev.summary(), () => clock, game);
      await sync.signIn(provider);
      for (let i = 0; i < 5 && f.loading; i++) await settle();
      if (name) await f.claimName(name);
      await f.refresh();
      return f;
    };
    const d = await as('discord');
    const g = await as('google', 'gregor');
    await g.request('testspielerin');
    server.session = { id: 'u-discord', name: 'T', provider: 'discord' };
    await d.refresh();
    await d.answer(d.data!.incoming[0].id, true);
    await holdingAction(d, (api) => api.found('Kakao & Co.'));
    await holdingAction(d, (api) => api.invite('u-google'));
    server.session = { id: 'u-google', name: 'G', provider: 'google' };
    await g.refresh();
    await holdingAction(g, (api) => api.answerInvite(g.holding!.invites[0].holding_id, true));

    const t = weekTargets('rezeptpunkte', 2);
    expect(g.week).toMatchObject({ week: '2026-12-07', resource: 'rezeptpunkte', next_resource: 'anteile', members: 2, targets: t, progress: 0, claimable: [] });
    // last week's resource no longer counts
    expect(await g.contributeWeek('anteile' as never, 10)).toBe(false);
    expect(g.holdingNotice?.text).toBe('Eine neue Woche hat begonnen. Schau dir das neue Wochenziel an.');
    expect(paid).toEqual([]);
    expect(await g.contributeWeek('rezeptpunkte', 300)).toBe(true);
    expect(paid).toEqual([['rezeptpunkte', 300]]);
    expect(g.holdingNotice?.text).toBe('300 Rezeptpunkte fürs Wochenziel: Bronze erreicht! Holt euch die Belohnung ab.');
    expect(g.week?.progress).toBe(300);
    expect(g.week?.claimable).toEqual([{ week: '2026-12-07', tier: 1 }]);
    expect(g.incoming).toBe(1);
    expect(g.holding?.holding?.log?.[0]).toMatchObject({ category: 'woche', resource: 'rezeptpunkte', amount: 300 });

    expect(await g.claimWeek()).toBe(1);
    expect(rewards).toEqual([{ giftBoosts: 1, goldenBeans: 0, freeHires: 0 }]);
    expect(g.holdingNotice?.text).toBe('Wochenbelohnung: 1 Geschenk-Boost.');
    expect(await g.claimWeek()).toBe(0);
    expect(rewards).toHaveLength(1);
    expect(g.incoming).toBe(0);

    expect(await g.post(1)).toBe(true);
    expect(await g.post(2)).toBe(false);
    expect(g.holdingNotice?.text).toContain('Nicht so schnell');
    server.session = { id: 'u-discord', name: 'T', provider: 'discord' };
    await d.refresh();
    expect(d.week?.messages.map((m) => [m.username, m.code])).toEqual([['gregor', 1]]);
    expect(d.week?.claimable).toEqual([{ week: '2026-12-07', tier: 1 }]);
  });
});
