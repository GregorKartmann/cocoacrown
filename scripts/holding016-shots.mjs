// Screenshots of 0.16.0: holding stages, giving, gifts (fake server, needs `vite preview`).
import { chromium } from '@playwright/test';
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(url);
await page.waitForSelector('[data-testid=money]');
await page.waitForTimeout(800);
await page.evaluate(() => {
  const now = Date.now();
  const iso = (ago) => new Date(now - ago).toISOString();
  const p = (username, provider, summary, ago) => ({ username, provider, summary, seen: iso(ago) });
  const gift = (user, category, resource, amount, ago) => ({ user, category, resource, amount, at: now - ago });
  const server = {
    rows: {}, session: { id: 'u-discord', name: 'Gregor', provider: 'discord' }, clock: now, calls: [], failNext: 0, nextId: 80,
    discord: { 'u-discord': 'gregor_k' },
    profiles: {
      'u-discord': p('gregor_k', 'discord', { city: 'Zürich', cities: 3, floors: 10, crowns: 2310, stars: 24, playSeconds: 260000 }, 0),
      'u-anna': p('anna.b', 'google', { city: 'Brüssel', cities: 2, floors: 8, crowns: 1460, stars: 9, playSeconds: 140000 }, 3 * 60_000),
      'u-ben': p('ben_baut', 'discord', { city: 'Stammhaus', cities: 1, floors: 5, crowns: 85, playSeconds: 21000 }, 26 * 3600_000),
    },
    friendships: [],
    holdings: [{
      id: 'h-1', name: 'Kakao & Co.', at: iso(9 * 86400_000),
      members: [
        { user: 'u-discord', role: 'gruender', at: iso(9 * 86400_000) },
        { user: 'u-anna', role: 'vize', at: iso(8 * 86400_000) },
        { user: 'u-ben', role: 'mitglied', at: iso(7 * 86400_000) },
      ],
      invites: [],
      levels: { produktion: 3, logistik: 2, vertrieb: 1 },
      progress: { produktion: { anteile: 150, manager: 5 }, logistik: { anteile: 40 }, vertrieb: { anteile: 95, kronen: 12 }, forschung: { rezeptpunkte: 22 } },
      gifts: [
        gift('u-anna', 'produktion', 'anteile', 120, 5 * 86400_000), gift('u-ben', 'produktion', 'manager', 6, 4 * 86400_000),
        gift('u-discord', 'logistik', 'anteile', 300, 3 * 86400_000), gift('u-anna', 'vertrieb', 'kronen', 50, 2 * 86400_000),
        gift('u-discord', 'forschung', 'rezeptpunkte', 22, 3 * 3600_000), gift('u-ben', 'produktion', 'anteile', 60, 40 * 60_000),
        gift('u-anna', 'produktion', 'manager', 5, 12 * 60_000),
      ],
    }],
  };
  localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
  localStorage.setItem('cocoa-crown:auth', 'fake-session');
  const cc = window.__cc;
  const s = cc.store.state;
  s.stats.records.bestIncome = 4.2e6;
  cc.give(9e9);
  s.research.points = 340;
  s.rewards.goldenBeans = 2;
  s.rewards.freeHires = 3;
  cc.store.hire('floor', 'f0');
  cc.store.hire('floor');
  cc.store.hire('lift', 'lift');
  cc.store.onHidden();
});
await page.reload();
await page.waitForSelector('[data-testid=money]');
await page.waitForTimeout(1200);
await page.click('[data-testid=nav-holding]');
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}/s1-head.png` });
await page.evaluate(() => document.querySelector('[data-testid=stage-produktion]')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/s2-stages.png` });
await page.click('[data-testid=stage-give-produktion]');
await page.waitForTimeout(400);
await page.evaluate(() => document.querySelector('[data-testid=stage-produktion]')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/s3-give.png` });
await page.click('[data-testid=stage-give-produktion]');
await page.evaluate(() => document.querySelector('[data-testid=holding-totals]')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/s4-gifts.png` });
// nav icon
await page.keyboard.press('Escape');
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/s0-nav.png` });
console.log(JSON.stringify(errs));
await browser.close();
