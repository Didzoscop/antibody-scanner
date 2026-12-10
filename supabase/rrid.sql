-- v1.07 : colonne « rrid » dans la table items, pour voir et filtrer le RRID des anticorps directement dans Supabase.
-- Calculée par la base à partir de ce que l'app enregistre déjà (data → verify) : les fioles déjà scannées l'ont tout de
-- suite, sans rien renvoyer depuis les téléphones, et elle se tient à jour seule. Forme citable : « RRID:AB_2562537 ».
--   - fiole confirmée par Antibody Registry : le RRID de sa fiche du registre ;
--   - fiole cochée Checked mais pas confirmée : le RRID retrouvé au catalogue exact, s'il n'y en a qu'un (data.verify.rrid) ;
--   - type « else » (fait maison, tétramère…) et tout le reste : vide.
-- L'app n'écrit jamais cette colonne (elle n'envoie que team_id, kind, id, data…). On peut relancer ce script.
-- À coller dans Supabase → SQL Editor → Run.

alter table public.items add column if not exists rrid text generated always as (
  case
    when kind <> 'vial' or data->>'type' = 'else' then null
    when data#>>'{verify,state}' = 'confirmed' and coalesce(data#>>'{verify,ref,rrid}', '') <> ''
      then 'RRID:' || regexp_replace(data#>>'{verify,ref,rrid}', '^RRID:\s*', '', 'i')
    when coalesce(data#>>'{verify,rrid}', '') <> ''
      then 'RRID:' || regexp_replace(data#>>'{verify,rrid}', '^RRID:\s*', '', 'i')
  end
) stored;

create index if not exists items_rrid on public.items (rrid) where rrid is not null;

-- Listes de citation (v1.07) : rien à créer, elles sont rangées dans items avec kind = 'citation'
-- (data : name, date, by, ids = identifiants des fioles). Pour les voir :
--   select team_id, data->>'name' as name, data->>'by' as created_by, to_timestamp((data->>'date')::bigint / 1000) as created
--   from public.items where kind = 'citation' and not deleted order by created desc;
