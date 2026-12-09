-- v0.84 : le champ « species » des fioles devient « reactivity » (Species reactivity : espèce visée par l'anticorps).
-- Facultatif : l'app convertit déjà les anciennes fiches à chaque lecture, et les réécrit ainsi à la prochaine
-- modification. Ce script met tout de suite la base à jour. updated_at n'est pas modifié : les appareils ne
-- re-téléchargent rien. On peut le relancer sans risque.
-- À coller dans Supabase → SQL Editor → Run.

create or replace function pg_temp.ren(o jsonb) returns jsonb language sql immutable as $$
  select case
    when o is null or jsonb_typeof(o) <> 'object' or not (o ? 'species') then o
    when coalesce(o->>'reactivity', '') <> '' then o - 'species'
    else (o - 'species') || jsonb_build_object('reactivity', o->'species')
  end
$$;

update public.items set data = jsonb_set(data, '{fields}', pg_temp.ren(data->'fields'))   where kind = 'vial' and data->'fields'  ? 'species';
update public.items set data = jsonb_set(data, '{conf}', pg_temp.ren(data->'conf'))       where kind = 'vial' and data->'conf'    ? 'species';
update public.items set data = jsonb_set(data, '{auto}', pg_temp.ren(data->'auto'))       where kind = 'vial' and data->'auto'    ? 'species';
update public.items set data = jsonb_set(data, '{autofix}', pg_temp.ren(data->'autofix')) where kind = 'vial' and data->'autofix' ? 'species';
update public.items set data = jsonb_set(data, '{verify,ref}', pg_temp.ren(data->'verify'->'ref')) where kind = 'vial' and data->'verify'->'ref' ? 'species';
update public.items set data = (data - 'speciesTried') || jsonb_build_object('reactivityTried', data->'speciesTried') where kind = 'vial' and data ? 'speciesTried';

-- contrôle : doit renvoyer 0
select count(*) as encore_species from public.items
 where kind = 'vial' and (data->'fields' ? 'species' or data->'conf' ? 'species' or data ? 'speciesTried');
