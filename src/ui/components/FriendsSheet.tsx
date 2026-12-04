import { useEffect, useState } from 'react';
import { formatDuration } from '../../core/format';
import type { Friends } from '../../cloud/friends';
import type { SocialFriend } from '../../cloud/social';
import { Sheet } from './Hud';
import { useCloud } from './CloudPanel';
import { SignInNotice } from './Legal';
import { FriendsIcon, HoldingCrest, useFriends } from './friendsUi';
import { HoldingTab } from './HoldingPanel';
import { GiftBox, ThumbIcon, VisitView } from './FriendVisit';
import { IconGift } from '../icons';

function seenText(iso: string | undefined): string {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 600) return 'gerade aktiv';
  if (s < 86400) return `zuletzt aktiv vor ${formatDuration(Math.round(s / 60) * 60)}`;
  const d = Math.floor(s / 86400);
  return `zuletzt aktiv vor ${d} ${d === 1 ? 'Tag' : 'Tagen'}`;
}

const via = (provider: string) => (provider === 'discord' ? 'Discord' : provider === 'google' ? 'Google' : '');

interface FriendExtras {
  /** False while the server still runs 0.17 (no visits and gifts yet). */
  social: boolean;
  gifted: boolean;
  liked: boolean;
  onVisit: () => void;
  onGift: () => void;
}

function FriendCard({ f, onRemove, x }: { f: SocialFriend; onRemove: () => void; x: FriendExtras }) {
  const [confirm, setConfirm] = useState(false);
  const s = f.summary;
  return (
    <div className="friend-card friend-wide" data-testid={`friend-${f.username}`}>
      <div className="friend-main">
        <b>{f.username}</b> <small className="friend-via">{via(f.provider)}</small>
        {s.city ? (
          <span className="friend-line">
            {s.city}
            {s.cities && s.cities > 1 ? ` · ${s.cities} Städte` : ''} · {s.floors ?? 1} {s.floors === 1 ? 'Etage' : 'Etagen'} · {(s.crowns ?? 0).toLocaleString('de-DE')} Kronen
            {s.stars ? ` · ${s.stars} Sterne` : ''}
          </span>
        ) : (
          <span className="friend-line">noch kein Fortschritt gemeldet</span>
        )}
        <small className="friend-seen">
          {seenText(f.seen)}
          {s.playSeconds ? ` · Spielzeit ${formatDuration(s.playSeconds)}` : ''}
          {x.liked && (
            <>
              {' · '}
              <ThumbIcon size={13} />
            </>
          )}
        </small>
      </div>
      <div className="friend-actions">
        {x.social && (
          <>
            <button className="btn small gold" onClick={x.onVisit} data-testid={`friend-visit-${f.username}`}>
              Besuchen
            </button>
            <button className="btn small" disabled={x.gifted} onClick={x.onGift} data-testid={`friend-gift-${f.username}`}>
              <IconGift size={16} /> {x.gifted ? 'Beschenkt' : 'Schenken'}
            </button>
          </>
        )}
        <button
          className="btn ghost small friend-remove"
        onClick={() => {
          if (!confirm) setConfirm(true);
          else onRemove();
        }}
        data-testid={`friend-remove-${f.username}`}
      >
          {confirm ? 'Sicher?' : 'Entfernen'}
        </button>
      </div>
    </div>
  );
}

function NameForm({ friends, discord, rename }: { friends: Friends; discord?: string | null; rename?: string }) {
  const [name, setName] = useState(rename ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErr(await friends.claimName(name));
    setBusy(false);
  };
  return (
    <div className="friends-box" data-testid="friends-name">
      {!rename && (
        <p className="cloud-text">
          {friends.data?.provider === 'discord'
            ? discord
              ? `Dein Discord-Name „${discord}“ ist schon vergeben. Wähle bitte einen eigenen Spielernamen.`
              : 'Dein Discord-Name passt nicht zu den Regeln für Spielernamen. Wähle bitte einen eigenen.'
            : 'Wähle deinen Spielernamen. Unter diesem Namen finden dich deine Freunde.'}
        </p>
      )}
      <div className="friends-row">
        <input
          className="friends-input"
          value={name}
          maxLength={20}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="z. B. schokobaron"
          onChange={(e) => setName(e.target.value.toLowerCase())}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
          data-testid="friends-name-input"
        />
        <button className="btn gold small" disabled={busy || name.trim().length < 3} onClick={() => void save()} data-testid="friends-name-save">
          Festlegen
        </button>
      </div>
      <small className="cloud-small">3 bis 20 Zeichen: Kleinbuchstaben a–z, Ziffern, Punkt und Unterstrich.</small>
      {err && <p className="cloud-text warn">{err}</p>}
    </div>
  );
}

/** Holding menu (0.15.0) with the friends (0.14.0) as second tab: player name, search, requests and the list. */
export function FriendsSheet({ onClose, initial = 'holding' }: { onClose: () => void; initial?: 'holding' | 'friends' }) {
  const cloud = useCloud();
  const friends = useFriends();
  const [tab, setTab] = useState<'holding' | 'friends'>(initial);
  const [search, setSearch] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [visiting, setVisiting] = useState<SocialFriend | null>(null);
  useEffect(() => {
    if (!friends) return;
    void friends.refresh();
    const t = setInterval(() => void friends.refresh(), 30_000);
    return () => clearInterval(t);
  }, [friends]);

  const body = () => {
    if (!cloud || !friends) return null;
    if (cloud.status === 'unavailable') return <p className="cloud-text">{cloud.message}</p>;
    if (!cloud.user)
      return (
        <div className="friends-box" data-testid="friends-signin">
          <p className="cloud-text">
            Für Freunde und eine Holding brauchst du ein Konto. Melde dich an, dann findest du andere Spieler über ihren Discord- oder Spielernamen.
          </p>
          <div className="cloud-buttons">
            <button className="btn small" disabled={cloud.status === 'connecting'} onClick={() => void cloud.signIn('google')}>
              Mit Google anmelden
            </button>
            <button className="btn small" disabled={cloud.status === 'connecting'} onClick={() => void cloud.signIn('discord')}>
              Mit Discord anmelden
            </button>
          </div>
          <SignInNotice />
        </div>
      );
    const d = friends.data;
    if (!d)
      return friends.error ? (
        <div className="friends-box">
          <p className="cloud-text warn">{friends.error}</p>
          <button className="btn small gold" onClick={() => void friends.refresh()}>
            Erneut versuchen
          </button>
        </div>
      ) : (
        <p className="cloud-text">Lade …</p>
      );
    if (!d.me) return <NameForm friends={friends} discord={d.discord} />;
    const requests = d.incoming.length + (d.gifts?.length ?? 0);
    const invites = friends.holding?.invites.length ?? 0;
    return (
      <>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'holding'} className={tab === 'holding' ? 'on' : ''} onClick={() => setTab('holding')} data-testid="tab-holding">
            Holding
            {invites > 0 && <span className="tab-pip" />}
          </button>
          <button role="tab" aria-selected={tab === 'friends'} className={tab === 'friends' ? 'on' : ''} onClick={() => setTab('friends')} data-testid="tab-friends">
            Freunde ({d.friends.length}){requests > 0 && <span className="tab-pip" />}
          </button>
        </div>
        {tab === 'holding' ? <HoldingTab friends={friends} onFriends={() => setTab('friends')} /> : friendsTab()}
      </>
    );
  };

  const friendsTab = () => {
    const d = friends!.data!;
    const fr = friends!;
    const me = d.me!;
    if (visiting) return <VisitView friends={fr} friend={visiting} onBack={() => setVisiting(null)} />;
    const social = d.gifts !== undefined;
    return (
      <>
        <div className="friends-box friends-me" data-testid="friends-me">
          <span>
            Du bist <b>{me.username}</b>
            <small> · {me.provider === 'discord' ? 'dein Discord-Name' : 'dein Spielername'}</small>
          </span>
          {me.provider !== 'discord' && !renaming && (
            <button className="btn ghost small" onClick={() => setRenaming(true)}>
              Ändern
            </button>
          )}
        </div>
        {renaming && <NameForm friends={fr} rename={me.username} />}
        {social && <GiftBox friends={fr} data={d} />}

        <div className="friends-box">
          <b className="cloud-title">Freund hinzufügen</b>
          <div className="friends-row">
            <input
              className="friends-input"
              value={search}
              maxLength={32}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Discord- oder Spielername"
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void fr.request(search).then((ok) => ok && setSearch(''));
              }}
              data-testid="friends-search"
            />
            <button
              className="btn gold small"
              disabled={!search.trim()}
              onClick={() => void fr.request(search).then((ok) => ok && setSearch(''))}
              data-testid="friends-send"
            >
              Anfrage senden
            </button>
          </div>
          {fr.notice && (
            <p className={`cloud-text ${fr.notice.good ? '' : 'warn'}`} data-testid="friends-notice">
              {fr.notice.text}
            </p>
          )}
        </div>

        {d.incoming.length > 0 && (
          <>
            <div className="section-title">Anfragen an dich</div>
            {d.incoming.map((r) => (
              <div className="friend-card request" key={r.id} data-testid={`friends-incoming-${r.username}`}>
                <div className="friend-main">
                  <b>{r.username}</b> <small className="friend-via">{via(r.provider)}</small>
                </div>
                <button className="btn mint small" onClick={() => void fr.answer(r.id, true)} data-testid={`friends-accept-${r.username}`}>
                  Annehmen
                </button>
                <button className="btn ghost small" onClick={() => void fr.answer(r.id, false)}>
                  Ablehnen
                </button>
              </div>
            ))}
          </>
        )}

        <div className="section-title">Deine Freunde ({d.friends.length})</div>
        {d.friends.length === 0 && <p className="cloud-text">Noch keine Freunde. Frag nach ihrem Discord-Namen oder Spielernamen und schick eine Anfrage.</p>}
        {d.friends.map((f) => (
          <FriendCard
            key={f.user_id}
            f={f}
            onRemove={() => void fr.remove(f.user_id)}
            x={{
              social,
              gifted: d.sent_today?.includes(f.user_id) ?? false,
              liked: d.liked_today?.includes(f.user_id) ?? false,
              onVisit: () => setVisiting(f),
              onGift: () => void fr.sendGift(f.user_id, f.username),
            }}
          />
        ))}

        {d.outgoing.length > 0 && (
          <>
            <div className="section-title">Gesendete Anfragen</div>
            {d.outgoing.map((r) => (
              <div className="friend-card request" key={r.id} data-testid={`friends-outgoing-${r.username}`}>
                <div className="friend-main">
                  <b>{r.username}</b> <small className="friend-seen">wartet auf Antwort</small>
                </div>
                <button className="btn ghost small" onClick={() => void fr.remove(r.user_id)}>
                  Zurückziehen
                </button>
              </div>
            ))}
          </>
        )}

        <p className="flavor" style={{ marginTop: 12 }}>
          Freunde und Holding-Mitglieder sehen deinen Spielernamen und deinen Fortschritt (Stadt, Etagen, Kronen, Sterne, Spielzeit), Freunde beim Besuch auch dein
          Schaufenster (Etagen mit Level und Manager), nie deine E-Mail-Adresse. Löschen entfernt auch Holding-Mitgliedschaft, Geschenke und Daumen.
        </p>
        <button
          className="btn ghost small cloud-delete"
          onClick={() => {
            if (!confirmDelete) setConfirmDelete(true);
            else {
              setConfirmDelete(false);
              void fr.deleteProfile();
            }
          }}
          data-testid="friends-delete"
        >
          {confirmDelete ? 'Spielername und alle Freundschaften löschen? Nochmal tippen' : 'Spielernamen und Freundesliste löschen'}
        </button>
      </>
    );
  };

  return (
    <Sheet
      title={friends?.holding?.holding?.name ?? 'Holding'}
      sub={friends?.data?.me ? `als ${friends.data.me.username}` : undefined}
      icon={tab === 'friends' ? <FriendsIcon size={40} /> : <HoldingCrest size={46} />}
      onClose={onClose}
    >
      <div data-testid="friends-sheet">{body()}</div>
    </Sheet>
  );
}
