// Régénère supabase/fluorochromes.sql depuis supabase/fluorochromes.csv (table de référence : laser principal et canal
// du pic sur un Cytek Aurora 5 lasers). Usage : node tools/fluorochromes-sql.js
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'supabase');
const lines = fs.readFileSync(path.join(dir, 'fluorochromes.csv'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
const q = v => v === '' || v == null ? 'null' : "'" + String(v).replace(/'/g, "''") + "'";
const n = v => /^\d+$/.test(v) ? v : 'null';
const seen = new Set(), rows = [];
for (const l of lines.slice(1)){
  const [name, category, laser, nm, em, peak, bright, source] = l.split(',').map(s => s.trim());
  if (!name || seen.has(name.toLowerCase())) continue; seen.add(name.toLowerCase());
  rows.push(`  (${q(name)}, ${q(category)}, ${q(laser)}, ${n(nm)}, ${n(em)}, ${q(peak)}, ${n(bright)}, ${q(source)})`);
}
const sql = `-- Fluorochromes : laser principal et canal du pic sur un Cytek Aurora 5 lasers (UV, violet, bleu, jaune-vert, rouge).
-- L'app s'en sert pour la colonne CSV « aurora_5l_peak_channel » (v0.85). Fichier généré par tools/fluorochromes-sql.js
-- depuis supabase/fluorochromes.csv : modifier le CSV puis relancer, ou modifier la table dans Supabase (Table Editor).
-- À coller dans Supabase → SQL Editor → Run. On peut le relancer : les lignes existantes sont mises à jour.

create table if not exists public.fluorochromes (
  name text primary key,
  category text,
  laser text,
  laser_nm int,
  emission_nm int,
  peak_channel text,
  brightness int,
  source text,
  updated_at timestamptz not null default now()
);
alter table public.fluorochromes enable row level security;
-- lecture pour tous (données de référence publiques, aussi en mode sans compte) ; écriture réservée à l'admin
drop policy if exists fluoro_read on public.fluorochromes;
drop policy if exists fluoro_admin on public.fluorochromes;
create policy fluoro_read on public.fluorochromes for select to anon, authenticated using (true);
create policy fluoro_admin on public.fluorochromes for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.fluorochromes to anon, authenticated;
grant insert, update, delete on public.fluorochromes to authenticated;

insert into public.fluorochromes (name, category, laser, laser_nm, emission_nm, peak_channel, brightness, source) values
${rows.join(',\n')}
on conflict (name) do update set category = excluded.category, laser = excluded.laser, laser_nm = excluded.laser_nm,
  emission_nm = excluded.emission_nm, peak_channel = excluded.peak_channel, brightness = excluded.brightness,
  source = excluded.source, updated_at = now();

-- contrôle
select count(*) as fluorochromes from public.fluorochromes;
`;
fs.writeFileSync(path.join(dir, 'fluorochromes.sql'), sql);
console.log(rows.length, 'fluorochromes');
