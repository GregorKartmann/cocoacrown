// Screenshots of 0.13.0: account panel signed out / signed in and the conflict dialog (fake server, needs `vite preview`).
import { chromium } from '@playwright/test';
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(url);
await page.waitForSelector('[data-testid=money]');
await page.waitForTimeout(900);
const openSettings = async () => {
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('[data-testid=cloud-panel]')?.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
};
await openSettings();
await page.screenshot({ path: `${out}/k1-signed-out.png` });
await page.getByTestId('cloud-discord').click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/k2-signed-in.png` });
await page.keyboard.press('Escape');
await page.evaluate(() => {
  const store = window.__cc.store;
  const s = store.state;
  for (let f = 1; f < 7; f++) s.floors[f].unlocked = true;
  s.prestige.crowns = 820;
  s.stats.playSeconds = 90_000;
  const other = JSON.stringify(JSON.parse(store.exportSave()));
  for (let f = 1; f < 7; f++) s.floors[f].unlocked = false;
  s.prestige.crowns = 0;
  s.stats.playSeconds = 5400;
  const server = JSON.parse(localStorage.getItem('cocoa-crown:fakecloud'));
  server.rows['u-discord'] = {
    data: other,
    summary: { app: '0.13.0', savedAt: Date.now() - 3 * 3600_000, playSeconds: 90_000, city: 'Brüssel', floors: 7, crowns: 820, stars: 8, cities: 2 },
    updatedAt: 'other-device',
  };
  localStorage.setItem('cocoa-crown:fakecloud', JSON.stringify(server));
  store.onHidden();
});
await page.reload();
await page.waitForSelector('[data-testid=cloud-conflict]');
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/k3-conflict.png` });
console.log(JSON.stringify(errs));
await browser.close();
