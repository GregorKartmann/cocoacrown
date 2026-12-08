import { useState } from 'react';
import { HOLDING_RESOURCE } from '../../config/holding';
import { MEDALS, QUICK_MESSAGES, WEEK_REWARDS, type WeekResource } from '../../config/holdingWeek';
import type { Friends } from '../../cloud/friends';
import type { HoldingInfo, HoldingWeekInfo } from '../../cloud/social';
import { artUrl } from '../../render/assets';
import { GiveManager, GiveRow, ResIcon, ago } from './HoldingStages';

const fmt = (n: number) => n.toLocaleString('de-DE');

function rewardText(tier: number): string {
  const r = WEEK_REWARDS[tier - 1];
  return [
    r.freeHires ? `${r.freeHires} Manager` : '',
    r.goldenBeans ? `${r.goldenBeans} ${r.goldenBeans === 1 ? 'Bohne' : 'Bohnen'}` : '',
    r.giftBoosts ? `${r.giftBoosts} ${r.giftBoosts === 1 ? 'Boost' : 'Boosts'}` : '',
  ]
    .filter(Boolean)
    .join(' + ');
}

function daysLeft(ends: string): string {
  const h = Math.max(0, (Date.parse(ends) - Date.now()) / 3_600_000);
  if (h < 1) return 'endet gleich';
  if (h < 24) return `noch ${Math.ceil(h)} Std.`;
  const d = Math.ceil(h / 24);
  return `noch ${d} ${d === 1 ? 'Tag' : 'Tage'}`;
}

function Medal({ tier, size = 34, dim = false }: { tier: number; size?: number; dim?: boolean }) {
  return <img className={`medal ${dim ? 'dim' : ''}`} src={artUrl(MEDALS[tier - 1].icon)} alt={MEDALS[tier - 1].name} width={size} height={size} draggable={false} />;
}

/**
 * Holding-Woche (0.19.0): this week's resource, Bronze/Silber/Gold with their
 * rewards, giving and taking the medals.
 */
export function WeekCard({ f, h, w }: { f: Friends; h: HoldingInfo; w: HoldingWeekInfo }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const res = w.resource as WeekResource;
  const rdef = HOLDING_RESOURCE[res];
  const gold = w.targets[2];
  const full = w.progress >= gold;
  const left = Math.max(0, rdef.perDay - (h.today?.[res] ?? 0));
  const claimTiers = w.claimable;
  return (
    <div className="friends-box week-card" data-testid="week-card">
      <div className="week-head">
        <ResIcon res={res} size={40} />
        <span className="week-title">
          <b>Wochenziel: {rdef.name}</b>
          <small>
            {daysLeft(w.ends)} · nächste Woche {HOLDING_RESOURCE[w.next_resource].name}
          </small>
        </span>
      </div>
      <div className="week-bar" aria-label={`${fmt(w.progress)} von ${fmt(gold)}`}>
        <span className="bar gold">
          <i style={{ width: `${Math.min(1, w.progress / gold) * 100}%` }} />
        </span>
        {w.targets.map((t, i) => (
          <span key={i} className={`week-mark ${w.reached[i] ? 'on' : ''}`} style={{ left: `${(t / gold) * 100}%` }}>
            <Medal tier={i + 1} size={26} dim={!w.reached[i]} />
          </span>
        ))}
      </div>
      <p className="week-progress" data-testid="week-progress">
        {fmt(w.progress)} / {fmt(gold)} {rdef.name} · {w.members} {w.members === 1 ? 'Mitglied' : 'Mitglieder'}
      </p>
      <div className="week-tiers">
        {w.targets.map((t, i) => (
          <div key={i} className={`week-tier ${w.reached[i] ? 'on' : ''}`} data-testid={`week-tier-${i + 1}`}>
            <Medal tier={i + 1} size={30} dim={!w.reached[i]} />
            <b>{MEDALS[i].name}</b>
            <small>{fmt(t)}</small>
            <small className="week-reward">{rewardText(i + 1)}</small>
          </div>
        ))}
      </div>
      {claimTiers.length > 0 && (
        <button
          className="btn gold block"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void f.claimWeek().finally(() => setBusy(false));
          }}
          data-testid="week-claim"
        >
          {claimTiers.length === 1 ? `${MEDALS[claimTiers[0].tier - 1].name}-Belohnung abholen` : `${claimTiers.length} Belohnungen abholen`}
        </button>
      )}
      {full ? (
        <p className="cloud-text">Gold erreicht. Stark! Nächste Woche zählen {HOLDING_RESOURCE[w.next_resource].name}.</p>
      ) : (
        <>
          <button className={`btn ${open ? '' : 'gold'} small block`} onClick={() => setOpen(!open)} data-testid="week-give">
            {open ? 'Schließen' : 'Beitragen'}
          </button>
          {open && (
            <div className="give-panel">
              {res === 'manager' ? (
                <GiveManager id="woche" todayLeft={left} onGive={(pts, mid) => f.contributeWeek('manager', pts, mid)} />
              ) : (
                <GiveRow id={`woche-${res}`} res={res} missing={gold - w.progress} todayLeft={left} onGive={(n) => f.contributeWeek(res, n)} />
              )}
              <small className="cloud-small">Beiträge zum Wochenziel zählen gegen dasselbe Tageslimit wie die Holding-Stufen.</small>
            </div>
          )}
        </>
      )}
      <small className="cloud-small">Belohnungen bekommt jedes Mitglied, das vor dem Erreichen der Medaille dabei war. Abholen geht bis Ende nächster Woche.</small>
    </div>
  );
}

/** Pinnwand (0.19.0): fixed sentences only, so nothing needs moderating. */
export function Pinnwand({ f, w }: { f: Friends; w: HoldingWeekInfo }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="friends-box pinnwand" data-testid="pinnwand">
      {w.messages.length === 0 ? (
        <p className="cloud-text">Noch keine Nachrichten. Grüß deine Holding!</p>
      ) : (
        <div className="pin-list">
          {w.messages.slice(0, open ? 30 : 6).map((m, i) => (
            <div className="pin-row" key={i}>
              <b>{m.username}</b>
              <span>{QUICK_MESSAGES[m.code] ?? '…'}</span>
              <small>{ago(m.at)}</small>
            </div>
          ))}
        </div>
      )}
      <button className={`btn small block ${open ? '' : 'mint'}`} onClick={() => setOpen(!open)} data-testid="pin-open">
        {open ? 'Schließen' : 'Nachricht schreiben'}
      </button>
      {open && (
        <div className="pin-choices">
          {QUICK_MESSAGES.map((text, code) => (
            <button
              key={code}
              className="btn small"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void f.post(code).then((ok) => {
                  setBusy(false);
                  if (ok) setOpen(false);
                });
              }}
              data-testid={`pin-say-${code}`}
            >
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Weekly goal and Pinnwand above the stages; hidden while the server still runs 0.18. */
export function HoldingWeek({ f, h }: { f: Friends; h: HoldingInfo }) {
  const w = f.week;
  if (!w) return null;
  return (
    <>
      <div className="section-title">Diese Woche</div>
      <WeekCard f={f} h={h} w={w} />
      <div className="section-title">Pinnwand</div>
      <Pinnwand f={f} w={w} />
    </>
  );
}
