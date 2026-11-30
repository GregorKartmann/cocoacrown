// Screenshots of 0.14.0: nav with Freunde, friends sheet (signed out, name choice, list) with the fake server.
import { chromium } from '@playwright/test';
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(url);
await page.waitForSelector('[data-testid=money]');
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/f0-nav.png` });
await page.click('[data-testid=nav-friends]');
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/f1-signed-out.png` });
await page.keyboard.press('Escape');
// a Google player without a name yet
await page.evaluate(() => {
  const now = Date.now();
  const iso = (ago) => new Date(now - ago).toISOString();
  const server = {
    rows: {}, session: { id: 'u-google', name: 'Gregor', provider: 'google' }, clock: now, calls: [], failNext: 0, nextId: 10,
    discord: { 'u-discord': 'testspielerin' },
    profiles: {
      'u-anna': { username: 'anna.b', provider: 'google', summary: { city: 'Brüssel', cities: 2, floors: 8, crowns: 1460, stars: 9, playSeconds: 140000 }, seen: iso(3 * 60_000) },
      'u-ben': { username: 'ben_baut', provider: 'discord', summary: { city: 'Stammhaus', cities: 1, floors: 5, crowns: 85, stars: 0, playSeconds: 21000 }, seen: iso(26 * 3600_000) },
      'u-dora': { username: 'dora', provider: 'discord', summary: {}, seen: iso(60_000) },
      'u-emil': { username: 'emil.k', provider: 'google', summary: {}, seen: iso(60_000) },
    },
    friendships: [
      { id: 1, requester: 'u-anna', addressee: 'u-google', status: 'accepted', at: iso(86400_000) },
      { id: 2, requester: 'u-google', addressee: 'u-ben', status: 'accepted', at: iso(86400_000) },
      { id: 3, requester: 'u-dora', addressee: 'u-google', status: 'pending', at: iso(600_000) },
      { id: 4, requester: 'u-google', addressee: 'u-emil', status: 'pending', at: iso(600_000) },
    ],
  };
  localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
  localStorage.setItem('cocoa-crown:auth', 'fake-session');
  window.__cc.store.onHidden();
});
await page.reload();
await page.waitForSelector('[data-testid=money]');
await page.waitForTimeout(1200);
await page.click('[data-testid=nav-friends]');
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/f2-choose-name.png` });
await page.fill('[data-testid=friends-name-input]', 'schokobaron');
await page.click('[data-testid=friends-name-save]');
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/f3-list.png` });
await page.fill('[data-testid=friends-search]', 'unbekannt');
await page.click('[data-testid=friends-send]');
await page.waitForTimeout(600);
await page.evaluate(() => document.querySelector('.sheet-body')?.scrollTo(0, 9999));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/f4-bottom.png` });
console.log(JSON.stringify(errs));
await browser.close();
