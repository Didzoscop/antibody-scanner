// Régénère supabase/fluorochromes.sql depuis supabase/fluorochromes.csv (export CytoMix « pics par config » : pour chaque
// fluorochrome, le canal du pic sur 8 cytomètres Cytek, Aurora 5L à Northern Lights 1L). Usage : node tools/fluorochromes-sql.js
// Les configurations sont lues dans les en-têtes « <nom> : peak channel / peak nm / % of 5L peak » et rangées dans la colonne
// jsonb « peaks » sous une clé courte (CYTOS ci-dessous, la même liste que dans index.html).
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'supabase');
const CYTOS = {
  'Aurora 5L UV-V-B-YG-R': 'aurora_5l', 'Aurora 4L UV-V-B-R': 'aurora_4l_uv', 'Aurora 4L V-B-YG-R': 'aurora_4l_yg', 'Aurora 3L V-B-R': 'aurora_3l',
  'Northern Lights 3L V-B-R': 'nl_3l', 'Northern Lights 2L V-B': 'nl_2l_vb', 'Northern Lights 2L B-R': 'nl_2l_br', 'Northern Lights 1L B': 'nl_1l'
};
// CSV avec guillemets (la colonne Signature contient des virgules)
function parse(s){
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < s.length; i++){
    const c = s[i];
    if (q){ if (c === '"'){ if (s[i + 1] === '"'){ cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ','){ row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r'){ if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length){ row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
const all = parse(fs.readFileSync(path.join(dir, 'fluorochromes.csv'), 'utf8').replace(/^﻿/, ''));
const H = all[0].map(h => h.trim()), col = name => H.indexOf(name);
const cfg = [];
for (const [label, key] of Object.entries(CYTOS)){
  const c = col(label + ': peak channel'); if (c < 0) throw new Error('colonne manquante : ' + label);
  cfg.push({ key, ch: c, nm: col(label + ': peak nm'), pct: col(label + ': % of 5L peak') });
}
const q = v => v === '' || v == null ? 'null' : "'" + String(v).replace(/'/g, "''") + "'";
const n = v => /^\d+$/.test(String(v).trim()) ? String(v).trim() : 'null';
const seen = new Set(), rows = [];
for (const r of all.slice(1)){
  const name = (r[col('Fluorochrome')] || '').trim(); if (!name || seen.has(name.toLowerCase())) continue; seen.add(name.toLowerCase());
  const peaks = {};
  for (const c of cfg){
    const ch = (r[c.ch] || '').trim(), nd = !ch || /not detected/i.test(ch);
    peaks[c.key] = { ch: nd ? '' : ch, nm: nd ? null : (+r[c.nm] || null), pct: +r[c.pct] || 0 };
  }
  rows.push(`  (${q(name)}, ${q(r[col('Category')].trim())}, ${q(r[col('Primary laser')].trim())}, ${n(r[col('Emission max (nm)')])}, ${q(r[col('Signature')].trim())}, ${q(JSON.stringify(peaks))}::jsonb, ${/yes/i.test(r[col('New in CytoMix 9.4.0')] || '') ? 'true' : 'false'}, ${q((r[col('Note')] || '').trim())})`);
}
const sql = `-- Fluorochromes (v1.22) : catégorie, laser principal, et canal du pic sur 8 cytomètres Cytek (export CytoMix
-- « pics par config »). Colonne « peaks » : { "aurora_5l": { "ch": "YG1", "nm": 577, "pct": 100 }, "nl_3l": … } ; ch vide =
-- pas détecté sur ce cytomètre ; pct = intensité du pic en % de celle de l'Aurora 5L. L'app affiche le canal du cytomètre
-- choisi dans ses Réglages. Fichier généré par tools/fluorochromes-sql.js depuis supabase/fluorochromes.csv.
-- À coller dans Supabase → SQL Editor → Run. Remplace l'ancienne table (v0.85, Aurora 5L seulement) ; on peut le relancer.

drop table if exists public.fluorochromes;
create table public.fluorochromes (
  name text primary key,
  category text,
  primary_laser text,
  emission_nm int,
  signature text,
  peaks jsonb not null default '{}'::jsonb,
  new_in_cytomix boolean not null default false,
  note text,
  updated_at timestamptz not null default now()
);
alter table public.fluorochromes enable row level security;
-- lecture pour tous (données de référence publiques, aussi en mode sans compte) ; écriture réservée à l'admin
create policy fluoro_read on public.fluorochromes for select to anon, authenticated using (true);
create policy fluoro_admin on public.fluorochromes for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.fluorochromes to anon, authenticated;
grant insert, update, delete on public.fluorochromes to authenticated;

insert into public.fluorochromes (name, category, primary_laser, emission_nm, signature, peaks, new_in_cytomix, note) values
${rows.join(',\n')};

-- contrôle : nombre de fluorochromes (${rows.length} attendus) et un exemple
select count(*) as fluorochromes from public.fluorochromes;
select name, peaks->'aurora_5l'->>'ch' as aurora_5l, peaks->'nl_3l'->>'ch' as northern_lights_3l from public.fluorochromes where name in ('PE', 'BV421', 'APC');
`;
fs.writeFileSync(path.join(dir, 'fluorochromes.sql'), sql);
console.log(rows.length, 'fluorochromes,', cfg.length, 'cytomètres');
