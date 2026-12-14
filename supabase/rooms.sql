-- Pièces communes à toutes les équipes (v1.49). À lancer une fois dans Supabase → SQL Editor. Peut être relancé.
-- Avant : chaque pièce était une ligne de « items » (kind 'room') dans l'équipe qui l'avait créée, donc invisible des
-- autres équipes. Maintenant : une table « rooms » que tous les comptes connectés lisent et complètent.

create table if not exists public.rooms (
  name text primary key,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
alter table public.rooms enable row level security;

drop policy if exists rooms_read on public.rooms;
drop policy if exists rooms_insert on public.rooms;
drop policy if exists rooms_update on public.rooms;
create policy rooms_read on public.rooms for select to authenticated using (true);
create policy rooms_insert on public.rooms for insert to authenticated with check (true);
-- modifier (renommer = supprimer l'ancienne + créer la nouvelle, supprimer = deleted) : tout compte connecté ; l'app ne
-- montre Renommer / Supprimer qu'à l'admin
create policy rooms_update on public.rooms for update to authenticated using (true) with check (true);
grant select, insert, update on public.rooms to authenticated;
create index if not exists rooms_updated on public.rooms (updated_at);

-- reprise des pièces existantes : celles de la liste de chaque équipe, et celles des boîtes
insert into public.rooms (name, updated_at)
select distinct n, now() from (
  select trim(coalesce(data->>'name', id)) as n from public.items where kind = 'room' and not deleted
  union
  select trim(data->>'room') from public.items where kind = 'box' and not deleted
) s
where coalesce(n, '') <> ''
on conflict (name) do nothing;

-- contrôle
select name, deleted, updated_at from public.rooms order by name;
