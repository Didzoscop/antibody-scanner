-- Antibody·Scanner : base partagée (Supabase). À coller dans SQL Editor, puis Run. Peut être relancé sans dégât.
-- Un compte Supabase par équipe (adresse e-mail fictive, jamais utilisée pour écrire) ; l'équipe « Admin » gère les équipes.
-- Aucun mot de passe ici : ils sont tapés dans Supabase (compte Admin) et dans l'app (équipes).

-- ---------- Tables ----------
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  login_email text not null unique,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
-- compte de connexion de chaque équipe
create table if not exists public.team_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade
);
-- tout l'inventaire d'une équipe : fioles ('vial'), boîtes ('box'), formats ('preset'), rappels ('reminder'),
-- pièces ('room'), listes de citation ('citation', v1.07). Colonne rrid des fioles : voir rrid.sql.
create table if not exists public.items (
  team_id uuid not null references public.teams(id) on delete cascade,
  kind text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (team_id, kind, id)
);
create index if not exists items_team_updated on public.items (team_id, updated_at);
-- qui a fait la dernière modification (ID déclaré à la connexion, ex. « lhenry » pour lhenry@malaghan.org.nz)
alter table public.items add column if not exists updated_by text;
-- journal d'activité : qui a fait quoi, quand
create table if not exists public.logs (
  id bigserial primary key,
  team_id uuid not null references public.teams(id) on delete cascade,
  at timestamptz not null default now(),
  who text not null default '',
  action text not null,
  target text not null default '',
  details jsonb not null default '{}'::jsonb
);
create index if not exists logs_team_at on public.logs (team_id, at desc);
alter table public.logs enable row level security;

alter table public.teams enable row level security;
alter table public.team_accounts enable row level security;
alter table public.items enable row level security;

-- ---------- Qui est connecté ----------
create or replace function public.my_team() returns uuid
language sql stable security definer set search_path = public as $$
  select team_id from public.team_accounts where user_id = auth.uid()
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select t.is_admin from public.team_accounts a join public.teams t on t.id = a.team_id where a.user_id = auth.uid()), false)
$$;

-- ---------- Règles d'accès ----------
drop policy if exists teams_read on public.teams;
drop policy if exists teams_admin on public.teams;
drop policy if exists acc_read on public.team_accounts;
drop policy if exists acc_admin on public.team_accounts;
drop policy if exists items_team on public.items;
drop policy if exists logs_read on public.logs;
drop policy if exists logs_write on public.logs;
-- la liste des équipes est lisible par tous (menu déroulant de connexion) ; seul l'admin la modifie
create policy teams_read on public.teams for select to anon, authenticated using (true);
create policy teams_admin on public.teams for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy acc_read on public.team_accounts for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy acc_admin on public.team_accounts for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- l'inventaire : seulement celui de son équipe (l'admin voit tout)
create policy items_team on public.items for all to authenticated
  using (team_id = public.my_team() or public.is_admin())
  with check (team_id = public.my_team() or public.is_admin());

-- journal : on lit celui de son équipe (l'admin, tous) ; on ne peut qu'ajouter, jamais modifier ni effacer
create policy logs_read on public.logs for select to authenticated using (team_id = public.my_team() or public.is_admin());
create policy logs_write on public.logs for insert to authenticated with check (team_id = public.my_team() or public.is_admin());

grant usage on schema public to anon, authenticated;
grant select, insert on public.logs to authenticated;
grant usage, select on sequence public.logs_id_seq to authenticated;
grant select (id, name, login_email, is_admin) on public.teams to anon;
grant select, insert, update, delete on public.teams to authenticated;
grant select, insert, delete on public.team_accounts to authenticated;
grant select, insert, update, delete on public.items to authenticated;
grant execute on function public.my_team() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- ---------- Images des étiquettes ----------
insert into storage.buckets (id, name, public) values ('labels', 'labels', false) on conflict (id) do nothing;
drop policy if exists labels_team on storage.objects;
create policy labels_team on storage.objects for all to authenticated
  using (bucket_id = 'labels' and ((storage.foldername(name))[1] = public.my_team()::text or public.is_admin()))
  with check (bucket_id = 'labels' and ((storage.foldername(name))[1] = public.my_team()::text or public.is_admin()));

-- ---------- L'équipe Admin ----------
-- À lancer APRÈS avoir créé l'utilisateur admin@example.com dans Authentication > Users (voir les instructions).
insert into public.teams (name, login_email, is_admin) values ('Admin', 'admin@example.com', true)
  on conflict (name) do nothing;
insert into public.team_accounts (user_id, team_id)
  select u.id, t.id from auth.users u join public.teams t on t.login_email = u.email
  where u.email = 'admin@example.com'
  on conflict (user_id) do nothing;
