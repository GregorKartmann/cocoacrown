// Screenshots of 0.15.0: holding tab before founding (with an invitation) and with members (fake server).
import { chromium } from '@playwright/test';
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push(e.message));
const seed = async (withHolding) => {
  await page.evaluate((withHolding) => {
    const now = Date.now();
    const iso = (ago) => new Date(now - ago).toISOString();
    const p = (username, provider, summary, ago) => ({ username, provider, summary, seen: iso(ago) });
    const server = {
      rows: {}, session: { id: 'u-discord', name: 'Gregor', provider: 'discord' }, clock: now, calls: [], failNext: 0, nextId: 80,
      discord: { 'u-discord': 'gregor_k' },
      profiles: {
        'u-discord': p('gregor_k', 'discord', { city: 'Zürich', cities: 3, floors: 10, crowns: 2310, stars: 24, playSeconds: 260000 }, 0),
        'u-anna': p('anna.b', 'google', { city: 'Brüssel', cities: 2, floors: 8, crowns: 1460, stars: 9, playSeconds: 140000 }, 3 * 60_000),
        'u-ben': p('ben_baut', 'discord', { city: 'Stammhaus', cities: 1, floors: 5, crowns: 85, playSeconds: 21000 }, 26 * 3600_000),
        'u-cara': p('cara', 'discord', { city: 'Stammhaus', cities: 1, floors: 7, crowns: 410, playSeconds: 52000 }, 2 * 3600_000),
        'u-dora': p('dora', 'discord', {}, 60_000),
        'u-emil': p('emil.k', 'google', { city: 'Stammhaus', floors: 3, crowns: 0, cities: 1, playSeconds: 3000 }, 60_000),
      },
      friendships: ['u-anna', 'u-ben', 'u-cara', 'u-dora', 'u-emil'].map((u, i) => ({ id: i + 1, requester: u, addressee: 'u-discord', status: 'accepted', at: iso(86400_000) })),
      holdings: withHolding
        ? [{ id: 'h-1', name: 'Kakao & Co.', at: iso(5 * 86400_000), members: [
            { user: 'u-discord', role: 'gruender', at: iso(5 * 86400_000) },
            { user: 'u-anna', role: 'vize', at: iso(4 * 86400_000) },
            { user: 'u-ben', role: 'mitglied', at: iso(3 * 86400_000) },
            { user: 'u-cara', role: 'mitglied', at: iso(2 * 86400_000) },
          ], invites: [{ user: 'u-emil', by: 'u-discord', at: iso(3600_000) }] }]
        : [{ id: 'h-2', name: 'Süße Werke', at: iso(86400_000), members: [{ user: 'u-anna', role: 'gruender', at: iso(86400_000) }, { user: 'u-ben', role: 'mitglied', at: iso(86400_000) }], invites: [{ user: 'u-discord', by: 'u-anna', at: iso(600_000) }] }],
    };
    localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
    localStorage.setItem('cocoa-crown:auth', 'fake-session');
    window.__cc.store.onHidden();
  }, withHolding);
  await page.reload();
  await page.waitForSelector('[data-testid=money]');
  await page.waitForTimeout(1200);
  await page.click('[data-testid=nav-holding]');
  await page.waitForTimeout(1000);
};
await page.goto(url);
await page.waitForSelector('[data-testid=money]');
await page.waitForTimeout(800);
await seed(false);
await page.screenshot({ path: `${out}/h1-found.png` });
await seed(true);
await page.screenshot({ path: `${out}/h2-holding.png` });
await page.click('[data-testid=holding-member-anna\\.b] .member-main');
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('[data-testid="holding-member-anna.b"]')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/h3-members.png` });
await page.evaluate(() => document.querySelector('.sheet-body')?.scrollTo(0, 9999));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/h4-invite.png` });
console.log(JSON.stringify(errs));
await browser.close();
