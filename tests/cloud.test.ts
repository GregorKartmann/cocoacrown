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

  it('kein Upload aus einem blockierten zweiten Tab; Abmelden sichert vorher, Löschen entfernt die Zeile', async () => {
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
    await sync.signIn('google');
    await sync.deleteCloud();
    expect(server.rows['u-google']).toBeUndefined();
    expect(sync.status).toBe('signedOut');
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
