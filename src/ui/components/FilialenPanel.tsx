import { useEffect, useState } from 'react';
import { CITIES, FILIALE, STAR_BONUSES, cityBonus, cityFactor, cityFor, cityGrade, starCost, starFactor, starRank, starValue, type City } from '../../config/filialen';
import { formatMultiplier, formatNumber } from '../../core/format';
import { artUrl } from '../../render/assets';
import { crownsAvailable } from '../../sim/formulas';
import { filialeReady, starsOnOpening } from '../../sim/actions';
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

/** Filialen tab of the brand sheet (0.11.0). */
export function FilialenPanel() {
  useGameVersion();
  const store = useStore();
  const s = store.state;
  const n = s.settings.notation;
  const f = s.filialen;
  const here = cityFor(f.count);
  const next = cityFor(f.count + 1);
  const ready = filialeReady(s);
  const stars = starsOnOpening(s);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!ready) setConfirm(false);
  }, [ready]);
  const visited = (c: City) => CITIES.indexOf(c) <= Math.min(f.count, CITIES.length - 1);
  const grade = cityGrade(s);
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const bonusPct = (x: number) => `+${(cityBonus(x) * 100).toFixed(1).replace('.', ',')} %`;

  return (
    <div className="filialen" data-testid="filialen-panel">
      <div className="fil-map">
        <div className="fil-map-inner" style={{ backgroundImage: `url(${artUrl('filialen/karte')})` }}>
          {CITIES.map((c) => (
            <span
              key={c.id}
              className={`fil-pin ${c.id === here.id ? 'here' : visited(c) ? 'seen' : 'locked'}`}
              style={{ left: `${c.map[0] * 100}%`, top: `${c.map[1] * 100}%` }}
              title={c.name}
            >
              <img className="pin" src={artUrl('filialen/nadel')} alt="" draggable={false} />
              <img className="crest" src={artUrl(c.crest)} alt="" draggable={false} />
              <small>
                {c.name}
                {c.id !== here.id && f.cities[c.id] !== undefined ? ` · ${pct(f.cities[c.id]!)}` : ''}
              </small>
            </span>
          ))}
        </div>
      </div>

      <CityCard city={here} label={f.count === 0 ? 'Heimat' : `Filiale Nr. ${f.count}`} testId="fil-here" />

      <div className="fil-stars">
        <StarIcon size={30} />
        <span>
          <b data-testid="fil-stars">{formatNumber(f.stars, n, 0)}</b> {f.stars === 1 ? 'Filialstern' : 'Filialsterne'} frei · {formatNumber(f.earned, n, 0)} verdient
          <small>
            Jeder verdiente Stern +{Math.round(FILIALE.starIncome * 100)} % Einkommen (ab {FILIALE.fullStarsUpTo} Sternen langsamer) · jetzt {formatMultiplier(starFactor(s))}
          </small>
        </span>
      </div>

      <div className="fil-cities" data-testid="fil-cities">
        <h3>Deine Städte</h3>
        {CITIES.filter((c) => c.id === here.id || f.cities[c.id] !== undefined).map((c) => {
          const g = c.id === here.id ? grade : f.cities[c.id]!;
          return (
            <div className={`fil-city ${c.id === here.id ? 'here' : ''}`} key={c.id} data-testid={`fil-city-${c.id}`}>
              <img src={artUrl(c.crest)} alt="" draggable={false} />
              <span className="fil-city-body">
                <b>
                  {c.name} <small>{c.id === here.id ? 'hier · Ausbau jetzt' : 'Ausbau beim Umzug'}</small>
                </b>
                <span className="bar gold">
                  <i style={{ width: `${g * 100}%` }} />
                </span>
              </span>
              <span className="fil-city-bonus">
                {pct(g)}
                <small>{c.id === here.id ? 'liefert erst nach dem Umzug' : `${bonusPct(g)} Einkommen`}</small>
              </span>
            </div>
          );
        })}
        <p className="fil-hint">
          Verlassene Städte liefern weiter: bis {pct(FILIALE.cityBonusMax)} Einkommen je Stadt, je nach Ausbau beim Umzug. Jede der zehn Etagen zählt bis Level{' '}
          {FILIALE.cityLevelCap}. Kehrst du zurück, zählt der bessere Ausbau. Zusammen jetzt: <b>{formatMultiplier(cityFactor(s))}</b>
        </p>
      </div>

      <div className="fil-open">
        <h3>Nächste Filiale</h3>
        <CityCard city={next} label={`Filiale Nr. ${f.count + 1}`} />
        {ready ? (
          <>
            <p data-testid="fil-leave">
              {here.name} hinterlässt du mit <b>{pct(grade)}</b> Ausbau und liefert danach <b>{bonusPct(Math.max(grade, f.cities[here.id] ?? 0))}</b> Einkommen
              {grade < 1 ? '. Mehr Level vor dem Umzug lohnen sich.' : '.'}
            </p>
            <p>
              Eröffnen bringt <b>{stars}</b> {stars === 1 ? 'Filialstern' : 'Filialsterne'} (1 je {FILIALE.crownsPerStar} Kronen, deine{' '}
              {formatNumber(s.prestige.crowns + crownsAvailable(s), n, 0)} Kronen zählen
              {crownsAvailable(s) > 0 ? ' samt dem letzten Markenverkauf' : ''}).
            </p>
            <button className="btn gold block buy-btn" onClick={() => setConfirm(true)} data-testid="fil-open">
              <StarIcon size={22} /> Filiale in {next.name} eröffnen
            </button>
          </>
        ) : (
          <p className="fil-locked">
            <IconLock size={18} /> Baue in diesem Durchlauf die 10. Etage, dann kannst du umziehen.
          </p>
        )}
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
        Beim Umzug beginnen Geld, Etagen, Kronen und Schatzkammer neu, die Forschung bis auf das Rezeptarchiv ebenfalls. Erfolge, Rekorde, Meisterrezepte, Ruf
        und Filialsterne bleiben, und die alte Stadt liefert einen kleinen Teil weiter. In jeder Stadt zählen die Kronen wieder von vorn, die Kronen-Siegel für Etage 9 und 10 gelten neu.
      </p>

      {confirm && (
        <div className="dialog-wrap" onClick={() => setConfirm(false)}>
          <div className="dialog panel fil-dialog" onClick={(e) => e.stopPropagation()} data-testid="fil-confirm">
            <img className="fil-hero" src={artUrl('filialen/eroeffnung')} alt="" draggable={false} />
            <span className="ribbon">Neue Filiale</span>
            <h2>Umzug nach {next.name}</h2>
            <div className="big-amount">
              +{stars} <StarIcon size={30} />
            </div>
            <ul className="fil-list">
              <li>Neu beginnen: Geld, Etagen, Aufzug, Versand, Kronen, Schatzkammer</li>
              <li>{starValue(s, 'rezeptarchiv') > 0 ? STAR_BONUSES[4].text(starValue(s, 'rezeptarchiv')) : 'Die Forschung im Labor beginnt neu'}</li>
              <li>{starValue(s, 'belegschaft') > 0 ? STAR_BONUSES[2].text(starValue(s, 'belegschaft')) : 'Die Manager bleiben im Stammhaus'}</li>
              <li>
                {here.name} liefert weiter: {bonusPct(Math.max(grade, f.cities[here.id] ?? 0))} Einkommen ({pct(grade)} Ausbau)
              </li>
              <li>Bleiben: Erfolge, Meisterrezepte, Ruf, Filialsterne</li>
            </ul>
            <button
              className="btn gold block buy-btn"
              onClick={() => {
                setConfirm(false);
                store.openFiliale();
              }}
              data-testid="fil-confirm-ok"
            >
              Jetzt eröffnen
            </button>
            <button className="btn ghost block" onClick={() => setConfirm(false)} style={{ marginTop: 6 }}>
              Noch nicht
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
