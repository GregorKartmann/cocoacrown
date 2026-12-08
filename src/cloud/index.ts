import { CLOUD } from '../config/cloud';
import { currentCity } from '../config/filialen';
import type { GameStore } from '../game/GameStore';
import { APP_VERSION } from '../ui/devStatus';
import type { CloudBackend, CloudSummary } from './backend';
import { CloudSync, hasAuthParams } from './sync';
import { showcaseOf } from './showcase';
import { Friends } from './friends';

let instance: CloudSync | null = null;
let friends: Friends | null = null;

/** Friends of the signed-in player (0.14.0). */
export function getFriends(): Friends | null {
  return friends;
}

/** The cloud sync of this page (null before the game has booted). */
export function getCloud(): CloudSync | null {
  return instance;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function availability(): { available: boolean; reason?: string } {
  let embedded = false;
  try {
    embedded = window.self !== window.top;
  } catch {
    embedded = true;
  }
  if (embedded || !(CLOUD.hosts as readonly string[]).includes(location.hostname))
    return { available: false, reason: 'Die Anmeldung funktioniert nur in der App unter gregorkartmann.github.io/cocoacrown, nicht in dieser Vorschau.' };
  if (!safeStorage()) return { available: false, reason: 'Dieser Browser erlaubt keinen lokalen Speicher, deshalb ist keine Anmeldung möglich.' };
  return { available: true };
}

export function summaryOf(store: GameStore): CloudSummary {
  const s = store.state;
  return {
    app: APP_VERSION.split(' ')[0],
    savedAt: Date.now(),
    playSeconds: Math.floor(s.stats.playSeconds),
    city: currentCity(s).name,
    floors: s.floors.filter((f) => f.unlocked).length,
    crowns: s.prestige.crowns,
    stars: s.filialen.earned,
    cities: s.filialen.opened.length,
  };
}

/** Creates the cloud sync once the game runs; `?debug&cloudfake` swaps in the in-memory server for tests. */
export function startCloud(store: GameStore): CloudSync {
  const storage = safeStorage();
  const fake = /[?&]debug\b/.test(location.search) && /[?&]cloudfake\b/.test(location.search);
  const loadBackend = async (): Promise<CloudBackend> => {
    if (fake && storage) {
      const f = await import('./fake');
      return f.fakeBackend(f.storedFakeServer(storage), storage);
    }
    return (await import('./supabase')).supabaseBackend();
  };
  const cleanUrl = () => {
    try {
      const url = new URL(location.href);
      for (const k of ['code', 'error', 'error_code', 'error_description', 'state']) url.searchParams.delete(k);
      if (hasAuthParams({ search: '', hash: url.hash })) url.hash = '';
      history.replaceState(history.state, '', url.toString());
    } catch {
      /* address stays as it is */
    }
  };
  const av = fake ? { available: true } : availability();
  instance = new CloudSync(
    {
      envelope: () => JSON.stringify(JSON.parse(store.exportSave())),
      summary: () => summaryOf(store),
      load: (text) => store.loadCloudSave(text),
      canSync: () => !store.blockedByOtherTab,
      notify: (text, tone) => store.emit({ type: 'toast', text, tone }),
    },
    loadBackend,
    {
      ...av,
      redirectTo: `${location.origin}${location.pathname}`,
      storage,
      location: { search: location.search, hash: location.hash },
      cleanUrl,
    },
  );
  friends = new Friends(instance, () => summaryOf(store), undefined, {
    available: (res) => store.holdingAvailable(res),
    sharePrice: () => store.sharePrice(),
    pay: (res, amount, managerId) => store.holdingPay(res, amount, managerId),
    setLevels: (levels, name) => store.setHoldingLevels(levels, name),
    showcase: () => showcaseOf(store.state),
    addGiftBoosts: (n) => store.addGiftBoosts(n),
    addRewards: (r) => store.addHoldingRewards(r),
    toast: (text, tone) => store.emit({ type: 'toast', text, tone }),
  });
  void instance.start();
  setInterval(() => {
    instance?.tick();
    friends?.tick();
  }, 15_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void instance?.upload();
  });
  return instance;
}
