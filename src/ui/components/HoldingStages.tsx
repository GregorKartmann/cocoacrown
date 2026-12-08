import { useState } from 'react';
import { formatMoney } from '../../core/format';
import { artUrl } from '../../render/assets';
import { CATEGORY_NAMES } from '../../config/content';
import {
  HOLDING_CATEGORIES,
  HOLDING_CATEGORY,
  HOLDING_MAX_LEVEL,
  HOLDING_RESOURCE,
  MANAGER_POINTS,
  stageNeeds,
  type HoldingCategory,
  type HoldingResource,
} from '../../config/holding';
import type { Friends } from '../../cloud/friends';
import type { HoldingInfo } from '../../cloud/social';
import { useGameVersion, useStore } from '../useGame';
import { Portrait } from '../icons';

const RARITY = ['Gewöhnlich', 'Selten', 'Episch', 'Legendär'];

export function ResIcon({ res, size = 20 }: { res: HoldingResource; size?: number }) {
  return <img className="icon-img" src={artUrl(HOLDING_RESOURCE[res].icon)} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: 'contain' }} draggable={false} />;
}

const fmt = (n: number) => n.toLocaleString('de-DE');

export function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
  return `vor ${Math.round(s / 86400)} Tagen`;
}

/** Quick amounts for one resource of the running stage or the weekly goal (`id`: "<category>-<resource>" for test ids). */
export function GiveRow({ id, res, missing, todayLeft, onGive }: { id: string; res: HoldingResource; missing: number; todayLeft: number; onGive: (n: number) => Promise<unknown> }) {
  useGameVersion();
  const store = useStore();
  const [busy, setBusy] = useState(false);
  const have = store.holdingAvailable(res);
  const max = Math.max(0, Math.min(have, missing, todayLeft));
  const steps = { anteile: [10, 60], rezeptpunkte: [10, 100], bohnen: [1], kronen: [10, 50], manager: [] }[res];
  const give = async (n: number) => {
    setBusy(true);
    await onGive(n);
    setBusy(false);
  };
  const price = res === 'anteile' ? store.sharePrice() : null;
  return (
    <div className="give-row" data-testid={`give-${id}`}>
      <div className="give-head">
        <ResIcon res={res} size={24} />
        <span>
          <b>{HOLDING_RESOURCE[res].name}</b>
          <small>
            du hast {fmt(have)} · heute noch {fmt(todayLeft)}
            {price && ` · 1 Anteil = ${formatMoney(price, store.state.settings.notation)}`}
          </small>
        </span>
      </div>
      <div className="give-buttons">
        {steps
          .filter((n) => n < max)
          .map((n) => (
            <button key={n} className="btn small" disabled={busy} onClick={() => void give(n)}>
              {fmt(n)}
            </button>
          ))}
        <button className="btn gold small" disabled={busy || max < 1} onClick={() => void give(max)} data-testid={`give-max-${id}`}>
          {max < 1 ? (todayLeft < 1 ? 'Tageslimit erreicht' : 'Nichts übrig') : `${fmt(max)} geben${price ? ` (${formatMoney(price.mul(max), store.state.settings.notation)})` : ''}`}
        </button>
      </div>
      {res === 'kronen' && max > 0 && <small className="cloud-small">Abgegebene Kronen fehlen danach bei deinem Kronen-Bonus und den Kronen-Siegeln.</small>}
    </div>
  );
}

/** Pick a manager to hand over; rarer ones count more (`id`: category or "woche" for test ids). */
export function GiveManager({ id, todayLeft, onGive }: { id: string; todayLeft: number; onGive: (points: number, managerId: string) => Promise<unknown> }) {
  useGameVersion();
  const store = useStore();
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = [...store.state.managers].sort((a, b) => Number(!!a.assignedTo) - Number(!!b.assignedTo) || a.rarity - b.rarity);
  return (
    <div className="give-row" data-testid={`give-${id}-manager`}>
      <div className="give-head">
        <ResIcon res="manager" size={24} />
        <span>
          <b>Manager abgeben</b>
          <small>
            Gewöhnlich 1, Selten 2, Episch 4, Legendär 8 Punkte · heute noch {todayLeft} Punkte
          </small>
        </span>
      </div>
      {list.length === 0 && <p className="cloud-text">Du hast keine Manager.</p>}
      <div className="give-managers">
        {list.slice(0, 12).map((m) => {
          const pts = MANAGER_POINTS[m.rarity];
          return (
            <div className="give-manager" key={m.id}>
              <Portrait m={m} size={38} />
              <span className="give-manager-text">
                <b>{m.name}</b>
                <small>
                  {RARITY[m.rarity]} · {pts} {pts === 1 ? 'Punkt' : 'Punkte'}
                  {m.assignedTo ? ` · arbeitet (${CATEGORY_NAMES[m.category]})` : ' · frei'}
                </small>
              </span>
              <button
                className="btn small"
                disabled={busy || pts > todayLeft}
                onClick={async () => {
                  if (armed !== m.id) return setArmed(m.id);
                  setArmed(null);
                  setBusy(true);
                  await onGive(pts, m.id);
                  setBusy(false);
                }}
                data-testid={`give-manager-${m.id}`}
              >
                {armed === m.id ? 'Sicher?' : 'Abgeben'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CategoryCard({ f, h, cat, open, onToggle }: { f: Friends; h: HoldingInfo; cat: HoldingCategory; open: boolean; onToggle: () => void }) {
  const def = HOLDING_CATEGORY[cat];
  const level = h.levels?.[cat] ?? 0;
  const max = level >= HOLDING_MAX_LEVEL;
  const needs = stageNeeds(cat, level + 1);
  const prog = h.progress?.[cat] ?? {};
  const today = h.today ?? {};
  return (
    <div className={`stage-card ${open ? 'open' : ''}`} data-testid={`stage-${cat}`}>
      <div className="stage-head">
        <img className="stage-icon" src={artUrl(def.icon)} alt="" draggable={false} />
        <span className="stage-title">
          <b>
            {def.name} <small>Stufe {level}/{HOLDING_MAX_LEVEL}</small>
          </b>
          <small>
            {level > 0 ? `Jetzt ${def.bonusText(def.perLevel * level)}` : 'Noch kein Bonus'}
            {!max && (level > 0 ? ` · nächste Stufe ${cat === 'forschung' ? '−' : '+'}${Math.round(def.perLevel * (level + 1) * 100)} %` : ` · Stufe 1: ${def.bonusText(def.perLevel)}`)}
          </small>
        </span>
      </div>
      <div className="stage-pips" aria-label={`Stufe ${level} von ${HOLDING_MAX_LEVEL}`}>
        {Array.from({ length: HOLDING_MAX_LEVEL }, (_, i) => (
          <i key={i} className={i < level ? 'on' : ''} />
        ))}
      </div>
      {max ? (
        <p className="cloud-text">Höchste Stufe erreicht.</p>
      ) : (
        <>
          {(Object.entries(needs) as [HoldingResource, number][]).map(([res, need]) => {
            const have = Math.min(need, prog[res] ?? 0);
            return (
              <div className="stage-need" key={res}>
                <ResIcon res={res} />
                <span className="stage-need-label">{HOLDING_RESOURCE[res].name}</span>
                <span className="bar gold stage-bar">
                  <i style={{ width: `${(have / need) * 100}%` }} />
                </span>
                <small className="stage-need-num">
                  {fmt(have)}/{fmt(need)}
                </small>
              </div>
            );
          })}
          <button className={`btn ${open ? '' : 'gold'} small block`} onClick={onToggle} data-testid={`stage-give-${cat}`}>
            {open ? 'Schließen' : 'Beitragen'}
          </button>
          {open && (
            <div className="give-panel">
              {(Object.entries(needs) as [HoldingResource, number][])
                .filter(([res, need]) => (prog[res] ?? 0) < need)
                .map(([res, need]) => {
                  const left = Math.max(0, HOLDING_RESOURCE[res].perDay - (today[res] ?? 0));
                  return res === 'manager' ? (
                    <GiveManager key={res} id={cat} todayLeft={left} onGive={(pts, mid) => f.contribute(cat, 'manager', pts, mid)} />
                  ) : (
                    <GiveRow key={res} id={`${cat}-${res}`} res={res} missing={need - (prog[res] ?? 0)} todayLeft={left} onGive={(n) => f.contribute(cat, res, n)} />
                  );
                })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Holding-Stufen (0.16.0): four categories, gifts of the members, the latest gifts. */
export function HoldingStages({ f, h }: { f: Friends; h: HoldingInfo }) {
  const [open, setOpen] = useState<HoldingCategory | null>(null);
  if (!h.levels)
    return (
      <div className="friends-box holding-soon">
        <b className="cloud-title">Holding-Stufen</b>
        <span className="cloud-text">Für die Stufen fehlt auf dem Server noch das SQL von 0.16.0 (004_holding_stufen.sql).</span>
      </div>
    );
  const levels = h.levels;
  const bonuses = HOLDING_CATEGORIES.filter((c) => (levels[c] ?? 0) > 0).map((c) => HOLDING_CATEGORY[c].bonusText(HOLDING_CATEGORY[c].perLevel * (levels[c] ?? 0)));
  return (
    <>
      <div className="section-title">Ausbau</div>
      <p className="cloud-text holding-bonus" data-testid="holding-bonus">
        {bonuses.length ? `Eure Boni für alle Mitglieder: ${bonuses.join(', ')}.` : 'Baut die Holding gemeinsam aus: Jede Stufe gibt allen Mitgliedern einen kleinen Bonus.'}
      </p>
      {HOLDING_CATEGORIES.map((c) => (
        <CategoryCard key={c} f={f} h={h} cat={c} open={open === c} onToggle={() => setOpen((o) => (o === c ? null : c))} />
      ))}
    </>
  );
}

/** What the members gave so far and the latest gifts. */
export function HoldingGifts({ h }: { h: HoldingInfo }) {
  return (
    <>
      {(h.totals?.length ?? 0) > 0 && (
        <>
          <div className="section-title">Beiträge</div>
          <div className="friends-box totals" data-testid="holding-totals">
            {h.totals!.map((t) => (
              <div className="total-row" key={t.user_id}>
                <b>{t.username}</b>
                <span className="total-chips">
                  {(Object.entries(t.given) as [HoldingResource, number][]).map(([res, n]) => (
                    <span className="total-chip" key={res}>
                      <ResIcon res={res} size={16} /> {fmt(n)}
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {(h.log?.length ?? 0) > 0 && (
        <>
          <div className="section-title">Zuletzt</div>
          <div className="friends-box log" data-testid="holding-log">
            {h.log!.map((l, i) => (
              <div className="log-row" key={i}>
                <ResIcon res={l.resource} size={16} />
                <span>
                  <b>{l.username}</b> · {fmt(l.amount)} {l.resource === 'manager' ? 'Manager-Punkte' : HOLDING_RESOURCE[l.resource].name} {l.category === 'woche' ? 'fürs Wochenziel' : `für ${HOLDING_CATEGORY[l.category]?.name ?? l.category}`}
                </span>
                <small>{ago(l.at)}</small>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
