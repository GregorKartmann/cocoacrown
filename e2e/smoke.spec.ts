import { expect, test, type Page } from '@playwright/test';

type Pos = Record<string, { x: number; y: number }>;
const positions = (page: Page) => page.evaluate(() => (window as unknown as { __cc: { positions: () => Pos } }).__cc.positions());
const money = (page: Page) => page.evaluate(() => (window as unknown as { __cc: { store: { state: { money: { toNumber(): number } } } } }).__cc.store.state.money.toNumber());

async function open(page: Page) {
  await page.goto('/?debug=1');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  await page.waitForTimeout(800);
}

test('erster Kreislauf: tippen, Aufzug, Verkauf ergibt Geld', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  let p = await positions(page);
  await page.touchscreen.tap(p.f0.x, p.f0.y);
  await page.waitForTimeout(3300);
  await expect(page.getByTestId('claim')).toBeVisible();
  p = await positions(page);
  await page.touchscreen.tap(p.lift.x, p.lift.y);
  await page.waitForTimeout(3000);
  p = await positions(page);
  await page.touchscreen.tap(p.ship.x, p.ship.y);
  await page.waitForTimeout(3500);
  expect(await money(page)).toBe(3);
  await page.getByTestId('claim').click();
  expect(await money(page)).toBe(6);
  expect(errors).toEqual([]);
});

test('Upgrade über das Stations-Menü', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as unknown as { __cc: { give(v: number): void } }).__cc.give(100));
  const p = await positions(page);
  await page.touchscreen.tap(p.f0badge.x, p.f0badge.y);
  await expect(page.getByTestId('buy')).toBeVisible();
  await page.waitForTimeout(400);
  await page.getByTestId('buy').click();
  const lvl = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { floors: { level: number }[] } } } }).__cc.store.state.floors[0].level);
  expect(lvl).toBe(2);
  expect(await money(page)).toBe(95);
});

test('Spielstand bleibt nach Neuladen erhalten und Offline-Zeit wird gutgeschrieben', async ({ page }) => {
  await open(page);
  await page.evaluate(async () => {
    const cc = (window as unknown as { __cc: { give(v: number): void; store: any } }).__cc;
    cc.give(10000);
    const st = cc.store;
    st.hire('floor', 'f0');
    st.hire('lift', 'lift');
    st.hire('ship', 'ship');
    for (let k = 0; k < 20; k++) {
      st.buy('f0', 1);
      st.buy('lift', 1);
      st.buy('ship', 1);
    }
    st.stop();
    st.state.lastWallTime -= 3600 * 1000; // pretend we were away for an hour
    st.saves.saveSync(st.state);
    await st.saves.save(st.state);
    // detach storage so the unload handler does not save the current time over it
    st.saves = null;
  });
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('offline-dialog')).toBeVisible();
  await page.getByTestId('collect').click();
  const lvl = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { floors: { level: number }[] } } } }).__cc.store.state.floors[0].level);
  expect(lvl).toBe(21);
  // a second reload right away must not credit the hour again
  await page.reload();
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('offline-dialog')).toHaveCount(0);
});

test('PWA: Manifest, Service Worker und Offline-Start', async ({ page, context }) => {
  await page.goto('/');
  const manifest = await page.evaluate(async () => {
    const href = document.querySelector('link[rel=manifest]')?.getAttribute('href');
    if (!href) return null;
    return (await fetch(href)).json();
  });
  expect(manifest?.display).toBe('standalone');
  expect(manifest?.icons?.length).toBeGreaterThanOrEqual(3);
  // waitForFunction does not await an async predicate, so poll the worker state instead:
  // reloading while the worker is still precaching aborts the install.
  await expect
    .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? null), { timeout: 30000 })
    .toBe('activated');
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10000 }).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible({ timeout: 15000 });
  await context.setOffline(false);
});

test('Marke verkaufen: Kronen, Neustart, Manager bleiben, Stand übersteht Neuladen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.evaluate(() => {
    const cc = (window as unknown as { __cc: { store: any; give(v: number): void } }).__cc; // eslint-disable-line @typescript-eslint/no-explicit-any
    cc.give(5e9);
    for (let f = 1; f < 5; f++) cc.store.unlock(f);
    cc.store.hire('floor', 'f3');
    cc.store.state.stats.totalEarned = cc.store.state.stats.totalEarned.add(4e8);
    cc.store.notify(true);
  });
  await page.getByTestId('crown-btn').click();
  await expect(page.getByTestId('prestige-gain')).toContainText('+6 Kronen');
  await page.waitForTimeout(400);
  await page.getByTestId('sell-brand').click();
  await page.getByTestId('sell-brand').click();
  await expect(page.getByTestId('brand-sold')).toBeVisible();
  await page.waitForTimeout(450);
  await page.getByTestId('brand-sold-ok').click();
  const st = await page.evaluate(() => {
    const s = (window as unknown as { __cc: { store: { state: any } } }).__cc.store.state; // eslint-disable-line @typescript-eslint/no-explicit-any
    return { crowns: s.prestige.crowns, floors: s.floors.filter((f: { unlocked: boolean }) => f.unlocked).length, money: s.money.toNumber(), home: s.managers[0].home };
  });
  expect(st).toEqual({ crowns: 6, floors: 1, money: 0, home: 'f3' });
  await page.evaluate(() => (window as unknown as { __cc: { store: { onHidden(): void } } }).__cc.store.onHidden());
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  const crowns = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { prestige: { crowns: number } } } } }).__cc.store.state.prestige.crowns);
  expect(crowns).toBe(6);
  expect(errors).toEqual([]);
});

test('Rezeptlabor: öffnet mit der 3. Etage, Forschung starten kostet Punkte', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.getByTestId('nav-research').click();
  await expect(page.getByTestId('research-sheet')).toHaveCount(0); // still closed: only a hint
  await page.evaluate(() => {
    const cc = (window as unknown as { __cc: { store: any; give(v: number): void } }).__cc; // eslint-disable-line @typescript-eslint/no-explicit-any
    cc.give(1e7);
    cc.store.unlock(1);
    cc.store.unlock(2);
  });
  await page.getByTestId('nav-research').click();
  await expect(page.getByTestId('research-sheet')).toBeVisible();
  await expect(page.getByTestId('research-points')).toContainText('2');
  await page.waitForTimeout(400);
  await page.getByTestId('node-schnellere_zyklen').click();
  await page.getByTestId('research-start').click();
  await expect(page.getByTestId('research-start')).toContainText('In Arbeit');
  const r = await page.evaluate(() => {
    const s = (window as unknown as { __cc: { store: { state: any } } }).__cc.store.state; // eslint-disable-line @typescript-eslint/no-explicit-any
    return { points: s.research.points, active: s.research.active?.id };
  });
  expect(r).toEqual({ points: 1, active: 'schnellere_zyklen' });
  expect(errors).toEqual([]);
});

test('Ziele: drei Tagesziele, Erfolg abholen, Goldene Bohne einlösen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await page.evaluate(() => {
    const st = (window as unknown as { __cc: { store: any } }).__cc.store; // eslint-disable-line @typescript-eslint/no-explicit-any
    st.state.stats.batches = 12;
    st.state.rewards.goldenBeans = 1;
    st.notify(true);
  });
  await page.getByTestId('nav-goals').click();
  await page.getByTestId('tab-daily').click();
  await expect(page.getByTestId('daily-0')).toBeVisible();
  await expect(page.getByTestId('daily-2')).toBeVisible();
  await page.getByTestId('tab-achievements').click();
  await page.waitForTimeout(400);
  await page.getByTestId('claim-ach-charges_10').click();
  await page.getByTestId('redeem-bean').click();
  const st = await page.evaluate(() => {
    const s = (window as unknown as { __cc: { store: { state: any } } }).__cc.store.state; // eslint-disable-line @typescript-eslint/no-explicit-any
    return { claimed: s.goals.claimed, points: s.research.points, beans: s.rewards.goldenBeans, caught: s.stats.goldenCaught, goals: s.daily.goals.length };
  });
  expect(st).toEqual({ claimed: ['charges_10'], points: 1, beans: 0, caught: 0, goals: 3 });
  expect(errors).toEqual([]);
});

test('Advent: Vorschau im November, Türchen nach Gerätedatum, Stand übersteht Neuladen', async ({ page }) => {
  test.setTimeout(150_000); // several page loads with all graphics
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1&advent=2026-11-28');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForTimeout(600);
  await page.getByTestId('winter-btn').click();
  await expect(page.getByTestId('wf-0')).toBeVisible();
  await page.getByTestId('wf-0').click();
  await page.getByTestId('wtab-calendar').click();
  await page.getByTestId('door-1').click();
  await expect(page.getByTestId('door-dialog')).toContainText('Noch verschlossen');
  await page.getByTestId('door-close').click();

  // 3 December: three doors wait, door 3 brings the Ofenwichtel
  await page.goto('/?debug=1&advent=2026-12-03');
  await expect(page.getByTestId('winter-btn')).toContainText('3');
  await page.getByTestId('winter-btn').click();
  // the tab badge shows its number in full (0.16.2: a later rule had shrunk it to a 9 px dot)
  const badge = page.getByTestId('wtab-calendar').locator('.tab-dot');
  await expect(badge).toHaveText('3');
  const box = (await badge.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(16);
  expect(box.height).toBeGreaterThanOrEqual(15);
  for (const d of [1, 2, 3]) {
    await page.getByTestId(`door-${d}`).click();
    await page.getByTestId('door-claim').click();
    await page.getByTestId('door-close').click();
  }
  await expect(page.getByTestId('door-4')).toHaveClass(/locked/);
  await page.getByTestId('wtab-factory').click();
  await expect(page.getByTestId('wf-0')).toContainText('Wichtel backt');
  const stars = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { winter: { stars: number } } } } }).__cc.store.state.winter.stars);
  expect(stars).toBeGreaterThanOrEqual(50);
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  const w = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { winter: { claimed: number[]; season: number } } } } }).__cc.store.state.winter);
  expect(w.claimed).toEqual([1, 2, 3]);
  expect(w.season).toBe(2026);

  // Wintermarkt: the Autoklicker (0.16.1)
  await page.evaluate(() => {
    const st = (window as unknown as { __cc: { store: { state: { winter: { stars: number } }; notify(f: boolean): void } } }).__cc.store;
    st.state.winter.stars = 3_150_000;
    st.notify(true);
  });
  await page.getByTestId('winter-btn').click();
  await page.getByTestId('wtab-market').click();
  await expect(page.getByTestId('shop-clicker')).toContainText('Stufe 0/5');
  await page.getByTestId('buy-clicker').click();
  await expect(page.getByTestId('shop-clicker')).toContainText('Stufe 1/5');
  await expect(page.getByTestId('shop-clicker')).toContainText('1× pro Sekunde');
  await page.getByTestId('buy-clicker').click();
  await expect(page.getByTestId('shop-clicker')).toContainText('Stufe 2/5');
  await expect(page.getByTestId('buy-clicker')).toBeDisabled(); // 50.000 left, level 3 costs 25 Mio.
  await page.getByTestId('wtab-factory').click();
  await expect(page.getByTestId('wf-clicker-0')).toContainText('2×/s');
  const after = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { winter: { stars: number; clicker: number } } } } }).__cc.store.state.winter);
  expect(after.clicker).toBe(2);
  expect(after.stars).toBeGreaterThanOrEqual(50_000);
  expect(after.stars).toBeLessThan(60_000);
  expect(errors).toEqual([]);
});

test('Silvester: Feuerwerk-Werkstatt ab 27.12., Glücksbringer über den Jahreswechsel, Neujahrs-Feuerwerk', async ({ page }) => {
  test.setTimeout(150_000); // five page loads with all graphics
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  type W = { __cc: { store: { state: { silvester: { sparks: number; claimed: number[]; season: number; igniter: number } }; notify(f: boolean): void } } };
  // 26 December: still the Advent button
  await page.goto('/?debug=1&advent=2026-12-26');
  await expect(page.getByTestId('money')).toBeVisible();
  await expect(page.getByTestId('winter-btn')).toBeVisible();
  await expect(page.getByTestId('silvester-btn')).toHaveCount(0);

  // 31 December: five charms wait
  await page.goto('/?debug=1&advent=2026-12-31T22:00');
  await expect(page.getByTestId('silvester-btn')).toContainText('5');
  await expect(page.getByTestId('winter-btn')).toHaveCount(0);
  await page.getByTestId('silvester-btn').click();
  await expect(page.getByTestId('svtab-gluecksbringer')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/bis Mitternacht/)).toBeVisible();
  for (const d of [1, 2, 3, 4, 5]) {
    await page.getByTestId(`charm-${d}`).click();
    await page.getByTestId('charm-claim').click();
    await page.getByTestId('charm-close').click();
  }
  await expect(page.getByTestId('charm-6')).toHaveClass(/locked/);
  await page.getByTestId('svtab-werkstatt').click();
  await expect(page.getByTestId('sv-0')).toContainText('Helfer mahlt');
  await page.evaluate(() => {
    const st = (window as unknown as W).__cc.store;
    st.state.silvester.sparks += 5_000;
    st.notify(true);
  });
  await page.getByTestId('sv-build-1').click();
  await expect(page.getByTestId('sv-1')).toContainText('Stufe');

  // 1 January (the next calendar year): same season, Neujahr with fireworks
  await page.goto('/?debug=1&advent=2027-01-01T00:10');
  await expect(page.getByTestId('silvester-btn')).toContainText('1');
  await page.getByTestId('silvester-btn').click();
  await page.getByTestId('charm-6').click();
  await page.getByTestId('charm-claim').click();
  await expect(page.getByTestId('fireworks')).toBeVisible();
  await expect(page.getByTestId('charm-close')).toContainText('Prosit Neujahr');
  await page.getByTestId('charm-close').click();
  const sv = await page.evaluate(() => (window as unknown as W).__cc.store.state.silvester);
  expect(sv.claimed).toEqual([1, 2, 3, 4, 5, 6]);
  expect(sv.season).toBe(2026);

  // Funkenmarkt: the Zündautomat
  await page.evaluate(() => {
    const st = (window as unknown as W).__cc.store;
    st.state.silvester.sparks = 100_000;
    st.notify(true);
  });
  await page.getByTestId('svtab-markt').click();
  await expect(page.getByTestId('shop-igniter')).toContainText('Stufe 0/5');
  await page.getByTestId('buy-igniter').click();
  await expect(page.getByTestId('shop-igniter')).toContainText('Stufe 1/5');
  await page.getByTestId('svtab-werkstatt').click();
  await expect(page.getByTestId('sv-igniter-0')).toContainText('1×/s');

  // 8 January: over, button still there until the 10th, then gone
  await page.goto('/?debug=1&advent=2027-01-08');
  await page.getByTestId('silvester-btn').click();
  await expect(page.getByText('Das Silvester-Event ist vorbei').first()).toBeVisible();
  await page.goto('/?debug=1&advent=2027-01-11');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForTimeout(400);
  await expect(page.getByTestId('silvester-btn')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Lieferverträge und Schatzkammer: annehmen, liefern, abholen, Bonus kaufen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1');
  await expect(page.getByTestId('money')).toBeVisible();
  type W = { __cc: { give: (n: number) => void; store: any } };
  await page.evaluate(() => {
    const w = window as unknown as W;
    w.__cc.give(1e6);
    w.__cc.store.unlock(1);
    w.__cc.store.refreshContracts();
    w.__cc.store.notify(true);
  });
  await page.getByTestId('nav-contracts').click();
  await expect(page.getByTestId('offer-0')).toBeVisible();
  await page.getByTestId('accept-0').click();
  await expect(page.getByTestId('contract-active')).toContainText('Vertrag aktiv');
  await page.evaluate(() => {
    const st = (window as unknown as W).__cc.store;
    const a = st.state.contracts.active;
    a.progress = a.target;
    a.status = 'delivered';
    st.notify(true);
  });
  const before = await page.evaluate(() => (window as unknown as W).__cc.store.state.money.toNumber());
  await page.getByTestId('contract-claim').click();
  const after = await page.evaluate(() => {
    const s = (window as unknown as W).__cc.store.state;
    return { money: s.money.toNumber(), ruf: s.contracts.ruf, delivered: s.contracts.delivered };
  });
  expect(after.ruf).toBeGreaterThanOrEqual(1);
  expect(after.delivered).toBe(1);
  expect(after.money).toBeGreaterThan(before);

  // Schatzkammer
  await page.evaluate(() => {
    const st = (window as unknown as W).__cc.store;
    st.state.prestige.crowns = 30;
    st.notify(true);
  });
  await page.keyboard.press('Escape');
  await page.getByTestId('crown-btn').click();
  await page.getByTestId('ptab-treasury').click();
  await expect(page.getByTestId('crowns-free')).toHaveText('30');
  await page.getByTestId('buy-startkapital').click();
  await expect(page.getByTestId('crowns-free')).toHaveText('26');
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  const t = await page.evaluate(() => (window as unknown as W).__cc.store.state.prestige);
  expect(t.treasury.startkapital).toBe(1);
  expect(t.spent).toBe(4);
  expect(errors).toEqual([]);
});

test('Filialen, Meisterbuch und Alle abholen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1');
  await expect(page.getByTestId('money')).toBeVisible();
  type W = { __cc: { give: (n: number) => void; store: any } };
  await page.evaluate(() => {
    const w = window as unknown as W;
    const st = w.__cc.store;
    w.__cc.give(1e22);
    st.state.prestige.crowns = 2100;
    st.state.prestige.runs = 12;
    for (let f = 1; f < 10; f++) st.unlock(f);
    st.notify(true);
  });
  await page.getByTestId('crown-btn').click();
  await page.getByTestId('ptab-filialen').click();
  await expect(page.getByTestId('filialen-panel')).toBeVisible();
  await page.getByTestId('fil-open').click();
  await expect(page.getByTestId('fil-confirm')).toContainText('Brüssel');
  await page.getByTestId('fil-confirm-ok').click();
  await expect(page.getByTestId('fil-here')).toContainText('Brüssel');
  await expect(page.getByTestId('fil-stars')).toHaveText('8');
  await page.getByTestId('star-buy-kronenpraegung').click();
  await expect(page.getByTestId('fil-stars')).toHaveText('6');
  const s = await page.evaluate(() => {
    const st = (window as unknown as W).__cc.store.state;
    return { floors: st.floors.filter((f: { unlocked: boolean }) => f.unlocked).length, crowns: st.prestige.crowns, opened: st.filialen.opened };
  });
  expect(s).toEqual({ floors: 1, crowns: 0, opened: ['stammhaus', 'bruessel'] });
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as W).__cc.store.state.filialen.ranks.kronenpraegung)).toBe(1);

  // back to the Stammhaus: it continues exactly where it paused
  await page.getByTestId('crown-btn').click();
  await page.getByTestId('ptab-filialen').click();
  await expect(page.getByTestId('fil-cities')).toContainText('Brüssel');
  await page.getByTestId('fil-switch-stammhaus').click();
  await expect(page.getByTestId('fil-switch-confirm')).toContainText('genau dort weiter');
  await page.getByTestId('fil-switch-ok').click();
  await expect(page.getByTestId('fil-here')).toContainText('Heimat');
  const back = await page.evaluate(() => {
    const st = (window as unknown as W).__cc.store.state;
    return { floors: st.floors.filter((f: { unlocked: boolean }) => f.unlocked).length, crowns: st.prestige.crowns, current: st.filialen.current };
  });
  expect(back).toEqual({ floors: 10, crowns: 2100, current: 'stammhaus' });
  await expect(page.getByTestId('fil-switch-bruessel')).toBeVisible();
  await page.keyboard.press('Escape');

  // Meisterbuch
  await page.evaluate(() => {
    const st = (window as unknown as W).__cc.store;
    const r = st.state.research;
    r.open = true;
    r.masterOpen = true;
    r.points = 20;
    st.notify(true);
  });
  await page.getByTestId('nav-research').click();
  await page.getByTestId('lab-tab-master').click();
  await page.getByTestId('master-start-edelkakao').click();
  expect(await page.evaluate(() => (window as unknown as W).__cc.store.state.research.active.id)).toBe('edelkakao');
  await page.keyboard.press('Escape');

  // milestone notice and "Alle abholen"
  await page.evaluate(() => {
    const st = (window as unknown as W).__cc.store;
    st.state.stats.liftTrips = 12000;
    st.state.stats.vanTrips = 30000;
    st.notify(true);
  });
  await expect(page.getByTestId('milestone-banner')).toBeVisible({ timeout: 5000 });
  await page.getByTestId('milestone-banner').click();
  await page.getByTestId('claim-all-achievements').click();
  const claimed = await page.evaluate(() => (window as unknown as W).__cc.store.state.goals.claimed.length);
  expect(claimed).toBeGreaterThanOrEqual(6);
  expect(errors).toEqual([]);
});

test('Manager: aktiver Manager oben, alle Fähigkeiten auf einmal; Kronen-Anzeige je Stadt', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const ids = await page.evaluate(() => {
    const cc = (window as unknown as { __cc: { store: any; give(v: number): void } }).__cc; // eslint-disable-line @typescript-eslint/no-explicit-any
    cc.give(1e12);
    for (let f = 1; f < 4; f++) cc.store.unlock(f);
    const st = cc.store.state;
    st.rewards.freeHires = 6;
    const a = cc.store.hire('floor', 'f0');
    const b = cc.store.hire('floor', 'f2');
    const c = cc.store.hire('floor');
    cc.store.hire('lift', 'lift');
    // make the manager of Etage 3 the least rare, so it would sort last
    for (const m of st.managers) m.rarity = m.id === b ? 0 : 3;
    st.stats.totalEarned = st.stats.totalEarned.add(7.63e20);
    st.prestige.runStartEarned = st.stats.totalEarned;
    st.filialen.startEarned = st.stats.totalEarned;
    cc.store.notify(true);
    return { a, b, c };
  });
  // Etage 3's manager is listed first and marked
  await page.getByTestId('nav-managers').click();
  await expect(page.getByTestId('skill-all')).toContainText('Aktivieren (3)');
  await page.keyboard.press('Escape');
  const p = await positions(page);
  await page.touchscreen.tap(p.f2badge.x, p.f2badge.y);
  await page.getByRole('button', { name: 'Wechseln' }).click();
  const first = page.locator('.mgr-card').first();
  await expect(first).toHaveAttribute('data-testid', 'mgr-current');
  await expect(first).toContainText('aktiv');
  expect(await page.locator('[data-testid=mgr-current]').count()).toBe(1);
  // all skills at once
  await page.getByTestId('skill-all').click();
  const active = await page.evaluate(() => {
    const st = (window as unknown as { __cc: { store: { state: any } } }).__cc.store.state; // eslint-disable-line @typescript-eslint/no-explicit-any
    return st.managers.filter((m: { skillActive: number }) => m.skillActive > 0).length;
  });
  expect(active).toBe(3);
  await expect(page.getByTestId('skill-all')).toBeDisabled();
  expect(ids.a).toBeTruthy();
  await page.keyboard.press('Escape');
  // crown progress shows what is still missing here, not the lifetime total
  await page.evaluate(() => {
    const cc = (window as unknown as { __cc: { store: any } }).__cc; // eslint-disable-line @typescript-eslint/no-explicit-any
    cc.store.state.prestige.runs = 3;
    cc.store.notify(true);
  });
  await page.getByTestId('crown-btn').click();
  await expect(page.getByTestId('next-crown')).toContainText('Nächste Krone in noch 10 Mio. €');
  await expect(page.getByTestId('gate-hint')).toContainText('Etage 9: 750 Kronen');
  expect(errors).toEqual([]);
});

test('Konto: Anmelden, Cloud-Spielstand, Auswahl bei zwei Ständen (Test-Server)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1&cloudfake=1');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  const panel = page.getByTestId('cloud-panel');
  await expect(panel).toHaveAttribute('data-status', 'signedOut');
  await page.getByTestId('cloud-google').click();
  await expect(panel).toHaveAttribute('data-status', 'synced');
  await expect(page.getByTestId('cloud-user')).toContainText('Testspielerin');
  await expect(page.getByTestId('cloud-user')).toContainText('über Google');
  // the cloud row holds this game
  const row = await page.evaluate(() => JSON.parse(localStorage.getItem('cocoa-crown:fakecloud')!).rows['u-google']);
  expect(JSON.parse(row.data).format).toBe('cocoa-crown-save');

  // another device has written a bigger game into the cloud meanwhile
  await page.evaluate(() => {
    type W = { __cc: { store: any } }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const store = (window as unknown as W).__cc.store;
    const s = store.state;
    const keep = { money: s.money, play: s.stats.playSeconds };
    s.money = s.money.add(1e15);
    for (let f = 1; f < 5; f++) s.floors[f].unlocked = true;
    s.stats.playSeconds = 50_000;
    const other = JSON.stringify(JSON.parse(store.exportSave()));
    s.money = keep.money;
    for (let f = 1; f < 5; f++) s.floors[f].unlocked = false;
    s.stats.playSeconds = 3000; // not a fresh game: the cloud must ask
    const server = JSON.parse(localStorage.getItem('cocoa-crown:fakecloud')!);
    server.rows['u-google'] = {
      data: other,
      summary: { app: '0.13.0', savedAt: Date.now() - 60_000, playSeconds: 50_000, city: 'Stammhaus', floors: 5, crowns: 0, stars: 0, cities: 1 },
      updatedAt: 'other-device',
    };
    localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
    store.onHidden();
  });
  await page.reload();
  await expect(page.getByTestId('cloud-conflict')).toBeVisible();
  await expect(page.getByTestId('cloud-remote')).toContainText('5 Etagen');
  await expect(page.getByTestId('cloud-local')).toContainText('1 Etage');
  await page.getByTestId('cloud-remote-pick').click();
  await expect(page.getByTestId('cloud-conflict')).toBeHidden();
  const floors = await page.evaluate(
    () => (window as unknown as { __cc: { store: { state: { floors: { unlocked: boolean }[] } } } }).__cc.store.state.floors.filter((f) => f.unlocked).length,
  );
  expect(floors).toBe(5);

  // sign out: the game stays on the device
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByTestId('cloud-signout').click();
  await expect(page.getByTestId('cloud-panel')).toHaveAttribute('data-status', 'signedOut');
  expect(errors).toEqual([]);
});

test('Schatzkammer und Stern-Boni passen auch mit Höchstrang auf ein iPhone 17 Pro (402 px)', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await open(page);
  await page.evaluate(() => {
    const st = (window as unknown as { __cc: { store: any } }).__cc.store; // eslint-disable-line @typescript-eslint/no-explicit-any
    const s = st.state;
    s.prestige.runs = 5;
    s.prestige.crowns = 226;
    s.prestige.spent = 155;
    s.prestige.treasury = { startkapital: 4, startetagen: 2, startaufzug: 2, startlager: 2, startmanager: 1, offline_zeit: 1 };
    s.stats.maxFloors = 10;
    s.filialen.stars = 3;
    s.filialen.earned = 120;
    s.filialen.ranks = { gruenderkapital: 5, lieferflotte: 5, kronenpraegung: 2 };
    st.notify(true);
  });
  const fits = (sel: string) =>
    page.evaluate((q) => {
      const list = document.querySelector(q)!;
      const box = list.getBoundingClientRect();
      const buttons = [...list.querySelectorAll('.btn')].map((b) => b.getBoundingClientRect().right);
      return { overflow: list.scrollWidth - list.clientWidth, outside: Math.max(0, ...buttons.map((r) => r - box.right)) };
    }, sel);
  await page.getByTestId('crown-btn').click();
  await page.getByTestId('ptab-treasury').click();
  expect(await fits('.treasury-list')).toEqual({ overflow: 0, outside: 0 });
  await page.getByTestId('ptab-filialen').click();
  expect(await fits('.filialen .treasury-list')).toEqual({ overflow: 0, outside: 0 });
});

test('Freunde: Discord-Name automatisch, Anfrage annehmen, Freund suchen (Test-Server)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1&cloudfake=1');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  await page.getByTestId('nav-holding').click();
  await expect(page.getByTestId('friends-signin')).toBeVisible();
  await page.getByTestId('friends-signin').getByRole('button', { name: 'Mit Discord anmelden' }).click();
  await page.getByTestId('tab-friends').click();
  await expect(page.getByTestId('friends-me')).toContainText('testspielerin');
  await expect(page.getByTestId('friends-me')).toContainText('dein Discord-Name');
  await page.keyboard.press('Escape');

  // two other players exist: Anna has asked us, Ben has not
  await page.evaluate(() => {
    const server = JSON.parse(localStorage.getItem('cocoa-crown:fakecloud')!);
    const at = new Date().toISOString();
    server.profiles['u-anna'] = { username: 'anna.b', provider: 'google', summary: { city: 'Brüssel', floors: 8, crowns: 1460, cities: 2 }, seen: at };
    server.profiles['u-ben'] = { username: 'ben_baut', provider: 'discord', summary: {}, seen: at };
    server.friendships.push({ id: 99, requester: 'u-anna', addressee: 'u-discord', status: 'pending', at });
    localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
  });
  await page.evaluate(() => (window as unknown as { __cc: { friends: () => { refresh(): Promise<void> } } }).__cc.friends().refresh());
  await expect(page.getByTestId('nav-holding').locator('.dot')).toBeVisible();
  await page.getByTestId('nav-holding').click();
  await page.getByTestId('tab-friends').click();
  await page.getByTestId('friends-accept-anna.b').click();
  await expect(page.getByTestId('friend-anna.b')).toContainText('Brüssel');
  await expect(page.getByTestId('friend-anna.b')).toContainText('8 Etagen');
  await page.getByTestId('friends-search').fill('nobody');
  await page.getByTestId('friends-send').click();
  await expect(page.getByTestId('friends-notice')).toContainText('Niemand heißt');
  await page.getByTestId('friends-search').fill('Ben_Baut');
  await page.getByTestId('friends-send').click();
  await expect(page.getByTestId('friends-notice')).toContainText('Anfrage an ben_baut gesendet');
  await expect(page.getByTestId('friends-outgoing-ben_baut')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('nav-holding').locator('.dot')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Holding: gründen, Freund einladen, Rollen, verlassen (Test-Server)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1&cloudfake=1');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  // signed in with Discord, two friends: Anna (free) and Ben (already in another holding)
  await page.evaluate(() => {
    const at = new Date().toISOString();
    const server = {
      rows: {}, session: { id: 'u-discord', name: 'Testspielerin', provider: 'discord' }, clock: Date.now(), calls: [], failNext: 0, nextId: 50,
      discord: { 'u-discord': 'testspielerin' },
      profiles: {
        'u-anna': { username: 'anna.b', provider: 'google', summary: { city: 'Brüssel', floors: 8, crowns: 1460, cities: 2 }, seen: at },
        'u-ben': { username: 'ben_baut', provider: 'discord', summary: {}, seen: at },
      },
      friendships: [
        { id: 1, requester: 'u-anna', addressee: 'u-discord', status: 'accepted', at },
        { id: 2, requester: 'u-ben', addressee: 'u-discord', status: 'accepted', at },
      ],
      holdings: [{ id: 'h-1', name: 'Bens Bande', at, members: [{ user: 'u-ben', role: 'gruender', at }], invites: [{ user: 'u-discord', by: 'u-ben', at }] }],
    };
    localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
    localStorage.setItem('cocoa-crown:auth', 'fake-session');
    (window as unknown as { __cc: { store: { onHidden(): void } } }).__cc.store.onHidden();
  });
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  await expect(page.getByTestId('nav-holding').locator('.dot')).toBeVisible(); // Ben's invitation
  await page.getByTestId('nav-holding').click();
  await expect(page.getByTestId('holding-invite-from-Bens Bande')).toBeVisible();
  await page.getByTestId('holding-found-input').fill('  Kakao   & Co. ');
  await page.getByTestId('holding-found').click();
  await expect(page.getByTestId('holding-name')).toHaveText('Kakao & Co.');
  await expect(page.getByTestId('holding-member-testspielerin')).toContainText('Gründer');
  // Ben is in a holding: only Anna can be invited
  await expect(page.getByTestId('holding-invite-ben_baut')).toHaveCount(0);
  await page.getByTestId('holding-invite-anna.b').click();
  await expect(page.getByTestId('holding-invited-anna.b')).toBeVisible();
  // Anna accepts on her device
  await page.evaluate(() => {
    const server = JSON.parse(localStorage.getItem('cocoa-crown:fakecloud')!);
    const h = server.holdings.find((x: { name: string }) => x.name === 'Kakao & Co.');
    h.invites = [];
    h.members.push({ user: 'u-anna', role: 'mitglied', at: new Date().toISOString() });
    localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
  });
  await page.evaluate(() => (window as unknown as { __cc: { friends: () => { refresh(): Promise<void> } } }).__cc.friends().refresh());
  await expect(page.getByTestId('holding-member-anna.b')).toContainText('Brüssel');
  await page.getByTestId('holding-member-anna.b').locator('.member-main').click();
  await page.getByTestId('holding-vize-anna.b').click();
  await expect(page.getByTestId('holding-member-anna.b')).toContainText('Vize');
  await expect(page.getByTestId('holding-notice')).toContainText('anna.b ist jetzt Vize');
  // leaving hands the holding to Anna
  await page.getByTestId('holding-leave').click();
  await page.getByTestId('holding-leave').click();
  await expect(page.getByTestId('holding-notice')).toContainText('anna.b leitet sie jetzt');
  await expect(page.getByTestId('holding-found')).toBeVisible();
  const anna = await page.evaluate(() => JSON.parse(localStorage.getItem('cocoa-crown:fakecloud')!).holdings.find((x: { name: string }) => x.name === 'Kakao & Co.').members);
  expect(anna).toEqual([expect.objectContaining({ user: 'u-anna', role: 'gruender' })]);
  expect(errors).toEqual([]);
});

test('Holding-Stufen: beitragen mit Anteilen und Manager, Stufe 1, Bonus wirkt (Test-Server)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1&cloudfake=1');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  await page.evaluate(() => {
    type W = { __cc: { store: any; give(v: number): void } }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const cc = (window as unknown as W).__cc;
    const at = new Date().toISOString();
    const server = {
      rows: {}, session: { id: 'u-discord', name: 'T', provider: 'discord' }, clock: Date.now(), calls: [], failNext: 0, nextId: 50,
      discord: { 'u-discord': 'testspielerin' },
      profiles: { 'u-discord': { username: 'testspielerin', provider: 'discord', summary: {}, seen: at } },
      friendships: [],
      holdings: [{ id: 'h-1', name: 'Kakao AG', at, members: [{ user: 'u-discord', role: 'gruender', at }], invites: [], levels: {}, progress: {}, gifts: [] }],
    };
    localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
    localStorage.setItem('cocoa-crown:auth', 'fake-session');
    const s = cc.store.state;
    s.stats.records.bestIncome = 1000; // 1 share = 60.000 €
    cc.give(1e7);
    s.rewards.freeHires = 1;
    cc.store.hire('floor', 'f0');
    s.managers[0].rarity = 3; // legendary: 8 points
    cc.store.onHidden();
  });
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  await page.getByTestId('nav-holding').click();
  await expect(page.getByTestId('stage-produktion')).toContainText('Stufe 0/10');
  await page.getByTestId('stage-give-produktion').click();
  await expect(page.getByTestId('give-produktion-anteile')).toContainText('1 Anteil = 60.000 €');
  const before = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { money: { toNumber(): number } } } } }).__cc.store.state.money.toNumber());
  await page.getByTestId('give-max-produktion-anteile').click();
  await expect(page.getByTestId('holding-notice')).toContainText('60 Anteile für Produktion');
  const after = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { money: { toNumber(): number } } } } }).__cc.store.state.money.toNumber());
  expect(before - after).toBeGreaterThanOrEqual(60 * 60_000); // money also grows while the game runs
  expect(before - after).toBeLessThan(60 * 60_000 + 1e6);
  // hand over the manager: stage 1 complete
  const mid = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { managers: { id: string }[] } } } }).__cc.store.state.managers[0].id);
  await page.getByTestId(`give-manager-${mid}`).click();
  await page.getByTestId(`give-manager-${mid}`).click();
  await expect(page.getByTestId('holding-notice')).toContainText('Stufe 1 erreicht, +2 % Produktionstempo für alle');
  await expect(page.getByTestId('stage-produktion')).toContainText('Stufe 1/10');
  await expect(page.getByTestId('holding-bonus')).toContainText('+2 % Produktionstempo');
  await expect(page.getByTestId('holding-totals')).toContainText('testspielerin');
  const state = await page.evaluate(() => {
    const s = (window as unknown as { __cc: { store: { state: any } } }).__cc.store.state; // eslint-disable-line @typescript-eslint/no-explicit-any
    return { managers: s.managers.length, levels: s.holding.levels, name: s.holding.name };
  });
  expect(state).toEqual({ managers: 0, levels: { produktion: 1 }, name: 'Kakao AG' });
  expect(errors).toEqual([]);
});

test('Datenschutz: ohne Anmeldung nur Anfragen an die eigene Adresse; Rechtliches erreichbar', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['http:', 'https:'].includes(u.protocol)) return;
    if (u.origin !== 'http://localhost:4173') foreign.push(r.url());
  });
  await open(page);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByTestId('signin-notice')).toContainText('Datenschutzerklärung');
  await expect(page.getByTestId('signin-notice').getByRole('link', { name: 'Datenschutzerklärung' })).toHaveAttribute('href', 'datenschutz.html');
  const links = page.getByTestId('legal-links');
  await expect(links.getByRole('link', { name: 'Datenschutz' })).toHaveAttribute('href', 'datenschutz.html');
  await expect(links.getByRole('link', { name: 'Impressum' })).toHaveAttribute('href', 'impressum.html');
  await links.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/legal-settings.png', fullPage: false });

  for (const [path, title] of [
    ['/datenschutz.html', 'Datenschutzerklärung'],
    ['/impressum.html', 'Impressum'],
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.getByRole('link', { name: '‹ Zurück zum Spiel' })).toBeVisible();
  }
  await page.goto('/datenschutz.html');
  await page.screenshot({ path: 'test-results/legal-datenschutz.png', fullPage: false });
  expect(foreign).toEqual([]);
});

test('Konto: Daten herunterladen und Konto löschen samt Spielstand auf dem Gerät (Test-Server)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1&cloudfake=1');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByTestId('cloud-google').click();
  const panel = page.getByTestId('cloud-panel');
  await expect(panel).toHaveAttribute('data-status', 'synced');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('account-export').click()]);
  expect(download.suggestedFilename()).toMatch(/^cocoa-crown-meine-daten-\d{4}-\d{2}-\d{2}\.json$/);
  const exported = JSON.parse(await (await import('node:fs/promises')).readFile((await download.path())!, 'utf8'));
  expect(exported.konto.id).toBe('u-google');
  expect(exported.cloud_spielstand.daten).toContain('cocoa-crown-save');

  // some progress that the local reset must remove
  await page.evaluate(() => {
    const s = (window as unknown as { __cc: { store: { state: { stats: { playSeconds: number } } } } }).__cc.store.state;
    s.stats.playSeconds = 99_999;
  });
  await page.getByTestId('account-delete-open').click();
  const box = page.getByTestId('account-delete');
  await expect(box).toContainText('Konto endgültig löschen?');
  await expect(box).toContainText('Google-Konto selbst bleibt bestehen');
  await page.getByTestId('account-delete-local').check();
  await page.screenshot({ path: 'test-results/account-delete.png', fullPage: false });
  await page.getByTestId('account-delete-confirm').click();
  await expect(panel).toHaveAttribute('data-status', 'signedOut');
  const server = await page.evaluate(() => JSON.parse(localStorage.getItem('cocoa-crown:fakecloud')!));
  expect(server.rows['u-google']).toBeUndefined();
  expect(server.session).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('cocoa-crown:auth'))).toBeNull();
  const play = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { stats: { playSeconds: number } } } } }).__cc.store.state.stats.playSeconds);
  expect(play).toBeLessThan(100);
  expect(errors).toEqual([]);
});

test('Freunde: Geschenk abholen und starten, Fabrik besuchen, Daumen und Boost schenken (Test-Server)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1&cloudfake=1');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  await page.getByTestId('nav-holding').click();
  await page.getByTestId('friends-signin').getByRole('button', { name: 'Mit Discord anmelden' }).click();
  await page.getByTestId('tab-friends').click();
  await expect(page.getByTestId('friends-me')).toContainText('testspielerin');
  await page.keyboard.press('Escape');

  // Anna is a friend, has a Schaufenster, and left a gift and a thumb today
  await page.evaluate(() => {
    const server = JSON.parse(localStorage.getItem('cocoa-crown:fakecloud')!);
    const at = new Date(server.clock).toISOString();
    const day = at.slice(0, 10);
    server.profiles['u-anna'] = {
      username: 'anna.b',
      provider: 'google',
      summary: { city: 'Brüssel', floors: 3, crowns: 1460, stars: 4, playSeconds: 90_000, cities: 2 },
      seen: at,
      showcase: {
        v: 1,
        city: 'bruessel',
        cities: ['stammhaus', 'bruessel'],
        floors: [
          { level: 120, manager: { name: 'Clara Hoffmann', category: 'floor', rarity: 2, hair: 1 } },
          { level: 80, manager: null },
          { level: 40, manager: { name: 'Jonas Brandt', category: 'floor', rarity: 3, hair: 0 } },
        ],
        lift: { level: 60, manager: { name: 'Paul Weber', category: 'lift', rarity: 1, hair: 0 } },
        ship: { level: 55, manager: null },
      },
    };
    server.friendships.push({ id: 77, requester: 'u-anna', addressee: 'u-discord', status: 'accepted', at });
    server.gifts.push({ sender: 'u-anna', recipient: 'u-discord', day, at: server.clock, claimed: null });
    server.likes.push({ liker: 'u-anna', owner: 'u-discord', day, at: server.clock });
    localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
  });
  await page.evaluate(() => (window as unknown as { __cc: { friends: () => { refresh(): Promise<void> } } }).__cc.friends().refresh());
  await expect(page.getByTestId('nav-holding').locator('.dot')).toBeVisible();
  await page.getByTestId('nav-holding').click();
  await page.getByTestId('tab-friends').click();

  const box = page.getByTestId('gift-box');
  await expect(box).toContainText('Ein Geschenk von anna.b');
  await expect(page.getByTestId('gift-likes')).toContainText('anna.b');
  await expect(page.getByTestId('gift-stock')).toHaveText('Geschenk-Boosts: 0');
  await page.getByTestId('gift-claim').click();
  await expect(page.getByTestId('gift-stock')).toHaveText('Geschenk-Boosts: 1');
  await expect(box).not.toContainText('Ein Geschenk von');
  await page.screenshot({ path: 'test-results/friends-gifts.png' });
  await page.getByTestId('gift-start').click();
  await expect(page.getByTestId('gift-stock')).toHaveText('Geschenk-Boosts: 0');
  await expect(box).toContainText('läuft noch');
  await expect(page.getByTestId('boost-gift')).toContainText('Geschenk ×2');

  await page.getByTestId('friend-visit-anna.b').click();
  const visit = page.getByTestId('visit');
  await expect(visit).toContainText('anna.b');
  await expect(visit).toContainText('Brüssel');
  await expect(page.getByTestId('visit-stations')).toContainText('Etage 3: Schokoladentafeln');
  await expect(page.getByTestId('visit-stations')).toContainText('Level 120');
  await expect(page.getByTestId('visit-stations')).toContainText('Clara Hoffmann');
  await expect(page.getByTestId('visit-cities')).toContainText('Stammhaus');
  await page.getByTestId('visit-like').click();
  await expect(page.getByTestId('visit-like')).toHaveText(/Daumen dagelassen/);
  await expect(page.getByTestId('visit-like')).toBeDisabled();
  await expect(page.getByTestId('visit-likes')).toContainText('Heute 1 Daumen hoch');
  await page.getByTestId('visit-gift').click();
  await expect(page.getByTestId('visit-gift')).toHaveText(/Heute beschenkt/);
  await page.screenshot({ path: 'test-results/friends-visit.png', fullPage: false });
  await page.getByTestId('visit-back').click();
  await expect(page.getByTestId('friend-gift-anna.b')).toBeDisabled();
  await expect(page.getByTestId('friend-gift-anna.b')).toContainText('Beschenkt');

  const server = await page.evaluate(() => JSON.parse(localStorage.getItem('cocoa-crown:fakecloud')!));
  expect(server.gifts.filter((g: { sender: string; recipient: string }) => g.sender === 'u-discord' && g.recipient === 'u-anna')).toHaveLength(1);
  expect(server.likes.filter((l: { liker: string }) => l.liker === 'u-discord')).toHaveLength(1);
  // the own Schaufenster went to the server with the refresh
  expect(server.profiles['u-discord'].showcase).toMatchObject({ v: 1, city: 'stammhaus' });
  expect(errors).toEqual([]);
});

test('Patch Notes: nicht für neue Spieler, einmal nach einem Update, jederzeit in den Einstellungen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await expect(page.getByTestId('patch-notes')).toHaveCount(0);
  const version = await page.evaluate(() => localStorage.getItem('cocoa-crown:patchnotes'));
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);

  // the device last showed 0.20.0: after the update it explains what came since (at most three versions)
  await page.evaluate(() => localStorage.setItem('cocoa-crown:patchnotes', '0.20.0'));
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  if (await page.getByTestId('offline-dialog').isVisible()) await page.getByTestId('collect').click();
  const dlg = page.getByTestId('patch-notes');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText(`Neu in Version ${version}`);
  await expect(page.getByTestId('patch-0.21.1')).toContainText('Kontor-Kasse');
  await expect(page.getByTestId('patch-0.21.0')).toContainText('Hafen-Kontor');
  await expect(page.getByTestId('patch-0.20.0')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/patch-notes.png' });
  await page.getByTestId('patch-notes-close').click();
  await expect(dlg).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('cocoa-crown:patchnotes'))).toBe(version);

  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('patch-notes')).toHaveCount(0);

  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByTestId('whats-new').click();
  await expect(page.getByTestId('patch-notes')).toContainText('Die letzten Updates');
  await expect(page.getByTestId('patch-0.16.0')).toBeVisible();
  await page.getByTestId('patch-notes-close').click();
  await expect(page.getByTestId('patch-notes')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Holding-Woche: Rezeptpunkte geben, Bronze und Silber abholen, Pinnwand (Test-Server)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?debug=1&cloudfake=1');
  await expect(page.getByTestId('money')).toBeVisible();
  await page.waitForFunction(() => !!(window as unknown as { __cc?: unknown }).__cc);
  // signed in with a holding of one member, in the week of 7 December (Rezeptpunkte)
  await page.evaluate(() => {
    const at = new Date(Date.UTC(2026, 11, 8, 9)).toISOString();
    const server = {
      rows: {},
      session: { id: 'u-discord', name: 'Testspielerin', provider: 'discord' },
      clock: Date.UTC(2026, 11, 8, 12),
      failNext: 0,
      calls: [],
      profiles: { 'u-discord': { username: 'testspielerin', provider: 'discord', summary: {}, seen: at } },
      friendships: [],
      discord: {},
      holdings: [{ id: 'h-1', name: 'Kakao & Co.', at, members: [{ user: 'u-discord', role: 'gruender', at }], invites: [] }],
      gifts: [],
      likes: [],
      weekClaims: [],
    };
    localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
    localStorage.setItem('cocoa-crown:auth', 'fake-session');
    const st = (window as unknown as { __cc: { store: { state: { research: { points: number } }; onHidden(): void } } }).__cc.store;
    st.state.research.points = 2000;
    st.onHidden();
  });
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  await page.getByTestId('nav-holding').click();
  const card = page.getByTestId('week-card');
  await expect(card).toContainText('Wochenziel: Rezeptpunkte');
  await expect(card).toContainText('nächste Woche Anteile');
  await expect(page.getByTestId('week-progress')).toContainText('0 / 1.800 Rezeptpunkte');
  await expect(page.getByTestId('week-tier-1')).toContainText('240');
  await expect(page.getByTestId('week-tier-3')).toContainText('1 Manager + 1 Bohne + 1 Boost');
  await page.getByTestId('week-give').click();
  // the daily limit (800) caps the gift
  await page.getByTestId('give-max-woche-rezeptpunkte').click();
  await expect(page.getByTestId('week-progress')).toContainText('800 / 1.800 Rezeptpunkte');
  await expect(page.getByTestId('holding-panel')).toContainText('Silber erreicht!');
  await expect(page.getByTestId('nav-holding').locator('.dot')).toBeVisible();
  await page.screenshot({ path: 'test-results/holding-week.png' });
  const before = await page.evaluate(() => {
    const s = (window as unknown as { __cc: { store: { state: { research: { points: number }; rewards: Record<string, number> } } } }).__cc.store.state;
    return { points: s.research.points, ...s.rewards };
  });
  expect(before.points).toBe(1200);
  await page.getByTestId('week-claim').click();
  await expect(page.getByTestId('week-claim')).toHaveCount(0);
  await expect(page.getByTestId('holding-panel')).toContainText('Wochenbelohnung: 1 Goldene Bohne, 2 Geschenk-Boosts.');
  const after = await page.evaluate(() => (window as unknown as { __cc: { store: { state: { rewards: Record<string, number> } } } }).__cc.store.state.rewards);
  expect(after.goldenBeans - before.goldenBeans).toBe(1);
  expect(after.giftBoosts - before.giftBoosts).toBe(2);

  await page.getByTestId('pin-open').click();
  await page.getByTestId('pin-say-3').click();
  await expect(page.getByTestId('pinnwand')).toContainText('testspielerin');
  await expect(page.getByTestId('pinnwand')).toContainText('Auf geht’s, Wochenziel!');
  await expect(page.getByTestId('holding-log')).toContainText('fürs Wochenziel');
  await page.getByTestId('pinnwand').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/holding-pinnwand.png' });
  expect(errors).toEqual([]);
});

test('Hafen-Kontor: nach dem Markenverkauf, Begrüßung, Etage im Kontor, eigene Manager, Rohstoffbonus, Rückweg', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  type K = { floors: { level: number; running: boolean; progress: number; buffer: { toNumber(): number } }[]; managers: unknown[]; delivered: unknown };
  type St = {
    state: { prestige: { runs: number; bestFloor5: number | null }; kontor: K; kontorInfo: { seen: boolean }; money: { add(v: number): unknown }; managers: unknown[] };
    shownWerk: string;
    notify(f: boolean): void;
    persist(now: boolean): void;
  };
  const store = () => page.evaluate(() => {
    const st = (window as unknown as { __cc: { store: St } }).__cc.store;
    const k = st.state.kontor;
    return { werk: st.shownWerk, level: k.floors[0].level, running: k.floors[0].running || k.floors[0].progress > 0 || k.floors[0].buffer.toNumber() > 0, kontorManagers: k.managers.length, managers: st.state.managers.length, seen: st.state.kontorInfo.seen };
  });
  await open(page);
  await expect(page.getByTestId('werk-btn')).toHaveCount(0);

  // a brand sale is possible: the Kontor shows itself, still locked
  await page.evaluate(() => {
    const st = (window as unknown as { __cc: { store: St } }).__cc.store;
    st.state.prestige.bestFloor5 = 600;
    st.notify(true);
  });
  await page.getByTestId('werk-btn').click();
  await expect(page.getByText('Das Hafen-Kontor öffnet nach deinem ersten Markenverkauf.')).toBeVisible();
  expect((await store()).werk).toBe('manufaktur');

  // after the first sale: welcome by the Kontorvorsteherin
  await page.evaluate(() => {
    const st = (window as unknown as { __cc: { store: St } }).__cc.store;
    st.state.prestige.runs = 1;
    st.notify(true);
  });
  await expect(page.getByTestId('werk-btn')).toContainText('Kontor');
  await page.getByTestId('werk-btn').click();
  await expect(page.getByTestId('kontor-intro')).toBeVisible();
  await page.getByTestId('kontor-intro-ok').click();
  await expect(page.getByTestId('kontor-intro')).toHaveCount(0);
  expect(await store()).toMatchObject({ werk: 'kontor', seen: true });
  await expect(page.getByTestId('werk-btn')).toContainText('Manufaktur');
  await expect(page.getByTestId('rohstoff-chip')).toContainText('0 %');
  await expect(page.locator('.flow-chip').nth(1)).toContainText('Winde');
  await page.waitForTimeout(800);

  // the scene is the Kontor's: a tap starts its first floor
  let p = await positions(page);
  await page.touchscreen.tap(p.f0.x, p.f0.y);
  await page.waitForTimeout(600);
  expect((await store()).running).toBe(true);

  // the Kontor pays with its own Kontor-Kasse (Taler, 0.21.1): the Manufaktur's money does not count
  await expect(page.getByTestId('money')).toContainText('Taler');
  await page.evaluate(() => {
    (window as unknown as { __cc: { give(v: number): void } }).__cc.give(1e9);
    const st = (window as unknown as { __cc: { store: St } }).__cc.store;
    const k = st.state.kontor as unknown as { taler: { add(v: number): unknown } };
    k.taler = k.taler.add(100_000);
    st.notify(true);
  });
  p = await positions(page);
  await page.touchscreen.tap(p.f0badge.x, p.f0badge.y);
  await expect(page.locator('.sheet')).toContainText('Rohkakao-Säcke');
  await page.getByTestId('buy').click();
  expect((await store()).level).toBe(2);
  await page.locator('.sheet .close, .sheet [aria-label="Schließen"]').first().click();

  // Kontor managers are its own
  await page.getByTestId('nav-managers').click();
  await expect(page.locator('.sheet')).toContainText('Kontor-Manager');
  await page.getByTestId('hire').click();
  await expect(page.getByTestId('hire-reveal')).toContainText('Anlandung');
  await page.getByTestId('hire-reveal').locator('button').click();
  expect(await store()).toMatchObject({ kontorManagers: 1, managers: 0 });
  await page.locator('.sheet .close, .sheet [aria-label="Schließen"]').first().click();

  // Rohstoffbonus
  await page.evaluate(() => {
    const st = (window as unknown as { __cc: { store: St } }).__cc.store;
    const k = st.state.kontor as unknown as { delivered: { add(v: number): unknown } };
    k.delivered = k.delivered.add(150_000);
    st.notify(true);
  });
  await expect(page.getByTestId('rohstoff-chip')).toContainText('+30 %');
  await page.getByTestId('rohstoff-chip').click();
  await expect(page.getByTestId('rohstoff-level')).toContainText('Stufe 2');
  await page.locator('.sheet .close, .sheet [aria-label="Schließen"]').first().click();

  // after reloading the game opens in the Manufaktur, the Kontor is kept
  await page.evaluate(() => (window as unknown as { __cc: { store: St } }).__cc.store.persist(true));
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  if (await page.getByTestId('offline-dialog').isVisible()) await page.getByTestId('collect').click();
  expect(await store()).toMatchObject({ werk: 'manufaktur', level: 2, kontorManagers: 1, seen: true });
  await page.getByTestId('werk-btn').click();
  await expect(page.getByTestId('kontor-intro')).toHaveCount(0);
  expect((await store()).werk).toBe('kontor');
  await page.getByTestId('werk-btn').click();
  expect((await store()).werk).toBe('manufaktur');
  await expect(page.getByTestId('rohstoff-chip')).toHaveCount(0);
  expect(errors).toEqual([]);
});
