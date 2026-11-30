-- Cocoa Crown 0.16.0: holding stages and contributions.
-- Run once in the Supabase SQL editor (after 003_holding.sql).
--
-- Each holding levels four categories (Produktion, Logistik, Vertrieb,
-- Forschung) from 0 to 10. A stage needs fixed amounts of two resources;
-- members give them from their own game. The server books every gift,
-- caps it at what the stage still needs and at a daily limit per player,
-- and raises the level as soon as the stage is complete.

alter table public.holdings
  add column levels jsonb not null default '{}'::jsonb,
  add column progress jsonb not null default '{}'::jsonb;

-- What each stage needs (same table as src/config/holding.ts).
create table public.holding_stages (
  category text not null,
  level int not null,
  resource text not null,
  amount int not null check (amount > 0),
  primary key (category, level, resource)
);
insert into public.holding_stages (category, level, resource, amount) values
  ('produktion', 1, 'anteile', 60),
  ('produktion', 1, 'manager', 3),
  ('produktion', 2, 'anteile', 95),
  ('produktion', 2, 'manager', 4),
  ('produktion', 3, 'anteile', 140),
  ('produktion', 3, 'manager', 6),
  ('produktion', 4, 'anteile', 220),
  ('produktion', 4, 'manager', 9),
  ('produktion', 5, 'anteile', 350),
  ('produktion', 5, 'manager', 13),
  ('produktion', 6, 'anteile', 540),
  ('produktion', 6, 'manager', 19),
  ('produktion', 7, 'anteile', 830),
  ('produktion', 7, 'manager', 30),
  ('produktion', 8, 'anteile', 1300),
  ('produktion', 8, 'manager', 40),
  ('produktion', 9, 'anteile', 2000),
  ('produktion', 9, 'manager', 60),
  ('produktion', 10, 'anteile', 3100),
  ('produktion', 10, 'manager', 85),
  ('logistik', 1, 'anteile', 60),
  ('logistik', 2, 'anteile', 95),
  ('logistik', 3, 'anteile', 140),
  ('logistik', 3, 'bohnen', 1),
  ('logistik', 4, 'anteile', 220),
  ('logistik', 4, 'bohnen', 1),
  ('logistik', 5, 'anteile', 350),
  ('logistik', 5, 'bohnen', 2),
  ('logistik', 6, 'anteile', 540),
  ('logistik', 6, 'bohnen', 2),
  ('logistik', 7, 'anteile', 830),
  ('logistik', 7, 'bohnen', 3),
  ('logistik', 8, 'anteile', 1300),
  ('logistik', 8, 'bohnen', 4),
  ('logistik', 9, 'anteile', 2000),
  ('logistik', 9, 'bohnen', 5),
  ('logistik', 10, 'anteile', 3100),
  ('logistik', 10, 'bohnen', 6),
  ('vertrieb', 1, 'anteile', 60),
  ('vertrieb', 1, 'kronen', 20),
  ('vertrieb', 2, 'anteile', 95),
  ('vertrieb', 2, 'kronen', 30),
  ('vertrieb', 3, 'anteile', 140),
  ('vertrieb', 3, 'kronen', 50),
  ('vertrieb', 4, 'anteile', 220),
  ('vertrieb', 4, 'kronen', 75),
  ('vertrieb', 5, 'anteile', 350),
  ('vertrieb', 5, 'kronen', 120),
  ('vertrieb', 6, 'anteile', 540),
  ('vertrieb', 6, 'kronen', 180),
  ('vertrieb', 7, 'anteile', 830),
  ('vertrieb', 7, 'kronen', 280),
  ('vertrieb', 8, 'anteile', 1300),
  ('vertrieb', 8, 'kronen', 430),
  ('vertrieb', 9, 'anteile', 2000),
  ('vertrieb', 9, 'kronen', 670),
  ('vertrieb', 10, 'anteile', 3100),
  ('vertrieb', 10, 'kronen', 1000),
  ('forschung', 1, 'rezeptpunkte', 40),
  ('forschung', 2, 'rezeptpunkte', 60),
  ('forschung', 3, 'rezeptpunkte', 95),
  ('forschung', 3, 'bohnen', 1),
  ('forschung', 4, 'rezeptpunkte', 150),
  ('forschung', 4, 'bohnen', 1),
  ('forschung', 5, 'rezeptpunkte', 230),
  ('forschung', 5, 'bohnen', 2),
  ('forschung', 6, 'rezeptpunkte', 360),
  ('forschung', 6, 'bohnen', 2),
  ('forschung', 7, 'rezeptpunkte', 550),
  ('forschung', 7, 'bohnen', 3),
  ('forschung', 8, 'rezeptpunkte', 860),
  ('forschung', 8, 'bohnen', 4),
  ('forschung', 9, 'rezeptpunkte', 1300),
  ('forschung', 9, 'bohnen', 5),
  ('forschung', 10, 'rezeptpunkte', 2100),
  ('forschung', 10, 'bohnen', 6);

-- Most a player can give per resource within 24 hours.
create table public.holding_limits (
  resource text primary key,
  per_day int not null check (per_day > 0)
);
insert into public.holding_limits (resource, per_day) values
  ('anteile', 600), ('manager', 40), ('rezeptpunkte', 800), ('bohnen', 10), ('kronen', 400);

create table public.holding_contributions (
  id bigint generated always as identity primary key,
  holding_id uuid not null references public.holdings (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null,
  resource text not null,
  amount int not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index holding_contributions_holding_idx on public.holding_contributions (holding_id, created_at desc);
create index holding_contributions_user_idx on public.holding_contributions (user_id, resource, created_at);

alter table public.holding_stages enable row level security;
alter table public.holding_limits enable row level security;
alter table public.holding_contributions enable row level security;
create policy "Stufen lesen" on public.holding_stages for select to authenticated using (true);
create policy "Limits lesen" on public.holding_limits for select to authenticated using (true);
grant select on public.holding_stages, public.holding_limits to authenticated;

-- A member gives `p_amount` of a resource to a category. Returns how much was
-- accepted (the game only takes that much from the player), the new level
-- and whether the stage was completed. Managers count as a whole: their
-- points are taken in full even if the stage needs fewer.
create or replace function public.cc_holding_contribute(p_category text, p_resource text, p_amount int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  h public.holdings;
  lvl int;
  need int;
  have int;
  used int;
  cap int;
  accepted int;
  cat_progress jsonb;
  complete boolean;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount');
  end if;
  select * into me from public.holding_members where user_id = uid;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_member');
  end if;
  select * into h from public.holdings where id = me.holding_id for update;
  lvl := coalesce((h.levels ->> p_category)::int, 0);
  if not exists (select 1 from public.holding_stages where category = p_category) then
    return jsonb_build_object('ok', false, 'error', 'invalid_category');
  end if;
  if lvl >= 10 then
    return jsonb_build_object('ok', false, 'error', 'max_level');
  end if;
  select amount into need from public.holding_stages where category = p_category and level = lvl + 1 and resource = p_resource;
  if need is null then
    return jsonb_build_object('ok', false, 'error', 'not_needed');
  end if;
  cat_progress := coalesce(h.progress -> p_category, '{}'::jsonb);
  have := coalesce((cat_progress ->> p_resource)::int, 0);
  if have >= need then
    return jsonb_build_object('ok', false, 'error', 'stage_full');
  end if;
  select per_day into cap from public.holding_limits where resource = p_resource;
  select coalesce(sum(amount), 0) into used from public.holding_contributions
    where user_id = uid and resource = p_resource and created_at > now() - interval '24 hours';
  if used >= cap or (p_resource = 'manager' and used + p_amount > cap) then
    return jsonb_build_object('ok', false, 'error', 'daily_limit', 'left', greatest(cap - used, 0));
  end if;
  if p_resource = 'manager' then
    accepted := p_amount;
  else
    accepted := least(p_amount, need - have, cap - used);
  end if;
  insert into public.holding_contributions (holding_id, user_id, category, resource, amount)
    values (h.id, uid, p_category, p_resource, accepted);
  cat_progress := cat_progress || jsonb_build_object(p_resource, have + accepted);
  select bool_and(coalesce((cat_progress ->> s.resource)::int, 0) >= s.amount) into complete
    from public.holding_stages s where s.category = p_category and s.level = lvl + 1;
  if complete then
    lvl := lvl + 1;
    update public.holdings
      set levels = levels || jsonb_build_object(p_category, lvl), progress = progress - p_category
      where id = h.id;
  else
    update public.holdings set progress = progress || jsonb_build_object(p_category, cat_progress) where id = h.id;
  end if;
  return jsonb_build_object('ok', true, 'accepted', accepted, 'level', lvl, 'up', complete);
end;
$$;

-- The holding screen, now with levels, the progress of the running stages,
-- what each member gave, the caller's gifts of the last 24 hours and the
-- latest gifts.
create or replace function public.cc_holding()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  me public.holding_members;
  h public.holdings;
  invites_for_me jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  invites_for_me := coalesce((
    select jsonb_agg(jsonb_build_object('holding_id', i.holding_id, 'name', ho.name,
             'members', (select count(*) from public.holding_members x where x.holding_id = i.holding_id),
             'by', (select username from public.profiles where user_id = i.invited_by), 'at', i.created_at) order by i.created_at)
    from public.holding_invites i join public.holdings ho on ho.id = i.holding_id
    where i.user_id = uid), '[]'::jsonb);
  select * into me from public.holding_members where user_id = uid;
  if not found then
    return jsonb_build_object('holding', null, 'invites', invites_for_me);
  end if;
  if not exists (select 1 from public.holding_members where holding_id = me.holding_id and role = 'gruender') then
    update public.holding_members set role = 'gruender'
      where user_id = (select user_id from public.holding_members where holding_id = me.holding_id
                        order by case role when 'vize' then 0 else 1 end, joined_at limit 1);
    select * into me from public.holding_members where user_id = uid;
  end if;
  select * into h from public.holdings where id = me.holding_id;
  return jsonb_build_object(
    'holding', jsonb_build_object(
      'id', h.id, 'name', h.name, 'created_at', h.created_at, 'role', me.role,
      'levels', h.levels, 'progress', h.progress,
      'members', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'username', coalesce(p.username, '?'), 'provider', coalesce(p.provider, ''),
                 'role', m.role, 'joined_at', m.joined_at, 'summary', coalesce(p.summary, '{}'::jsonb), 'seen', p.updated_at)
                 order by case m.role when 'gruender' then 0 when 'vize' then 1 else 2 end, m.joined_at)
        from public.holding_members m left join public.profiles p on p.user_id = m.user_id
        where m.holding_id = h.id), '[]'::jsonb),
      'invited', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', i.user_id, 'username', coalesce(p.username, '?'), 'at', i.created_at) order by i.created_at)
        from public.holding_invites i left join public.profiles p on p.user_id = i.user_id
        where i.holding_id = h.id), '[]'::jsonb),
      'invitable', case when me.role in ('gruender', 'vize') then coalesce((
        select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'username', p.username) order by p.username)
        from public.friendships f
        join public.profiles p on p.user_id = case when f.requester = uid then f.addressee else f.requester end
        where uid in (f.requester, f.addressee) and f.status = 'accepted'
          and not exists (select 1 from public.holding_members x where x.user_id = p.user_id)
          and not exists (select 1 from public.holding_invites x where x.user_id = p.user_id and x.holding_id = h.id)), '[]'::jsonb)
        else '[]'::jsonb end,
      'totals', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', t.user_id, 'username', coalesce(p.username, '?'), 'given', t.given) order by p.username)
        from (
          select c.user_id, jsonb_object_agg(c.resource, c.total) as given
          from (select user_id, resource, sum(amount)::int as total from public.holding_contributions where holding_id = h.id group by user_id, resource) c
          group by c.user_id
        ) t left join public.profiles p on p.user_id = t.user_id), '[]'::jsonb),
      'today', coalesce((
        select jsonb_object_agg(resource, total) from (
          select resource, sum(amount)::int as total from public.holding_contributions
          where user_id = uid and created_at > now() - interval '24 hours' group by resource) x), '{}'::jsonb),
      'log', coalesce((
        select jsonb_agg(jsonb_build_object('username', coalesce(p.username, '?'), 'category', c.category, 'resource', c.resource,
                 'amount', c.amount, 'at', c.created_at) order by c.created_at desc)
        from (select * from public.holding_contributions where holding_id = h.id order by created_at desc limit 12) c
        left join public.profiles p on p.user_id = c.user_id), '[]'::jsonb)
    ),
    'invites', invites_for_me);
end;
$$;

revoke execute on function public.cc_holding_contribute(text, text, int) from public, anon;
grant execute on function public.cc_holding_contribute(text, text, int) to authenticated;
revoke execute on function public.cc_holding() from public, anon;
grant execute on function public.cc_holding() to authenticated;
