// Screenshots of 0.11.0: Filialen tab, opening dialog, a new city, Meisterbuch, milestone notice (needs `vite preview` and ?debug).
import { chromium } from '@playwright/test';
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
async function phone() {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(url);
  await page.waitForSelector('[data-testid=money]');
  await page.waitForTimeout(700);
  return page;
}
// a late game with the 10th floor standing
const late = () => {
  const cc = window.__cc;
  const st = cc.store;
  const s = st.state;
  cc.give(1e22);
  s.prestige.crowns = 2300;
  s.prestige.runs = 18;
  for (let f = 1; f < 10; f++) st.unlock(f);
  s.filialen.stars = 3;
  s.filialen.earned = 3;
  st.notify(true);
};
let page = await phone();
await page.evaluate(late);
await page.waitForTimeout(500);
await page.click('[data-testid=crown-btn]');
await page.waitForTimeout(500);
await page.click('[data-testid=ptab-filialen]');
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/f1-tab.png` });
await page.evaluate(() => document.querySelector('.sheet-body')?.scrollBy(0, 700));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/f2-bonuses.png` });
await page.click('[data-testid=fil-open]');
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/f3-confirm.png` });
await page.click('[data-testid=fil-confirm-ok]');
await page.waitForTimeout(900);
await page.evaluate(() => document.querySelector('.sheet-body')?.scrollTo(0, 0));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/f4-after.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await page.evaluate(() => {
  const cc = window.__cc;
  cc.give(1e12);
  for (let f = 1; f < 4; f++) cc.store.unlock(f);
  cc.store.notify(true);
});
await page.waitForTimeout(1200);
await page.evaluate(() => window.__cc.focus('f3'));
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/f5-roof.png` });
// milestone notice: reach a tier while playing
await page.evaluate(() => {
  const s = window.__cc.store.state;
  s.stats.records.bestSale = Math.max(s.stats.records.bestSale, 600);
  s.stats.liftTrips += 20000;
});
await page.waitForTimeout(1600);
await page.screenshot({ path: `${out}/f6-milestone.png` });
await page.waitForTimeout(4200);
await page.click('[data-testid=nav-goals]');
await page.waitForTimeout(500);
await page.click('[data-testid=tab-achievements]');
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/f7-claimall.png` });
await page.close();

// Meisterbuch
page = await phone();
await page.evaluate(() => {
  const st = window.__cc.store;
  const s = st.state;
  window.__cc.give(1e9);
  for (let f = 1; f < 3; f++) st.unlock(f);
  s.research.open = true;
  for (const id of Object.keys(s.research.ranks)) s.research.ranks[id] = { schnellere_zyklen: 5, waermefuehrung: 5, chargengroesse: 3, lieferflotte: 5, lagerkapazitaet: 5, routenplanung: 3, rezeptentwicklung: 5, qualitaetskontrolle: 5, meisterrezept: 3, verkaufsstellen: 5, markensiegel: 5, premiumsortiment: 3 }[id];
  s.research.masterOpen = true;
  s.research.master.edelkakao = 4;
  s.research.master.feinconche = 2;
  s.research.points = 40;
  st.notify(true);
});
await page.click('[data-testid=nav-research]');
await page.waitForTimeout(600);
await page.click('[data-testid=master-start-doppelform]');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/f8-master.png` });
await page.close();

// wide screen: skyline behind the tower
const wide = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
wide.on('pageerror', (e) => errs.push(e.message));
await wide.goto(url);
await wide.waitForSelector('[data-testid=money]');
await wide.waitForTimeout(700);
await wide.evaluate(() => {
  const s = window.__cc.store.state;
  s.filialen.count = 3;
  window.__cc.store.notify(true);
});
await wide.waitForTimeout(1500);
await wide.screenshot({ path: `${out}/f9-wide.png` });
await wide.evaluate(() => { const s = window.__cc.store.state; s.filialen.count = 2; window.__cc.store.notify(true); });
await wide.waitForTimeout(1200);
await wide.screenshot({ path: `${out}/f9b-wide.png` });
console.log(errs);
await browser.close();
