import { useSyncExternalStore } from 'react';
import { notesToShow, type PatchNote } from '../../config/patchnotes';
import { artUrl } from '../../render/assets';
import { getCloud } from '../../cloud';
import type { GameStore } from '../../game/GameStore';
import { APP_VERSION } from '../devStatus';
import { useGameVersion, useStore } from '../useGame';

/** Last version whose notes this device showed (per device, like the settings). */
export const PATCH_NOTES_KEY = 'cocoa-crown:patchnotes';

export const CURRENT_VERSION = APP_VERSION.split(' ')[0];

/** A game this young counts as a new player: no "what's new" for someone who just started. */
const NEW_PLAYER_SECONDS = 300;

function readSeen(): { ok: boolean; seen: string | null } {
  try {
    return { ok: true, seen: localStorage.getItem(PATCH_NOTES_KEY) };
  } catch {
    return { ok: false, seen: null };
  }
}

export function markNotesSeen(): void {
  try {
    localStorage.setItem(PATCH_NOTES_KEY, CURRENT_VERSION);
  } catch {
    /* storage unavailable: nothing to remember */
  }
}

/**
 * Notes to pop up at start. Marks the version as seen right away when there
 * is nothing to show (new player), so a later update has a reference point.
 * Without browser storage nothing is shown, rather than on every start.
 */
export function pendingNotes(store: GameStore): PatchNote[] {
  const { ok, seen } = readSeen();
  if (!ok) return [];
  const notes = notesToShow(seen, CURRENT_VERSION, store.state.stats.playSeconds < NEW_PLAYER_SECONDS);
  if (!notes.length) markNotesSeen();
  return notes;
}

const noop = () => () => undefined;
const nothing = () => null;

/**
 * What's new (since 0.18.0): after an update, or from the settings. Waits
 * until the welcome-back report and a cloud conflict are dealt with.
 */
export function PatchNotesDialog({ notes, history = false, onClose }: { notes: PatchNote[]; history?: boolean; onClose: () => void }) {
  useGameVersion();
  const store = useStore();
  const cloud = getCloud();
  const conflict = useSyncExternalStore(cloud?.subscribe ?? noop, () => cloud?.conflict ?? null, nothing);
  if (!notes.length) return null;
  if (!history && (store.offlineReport || conflict || store.blockedByOtherTab)) return null;
  return (
    <div className="dialog-wrap">
      <div className="dialog panel patch-notes" data-testid="patch-notes" role="dialog" aria-labelledby="patch-notes-title">
        <span className="ribbon">{history ? 'Was ist neu?' : 'Update'}</span>
        <h2 id="patch-notes-title">{history ? 'Die letzten Updates' : `Neu in Version ${notes[0].version}`}</h2>
        <div className="patch-scroll">
          {notes.map((n) => (
            <section key={n.version} className="patch-version" data-testid={`patch-${n.version}`}>
              <h3>
                {n.title}
                <small>
                  Version {n.version} · {new Date(`${n.date}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}
                </small>
              </h3>
              <ul>
                {n.items.map((it) => (
                  <li key={it.title}>
                    {it.icon && <img src={artUrl(it.icon)} alt="" draggable={false} />}
                    <span>
                      <b>{it.title}</b>
                      {it.text}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <button className="btn gold block buy-btn" onClick={onClose} data-testid="patch-notes-close">
          {history ? 'Schließen' : 'Los geht’s'}
        </button>
      </div>
    </div>
  );
}
