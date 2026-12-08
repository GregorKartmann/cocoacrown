/** 0.20.0: Silvester-Event „Feuerwerk-Werkstatt“ (sim/silvester.ts). */
import { describe, expect, it } from 'vitest';
import { CHARMS, FUNKE, IGNITER, SILVESTER_DAYS, SILVESTER_MANAGER_NAME, SILVESTER_SHOP, SILVESTER_STATIONS } from '../src/config/silvester';
import manifest from '../src/assets/art/manifest.json';
import { portraitKey } from '../src/config/content';
import { MIGRATIONS } from '../src/save/migrations';
import { decodeSave, encodeSave } from '../src/save/serialize';
import {
  advanceSilvester,
  batchSparks,
  buildStation,
  buyIgniter,
  buySparkItem,
  charmDateLabel,
  charmState,
  charmsWaiting,
  claimCharm,
  creditSilvesterAbsence,
  dailyGoalSparks,
  igniterTaps,
  openCharm,
  silvesterEnd,
  silvesterPhase,
  sparkShopStock,
  stationAuto,
  syncSilvester,
  tapStation,
  upgradeStation,
  type SilvesterPhase,
} from '../src/sim/silvester';
import { artUrl } from '../src/render/assets';
import type { GameState } from '../src/sim/types';
import { newGame } from './helpers';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

function onDay(day: number): { s: GameState; p: SilvesterPhase } {
  const s = newGame();
  const date = day <= 5 ? at(2026, 12, 26 + day) : at(2027, 1, day - 5);
  const p = silvesterPhase(date);
  syncSilvester(s, p);
  return { s, p };
}

function collect(s: GameState, p: SilvesterPhase, upTo: number) {
  for (let d = 1; d <= upTo; d++) {
    openCharm(s, d, p);
    claimCharm(s, d, p);
  }
}

describe('Silvester-Event: Kalender', () => {
  it('27.12. bis 6.1. aktiv, bis 10.1. sichtbar, über den Jahreswechsel dieselbe Saison', () => {
    expect(silvesterPhase(at(2026, 12, 26)).kind).toBe('off');
    expect(silvesterPhase(at(2026, 12, 27, 0))).toMatchObject({ kind: 'active', season: 2026, day: 1 });
    expect(silvesterPhase(at(2026, 12, 31, 23))).toMatchObject({ kind: 'active', season: 2026, day: 5 });
    expect(silvesterPhase(at(2027, 1, 1, 0))).toMatchObject({ kind: 'active', season: 2026, day: 6 });
    expect(silvesterPhase(at(2027, 1, 6, 23))).toMatchObject({ kind: 'active', season: 2026, day: 11 });
    expect(silvesterPhase(at(2027, 1, 7))).toEqual({ kind: 'ended', season: 2026 });
    expect(silvesterPhase(at(2027, 1, 10, 23))).toEqual({ kind: 'ended', season: 2026 });
    expect(silvesterPhase(at(2027, 1, 11)).kind).toBe('off');
    expect(silvesterPhase(at(2027, 3, 3)).kind).toBe('off');
    expect(silvesterEnd(2026)).toBe(at(2027, 1, 7, 0));
    expect(CHARMS.map((c) => charmDateLabel(c.day))).toEqual(['27.12.', '28.12.', '29.12.', '30.12.', '31.12.', '1.1.', '2.1.', '3.1.', '4.1.', '5.1.', '6.1.']);
    expect(CHARMS.map((c) => c.day)).toEqual(Array.from({ length: SILVESTER_DAYS }, (_, i) => i + 1));
  });

  it('eine neue Saison beginnt frisch, die Feuerwerksmeisterin bleibt', () => {
    const { s, p } = onDay(5);
    collect(s, p, 5);
    expect(s.managers.filter((m) => m.name === SILVESTER_MANAGER_NAME)).toHaveLength(1);
    expect(syncSilvester(s, p)).toBe(false);
    const next = silvesterPhase(at(2027, 12, 28));
    expect(syncSilvester(s, next)).toBe(true);
    expect(s.silvester).toMatchObject({ season: 2027, sparks: 0, claimed: [], igniter: 0 });
    expect(s.managers.filter((m) => m.name === SILVESTER_MANAGER_NAME)).toHaveLength(1);
  });
});

describe('Silvester-Event: Glücksbringer', () => {
  it('heute und verpasste Tage lassen sich holen, künftige nicht; Belohnungen und Perks', () => {
    const { s, p } = onDay(3);
    expect(charmsWaiting(s, p)).toBe(3);
    expect(charmState(s, 4, p)).toBe('locked');
    expect(openCharm(s, 4, p)).toBe(false);
    expect(charmState(s, 2, p)).toBe('available');
    expect(stationAuto(s, 0)).toBe(false);
    collect(s, p, 3);
    expect(charmsWaiting(s, p)).toBe(0);
    expect(s.silvester.sparks).toBe(50 + 150);
    expect(stationAuto(s, 0)).toBe(true);
    // station 2 is buildable after the Hufeisen, station 3 is not yet
    s.silvester.sparks = 10_000;
    expect(buildStation(s, 1, p)).toBe(true);
    expect(buildStation(s, 2, p)).toBe(false);
  });

  it('Silvester: Stella Funkenflug als legendäre Aufzugs-Managerin, beim zweiten Mal ein freier Manager', () => {
    const { s, p } = onDay(5);
    collect(s, p, 5);
    const m = s.managers.find((x) => x.name === SILVESTER_MANAGER_NAME)!;
    expect(m).toMatchObject({ category: 'lift', bonus: 'speed', rarity: 3 });
    expect(portraitKey(m.name, m.category, 0)).toBe('silvester/figuren/feuerwerksmeisterin_portrait');
    expect(artUrl(portraitKey(m.name, m.category, 0))).not.toBe('');
    const hires = s.rewards.freeHires;
    s.silvester.season = 0;
    syncSilvester(s, p);
    collect(s, p, 5);
    expect(s.managers.filter((x) => x.name === SILVESTER_MANAGER_NAME)).toHaveLength(1);
    expect(s.rewards.freeHires).toBe(hires + 1);
    // daily goals give Funken from Silvester on
    expect(dailyGoalSparks(s, p)).toBeGreaterThanOrEqual(150);
  });

  it('vor dem Event und nach dem 6.1. gibt es nichts mehr', () => {
    const { s } = onDay(11);
    const ended = silvesterPhase(at(2027, 1, 8));
    expect(charmState(s, 11, ended)).toBe('locked');
    expect(openCharm(s, 11, ended)).toBe(false);
    expect(tapStation(s, 0, ended)).toBe('nothing');
  });
});

describe('Silvester-Event: Werkstatt, Markt, Zündautomat', () => {
  it('tippen, Charge fertig, Funken; Upgrades verdoppeln alle 25 Stufen', () => {
    const { s, p } = onDay(1);
    expect(tapStation(s, 0, p)).toBe('started');
    const t = advanceSilvester(s, SILVESTER_STATIONS[0].cycle);
    expect(t.sparks).toBe(batchSparks(s, 0));
    expect(s.silvester.stations[0].running).toBe(false);
    const base = SILVESTER_STATIONS[0].base;
    expect(batchSparks(s, 0, 24)).toBe(Math.round(base * 24));
    expect(batchSparks(s, 0, 25)).toBe(Math.round(base * 25 * 2));
    s.silvester.sparks = 1e9;
    for (let i = 0; i < 30; i++) upgradeStation(s, 0, p);
    expect(s.silvester.stations[0].level).toBe(31);
  });

  it('Funkenmarkt öffnet mit dem 1. Glücksbringer; jede Ware einmal am Tag', () => {
    const { s, p } = onDay(2);
    const bean = SILVESTER_SHOP[0];
    expect(sparkShopStock(s, bean, p)).toBe('closed');
    collect(s, p, 1);
    s.silvester.sparks = 1e6;
    const beans = s.rewards.goldenBeans;
    expect(buySparkItem(s, 'bean', p)).not.toBeNull();
    expect(s.rewards.goldenBeans).toBe(beans + 1);
    expect(sparkShopStock(s, bean, p)).toBe('today');
    expect(buySparkItem(s, 'bean', p)).toBeNull();
  });

  it('Zündautomat: fünf Stufen, lässt stehende Stationen laufen', () => {
    const { s, p } = onDay(1);
    collect(s, p, 1);
    s.silvester.sparks = IGNITER.prices.reduce((a, b) => a + b, 0);
    for (let i = 0; i < 5; i++) expect(buyIgniter(s, p)).toBe(true);
    expect(buyIgniter(s, p)).toBe(false);
    expect(igniterTaps(s)).toBe(5);
    expect(s.silvester.sparks).toBe(0);
    const t = advanceSilvester(s, 30);
    expect(t.batches[0]).toBeGreaterThan(10);
  });

  it('Abwesenheit zählt nur innerhalb der Saison und höchstens 2 h (8 h mit der Sternschnuppe)', () => {
    const { s, p } = onDay(2);
    collect(s, p, 2);
    const two = creditSilvesterAbsence(s, at(2026, 12, 28, 0), at(2026, 12, 28, 10)).sparks;
    expect(two).toBe(Math.round((2 * 3600) / SILVESTER_STATIONS[0].cycle) * batchSparks(s, 0));
    expect(creditSilvesterAbsence(s, at(2027, 1, 8), at(2027, 1, 9)).sparks).toBe(0);
    expect(creditSilvesterAbsence(s, at(2026, 12, 20), at(2026, 12, 26, 23)).sparks).toBe(0);
  });
});

describe('Silvester-Event: Grafiken', () => {
  it('alle Bilder des Silvester-Pakets sind da', () => {
    const keys = [
      FUNKE,
      IGNITER.icon,
      ...SILVESTER_STATIONS.flatMap((d) => [d.bg, d.machineArt, d.prop, d.productArt]),
      ...CHARMS.map((c) => c.icon),
      ...SILVESTER_SHOP.map((x) => x.icon),
      ...['gesperrt', 'verfuegbar', 'geoeffnet', 'abgeholt'].map((k) => `silvester/kalender/kachel_${k}`),
      ...['gold', 'rot', 'petrol'].map((k) => `silvester/effekte/feuerwerk_${k}`),
      'silvester/effekte/funkenregen',
      'silvester/figuren/feuerwerksmeisterin',
      'silvester/oberflaeche/werkstatt',
      'silvester/oberflaeche/knallbonbon',
      'silvester/oberflaeche/markt_siegel',
    ];
    const missing = keys.filter((k) => !(k in manifest) || artUrl(k) === '');
    expect(missing).toEqual([]);
    expect(Object.keys(manifest).filter((k) => k.startsWith('silvester/'))).toHaveLength(37);
  });
});

describe('Silvester-Event: Spielstand', () => {
  it('bleibt beim Speichern erhalten (Version 14); ältere Stände bekommen ein frisches Event', () => {
    const { s, p } = onDay(6);
    collect(s, p, 6);
    s.silvester.sparks = 1234;
    s.silvester.igniter = 2;
    s.silvester.stations[1].built = true;
    const back = decodeSave(encodeSave(s, Date.now()));
    expect(back.silvester).toEqual(s.silvester);
    expect(MIGRATIONS[13]({ version: 13 })).toEqual({ version: 13, silvester: {} });
  });
});
