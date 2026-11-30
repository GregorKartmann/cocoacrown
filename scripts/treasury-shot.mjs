// Treasury tab on an iPhone 17 Pro sized screen (402×874) with Startkapital at max rank; reports overflow.
import { chromium } from '@playwright/test';
const [url, out, name] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto(url);
await page.waitForSelector('[data-testid=money]');
await page.waitForTimeout(800);
await page.evaluate(() => {
  const s = window.__cc.store.state;
  s.prestige.runs = 5;
  s.prestige.crowns = 226;
  s.prestige.spent = 155;
  s.prestige.treasury = { startkapital: 4, startetagen: 2, startaufzug: 2, startlager: 2, startmanager: 1, offline_zeit: 1 };
  window.__cc.store.notify(true);
});
await page.click('[data-testid=crown-btn]');
await page.waitForTimeout(500);
await page.click('[data-testid=ptab-treasury]');
await page.waitForTimeout(800);
await page.evaluate(() => document.querySelector('.treasury-list')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
const m = await page.evaluate(() => {
  const list = document.querySelector('.treasury-list');
  const wrap = document.querySelector('.treasury');
  const btns = [...document.querySelectorAll('.treasury-row .btn')].map((b) => Math.round(b.getBoundingClientRect().right));
  return { list: list.scrollWidth, wrap: wrap.clientWidth, viewport: innerWidth, btnRight: Math.max(...btns), wrapRight: Math.round(wrap.getBoundingClientRect().right) };
});
console.log(JSON.stringify(m));
await page.screenshot({ path: `${out}/${name}.png` });
await browser.close();
