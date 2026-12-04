/**
 * Patch notes (since 0.18.0). Every release needs an entry: the newest one
 * must be the version in APP_VERSION, or this test fails.
 */
import { describe, expect, it } from 'vitest';
import { PATCH_NOTES, compareVersions, notesToShow } from '../src/config/patchnotes';
import { APP_VERSION } from '../src/ui/devStatus';

const current = APP_VERSION.split(' ')[0];

describe('Patch Notes', () => {
  it('die neueste Mitteilung gehört zur aktuellen Version', () => {
    expect(PATCH_NOTES[0].version).toBe(current);
  });

  it('neueste zuerst, jede Version einmal, mit Datum, Titel und Inhalt, ohne Emojis', () => {
    for (let i = 1; i < PATCH_NOTES.length; i++) expect(compareVersions(PATCH_NOTES[i - 1].version, PATCH_NOTES[i].version)).toBe(1);
    for (const n of PATCH_NOTES) {
      expect(n.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(n.title.length).toBeGreaterThan(3);
      expect(n.items.length).toBeGreaterThan(0);
      for (const it of n.items) {
        expect(it.title.length).toBeGreaterThan(2);
        expect(it.text.length).toBeGreaterThan(20);
        expect(`${it.title} ${it.text}`).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
  });

  it('wer was zu sehen bekommt', () => {
    expect(compareVersions('0.18.0', '0.9.12')).toBe(1);
    expect(compareVersions('0.16.3', '0.16.3')).toBe(0);
    // brand-new player: nothing
    expect(notesToShow(null, '0.18.0', true)).toEqual([]);
    // played before patch notes existed: only this version
    expect(notesToShow(null, '0.18.0', false).map((n) => n.version)).toEqual(['0.18.0']);
    // back after a few updates: what came since, at most three
    expect(notesToShow('0.16.3', '0.18.0', false).map((n) => n.version)).toEqual(['0.18.0', '0.17.0']);
    expect(notesToShow('0.15.0', '0.18.0', false).map((n) => n.version)).toEqual(['0.18.0', '0.17.0', '0.16.3']);
    // already seen, or an older app than the mark: nothing
    expect(notesToShow('0.18.0', '0.18.0', false)).toEqual([]);
    expect(notesToShow('0.19.0', '0.18.0', false)).toEqual([]);
  });
});
