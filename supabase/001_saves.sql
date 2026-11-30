-- Cocoa Crown 0.13.0: one cloud save per account.
create table public.saves (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data text not null check (octet_length(data) < 2000000),
  summary jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.saves enable row level security;

grant select, insert, update, delete on public.saves to authenticated;

create policy "Spielstand lesen" on public.saves
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Spielstand anlegen" on public.saves
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Spielstand ändern" on public.saves
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Spielstand löschen" on public.saves
  for delete to authenticated using ((select auth.uid()) = user_id);
