-- Antibody·Scanner : vérification des anticorps dans Antibody Registry (antibodyregistry.org, identifiants RRID).
-- À coller dans SQL Editor, puis Run (peut être relancé). L'app ne peut pas interroger le registre directement (il
-- refuse les requêtes venant d'une page web) : elle passe par cette fonction, qui garde chaque réponse 30 jours.
-- Seul le n° de catalogue est envoyé au registre.

create extension if not exists http with schema extensions;

create table if not exists public.ab_cache (
  query text primary key,
  fetched_at timestamptz not null default now(),
  data jsonb not null
);
alter table public.ab_cache enable row level security;   -- aucune règle : on n'y accède que par la fonction

create or replace function public.ab_lookup(p_query text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  q text := regexp_replace(coalesce(p_query, ''), '[^A-Za-z0-9-]', '', 'g');
  res jsonb;
  resp extensions.http_response;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if length(q) < 3 then return '[]'::jsonb; end if;
  select data into res from public.ab_cache where query = q and fetched_at > now() - interval '30 days';
  if res is not null then return res; end if;
  resp := extensions.http_get('https://www.antibodyregistry.org/api/fts-antibodies?q=' || q || '&size=20&page=1');
  if resp.status <> 200 then raise exception 'antibody registry: HTTP %', resp.status; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'vendor', i->>'vendorName', 'cat', i->>'catalogNum', 'name', i->>'abName', 'target', i->>'abTarget',
      'conj', i->>'productConjugate', 'clone', i->>'cloneId', 'rrid', 'AB_' || (i->>'abId'))), '[]'::jsonb)
    into res from jsonb_array_elements(coalesce(resp.content::jsonb -> 'items', '[]'::jsonb)) i;
  insert into public.ab_cache (query, data) values (q, res)
    on conflict (query) do update set data = excluded.data, fetched_at = now();
  return res;
end $$;

revoke all on function public.ab_lookup(text) from public, anon;
grant execute on function public.ab_lookup(text) to authenticated;
