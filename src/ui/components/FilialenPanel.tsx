import { useState } from 'react';
import {
  CITIES,
  CITY_BY_ID,
  FILIALE,
  STAR_BONUSES,
  cityBonus,
  cityFactor,
  cityGrade,
  crownsForNextStar,
  currentCity,
  filialenOpen,
  nextNewCity,
  starCost,
  starFactor,
  starRank,
  starValue,
  starsFor,
  type City,
  type CityId,
} from '../../config/filialen';
import { formatMultiplier, formatNumber } from '../../core/format';
import { artUrl } from '../../render/assets';
import { filialeReady } from '../../sim/actions';
import { useGameVersion, useStore } from '../useGame';
import { IconLock } from '../icons';

export function StarIcon({ size = 20 }: { size?: number }) {
  return <img className="icon-img" src={artUrl('filialen/stern')} alt="" style={{ width: size, height: size, objectFit: 'contain' }} draggable={false} />;
}

/** A city as a card: its skyline on the game's sky, crest and name in front. */
function CityCard({ city, label, testId }: { city: City; label: string; testId?: string }) {
  return (
    <div className="city-card" data-testid={testId}>
      {city.skyline && <img className="city-skyline" src={artUrl(city.skyline)} alt="" draggable={false} />}
      <img className="city-crest" src={artUrl(city.crest)} alt="" draggable={false} />
      <span className="city-text">
        <small>{label}</small>
        <b>{city.name}</b>
        <span>{city.flavor}</span>
      </span>
    </div>
  );
}

const pct = (x: number) => `${Math.round(x * 100)}\u00a0%`;
const bonusPct = (x: number) => `+${(cityBonus(x) * 100).toFixed(1).replace('.', ',')}\u00a0%`;

/** Filialen tab of the brand sheet: four cities, each with a factory of its own (0.12.0). */
export function FilialenPanel() {
  useGameVersion();
  const store = useStore();
  const s = store.state;
  const n = s.settings.notation;
  const f = s.filialen;
  const here = currentCity(s);
  const next = nextNewCity(s);
  const ready = filialeReady(s);
  const grade = cityGrade(s);
  const [dialog, setDialog] = useState<{ kind: 'open' } | { kind: 'switch'; to: CityId } | null>(null);
  const opened = (c: City) => f.opened.includes(c.id);
  const leaveBonus = bonusPct(Math.max(grade, f.cities[here.id] ?? 0));

  return (
    <div className="filialen" data-testid="filialen-panel">
      <div className="fil-map">
        <div className="fil-map-inner" style={{ backgroundImage: `url(${artUrl('filialen/karte')})` }}>
          {CITIES.map((c) => {
            const state = c.id === here.id ? 'here' : opened(c) ? 'seen' : 'locked';
            return (
              <button
                key={c.id}
                className={`fil-pin ${state}`}
                style={{ left: `${c.map[0] * 100}%`, top: `${c.map[1] * 100}%` }}
                disabled={state !== 'seen'}
                onClick={() => setDialog({ kind: 'switch', to: c.id })}
                aria-label={state === 'seen' ? `Nach ${c.name} wechseln` : c.name}
                data-testid={`fil-pin-${c.id}`}
              >
                <img className="pin" src={artUrl('filialen/nadel')} alt="" draggable={false} />
                <img className="crest" src={artUrl(c.crest)} alt="" draggable={false} />
                <small>
                  {c.name}
                  {c.id !== here.id && f.cities[c.id] !== undefined ? ` · ${pct(f.cities[c.id]!)}` : ''}
                </small>
              </button>
            );
          })}
        </div>
      </div>

      <CityCard city={here} label={here.id === 'stammhaus' ? 'Heimat · hier bist du' : 'Filiale · hier bist du'} testId="fil-here" />

      <div className="fil-open">
        <h3>Nächste Filiale</h3>
        {next ? (
          <>
            <CityCard city={next} label="Neue Stadt" />
            {ready ? (
              <button className="btn gold block buy-btn" onClick={() => setDialog({ kind: 'open' })} data-testid="fil-open">
                <StarIcon size={22} /> Filiale in {next.name} eröffnen
              </button>
            ) : (
              <p className="fil-locked">
                <IconLock size={18} /> Baue in {here.name} die 10. Etage, dann kannst du {next.name} eröffnen.
              </p>
            )}
          </>
        ) : (
          <p className="fil-locked" data-testid="fil-all-open">
            Alle vier Städte sind eröffnet. Wechsle zwischen ihnen und bau sie bis 100 % aus.
          </p>
        )}
      </div>

      <div className="fil-cities" data-testid="fil-cities">
        <h3>Deine Städte</h3>
        {CITIES.filter(opened).map((c) => {
          const isHere = c.id === here.id;
          const g = isHere ? grade : (f.cities[c.id] ?? 0);
          return (
            <div className={`fil-city ${isHere ? 'here' : ''}`} key={c.id} data-testid={`fil-city-${c.id}`}>
              <img src={artUrl(c.crest)} alt="" draggable={false} />
              <span className="fil-city-body">
                <b>
                  {c.name} <small>{isHere ? 'hier' : 'pausiert'}</small>
                </b>
                <span className="bar gold">
                  <i style={{ width: `${g * 100}%` }} />
                </span>
                <small className="fil-city-bonus-line">
                  {pct(g)} Ausbau · {isHere ? 'liefert, sobald du wechselst' : `${bonusPct(g)} Einkommen`}
                </small>
              </span>
              {!isHere && (
                <button className="btn mint small" onClick={() => setDialog({ kind: 'switch', to: c.id })} data-testid={`fil-switch-${c.id}`}>
                  Wechseln
                </button>
              )}
            </div>
          );
        })}
        <p className="fil-hint">
          Es läuft nur die Stadt, in der du bist – die anderen pausieren mit allem und warten auf dich. Verlassene Städte liefern bis{' '}
          {pct(FILIALE.cityBonusMax)} Einkommen je nach ihrem besten Ausbau (jede der zehn Etagen zählt bis Level {FILIALE.cityLevelCap}). Zusammen
          jetzt: <b>{formatMultiplier(cityFactor(s))}</b>
        </p>
      </div>

      <div className="fil-stars">
        <StarIcon size={30} />
        <span>
          <b data-testid="fil-stars">{formatNumber(f.stars, n, 0)}</b> {f.stars === 1 ? 'Filialstern' : 'Filialsterne'} frei · {formatNumber(f.earned, n, 0)} verdient
          <small>
            {filialenOpen(s)
              ? `${here.name}: ${formatNumber(s.prestige.crowns, n, 0)} Kronen = ${starsFor(s.prestige.crowns)} Sterne, der nächste bei ${formatNumber(crownsForNextStar(s), n, 0)} Kronen. `
              : 'Sterne gibt es, sobald Etage 10 einmal stand. '}
            Jeder verdiente Stern +{Math.round(FILIALE.starIncome * 100)}&nbsp;% Einkommen (ab {FILIALE.fullStarsUpTo} Sternen langsamer) · jetzt{' '}
            {formatMultiplier(starFactor(s))}
          </small>
        </span>
      </div>

      <h3 className="fil-h">Stern-Boni</h3>
      <div className="treasury-list">
        {STAR_BONUSES.map((b) => {
          const rank = starRank(s, b.id);
          const cost = starCost(s, b.id);
          const now = starValue(s, b.id);
          const max = b.costs.length;
          const nextVal = rank < max ? b.values[rank] : null;
          return (
            <div className="treasury-row fil-bonus" key={b.id} data-testid={`star-${b.id}`}>
              <img className="tr-icon" src={artUrl(b.icon)} alt="" draggable={false} />
              <div className="tr-body">
                <b>
                  {b.name} <small>Rang {rank}/{max}</small>
                </b>
                <span>{rank > 0 ? b.text(now) : b.desc}</span>
                {nextVal !== null && <small className="tr-next">Nächster Rang: {b.text(nextVal)}</small>}
              </div>
              {cost !== null ? (
                <button className="btn gold small" disabled={f.stars < cost} onClick={() => store.buyStarBonus(b.id)} data-testid={`star-buy-${b.id}`}>
                  {cost} <StarIcon size={16} />
                </button>
              ) : (
                <span className="tr-max">Max.</span>
              )}
            </div>
          );
        })}
      </div>
      <p className="flavor">
        Eine neue Filiale beginnt bei null: Geld, Etagen, Kronen und Schatzkammer, die Forschung bis auf das Rezeptarchiv. Erfolge, Rekorde, Meisterrezepte, Ruf
        und Filialsterne gelten überall. Die Kronen-Siegel für Etage 9 und 10 zählen die Kronen der jeweiligen Stadt.
      </p>

      {dialog?.kind === 'open' && next && (
        <div className="dialog-wrap" onClick={() => setDialog(null)}>
          <div className="dialog panel fil-dialog" onClick={(e) => e.stopPropagation()} data-testid="fil-confirm">
            <img className="fil-hero" src={artUrl('filialen/eroeffnung')} alt="" draggable={false} />
            <span className="ribbon">Neue Filiale</span>
            <h2>Eröffnung in {next.name}</h2>
            <ul className="fil-list">
              <li>{next.name} beginnt bei null: Geld, Etagen, Aufzug, Versand, Kronen, Schatzkammer</li>
              <li>{starValue(s, 'rezeptarchiv') > 0 ? STAR_BONUSES[4].text(starValue(s, 'rezeptarchiv')) : 'Die Forschung im Labor beginnt neu'}</li>
              <li>
                {starValue(s, 'belegschaft') > 0
                  ? `${STAR_BONUSES[2].text(starValue(s, 'belegschaft'))} – als neue Kollegen, ${here.name} behält seine`
                  : `Die Manager bleiben in ${here.name}`}
              </li>
              <li>
                {here.name} pausiert mit allem und liefert {leaveBonus} Einkommen ({pct(grade)} Ausbau). Du kannst jederzeit zurückwechseln.
              </li>
            </ul>
            <button
              className="btn gold block buy-btn"
              onClick={() => {
                setDialog(null);
                store.openFiliale();
              }}
              data-testid="fil-confirm-ok"
            >
              Jetzt eröffnen
            </button>
            <button className="btn ghost block" onClick={() => setDialog(null)} style={{ marginTop: 6 }}>
              Noch nicht
            </button>
          </div>
        </div>
      )}

      {dialog?.kind === 'switch' && (
        <div className="dialog-wrap" onClick={() => setDialog(null)}>
          <div className="dialog panel fil-dialog" onClick={(e) => e.stopPropagation()} data-testid="fil-switch-confirm">
            <CityCard city={CITY_BY_ID[dialog.to]} label="Wechseln nach" />
            <ul className="fil-list">
              <li>
                {f.saved[dialog.to]
                  ? `${CITY_BY_ID[dialog.to].name} macht genau dort weiter, wo du aufgehört hast.`
                  : `${CITY_BY_ID[dialog.to].name} stammt aus einer früheren Version ohne eigene Fabrik und beginnt neu.`}
              </li>
              <li>
                {here.name} pausiert mit allem ({pct(grade)} Ausbau, liefert dann {leaveBonus} Einkommen).
              </li>
              <li>Laufende Boosts enden, ein Liefervertrag läuft weiter.</li>
            </ul>
            <button
              className="btn gold block buy-btn"
              onClick={() => {
                const to = dialog.to;
                setDialog(null);
                store.switchCity(to);
              }}
              data-testid="fil-switch-ok"
            >
              Nach {CITY_BY_ID[dialog.to].name} wechseln
            </button>
            <button className="btn ghost block" onClick={() => setDialog(null)} style={{ marginTop: 6 }}>
              Hierbleiben
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
