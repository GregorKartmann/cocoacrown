import { useCallback, useEffect, useState } from 'react';
import { BALANCE } from '../../config/balance';
import { CITIES } from '../../config/filialen';
import { GIFT } from '../../config/friends';
import { formatDuration } from '../../core/format';
import type { Friends } from '../../cloud/friends';
import { parseShowcase, type ShowcaseStation } from '../../cloud/showcase';
import type { SocialData, SocialFriend, VisitResult } from '../../cloud/social';
import { artUrl } from '../../render/assets';
import { IconGift, IconLift, IconProduct, IconTruck, Portrait } from '../icons';
import { useGameVersion, useStore } from '../useGame';

/** Thumbs up, drawn in the colours of the painted interface. */
export function ThumbIcon({ size = 20 }: { size?: number }) {
  return (
    <svg className="thumb-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M3 10.5h3.6v10H3zM8.4 20.5V10.4l4.2-6.9c.5-.8 1.8-.6 2 .4l.4 1.6c.2.7.1 1.4-.2 2l-1 2.3h5.6c1.3 0 2.2 1.2 1.9 2.4l-1.8 6.8c-.3 1-1.1 1.5-2.1 1.5z"
        fill="#e7b85c"
        stroke="#4a2a1a"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const cityName = (id: string) => CITIES.find((c) => c.id === id)?.name ?? id;
const cityCrest = (id: string) => CITIES.find((c) => c.id === id)?.crest ?? '';
const RARITY = BALANCE.managers.rarities;

function StationRow({ icon, title, sub, st }: { icon: React.ReactNode; title: string; sub: string; st: ShowcaseStation }) {
  const m = st.manager;
  return (
    <div className="visit-station">
      <span className="visit-icon">{icon}</span>
      <span className="visit-main">
        <b>{title}</b>
        <small>
          {sub} · Level {st.level.toLocaleString('de-DE')}
        </small>
      </span>
      {m ? (
        <span className="visit-manager">
          <Portrait
            m={{
              name: m.name,
              category: m.category,
              rarity: m.rarity,
              look: { skin: 0, hair: m.hair, hairColor: 0, accessory: 0 },
            }}
            size={34}
          />
          <span>
            {m.name}
            <small>{RARITY[m.rarity]?.name}</small>
          </span>
        </span>
      ) : (
        <small className="visit-nomanager">kein Manager</small>
      )}
    </div>
  );
}

type VisitState = VisitResult | { ok: false; error: 'failed'; message: string } | null;

/**
 * A friend's Schaufenster (0.18.0): city, cities, every station with level
 * and manager, and the two things a visitor can leave: a thumbs up and a gift.
 */
export function VisitView({ friends, friend, onBack }: { friends: Friends; friend: SocialFriend; onBack: () => void }) {
  const [v, setV] = useState<VisitState>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setV(await friends.visit(friend.user_id)), [friends, friend.user_id]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (task: () => Promise<boolean>) => {
    setBusy(true);
    await task();
    await load();
    setBusy(false);
  };

  const back = (
    <button className="btn ghost small visit-back" onClick={onBack} data-testid="visit-back">
      ‹ Zurück zu den Freunden
    </button>
  );
  if (!v)
    return (
      <div data-testid="visit">
        {back}
        <p className="cloud-text">Lade die Fabrik von {friend.username} …</p>
      </div>
    );
  if (!v.ok)
    return (
      <div data-testid="visit">
        {back}
        <p className="cloud-text warn">{v.error === 'failed' ? v.message : `Du bist nicht mehr mit ${friend.username} befreundet.`}</p>
      </div>
    );

  const show = parseShowcase(v.showcase);
  const s = v.summary;
  return (
    <div data-testid="visit">
      {back}
      <div className="friends-box visit-head">
        {show && <img className="visit-crest" src={artUrl(cityCrest(show.city))} alt="" draggable={false} />}
        <span>
          <b className="visit-name">{v.username}</b>
          <span className="friend-line">
            {show ? cityName(show.city) : (s.city ?? 'unbekannte Stadt')} · {(s.crowns ?? 0).toLocaleString('de-DE')} Kronen
            {s.stars ? ` · ${s.stars} Sterne` : ''}
          </span>
          <small className="friend-seen">{s.playSeconds ? `Spielzeit ${formatDuration(s.playSeconds)}` : ''}</small>
        </span>
      </div>

      <div className="visit-actions">
        <button
          className="btn small mint"
          disabled={busy || v.liked}
          onClick={() => void act(() => friends.like(friend.user_id, v.username))}
          data-testid="visit-like"
        >
          <ThumbIcon size={18} /> {v.liked ? 'Daumen dagelassen' : 'Daumen hoch'}
        </button>
        <button
          className="btn small gold"
          disabled={busy || v.gifted}
          onClick={() => void act(() => friends.sendGift(friend.user_id, v.username))}
          data-testid="visit-gift"
        >
          <IconGift size={18} /> {v.gifted ? 'Heute beschenkt' : 'Boost schenken'}
        </button>
      </div>
      <p className="cloud-small visit-likes" data-testid="visit-likes">
        {v.likes_today === 0 ? 'Heute noch kein Daumen.' : `Heute ${v.likes_today} ${v.likes_today === 1 ? 'Daumen' : 'Daumen'} hoch.`}
      </p>

      {!show ? (
        <p className="cloud-text" data-testid="visit-empty">
          {v.username} hat noch kein Schaufenster. Es erscheint, sobald {v.username} das Spiel ab Version 0.18 öffnet.
        </p>
      ) : (
        <>
          {show.cities.length > 1 && (
            <div className="visit-cities" data-testid="visit-cities">
              {show.cities.map((c) => (
                <span key={c} className={c === show.city ? 'on' : ''}>
                  <img src={artUrl(cityCrest(c))} alt="" draggable={false} />
                  {cityName(c)}
                </span>
              ))}
            </div>
          )}
          <div className="section-title">Fabrik in {cityName(show.city)}</div>
          <div className="visit-stations" data-testid="visit-stations">
            {[...show.floors.keys()].reverse().map((i) => (
              <StationRow
                key={i}
                icon={<IconProduct floor={i} size={30} />}
                title={`Etage ${i + 1}: ${BALANCE.floors[i].productPlural}`}
                sub={BALANCE.floors[i].machine}
                st={show.floors[i]}
              />
            ))}
            <StationRow icon={<IconLift size={30} />} title="Lastenaufzug" sub="Logistik" st={show.lift} />
            <StationRow icon={<IconTruck size={30} />} title="Lieferwagen" sub="Versand" st={show.ship} />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Top of the friends tab (0.18.0): waiting gifts, the boost stock and who
 * left a thumbs up today.
 */
export function GiftBox({ friends, data }: { friends: Friends; data: SocialData }) {
  useGameVersion();
  const store = useStore();
  const [busy, setBusy] = useState(false);
  const gifts = data.gifts ?? [];
  const likes = data.likes_today ?? [];
  const stock = store.state.rewards.giftBoosts;
  const running = store.state.boosts.find((b) => b.kind === 'gift' && b.remaining > 0);
  const senders = [...new Set(gifts.map((g) => g.from))];
  return (
    <div className="friends-box gift-box" data-testid="gift-box">
      {gifts.length > 0 && (
        <div className="gift-row">
          <IconGift size={30} />
          <span className="gift-text">
            <b>
              {gifts.length === 1 ? 'Ein Geschenk' : `${gifts.length} Geschenke`} von {senders.join(', ')}
            </b>
          </span>
          <button
            className="btn small gold"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void friends.claimGifts().finally(() => setBusy(false));
            }}
            data-testid="gift-claim"
          >
            Abholen
          </button>
        </div>
      )}
      <div className="gift-row">
        <img className="gift-bolt" src={artUrl('oberflaeche/boost')} alt="" draggable={false} />
        <span className="gift-text">
          <b data-testid="gift-stock">Geschenk-Boosts: {stock}</b>
          <small>
            {running ? `läuft noch ${formatDuration(Math.ceil(running.remaining))}` : `je ${GIFT.duration / 60} min ${GIFT.factor}× Tempo für die ganze Fabrik`}
          </small>
        </span>
        <button className="btn small mint" disabled={stock < 1} onClick={() => store.startGiftBoost()} data-testid="gift-start">
          {running ? 'Verlängern' : 'Starten'}
        </button>
      </div>
      {likes.length > 0 && (
        <p className="gift-likes" data-testid="gift-likes">
          <ThumbIcon size={16} /> Heute Daumen hoch von {likes.map((l) => l.username).join(', ')}
        </p>
      )}
      <small className="cloud-small">
        Jedem Freund kannst du einmal am Tag einen Boost schenken. Jeder bekommt höchstens {GIFT.dailyReceive} Geschenke am Tag; was nicht abgeholt wird,
        verfällt nach {GIFT.keepDays} Tagen.
      </small>
    </div>
  );
}
