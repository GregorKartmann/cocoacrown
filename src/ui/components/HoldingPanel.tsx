import { useState } from 'react';
import { formatDuration } from '../../core/format';
import { holdingAction, type Friends } from '../../cloud/friends';
import { HOLDING_MAX, ROLE_NAME, VIZE_MAX, type HoldingInfo, type HoldingMember } from '../../cloud/social';
import { HoldingIcon } from './friendsUi';

function seen(iso: string | null): string {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 600) return 'gerade aktiv';
  if (s < 86400) return `aktiv vor ${formatDuration(Math.round(s / 60) * 60)}`;
  const d = Math.floor(s / 86400);
  return `aktiv vor ${d} ${d === 1 ? 'Tag' : 'Tagen'}`;
}

function progress(m: HoldingMember): string {
  const s = m.summary;
  if (!s.city) return 'noch kein Fortschritt gemeldet';
  return `${s.city}${s.cities && s.cities > 1 ? ` · ${s.cities} Städte` : ''} · ${s.floors ?? 1} ${s.floors === 1 ? 'Etage' : 'Etagen'} · ${(s.crowns ?? 0).toLocaleString('de-DE')} Kronen`;
}

/** Tap twice: the first tap arms, the second does it. */
function ConfirmButton({ label, confirm, onDo, className = 'btn ghost small', testId }: { label: string; confirm: string; onDo: () => void; className?: string; testId?: string }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      className={className}
      onClick={() => {
        if (!armed) setArmed(true);
        else {
          setArmed(false);
          onDo();
        }
      }}
      onBlur={() => setArmed(false)}
      data-testid={testId}
    >
      {armed ? confirm : label}
    </button>
  );
}

function MemberCard({ f, h, m, open, onToggle }: { f: Friends; h: HoldingInfo; m: HoldingMember; open: boolean; onToggle: () => void }) {
  const me = f.data?.me?.username === m.username;
  const lead = h.role === 'gruender';
  const canKick = !me && (lead || (h.role === 'vize' && m.role === 'mitglied'));
  const vize = h.members.filter((x) => x.role === 'vize').length;
  const actions = !me && (lead || canKick);
  return (
    <div className={`friend-card member ${open ? 'open' : ''}`} data-testid={`holding-member-${m.username}`}>
      <button className="member-main" onClick={actions ? onToggle : undefined} aria-expanded={actions ? open : undefined}>
        <span className="friend-main">
          <span>
            <b>{m.username}</b> <span className={`role-pill ${m.role}`}>{ROLE_NAME[m.role]}</span>
            {me && <small className="friend-via"> · du</small>}
          </span>
          <span className="friend-line">{progress(m)}</span>
          <small className="friend-seen">
            {seen(m.seen)}
            {m.summary.playSeconds ? ` · Spielzeit ${formatDuration(m.summary.playSeconds)}` : ''}
          </small>
        </span>
        {actions && <span className="member-more">{open ? '▴' : '▾'}</span>}
      </button>
      {open && actions && (
        <div className="member-actions">
          {lead && m.role === 'mitglied' && (
            <button
              className="btn small"
              disabled={vize >= VIZE_MAX}
              onClick={() => void holdingAction(f, (api) => api.setRole(m.user_id, 'vize'), () => `${m.username} ist jetzt Vize.`)}
              data-testid={`holding-vize-${m.username}`}
            >
              Zum Vize machen
            </button>
          )}
          {lead && m.role === 'vize' && (
            <button className="btn small" onClick={() => void holdingAction(f, (api) => api.setRole(m.user_id, 'mitglied'), () => `${m.username} ist jetzt Mitglied.`)}>
              Zum Mitglied machen
            </button>
          )}
          {lead && (
            <ConfirmButton
              label="Leitung übergeben"
              confirm="Sicher? Du wirst Vize"
              className="btn small"
              onDo={() => void holdingAction(f, (api) => api.transfer(m.user_id), () => `${m.username} leitet jetzt die Holding.`)}
              testId={`holding-transfer-${m.username}`}
            />
          )}
          {canKick && (
            <ConfirmButton
              label="Entfernen"
              confirm="Wirklich entfernen?"
              onDo={() => void holdingAction(f, (api) => api.kick(m.user_id), () => `${m.username} wurde entfernt.`)}
              testId={`holding-kick-${m.username}`}
            />
          )}
        </div>
      )}
    </div>
  );
}

function NameInput({ initial, button, onSave, testId }: { initial: string; button: string; onSave: (name: string) => Promise<boolean>; testId: string }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    await onSave(name);
    setBusy(false);
  };
  return (
    <div className="friends-row">
      <input
        className="friends-input"
        value={name}
        maxLength={24}
        placeholder="z. B. Kakao & Co."
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void go()}
        data-testid={`${testId}-input`}
      />
      <button className="btn gold small" disabled={busy || name.trim().length < 3} onClick={() => void go()} data-testid={testId}>
        {button}
      </button>
    </div>
  );
}

/** Holding tab (0.15.0): found or join a holding, members with roles, invitations. */
export function HoldingTab({ friends: f, onFriends }: { friends: Friends; onFriends: () => void }) {
  const [openMember, setOpenMember] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const data = f.holding;
  const h = data?.holding ?? null;
  const notice = f.holdingNotice && (
    <p className={`cloud-text ${f.holdingNotice.good ? '' : 'warn'}`} data-testid="holding-notice">
      {f.holdingNotice.text}
    </p>
  );

  const invites = (data?.invites ?? []).map((i) => (
    <div className="friend-card request" key={i.holding_id} data-testid={`holding-invite-from-${i.name}`}>
      <div className="friend-main">
        <span>
          Einladung in <b>{i.name}</b>
        </span>
        <small className="friend-seen">
          {i.members} {i.members === 1 ? 'Mitglied' : 'Mitglieder'}
          {i.by ? ` · von ${i.by}` : ''}
        </small>
      </div>
      {!h && (
        <button
          className="btn mint small"
          onClick={() => void holdingAction(f, (api) => api.answerInvite(i.holding_id, true), () => `Willkommen in ${i.name}!`)}
          data-testid={`holding-join-${i.name}`}
        >
          Beitreten
        </button>
      )}
      <button className="btn ghost small" onClick={() => void holdingAction(f, (api) => api.answerInvite(i.holding_id, false))}>
        Ablehnen
      </button>
    </div>
  ));

  if (!h)
    return (
      <div data-testid="holding-panel">
        {notice}
        {invites.length > 0 && (
          <>
            <div className="section-title">Einladungen</div>
            {invites}
          </>
        )}
        <div className="friends-box holding-found">
          <div className="holding-hero">
            <HoldingIcon size={64} />
            <span>
              <b className="cloud-title">Eine Holding gründen</b>
              <span className="cloud-text">
                Schließt euch mit Freunden zusammen: bis zu {HOLDING_MAX} Mitglieder mit Gründer, bis zu {VIZE_MAX} Vize und Mitgliedern. Mit dem nächsten Update
                baut ihr die Holding gemeinsam in vier Kategorien aus und schaltet Boni für alle frei.
              </span>
            </span>
          </div>
          <NameInput initial="" button="Gründen" testId="holding-found" onSave={(name) => holdingAction(f, (api) => api.found(name), (r) => `${r.name} ist gegründet.`)} />
          <small className="cloud-small">3 bis 24 Zeichen: Buchstaben (auch ä, ö, ü, ß), Ziffern, Leerzeichen sowie . &amp; ' -</small>
        </div>
        <p className="flavor">
          Du wirst eingeladen, wenn ein Gründer oder Vize mit dir befreundet ist.{' '}
          <button className="link-btn" onClick={onFriends}>
            Zu deinen Freunden
          </button>
        </p>
      </div>
    );

  const lead = h.role === 'gruender';
  const canInvite = h.role !== 'mitglied';
  const others = h.members.length - 1;
  return (
    <div data-testid="holding-panel">
      {notice}
      <div className="friends-box holding-head" data-testid="holding-head">
        <HoldingIcon size={56} />
        <span className="holding-head-text">
          <b data-testid="holding-name">{h.name}</b>
          <small>
            {h.members.length}/{HOLDING_MAX} Mitglieder · du bist {ROLE_NAME[h.role]}
          </small>
          <small>gegründet am {new Date(h.created_at).toLocaleDateString('de-DE')}</small>
        </span>
        {lead && !renaming && (
          <button className="btn ghost small" onClick={() => setRenaming(true)}>
            Umbenennen
          </button>
        )}
      </div>
      {renaming && (
        <div className="friends-box">
          <NameInput
            initial={h.name}
            button="Speichern"
            testId="holding-rename"
            onSave={async (name) => {
              const ok = await holdingAction(f, (api) => api.rename(name), (r) => `Die Holding heißt jetzt ${r.name}.`);
              if (ok) setRenaming(false);
              return ok;
            }}
          />
        </div>
      )}
      <div className="friends-box holding-soon">
        <b className="cloud-title">Holding-Stufen kommen bald</b>
        <span className="cloud-text">
          Mit dem nächsten Update baut ihr die Holding in Produktion, Logistik, Vertrieb und Forschung aus. Jeder steuert Geld, Manager, Rezeptpunkte, Goldene Bohnen
          oder Kronen bei, jede Stufe gibt allen Mitgliedern einen kleinen Bonus.
        </span>
      </div>
      {invites.length > 0 && (
        <>
          <div className="section-title">Einladungen an dich</div>
          {invites}
        </>
      )}

      <div className="section-title">Mitglieder ({h.members.length})</div>
      {h.members.map((m) => (
        <MemberCard key={m.user_id} f={f} h={h} m={m} open={openMember === m.user_id} onToggle={() => setOpenMember((o) => (o === m.user_id ? null : m.user_id))} />
      ))}

      {canInvite && (
        <>
          <div className="section-title">Freunde einladen</div>
          {h.members.length >= HOLDING_MAX ? (
            <p className="cloud-text">Die Holding ist voll.</p>
          ) : h.invitable.length === 0 ? (
            <p className="cloud-text">
              Keiner deiner Freunde ist gerade frei: Sie sind schon in einer Holding oder eingeladen.{' '}
              <button className="link-btn" onClick={onFriends}>
                Freunde hinzufügen
              </button>
            </p>
          ) : (
            h.invitable.map((x) => (
              <div className="friend-card request" key={x.user_id}>
                <div className="friend-main">
                  <b>{x.username}</b>
                </div>
                <button
                  className="btn gold small"
                  onClick={() => void holdingAction(f, (api) => api.invite(x.user_id), () => `${x.username} ist eingeladen.`)}
                  data-testid={`holding-invite-${x.username}`}
                >
                  Einladen
                </button>
              </div>
            ))
          )}
        </>
      )}
      {h.invited.length > 0 && (
        <>
          <div className="section-title">Eingeladen</div>
          {h.invited.map((x) => (
            <div className="friend-card request" key={x.user_id} data-testid={`holding-invited-${x.username}`}>
              <div className="friend-main">
                <b>{x.username}</b> <small className="friend-seen">wartet auf Antwort</small>
              </div>
              {canInvite && (
                <button className="btn ghost small" onClick={() => void holdingAction(f, (api) => api.withdraw(x.user_id))}>
                  Zurückziehen
                </button>
              )}
            </div>
          ))}
        </>
      )}

      <div className="holding-exit">
        <ConfirmButton
          label="Holding verlassen"
          confirm={lead ? (others > 0 ? 'Sicher? Die Leitung geht an den dienstältesten Vize' : 'Sicher? Die Holding wird aufgelöst') : 'Wirklich verlassen?'}
          className="btn ghost small cloud-delete"
          onDo={() => void holdingAction(f, (api) => api.leave(), (r) => (r.heir ? `Du hast die Holding verlassen. ${r.heir} leitet sie jetzt.` : 'Du hast die Holding verlassen.'))}
          testId="holding-leave"
        />
        {lead && others > 0 && (
          <ConfirmButton
            label="Holding auflösen"
            confirm="Wirklich für alle auflösen? Nochmal tippen"
            className="btn ghost small cloud-delete"
            onDo={() => void holdingAction(f, (api) => api.disband(), () => 'Die Holding ist aufgelöst.')}
            testId="holding-disband"
          />
        )}
      </div>
    </div>
  );
}
