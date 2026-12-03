/**
 * 0.17.0: Datenschutzerklärung and Impressum. The pages must open without
 * the game and without loading anything from other servers, cover what the
 * app actually does, and carry no placeholders when they are released.
 */
import { describe, expect, it } from 'vitest';
import { LEGAL } from '../src/config/legal';
import { sharedSummary } from '../src/cloud/backend';
import PRIVACY from '../public/datenschutz.html?raw';
import IMPRINT from '../public/impressum.html?raw';

const PAGES: Record<string, string> = { 'datenschutz.html': PRIVACY, 'impressum.html': IMPRINT };
const page = (name: string) => PAGES[name];
const text = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Datenschutzerklärung und Impressum', () => {
  it('liegen in public/ und werden mit der App ausgeliefert', () => {
    for (const p of Object.values(LEGAL)) expect(page(p), p).toContain('<main>');
  });

  it('laden nichts von anderen Servern: kein Skript, keine fremden Bilder, Schriften oder Stile', () => {
    for (const p of Object.values(LEGAL)) {
      const html = page(p);
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/<(img|iframe|video|audio|source)\b/i);
      expect(html).not.toMatch(/<link[^>]+href="https?:/i);
      expect(html).not.toMatch(/@import|url\(\s*['"]?https?:/i);
    }
  });

  it('die Datenschutzerklärung deckt ab, was das Spiel tut', () => {
    const t = text(page(LEGAL.privacy));
    for (const needed of [
      'Verantwortlicher',
      'GitHub',
      'IP-Adresse',
      '§ 25 Abs. 2 Nr. 2 TDDDG',
      'Google Ireland Limited',
      'Discord Netherlands B.V.',
      'Supabase Pte. Ltd.',
      'Art. 28 DSGVO',
      'Standardvertragsklauseln',
      'Art. 6 Abs. 1 lit. b DSGVO',
      'Art. 6 Abs. 1 lit. f DSGVO',
      'Art. 15 DSGVO',
      'Art. 16 DSGVO',
      'Art. 17 DSGVO',
      'Art. 18 DSGVO',
      'Art. 20 DSGVO',
      'Widerspruchsrecht nach Art. 21 DSGVO',
      'Art. 77 DSGVO',
      'Art. 22 DSGVO',
      'Meine Daten herunterladen',
      'Konto löschen',
      'keine Cookies',
    ])
      expect(t, needed).toContain(needed);
  });

  it('nennt genau die Fortschrittsangaben, die Freunde und Holding-Mitglieder bekommen', () => {
    const shared = Object.keys(sharedSummary({ app: '0', savedAt: 0, playSeconds: 1, city: 'x', floors: 1, crowns: 0, stars: 0, cities: 1 }));
    expect(shared.sort()).toEqual(['cities', 'city', 'crowns', 'floors', 'playSeconds', 'stars']);
    const t = text(page(LEGAL.privacy));
    expect(t).toContain('Stadt, Zahl der Städte, Etagen, Kronen, Filialsterne, Spielzeit, letzte Aktivität');
  });

  it('das Impressum nennt Name, Anschrift und E-Mail nach § 5 DDG', () => {
    const t = text(page(LEGAL.imprint));
    expect(t).toContain('§ 5 Digitale-Dienste-Gesetz');
    expect(page(LEGAL.imprint)).toMatch(/href="mailto:[^"]+@[^"]+"/);
  });

  it('enthalten keine Platzhalter mehr', () => {
    for (const p of Object.values(LEGAL)) expect(page(p), p).not.toMatch(/\[\[[A-Z_]+\]\]/);
  });
});
