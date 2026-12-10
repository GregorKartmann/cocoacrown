/**
 * Hafen-Kontor (0.21.0): the switch between the two works, the
 * Rohstoffbonus chip and sheet, and the Kontorvorsteherin's welcome.
 */
import type { CSSProperties } from 'react';
import { KONTOR_ART, KONTOR_HOST_NAME, ROHSTOFF } from '../../config/kontor';
import { formatMoney, formatNumber } from '../../core/format';
import { prestigeUnlocked } from '../../sim/formulas';
import { kontorUnlocked, rohstoffFactor, rohstoffLevel, rohstoffProgress, rohstoffThreshold } from '../../sim/kontor';
import { artUrl } from '../../render/assets';
import { useGameVersion, useStore } from '../useGame';
import { Sheet } from './Hud';

function pct(f: number): string {
  return `${Math.round((f - 1) * 100)} %`;
}

/**
 * Round button under the top bar, at its left edge: to the Kontor and back.
 * Before the first brand sale (once a sale is possible) it shows the Kontor
 * locked, so players know what comes.
 */
export function WerkButton({ style, onLocked }: { style?: CSSProperties; onLocked: () => void }) {
  useGameVersion();
  const store = useStore();
  const s = store.state;
  const open = kontorUnlocked(s);
  if (!open && !prestigeUnlocked(s)) return null;
  const inKontor = store.shownWerk === 'kontor';
  const fresh = open && !s.kontorInfo.seen;
  return (
    <button
      className={`winter-btn werk-btn ${open ? '' : 'locked'} ${fresh ? 'ready' : ''}`}
      style={style}
      onClick={() => (open ? store.setWerk(inKontor ? 'manufaktur' : 'kontor') : onLocked())}
      aria-label={inKontor ? 'Zur Manufaktur' : 'Zum Hafen-Kontor'}
      data-testid="werk-btn"
    >
      <img src={artUrl(inKontor ? 'oberflaeche/werk' : KONTOR_ART.icon)} alt="" draggable={false} />
      <span className="winter-btn-label">{inKontor ? 'Manufaktur' : 'Kontor'}</span>
      {fresh && <span className="winter-btn-badge">!</span>}
    </button>
  );
}

/** In the Kontor, next to the switch: the Rohstoffbonus with its progress. */
export function RohstoffChip({ style, onOpen }: { style?: CSSProperties; onOpen: () => void }) {
  useGameVersion();
  const store = useStore();
  if (store.shownWerk !== 'kontor') return null;
  const s = store.state;
  const level = rohstoffLevel(s);
  return (
    <button className="rohstoff-chip" style={style} onClick={onOpen} aria-label="Rohstoffbonus" data-testid="rohstoff-chip">
      <img src={artUrl(KONTOR_ART.seal)} alt="" draggable={false} />
      <span className="rc-value">{level > 0 ? `+${pct(rohstoffFactor(s))}` : '0 %'}</span>
      <span className="bar gold">
        <i style={{ width: `${rohstoffProgress(s) * 100}%` }} />
      </span>
    </button>
  );
}

export function RohstoffSheet({ onClose }: { onClose: () => void }) {
  useGameVersion();
  const store = useStore();
  const s = store.state;
  const n = s.settings.notation;
  const level = rohstoffLevel(s);
  const next = level < ROHSTOFF.maxLevel ? rohstoffThreshold(level + 1) : null;
  return (
    <Sheet title="Rohstoffbonus" sub="Hafen-Kontor → Manufaktur" icon={<img src={artUrl(KONTOR_ART.seal)} alt="" />} onClose={onClose}>
      <p className="flavor">
        Jede Zugladung Rohkakao, die das Kontor zur Manufaktur bringt, zählt. Bei jedem Zehnfachen der Liefermenge steigt der Bonus um eine Stufe: +{Math.round(ROHSTOFF.perLevel * 100)} %
        Produktion auf allen Etagen der Manufaktur. Mit dem Markenverkauf beginnt die Zählung von vorn.
      </p>
      <div className="rohstoff-big" data-testid="rohstoff-level">
        <img src={artUrl(KONTOR_ART.seal)} alt="" draggable={false} />
        <div>
          <b>{level > 0 ? `Stufe ${level}` : 'Noch keine Stufe'}</b>
          <span>{level > 0 ? `+${pct(rohstoffFactor(s))} Produktion in der Manufaktur` : `Ab Rohkakao im Wert von ${formatMoney(rohstoffThreshold(1), n, 'Taler')}`}</span>
        </div>
      </div>
      <table className="stats">
        <tbody>
          <tr>
            <td>Geliefert in diesem Durchlauf</td>
            <td className="now">{formatMoney(s.kontor.delivered, n, 'Taler')}</td>
          </tr>
          {next && (
            <tr>
              <td>Nächste Stufe bei</td>
              <td className="now">{formatMoney(next, n, 'Taler')}</td>
            </tr>
          )}
          <tr>
            <td>Kontor-Kasse</td>
            <td className="now">{formatMoney(s.kontor.taler, n, 'Taler')}</td>
          </tr>
          <tr>
            <td>Geld für die Manufaktur</td>
            <td className="now">{formatMoney(s.kontor.earned, n)}</td>
          </tr>
          <tr>
            <td>Beste Stufe bisher</td>
            <td className="now">{formatNumber(s.kontorInfo.bestLevel, n, 0)}</td>
          </tr>
        </tbody>
      </table>
      <div className="bar gold" style={{ marginTop: 10 }}>
        <i style={{ width: `${rohstoffProgress(s) * 100}%` }} />
      </div>
    </Sheet>
  );
}

/** First visit: the Kontorvorsteherin opens the warehouse. */
export function KontorIntro({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const done = () => {
    store.markKontorSeen();
    onClose();
  };
  return (
    <div className="dialog-wrap" onClick={done}>
      <div className="dialog panel kontor-intro" onClick={(e) => e.stopPropagation()} data-testid="kontor-intro">
        <img className="ki-scene" src={artUrl(KONTOR_ART.opening)} alt="" draggable={false} />
        <div className="ki-host">
          <img src={artUrl(KONTOR_ART.host)} alt="" draggable={false} />
          <div className="w-bubble">
            <b>{KONTOR_HOST_NAME}</b>
            <span>
              Willkommen im Hafen-Kontor! Hier kommt der Rohkakao von den Schiffen an. Wir reinigen, sortieren, lagern und mischen ihn, die Winde holt ihn herunter und die Züge
              bringen ihn zur Manufaktur.
            </span>
          </div>
        </div>
        <ul className="ki-list">
          <li>Die Züge füllen die Kontor-Kasse mit Talern. Damit baust du das Kontor aus, das Geld der Manufaktur bleibt unangetastet.</li>
          <li>Jede Ladung bringt außerdem Geld für die Manufaktur, mit deinem Kronenbonus.</li>
          <li>Je mehr Rohkakao ankommt, desto höher der Rohstoffbonus: +{Math.round(ROHSTOFF.perLevel * 100)} % Produktion in der Manufaktur je Stufe.</li>
          <li>Das Kontor hat eigene Manager. Beim Markenverkauf beginnt es neu, die Manager bleiben.</li>
        </ul>
        <button className="btn gold block" onClick={done} data-testid="kontor-intro-ok">
          Anker werfen!
        </button>
      </div>
    </div>
  );
}
