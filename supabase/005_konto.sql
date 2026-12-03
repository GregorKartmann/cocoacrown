-- Cocoa Crown 0.17.0: delete your account and download your data
-- (DSGVO Art. 15 Auskunft, Art. 17 Löschung, Art. 20 Datenübertragbarkeit).
-- Run once in the Supabase SQL editor (after 004_holding_stufen.sql).
--
-- Both functions only ever touch the caller's own account (auth.uid()).

-- Everything the server stores about the caller, as one JSON document. Rows
-- of Supabase's auth schema are read through to_jsonb and only the listed
-- fields are copied, so token columns never leave the server and a column
-- that a Supabase version lacks just comes back as null.
create or replace function public.cc_account_export()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  konto jsonb;
  anmeldungen jsonb;
  sitzungen jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  select jsonb_build_object(
           'id', x ->> 'id',
           'email', x ->> 'email',
           'angelegt_am', x -> 'created_at',
           'letzte_anmeldung', x -> 'last_sign_in_at',
           'anbieter', x -> 'raw_app_meta_data',
           'daten_vom_anbieter', x -> 'raw_user_meta_data')
    into konto
    from (select to_jsonb(u) as x from auth.users u where u.id = uid) t;

  begin
    select coalesce(jsonb_agg(jsonb_build_object(
             'anbieter', x ->> 'provider',
             'daten_vom_anbieter', x -> 'identity_data',
             'angelegt_am', x -> 'created_at',
             'letzte_anmeldung', x -> 'last_sign_in_at')), '[]'::jsonb)
      into anmeldungen
      from (select to_jsonb(i) as x from auth.identities i where i.user_id = uid) t;
  exception when insufficient_privilege or undefined_table then
    anmeldungen := null;
  end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object(
             'angelegt_am', x -> 'created_at',
             'zuletzt_genutzt', coalesce(x -> 'refreshed_at', x -> 'updated_at'),
             'geraet', x ->> 'user_agent',
             'ip_adresse', x ->> 'ip')), '[]'::jsonb)
      into sitzungen
      from (select to_jsonb(s) as x from auth.sessions s where s.user_id = uid) t;
  exception when insufficient_privilege or undefined_table then
    sitzungen := null;
  end;

  return jsonb_build_object(
    'hinweis', 'Alle Daten, die der Server von Cocoa Crown zu deinem Konto speichert. Der Spielstand auf deinem Gerät ist hier nicht enthalten; den exportierst du in den Einstellungen unter „Als Datei“.',
    'exportiert_am', now(),
    'konto', konto,
    'anmeldungen', anmeldungen,
    'sitzungen', sitzungen,
    'profil', (
      select jsonb_build_object('spielername', p.username, 'anbieter', p.provider, 'fortschritt_fuer_freunde', p.summary,
                                'angelegt_am', p.created_at, 'zuletzt_aktiv', p.updated_at)
      from public.profiles p where p.user_id = uid),
    'cloud_spielstand', (
      select jsonb_build_object('uebersicht', s.summary, 'gesichert_am', s.updated_at, 'daten', s.data)
      from public.saves s where s.user_id = uid),
    'freundschaften', coalesce((
      select jsonb_agg(jsonb_build_object(
               'mit', coalesce(p.username, '?'),
               'status', case f.status when 'accepted' then 'befreundet' else 'angefragt' end,
               'angefragt_von', case when f.requester = uid then 'dir' else 'der anderen Person' end,
               'seit', f.created_at) order by f.created_at)
      from public.friendships f
      left join public.profiles p on p.user_id = case when f.requester = uid then f.addressee else f.requester end
      where uid in (f.requester, f.addressee)), '[]'::jsonb),
    'holding', (
      select jsonb_build_object('name', h.name, 'rolle', m.role, 'beigetreten_am', m.joined_at)
      from public.holding_members m join public.holdings h on h.id = m.holding_id
      where m.user_id = uid),
    'holding_einladungen_an_dich', coalesce((
      select jsonb_agg(jsonb_build_object('holding', h.name, 'von', coalesce(p.username, '?'), 'am', i.created_at) order by i.created_at)
      from public.holding_invites i join public.holdings h on h.id = i.holding_id
      left join public.profiles p on p.user_id = i.invited_by
      where i.user_id = uid), '[]'::jsonb),
    'holding_einladungen_von_dir', coalesce((
      select jsonb_agg(jsonb_build_object('holding', h.name, 'an', coalesce(p.username, '?'), 'am', i.created_at) order by i.created_at)
      from public.holding_invites i join public.holdings h on h.id = i.holding_id
      left join public.profiles p on p.user_id = i.user_id
      where i.invited_by = uid), '[]'::jsonb),
    'holding_beitraege', coalesce((
      select jsonb_agg(jsonb_build_object('holding', h.name, 'kategorie', c.category, 'ressource', c.resource,
                                          'menge', c.amount, 'am', c.created_at) order by c.created_at)
      from public.holding_contributions c join public.holdings h on h.id = c.holding_id
      where c.user_id = uid), '[]'::jsonb)
  );
end;
$$;

-- Deletes the caller's account with everything that belongs to it. Leaving
-- the holding first hands a founder's role to the longest-serving deputy
-- (else member); the last member out dissolves it. Deleting the auth user
-- then removes, through "on delete cascade": sign-in identities, sessions,
-- player name, cloud save, friendships, invitations and own contributions.
-- The holding keeps its stages, which are stored on the holding itself.
-- Auth audit entries (IP address, e-mail) are not linked to the user row,
-- so they are removed by hand; where Supabase does not allow that, the
-- dashboard setting "Disable writing auth audit logs to project database"
-- keeps them out of the database in the first place.
create or replace function public.cc_account_delete()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  heir text;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  heir := public.cc_holding_remove_member(uid);
  begin
    delete from auth.audit_log_entries where payload ->> 'actor_id' = uid::text;
  exception when insufficient_privilege or undefined_table then
    null;
  end;
  begin
    delete from auth.flow_state where user_id = uid;
  exception when insufficient_privilege or undefined_table or undefined_column then
    null;
  end;
  delete from auth.users where id = uid;
  return jsonb_build_object('ok', true, 'heir', heir);
end;
$$;

revoke execute on function public.cc_account_export() from public, anon;
revoke execute on function public.cc_account_delete() from public, anon;
grant execute on function public.cc_account_export() to authenticated;
grant execute on function public.cc_account_delete() to authenticated;
