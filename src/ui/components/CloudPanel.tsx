import { useEffect, useState, useSyncExternalStore } from 'react';
import { PROVIDER_NAME, type CloudProvider } from '../../config/cloud';
import { formatDuration } from '../../core/format';
import { getCloud } from '../../cloud';
import type { CloudSummary } from '../../cloud/backend';
import type { CloudSync } from '../../cloud/sync';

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
  const [confirmDelete, setConfirmDelete] = useState(false);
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
          <p className="cloud-small">
            Gespeichert werden dein Spielstand sowie Name, E-Mail-Adresse und Konto-Kennung von {PROVIDER_NAME.google} bzw. {PROVIDER_NAME.discord}, beim Dienst
            Supabase. Ohne Anmeldung bleibt alles nur auf diesem Gerät.
          </p>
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
          <button
            className="btn ghost small cloud-delete"
            onClick={() => {
              if (!confirmDelete) setConfirmDelete(true);
              else {
                setConfirmDelete(false);
                void cloud.deleteCloud();
              }
            }}
            data-testid="cloud-delete"
          >
            {confirmDelete ? 'Wirklich löschen? Nochmal tippen' : 'Cloud-Spielstand löschen'}
          </button>
        </>
      )}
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
