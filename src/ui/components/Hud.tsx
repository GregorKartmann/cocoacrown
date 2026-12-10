import { TREASURY } from '../../config/treasury';
import { crownsFree, treasuryCost } from '../../sim/treasury';
import { useEffect, useState, type ReactNode } from 'react';
import { formatDuration, formatMoney, formatNumber, formatRate, unitOf } from '../../core/format';
import { currentQuest } from '../../sim/actions';
import { crownsAvailable, prestigeUnlocked } from '../../sim/formulas';
import { RESEARCH, RESEARCH_BY_ID } from '../../config/research';
import { labName } from '../../config/master';
import { R, whyNot } from '../../sim/research';
import { DAILY_BY_ID, DAILY_REWARD, GOAL_ICON } from '../../config/goals';
import { artUrl } from '../../render/assets';
import { dailyTitle, goalsAttention } from './GoalsSheet';
import type { BoostKind, StationId } from '../../sim/types';
import { useGameVersion, useStore } from '../useGame';
import { HoldingIcon, useFriends } from './friendsUi';
import { IconBolt, IconBox, IconClose, IconCoin, IconCrown, IconFactory, IconGear, IconGift, IconLab, IconLift, IconManager, IconQuest, IconStats, IconTruck, IconWatch } from '../icons';

/* ------------------------------------------------------------------ */

export function Sheet({ title, sub, onClose, children, icon, className }: { title: string; sub?: string; onClose: () => void; children: ReactNode; icon?: ReactNode; className?: string }) {
  // A sheet opened by a tap in the game world must not receive that tap's
  // follow-up "click" (ghost click), so it ignores input for a moment.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), 350);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <>
      <div className="sheet-backdrop" onClick={() => armed && onClose()} />
      <div className={`sheet panel ${className ?? ''}`} role="dialog" aria-label={title} style={armed ? undefined : { pointerEvents: 'none' }}>
        <div className="sheet-head">
          {icon}
          <h2>
            {title}
            {sub && <span className="sub">{sub}</span>}
          </h2>
          <button className="btn close-btn" onClick={onClose} aria-label="Schließen">
            <IconClose />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

export function TopBar({
  onSettings,
  onStation,
  onPrestige,
  bump,
  refEl,
}: {
  onSettings: () => void;
  onStation: (id: StationId) => void;
  onPrestige: () => void;
  bump: number;
  refEl: React.Ref<HTMLDivElement>;
}) {
  useGameVersion();
  const store = useStore();
  const s = store.state;
  const n = s.settings.notation;
  const flow = store.flow();
  // the works on screen: in the Hafen-Kontor the Kontor-Kasse in Taler (0.21.1)
  const inKontor = store.shownWerk === 'kontor';
  const unit = unitOf(inKontor);
  const measured = inKontor ? store.kontorIncome.rate() : store.income.rate();
  const wallet = inKontor ? store.view.money : s.money;
  const [bumping, setBumping] = useState(false);
  useEffect(() => {
    if (!bump) return;
    setBumping(true);
    const t = setTimeout(() => setBumping(false), 160);
    return () => clearTimeout(t);
  }, [bump]);
  const showBottleneck = s.stats.vanTrips > 0;

  const claimable = prestigeUnlocked(s) ? crownsAvailable(s) : 0;
  const treasuryReady = TREASURY.some((b) => {
    const c = treasuryCost(s, b.id);
    return c !== null && c <= crownsFree(s);
  });
  // the flow chips follow the works on screen (0.21.0: Manufaktur or Hafen-Kontor)
  const v = store.view;
  const kontor = inKontor;
  const topFloor = v.floors.reduce((m, f, i) => (f.unlocked ? i : m), 0);
  const prodStation = (`f${topFloor}`) as StationId;
  const chips: { id: StationId; key: 'production' | 'lift' | 'ship'; label: string; icon: ReactNode; v: string }[] = [
    // shown as money per second (sale price incl. crowns), so the chips match the income line
    { id: prodStation, key: 'production', label: 'Produktion', icon: <IconBox />, v: formatRate(flow.production.mul(flow.priceFactor), n, unit) },
    { id: 'lift', key: 'lift', label: kontor ? 'Winde' : 'Aufzug', icon: <IconLift />, v: formatRate(flow.lift.mul(flow.priceFactor), n, unit) },
    { id: 'ship', key: 'ship', label: kontor ? 'Zug' : 'Versand', icon: <IconTruck />, v: formatRate(flow.ship.mul(flow.priceFactor), n, unit) },
  ];
  return (
    <div className="topbar" ref={refEl}>
      <div className="money-row">
        <div className={`money panel ${bumping ? 'bump' : ''}`}>
          <span className="coin" id="money-anchor">
            <IconCoin size={38} />
          </span>
          <div className="money-text">
            <span className="money-value" data-testid="money">
              {formatMoney(wallet, n, unit)}
            </span>
            <span className="money-rate">+{formatRate(measured, n, unit)}</span>
          </div>
        </div>
        {(prestigeUnlocked(s) || s.prestige.crowns > 0) && (
          <button className={`btn icon-btn crown-btn ${claimable > 0 || treasuryReady ? 'ready' : ''}`} onClick={onPrestige} aria-label="Marke verkaufen und Schatzkammer" data-testid="crown-btn">
            <IconCrown size={30} />
            {claimable > 0 && <span className="crown-badge">+{formatNumber(claimable, n, 0)}</span>}
          </button>
        )}
        <button className="btn icon-btn" onClick={onSettings} aria-label="Einstellungen">
          <IconGear size={30} />
        </button>
      </div>
      <div className="flow" aria-label="Logistikkette">
        {chips.map((c) => (
          <button key={c.key} className={`flow-chip ${showBottleneck && flow.bottleneck === c.key ? 'bottleneck' : ''}`} onClick={() => onStation(c.id)}>
            {c.icon}
            <span className="v">
              <span className="k">{showBottleneck && flow.bottleneck === c.key ? 'Engpass' : c.label}</span>
              <span className="n">{c.v}</span>
            </span>
          </button>
        ))}
      </div>
      {s.boosts.length > 0 && (
        <div className="boosts">
          {s.boosts.map((b) => (
            <span key={b.kind} className={`boost ${b.kind}`} data-testid={`boost-${b.kind}`}>
              <IconBolt />
              {BOOST_NAME[b.kind]} ×{b.factor} · {formatDuration(Math.ceil(b.remaining))}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

const BOOST_NAME: Record<BoostKind, string> = { rush: 'Goldrausch', express: 'Express', gift: 'Geschenk' };

export function QuestCard({ onFocus, onClaim, onOpenGoals }: { onFocus: (id: StationId) => void; onClaim: () => void; onOpenGoals: () => void }) {
  useGameVersion();
  const store = useStore();
  const q = currentQuest(store.state);
  const [open, setOpen] = useState(true);
  if (!q) return <DailyCard onOpenGoals={onOpenGoals} />;
  const n = store.state.settings.notation;
  const frac = Math.min(1, q.progress / q.def.target);
  const progressText = q.def.target >= 100 ? `${Math.round(frac * 100)} %` : `${Math.floor(q.progress)}/${q.def.target}`;
  return (
    <div
      className={`quest panel ${q.done ? 'done' : ''}`}
      onClick={() => {
        if (q.done) return;
        setOpen((o) => !o);
        if (q.def.focus) onFocus(q.def.focus);
      }}
      data-testid="quest"
    >
      <div className="qicon">{q.done ? <IconGift size={28} /> : <IconQuest size={28} />}</div>
      <div className="qbody">
        <div className="qtitle">{q.def.title}</div>
        {open && <div className="qtext">{q.def.text}</div>}
        <div className="qmeta">
          <div className="bar gold">
            <i style={{ width: `${frac * 100}%` }} />
          </div>
          <span>{progressText}</span>
          <span>+{formatMoney(q.def.reward, n)}</span>
        </div>
      </div>
      {q.done && (
        <button
          className="btn gold small"
          onClick={(e) => {
            e.stopPropagation();
            onClaim();
          }}
          data-testid="claim"
        >
          <IconGift size={18} /> Abholen
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

/** After the guided quests: the next open daily goal sits where the quest card was. */
function DailyCard({ onOpenGoals }: { onOpenGoals: () => void }) {
  const store = useStore();
  const s = store.state;
  const i = s.daily.goals.findIndex((g) => !g.claimed);
  if (i < 0) return null;
  const g = s.daily.goals[i];
  const t = DAILY_BY_ID[g.id];
  if (!t) return null;
  const done = g.progress >= g.target;
  const frac = Math.min(1, g.progress / g.target);
  return (
    <div className={`quest panel daily-card ${done ? 'done' : ''}`} onClick={onOpenGoals} data-testid="daily-card">
      <div className="qicon">
        <img className="icon-img" src={artUrl(GOAL_ICON[t.icon])} alt="" style={{ width: 28, height: 28 }} />
      </div>
      <div className="qbody">
        <div className="qtitle">Tagesziel: {dailyTitle(s, t, g.target)}</div>
        <div className="qmeta">
          <div className="bar gold">
            <i style={{ width: `${frac * 100}%` }} />
          </div>
          <span>{Math.floor(frac * 100)} %</span>
          <span>+{DAILY_REWARD.amount} Rezeptpunkte</span>
        </div>
      </div>
      {done && (
        <button
          className="btn gold small"
          onClick={(e) => {
            e.stopPropagation();
            store.claimDaily(i);
          }}
          data-testid="claim-daily-card"
        >
          <IconGift size={18} /> Abholen
        </button>
      )}
    </div>
  );
}

export function BottomNav({ onOpen, refEl }: { onOpen: (what: 'overview' | 'managers' | 'quests' | 'contracts' | 'research' | 'stats' | 'friends') => void; refEl: React.Ref<HTMLDivElement> }) {
  useGameVersion();
  const store = useStore();
  const s = store.state;
  const readySkill = s.managers.some((m) => m.assignedTo && m.skillCooldown <= 0 && m.skillActive <= 0);
  const unmanaged = s.floors.some((f) => f.unlocked && !f.managerId) || !s.lift.managerId || !s.ship.managerId;
  const q = currentQuest(s);
  const labIdle = s.research.open && !s.research.active && RESEARCH.some((n) => whyNot(s, n.id) === null);
  const ca = s.contracts.active;
  const contractAttention = s.contracts.open && (ca ? ca.status !== 'active' : s.contracts.offers.some(Boolean));
  const friendRequests = useFriends()?.incoming ?? 0;
  return (
    <nav className="nav panel" ref={refEl}>
      <button onClick={() => onOpen('overview')} data-testid="nav-overview">
        <IconFactory size={30} />
        Werk
      </button>
      <button onClick={() => onOpen('managers')} data-testid="nav-managers">
        <IconManager size={30} />
        Manager
        {(unmanaged || readySkill) && <span className="dot" />}
      </button>
      <button onClick={() => onOpen('quests')} data-testid="nav-goals">
        <IconQuest size={30} />
        Ziele
        {(q?.done || goalsAttention(s) > 0) && <span className="dot" />}
      </button>
      <button onClick={() => onOpen('contracts')} data-testid="nav-contracts" className={s.contracts.open ? '' : 'locked'}>
        <img src={artUrl('vertraege/siegel/angebot')} alt="" />
        Verträge
        {contractAttention && <span className="dot" />}
      </button>
      <button onClick={() => onOpen('research')} data-testid="nav-research" className={s.research.open ? '' : 'locked'}>
        <IconLab size={30} />
        Labor
        {labIdle && <span className="dot" />}
      </button>
      <button onClick={() => onOpen('friends')} data-testid="nav-holding">
        <HoldingIcon size={28} />
        Holding
        {friendRequests > 0 && <span className="dot" />}
      </button>
      <button onClick={() => onOpen('stats')} data-testid="nav-stats">
        <IconStats size={30} />
        Statistik
      </button>
    </nav>
  );
}

/* ------------------------------------------------------------------ */

export interface ToastItem {
  id: number;
  text: string;
  tone?: string;
}

export function Toasts({ items }: { items: ToastItem[] }) {
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.tone ?? ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function OfflineDialog({ onCollect }: { onCollect: () => void }) {
  useGameVersion();
  const store = useStore();
  const r = store.offlineReport;
  if (!r) return null;
  const n = store.state.settings.notation;
  const stageName = r.bottleneck === 'lift' ? 'der Aufzug' : r.bottleneck === 'ship' ? 'der Versand' : 'die Produktion';
  const worstFloor = r.floorStallShare.reduce((best, v, i) => (v > best.v ? { i, v } : best), { i: -1, v: 0 });
  return (
    <div className="dialog-wrap">
      <div className="dialog panel" data-testid="offline-dialog">
        <div className="burst" />
        <IconWatch size={56} />
        <br />
        <span className="ribbon">Willkommen zurück!</span>
        <h2>Deine Manufaktur hat weitergearbeitet</h2>
        <p>
          Du warst {formatDuration(r.awaySeconds)} weg
          {r.capped ? ` – angerechnet werden höchstens ${formatDuration(R.offlineSeconds(store.state))}` : ''}.
        </p>
        <div className="big-amount">
          <IconCoin size={38} /> {formatMoney(r.earned, n)}
        </div>
        <p>Produzierte Ware im Wert von {formatMoney(r.produced, n)}.</p>
        {r.kontorEarned.gt(0) && <p data-testid="offline-kontor">Davon brachten die Züge des Hafen-Kontors {formatMoney(r.kontorEarned, n)}.</p>}
        {r.researchDone.length > 0 && <p>Im Rezeptlabor fertig geworden: {r.researchDone.map((id) => labName(id, RESEARCH_BY_ID)).join(', ')}.</p>}
        {worstFloor.v > 0.25 && (
          <p>
            Engpass: {stageName}. Etage {worstFloor.i + 1} war {Math.round(worstFloor.v * 100)} % der Zeit voll – hier lohnt sich jetzt ein Upgrade.
          </p>
        )}
        <button className="btn gold block buy-btn" onClick={onCollect} style={{ marginTop: 10 }} data-testid="collect">
          Einsammeln
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

