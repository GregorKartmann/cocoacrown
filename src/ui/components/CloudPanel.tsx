import { useEffect, useState, useSyncExternalStore } from 'react';
import { type CloudProvider } from '../../config/cloud';
import { formatDuration } from '../../core/format';
import { getCloud } from '../../cloud';
import type { CloudSummary } from '../../cloud/backend';
import type { CloudSync } from '../../cloud/sync';
import { dateStamp, downloadText } from '../download';
import { useStore } from '../useGame';
import { SignInNotice } from './Legal';

const noop = () => () => undefined;
const zero = () => 0;

/** The page's cloud sync, re-rendering on every change of its state. */
export function useCloud(): CloudSync | null {
  const cloud = getCloud();
  useSyncExternalStore(cloud?.subscribe ?? noop, cloud?.getVersion ?? zero, cloud?.getVersion ?? zero);
  return cloud;
}

function ago(ms: number | null): string {
  if (ms === null) return 'noch nicht';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 45) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  return new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Account and cloud save, at the top of the settings' save section. */
export function CloudPanel() {
  const cloud = useCloud();
  if (!cloud) return null;
  const st = cloud.status;
  const signIn = (p: CloudProvider) => void cloud.signIn(p);

  return (
    <div className="cloud-box" data-testid="cloud-panel" data-status={st}>
      <b className="cloud-title">Konto &amp; Cloud-Spielstand</b>
      {st === 'unavailable' && <p className="cloud-text">{cloud.message}</p>}

      {(st === 'signedOut' || (st === 'connecting' && !cloud.user)) && (
        <>
          <p className="cloud-text">Melde dich an, dann wird dein Spielstand in der Cloud gesichert und du kannst auf einem anderen Gerät weiterspielen.</p>
          <div className="cloud-buttons">
            <button className="btn small cloud-google" disabled={st === 'connecting'} onClick={() => signIn('google')} data-testid="cloud-google">
              Mit Google anmelden
            </button>
            <button className="btn small cloud-discord" disabled={st === 'connecting'} onClick={() => signIn('discord')} data-testid="cloud-discord">
              Mit Discord anmelden
            </button>
          </div>
          {st === 'connecting' && <p className="cloud-text">Verbinde …</p>}
          {cloud.message && <p className="cloud-text warn">{cloud.message}</p>}
          <SignInNotice />
        </>
      )}

      {cloud.user && st !== 'signedOut' && st !== 'unavailable' && (
        <>
          <p className="cloud-text" data-testid="cloud-user">
            Angemeldet als <b>{cloud.user.name}</b>
            {cloud.providerName ? ` über ${cloud.providerName}` : ''}.
          </p>
          <p className="cloud-text">
            {st === 'connecting' && 'Verbinde …'}
            {st === 'saving' && 'Wird gesichert …'}
            {st === 'synced' && `Zuletzt gesichert: ${ago(cloud.lastSync)}. Sichert automatisch alle 2 Minuten und beim Schließen.`}
            {st === 'conflict' && 'Auf diesem Gerät und in der Cloud liegen verschiedene Spielstände. Wähle, welcher gilt.'}
            {st === 'error' && <span className="warn">{cloud.message}</span>}
          </p>
          <div className="cloud-buttons">
            {st === 'conflict' ? (
              <button className="btn small gold" onClick={() => window.dispatchEvent(new Event('cc-cloud-choose'))} data-testid="cloud-choose">
                Spielstand wählen
              </button>
            ) : st === 'error' ? (
              <button className="btn small gold" onClick={() => void cloud.retry()} data-testid="cloud-retry">
                Erneut versuchen
              </button>
            ) : (
              <button className="btn small gold" disabled={st !== 'synced'} onClick={() => void cloud.upload()} data-testid="cloud-upload">
                Jetzt sichern
              </button>
            )}
            <button className="btn small" onClick={() => void cloud.signOut()} data-testid="cloud-signout">
              Abmelden
            </button>
          </div>
          <AccountTools cloud={cloud} />
        </>
      )}
    </div>
  );
}

/**
 * Download of everything the server stores (DSGVO Art. 15 and 20) and the
 * deletion of the account (Art. 17), both without asking anyone.
 */
function AccountTools({ cloud }: { cloud: CloudSync }) {
  const store = useStore();
  const [open, setOpen] = useState(false);
  const [alsoLocal, setAlsoLocal] = useState(false);
  const [busy, setBusy] = useState<null | 'export' | 'delete'>(null);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState(false);

  const doExport = async () => {
    setBusy('export');
    setError(null);
    try {
      const data = await cloud.exportAccount();
      downloadText(`cocoa-crown-meine-daten-${dateStamp()}.json`, JSON.stringify(data, null, 2));
      setExported(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Herunterladen fehlgeschlagen.');
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async () => {
    setBusy('delete');
    setError(null);
    try {
      await cloud.deleteAccount();
      if (alsoLocal) store.resetGame();
    } catch (e) {
      setError(e instanceof Error ? `${e.message}. Es wurde nichts gelöscht.` : 'Löschen fehlgeschlagen. Es wurde nichts gelöscht.');
      setBusy(null);
    }
  };

  return (
    <div className="account-tools">
      <div className="cloud-buttons">
        <button className="btn small" disabled={busy !== null} onClick={() => void doExport()} data-testid="account-export">
          {busy === 'export' ? 'Lädt …' : 'Meine Daten herunterladen'}
        </button>
        <button className="btn small red" disabled={busy !== null} onClick={() => setOpen(!open)} data-testid="account-delete-open" aria-expanded={open}>
          Konto löschen
        </button>
      </div>
      {exported && !open && <p className="cloud-small">Deine Daten wurden als Datei gespeichert.</p>}
      {open && (
        <div className="account-delete" data-testid="account-delete">
          <b>Konto endgültig löschen?</b>
          <p className="cloud-text">Auf dem Server werden sofort und unwiderruflich gelöscht:</p>
          <ul>
            <li>dein Konto mit Name, E-Mail-Adresse und Anmeldedaten von {cloud.providerName || 'Google bzw. Discord'}</li>
            <li>dein Spielername und dein Cloud-Spielstand</li>
            <li>deine Freundschaften und Anfragen, Geschenke und Daumen</li>
            <li>deine Holding-Mitgliedschaft, Einladungen, Beiträge und Pinnwand-Nachrichten. Bist du Gründer, übernimmt der dienstälteste Vize, sonst das dienstälteste Mitglied. Die Stufen der Holding bleiben den anderen erhalten.</li>
          </ul>
          <p className="cloud-small">
            Dein {cloud.providerName || 'Google- bzw. Discord'}-Konto selbst bleibt bestehen. Den Zugriff von Cocoa Crown kannst du dort in den Kontoeinstellungen entfernen.
            Wenn du deine Daten behalten möchtest, lade sie vorher herunter.
          </p>
          <label className="account-local">
            <input type="checkbox" checked={alsoLocal} onChange={(e) => setAlsoLocal(e.target.checked)} data-testid="account-delete-local" />
            Auch den Spielstand auf diesem Gerät löschen und neu beginnen
          </label>
          <div className="cloud-buttons">
            <button className="btn small" disabled={busy !== null} onClick={() => setOpen(false)}>
              Abbrechen
            </button>
            <button className="btn small red" disabled={busy !== null} onClick={() => void doDelete()} data-testid="account-delete-confirm">
              {busy === 'delete' ? 'Wird gelöscht …' : 'Endgültig löschen'}
            </button>
          </div>
        </div>
      )}
      {error && <p className="cloud-text warn">{error}</p>}
    </div>
  );
}

function SummaryCard({ title, s, testId, onPick, label }: { title: string; s: CloudSummary; testId: string; onPick: () => void; label: string }) {
  return (
    <div className="cloud-card" data-testid={testId}>
      <b>{title}</b>
      <ul>
        <li>
          {s.city}
          {s.cities > 1 ? ` · ${s.cities} Städte` : ''}
        </li>
        <li>
          {s.floors} {s.floors === 1 ? 'Etage' : 'Etagen'} · {s.crowns.toLocaleString('de-DE')} Kronen
        </li>
        {s.stars > 0 && <li>{s.stars} Filialsterne</li>}
        <li>Spielzeit {formatDuration(s.playSeconds)}</li>
        <li>gespeichert {ago(s.savedAt)}</li>
      </ul>
      <button className="btn gold small block" onClick={onPick} data-testid={`${testId}-pick`}>
        {label}
      </button>
    </div>
  );
}

/** Appears when the device save and the cloud save differ; the player picks one. */
export function CloudConflictDialog() {
  const cloud = useCloud();
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    const h = () => setDismissed(null);
    window.addEventListener('cc-cloud-choose', h);
    return () => window.removeEventListener('cc-cloud-choose', h);
  }, []);
  const c = cloud?.conflict;
  if (!cloud || cloud.status !== 'conflict' || !c || dismissed === c.remote.updatedAt) return null;
  return (
    <div className="dialog-wrap">
      <div className="dialog panel cloud-dialog" data-testid="cloud-conflict">
        <span className="ribbon">Zwei Spielstände</span>
        <h2>Welcher Spielstand soll gelten?</h2>
        <p>Auf diesem Gerät und in der Cloud liegen verschiedene Stände. Der andere wird überschrieben.</p>
        <div className="cloud-cards">
          <SummaryCard title="Dieses Gerät" s={c.local} testId="cloud-local" label="Diesen behalten" onPick={() => void cloud.resolve('local')} />
          <SummaryCard title="Cloud" s={c.remote.summary} testId="cloud-remote" label="Cloud laden" onPick={() => void cloud.resolve('cloud')} />
        </div>
        <button className="btn ghost block" onClick={() => setDismissed(c.remote.updatedAt)} style={{ marginTop: 6 }} data-testid="cloud-later">
          Später entscheiden
        </button>
      </div>
    </div>
  );
}
