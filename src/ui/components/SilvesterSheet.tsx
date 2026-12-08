import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CHARMS, FUNKE, IGNITER, NEUJAHR_DAY, SILVESTER_DAYS, SILVESTER_MANAGER_NAME, SILVESTER_SHOP, SILVESTER_STATIONS, type CharmReward, type SilvesterPerk } from '../../config/silvester';
import { formatDuration, formatNumber } from '../../core/format';
import { artUrl } from '../../render/assets';
import { eventNow } from '../../game/clock';
import type { UiEvent } from '../../game/GameStore';
import { nextDoubling } from '../../sim/winter';
import {
  batchSparks,
  charm,
  charmDateLabel,
  charmRewardLabel,
  charmState,
  charmsWaiting,
  igniterPrice,
  igniterTaps,
  msToMidnight,
  silvesterOfflineHours,
  silvesterRunning,
  sparkMarketOpen,
  sparkShopBought,
  sparkShopPrice,
  sparkShopStock,
  sparksPerSecond,
  stationAuto,
  stationAutoDay,
  stationAvailable,
  stationBuildDay,
  stationUpgradeCost,
  type CharmState,
  type SilvesterPhase,
} from '../../sim/silvester';
import type { GameState } from '../../sim/types';
import { useGameVersion, useStore } from '../useGame';
import { Sheet } from './Hud';
import { WinterButton } from './WinterSheet';

export type SilvesterTab = 'werkstatt' | 'gluecksbringer' | 'markt';

function Art({ k, size, className, style }: { k: string; size: number; className?: string; style?: CSSProperties }) {
  return <img className={className ?? 'icon-img'} src={artUrl(k)} alt="" style={{ width: size, height: size, objectFit: 'contain', ...style }} draggable={false} />;
}

const sparks = (s: GameState, v: number) => formatNumber(v, s.settings.notation, 0);

const PERK_ART: Record<SilvesterPerk, string> = {
  markt: 'silvester/oberflaeche/markt_siegel',
  auto0: 'silvester/gluecksbringer/schornsteinfeger',
  auto1: 'silvester/gluecksbringer/gluecksschwein',
  auto2: 'silvester/gluecksbringer/kleeblatt',
  station1: 'silvester/produkte/rakete',
  station2: 'silvester/produkte/batterie',
  mehr25: 'silvester/produkte/schwarzpulver',
  mehr50: 'silvester/requisiten/pulverfaesser',
  offline: 'oberflaeche/offline',
  tagesziele: 'oberflaeche/auftraege',
};

function rewardArt(r: CharmReward): string {
  switch (r.kind) {
    case 'stars':
      return FUNKE;
    case 'recipePoints':
      return 'forschung/forschungsmarke';
    case 'goldenBean':
      return 'produkte/goldene_kakaobohne';
    case 'managerHireCredit':
      return 'oberflaeche/manager';
    case 'meisterin':
      return 'silvester/figuren/feuerwerksmeisterin_portrait';
    case 'perk':
      return PERK_ART[r.perk];
  }
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(eventNow());
  useEffect(() => {
    const t = setInterval(() => setNow(eventNow()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function phaseLine(p: SilvesterPhase, now: number): string {
  if (p.kind === 'active') {
    if (p.day === NEUJAHR_DAY - 1) return `Silvester · noch ${formatDuration(Math.ceil(msToMidnight(now) / 1000))} bis Mitternacht`;
    if (p.day === NEUJAHR_DAY) return 'Neujahr · Frohes neues Jahr!';
    if (p.day === SILVESTER_DAYS) return 'Letzter Tag des Events';
    return `${charmDateLabel(p.day)} · Glücksbringer ${p.day} wartet`;
  }
  if (p.kind === 'ended') return 'Das Silvester-Event ist vorbei';
  return '';
}

/* ------------------------------------------------------------------------- */
/* Feuerwerk (show at the turn of the year)                                    */
/* ------------------------------------------------------------------------- */

const BURSTS = [
  { x: 22, y: 28, color: 'gold', delay: 0 },
  { x: 72, y: 22, color: 'rot', delay: 0.5 },
  { x: 50, y: 46, color: 'petrol', delay: 1.0 },
  { x: 30, y: 60, color: 'rot', delay: 1.6 },
  { x: 78, y: 56, color: 'gold', delay: 2.1 },
  { x: 48, y: 18, color: 'petrol', delay: 2.7 },
] as const;

/** Bursts of sparks over the dialog; still pictures for reduced motion. */
export function Fireworks({ loop = true }: { loop?: boolean }) {
  return (
    <div className={`fireworks ${loop ? 'loop' : ''}`} aria-hidden="true" data-testid="fireworks">
      {BURSTS.map((b, i) => (
        <span key={i} className={`fw-burst fw-${b.color}`} style={{ left: `${b.x}%`, top: `${b.y}%`, animationDelay: `${b.delay}s` } as CSSProperties}>
          <img src={artUrl(`silvester/effekte/feuerwerk_${b.color}`)} alt="" draggable={false} style={{ animationDelay: `${b.delay}s` }} />
          {Array.from({ length: 12 }, (_, k) => (
            <i key={k} style={{ '--a': `${k * 30}deg`, animationDelay: `${b.delay}s` } as CSSProperties} />
          ))}
        </span>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Werkstatt                                                                   */
/* ------------------------------------------------------------------------- */

interface Float {
  id: number;
  station: number;
  text: string;
}

function StationCard({ i, floats }: { i: number; floats: Float[] }) {
  const store = useStore();
  const s = store.state;
  const p = store.silvester;
  const def = SILVESTER_STATIONS[i];
  const f = s.silvester.stations[i];
  const running = silvesterRunning(p);
  const auto = stationAuto(s, i);

  if (!f.built) {
    const canBuild = running && stationAvailable(s, i);
    return (
      <div className={`wf-card sv-card locked ${canBuild ? 'buildable' : ''}`} data-testid={`sv-${i}`}>
        <img className="wf-bg" src={artUrl(def.bg)} alt="" draggable={false} />
        <img className="wf-machine" src={artUrl(def.machineArt)} alt="" draggable={false} />
        <div className="wf-plate">
          {i + 1} · {def.name}
        </div>
        <div className="wf-lock">
          {canBuild ? (
            <button className="btn gold" onClick={() => store.silvesterBuild(i)} disabled={s.silvester.sparks < def.build} data-testid={`sv-build-${i}`}>
              Bauen · {sparks(s, def.build)} <Art k={FUNKE} size={18} />
            </button>
          ) : (
            <span className="wf-lock-text">
              <Art k="oberflaeche/gesperrt" size={22} />
              {running ? `Ab dem ${charmDateLabel(stationBuildDay(i))} · ${def.product}` : def.product}
            </span>
          )}
        </div>
      </div>
    );
  }

  const cost = stationUpgradeCost(s, i);
  const per = batchSparks(s, i);
  const next = nextDoubling(f.level);
  const taps = running ? igniterTaps(s) : 0;
  const tapHint = running && !auto && !f.running && taps === 0;
  return (
    <div
      className={`wf-card sv-card ${f.running ? 'running' : ''} ${running ? '' : 'frozen'} ${taps > 0 ? 'clicking' : ''}`}
      onClick={() => running && store.silvesterTap(i)}
      role="button"
      aria-label={`${def.name} antippen`}
      data-testid={`sv-${i}`}
    >
      <img className="wf-bg" src={artUrl(def.bg)} alt="" draggable={false} />
      <img className="wf-prop" src={artUrl(def.prop)} alt="" draggable={false} />
      <img className="wf-machine" src={artUrl(def.machineArt)} alt="" draggable={false} />
      <div className="wf-plate">
        {i + 1} · {def.name}
      </div>
      <div className="wf-level">
        <small>Stufe</small>
        <b>{f.level}</b>
      </div>
      {tapHint && <div className="wf-hint">Tippen!</div>}
      {(auto || taps > 0) && (
        <div className="wf-auto">
          {auto && (
            <>
              <Art k="silvester/effekte/funkenregen" size={14} /> Helfer {def.helperVerb}
            </>
          )}
          {auto && taps > 0 && ' · '}
          {taps > 0 && (
            <span className="wf-clicker" data-testid={`sv-igniter-${i}`}>
              <Art k={IGNITER.icon} size={13} /> {taps}×/s
            </span>
          )}
        </div>
      )}
      {floats
        .filter((x) => x.station === i)
        .map((x) => (
          <div key={x.id} className="wf-float">
            <Art k={FUNKE} size={18} />
            {x.text}
          </div>
        ))}
      <div className="wf-foot" onClick={(e) => e.stopPropagation()}>
        <div className="wf-progress">
          <div className="bar gold">
            <i style={{ width: `${Math.min(1, f.progress) * 100}%` }} />
          </div>
          <span>
            +{sparks(s, per)} <Art k={FUNKE} size={13} /> · {def.cycle} s{f.level < next && <em> · ×2 ab Stufe {next}</em>}
          </span>
        </div>
        <button className="btn gold small wf-up" onClick={() => store.silvesterUpgrade(i)} disabled={!running || s.silvester.sparks < cost} data-testid={`sv-up-${i}`}>
          <Art k="oberflaeche/upgrade" size={16} /> {sparks(s, cost)}
        </button>
      </div>
    </div>
  );
}

function WorkshopTab() {
  const store = useStore();
  const s = store.state;
  const p = store.silvester;
  const [floats, setFloats] = useState<Float[]>([]);
  const id = useRef(0);
  useEffect(
    () =>
      store.onUiEvent((e: UiEvent) => {
        if (e.type !== 'silvesterBatch') return;
        const f: Float = { id: ++id.current, station: e.station, text: `+${formatNumber(e.sparks, store.state.settings.notation, 0)}` };
        setFloats((l) => [...l.slice(-5), f]);
        setTimeout(() => setFloats((l) => l.filter((x) => x.id !== f.id)), 1100);
      }),
    [store],
  );
  const autoNext = [0, 1, 2].find((i) => s.silvester.stations[i].built && !stationAuto(s, i));
  let tip: string;
  if (p.kind === 'ended') tip = `Was für ein Feuerwerk! Du hast ${sparks(s, s.silvester.earned)} Funken gesammelt. Bis zum nächsten Jahreswechsel!`;
  else if (autoNext !== undefined)
    tip = `Tippe auf eine Station, um eine Charge zu starten. Ab dem ${charmDateLabel(stationAutoDay(autoNext))} hilft ein Glücksbringer und sie arbeitet allein weiter, auch wenn du weg bist (bis ${silvesterOfflineHours(s)} h).`;
  else tip = `Alle Helfer arbeiten. Während du weg bist, läuft die Werkstatt bis zu ${silvesterOfflineHours(s)} Stunden weiter.`;
  return (
    <>
      {s.silvester.stations.map((_, i) => (
        <StationCard key={i} i={i} floats={floats} />
      ))}
      <div className="w-host">
        <img src={artUrl('silvester/figuren/feuerwerksmeisterin')} alt="" draggable={false} />
        <div className="w-bubble">
          <b>{SILVESTER_MANAGER_NAME}</b>
          <span>{tip}</span>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------------- */
/* Glücksbringer                                                               */
/* ------------------------------------------------------------------------- */

const TILE_ART: Record<CharmState, string> = {
  locked: 'silvester/kalender/kachel_gesperrt',
  available: 'silvester/kalender/kachel_verfuegbar',
  open: 'silvester/kalender/kachel_geoeffnet',
  claimed: 'silvester/kalender/kachel_abgeholt',
};

function CharmsTab({ onCharm }: { onCharm: (day: number) => void }) {
  const store = useStore();
  const s = store.state;
  const p = store.silvester;
  const now = useNow();
  const today = p.kind === 'active' ? p.day : 0;
  return (
    <>
      <div className="sv-sky">
        <div className="sv-grid">
          {CHARMS.map((c) => {
            const st = charmState(s, c.day, p);
            return (
              <button
                key={c.day}
                className={`sv-tile ${st} ${c.day === today ? 'today' : ''} ${c.day === NEUJAHR_DAY ? 'neujahr' : ''}`}
                onClick={() => onCharm(c.day)}
                aria-label={`Glücksbringer ${charmDateLabel(c.day)}`}
                data-testid={`charm-${c.day}`}
              >
                <img src={artUrl(TILE_ART[st])} alt="" draggable={false} />
                {st === 'claimed' ? <img className="sv-tile-charm" src={artUrl(c.icon)} alt="" draggable={false} /> : null}
                <span className="sv-tile-date">{charmDateLabel(c.day)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="w-cal-note">
        {p.kind === 'active' && p.day < SILVESTER_DAYS && `Nächster Glücksbringer in ${formatDuration(Math.ceil(msToMidnight(now) / 1000))}. Verpasste kannst du bis zum 6. Januar nachholen.`}
        {p.kind === 'active' && p.day === SILVESTER_DAYS && 'Heute ist der letzte Tag: Hol dir alle Glücksbringer bis Mitternacht.'}
        {p.kind === 'ended' && `Du hast ${s.silvester.claimed.length} von ${SILVESTER_DAYS} Glücksbringern gesammelt.`}
      </p>
    </>
  );
}

function CharmDialog({ day, onClose }: { day: number; onClose: () => void }) {
  useGameVersion();
  const store = useStore();
  const s = store.state;
  const p = store.silvester;
  const c = charm(day)!;
  const st = charmState(s, day, p);
  const [justClaimed, setJustClaimed] = useState(false);
  const locked = st === 'locked';
  const showRewards = !locked || s.silvester.claimed.includes(day);
  const show = day === NEUJAHR_DAY && justClaimed;
  return (
    <div className="dialog-wrap" onClick={onClose}>
      <div className={`dialog panel w-door-dialog sv-dialog ${st}`} onClick={(e) => e.stopPropagation()} data-testid="charm-dialog">
        {show && <Fireworks />}
        <div className="w-door-day">{charmDateLabel(day)}</div>
        {locked ? (
          <>
            <img className="w-door-big" src={artUrl('silvester/oberflaeche/knallbonbon')} alt="" draggable={false} />
            <h2>Noch eingepackt</h2>
            <p>{p.kind === 'ended' ? 'Das Silvester-Event ist vorbei.' : `Dieser Glücksbringer wartet bis zum ${charmDateLabel(day)} um Mitternacht.`}</p>
          </>
        ) : (
          <>
            <div className="w-gift-stage">
              <img className={`w-gift sv-charm ${justClaimed || st === 'claimed' ? 'done' : ''}`} src={artUrl(c.icon)} alt="" draggable={false} />
              <img className="w-glint" src={artUrl('silvester/effekte/funkenregen')} alt="" draggable={false} />
            </div>
            <span className="sv-charm-name">{c.name}</span>
            <h2>{c.title}</h2>
            <p>{c.text}</p>
          </>
        )}
        {showRewards && (
          <div className="w-rewards">
            {c.rewards.map((r, k) => (
              <span className="w-reward" key={k}>
                <Art k={rewardArt(r)} size={30} />
                {charmRewardLabel(r)}
              </span>
            ))}
          </div>
        )}
        <div className="dialog-actions">
          {st === 'open' && (
            <button
              className="btn gold"
              onClick={() => {
                if (store.claimCharm(day)) setJustClaimed(true);
              }}
              data-testid="charm-claim"
            >
              Abholen
            </button>
          )}
          {st !== 'open' && (
            <button className="btn" onClick={onClose} data-testid="charm-close">
              {justClaimed ? (day === NEUJAHR_DAY ? 'Prosit Neujahr!' : 'Viel Glück!') : 'Schließen'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Funkenmarkt                                                                 */
/* ------------------------------------------------------------------------- */

function IgniterCard() {
  const store = useStore();
  const s = store.state;
  const p = store.silvester;
  const open = sparkMarketOpen(s, p);
  const lvl = s.silvester.igniter;
  const max = IGNITER.prices.length;
  const price = igniterPrice(s);
  const next = lvl < max ? IGNITER.perSecond[lvl] : null;
  return (
    <div className={`w-shop-row w-clicker ${price === null ? 'soldOut' : 'available'}`} data-testid="shop-igniter">
      <span className="w-shop-icon">
        <Art k={IGNITER.icon} size={36} />
      </span>
      <div className="goal-body">
        <b>
          Zündautomat <small className="w-clicker-level">Stufe {lvl}/{max}</small>
        </b>
        <small>
          {lvl > 0
            ? `Tippt ${igniterTaps(s)}× pro Sekunde auf jede Station der Feuerwerk-Werkstatt, auch auf stehende.`
            : 'Tippt von allein auf jede Station der Feuerwerk-Werkstatt: startet stehende Chargen und treibt laufende an.'}
        </small>
        {next !== null && (
          <small className="w-shop-count">
            Stufe {lvl + 1}: {next}× pro Sekunde
          </small>
        )}
        <span className="w-clicker-pips" aria-hidden="true">
          {IGNITER.prices.map((_, k) => (
            <i key={k} className={k < lvl ? 'on' : ''} />
          ))}
        </span>
      </div>
      {price === null ? (
        <span className="w-shop-state">Höchste Stufe</span>
      ) : (
        <button className="btn gold small" disabled={!open || s.silvester.sparks < price} onClick={() => store.buyIgniter()} data-testid="buy-igniter">
          {sparks(s, price)} <Art k={FUNKE} size={16} />
        </button>
      )}
    </div>
  );
}

function MarketTab() {
  const store = useStore();
  const s = store.state;
  const p = store.silvester;
  const open = sparkMarketOpen(s, p);
  return (
    <>
      {!open && (
        <div className="w-note">
          <Art k="oberflaeche/gesperrt" size={24} />
          {p.kind === 'ended' ? 'Der Funkenmarkt hat geschlossen.' : 'Der Funkenmarkt öffnet mit dem ersten Glücksbringer am 27. Dezember.'}
        </div>
      )}
      <IgniterCard />
      {open && <p className="flavor">Jede Ware gibt es einmal am Tag – um Mitternacht wird nachgefüllt.</p>}
      {SILVESTER_SHOP.map((item) => {
        const stock = sparkShopStock(s, item, p);
        const price = sparkShopPrice(s, item);
        const bought = sparkShopBought(s, item.id);
        return (
          <div className={`w-shop-row ${stock}`} key={item.id} data-testid={`spark-${item.id}`}>
            <span className="w-shop-icon">
              <Art k={item.icon} size={40} />
            </span>
            <div className="goal-body">
              <b>{item.name}</b>
              <small>{item.text}</small>
              <small className="w-shop-count">
                {bought}/{item.max} gekauft
              </small>
            </div>
            {stock === 'soldOut' ? (
              <span className="w-shop-state">Ausverkauft</span>
            ) : stock === 'today' ? (
              <span className="w-shop-state">Morgen wieder</span>
            ) : (
              <button className="btn gold small" disabled={!open || s.silvester.sparks < price} onClick={() => store.buySparks(item.id)} data-testid={`buy-spark-${item.id}`}>
                {sparks(s, price)} <Art k={FUNKE} size={16} />
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

/* ------------------------------------------------------------------------- */

export function SilvesterSheet({ onClose, initial }: { onClose: () => void; initial?: SilvesterTab }) {
  useGameVersion();
  const store = useStore();
  const s = store.state;
  const p = store.silvester;
  const now = useNow();
  const waiting = charmsWaiting(s, p);
  const [tab, setTab] = useState<SilvesterTab>(initial ?? (waiting > 0 ? 'gluecksbringer' : 'werkstatt'));
  const [dialog, setDialog] = useState<number | null>(null);
  const rate = sparksPerSecond(s, true);
  const affordable = sparkMarketOpen(s, p) ? SILVESTER_SHOP.filter((x) => sparkShopStock(s, x, p) === 'available' && s.silvester.sparks >= sparkShopPrice(s, x)).length : 0;
  const dots: Record<SilvesterTab, number> = { werkstatt: 0, gluecksbringer: waiting, markt: affordable };
  return (
    <Sheet
      title="Feuerwerk-Werkstatt"
      sub={phaseLine(p, now)}
      icon={<img src={artUrl('silvester/oberflaeche/werkstatt')} alt="" draggable={false} />}
      onClose={onClose}
      className="winter-sheet silvester-sheet"
    >
      <div className="w-stars" data-testid="silvester-sparks">
        <Art k={FUNKE} size={34} />
        <b>{sparks(s, s.silvester.sparks)}</b>
        <span>Funken{rate > 0 && silvesterRunning(p) ? ` · +${formatNumber(rate, s.settings.notation, 1)}/s` : ''}</span>
      </div>
      <div className="tabs goal-tabs" role="tablist">
        {(
          [
            ['werkstatt', 'Werkstatt'],
            ['gluecksbringer', 'Glücksbringer'],
            ['markt', 'Funkenmarkt'],
          ] as [SilvesterTab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} data-testid={`svtab-${id}`}>
            {label}
            {dots[id] > 0 && <span className="tab-dot">{dots[id]}</span>}
          </button>
        ))}
      </div>
      {tab === 'werkstatt' && <WorkshopTab />}
      {tab === 'gluecksbringer' && (
        <CharmsTab
          onCharm={(day) => {
            if (charmState(s, day, p) === 'available') store.openCharm(day);
            setDialog(day);
          }}
        />
      )}
      {tab === 'markt' && <MarketTab />}
      {dialog !== null && <CharmDialog day={dialog} onClose={() => setDialog(null)} />}
    </Sheet>
  );
}

/** Round button on the main screen (27 December to 10 January); takes the Advent button's place. */
export function SilvesterButton({ onOpen, style }: { onOpen: () => void; style?: CSSProperties }) {
  useGameVersion();
  const store = useStore();
  const p = store.silvester;
  if (p.kind === 'off') return null;
  const n = charmsWaiting(store.state, p);
  return (
    <button className={`winter-btn silvester-btn ${n > 0 ? 'ready' : ''}`} style={style} onClick={onOpen} aria-label="Silvester-Event öffnen" data-testid="silvester-btn">
      <img src={artUrl('silvester/oberflaeche/werkstatt')} alt="" draggable={false} />
      <span className="winter-btn-label">{p.kind === 'active' ? (p.day === NEUJAHR_DAY - 1 ? 'Silvester' : charmDateLabel(p.day)) : 'Silvester'}</span>
      {n > 0 && <span className="winter-btn-badge">{n}</span>}
    </button>
  );
}

/** The event button: Silvester from 27 December, before that the Advent (0.20.0). */
export function SeasonButton({ onWinter, onSilvester, style }: { onWinter: () => void; onSilvester: () => void; style?: CSSProperties }) {
  useGameVersion();
  const store = useStore();
  return store.silvester.kind !== 'off' ? <SilvesterButton onOpen={onSilvester} style={style} /> : <WinterButton onOpen={onWinter} style={style} />;
}
