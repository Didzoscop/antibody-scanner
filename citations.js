/* Citations (v1.07) : listes d'anticorps utilisés dans une manip, et le paragraphe à coller dans un article.
   - Onglet « Citations » de l'inventaire : les listes de l'équipe (nommées, datées, avec la personne qui les a créées),
     synchronisées comme les boîtes (sync.js, kind 'citation'). Une liste = des fioles (uid) choisies dans l'inventaire.
   - Liste ouverte : chaque fiole avec marqueur · fluorochrome, RRID (Verify.rrid) et emplacement ; « + Antibodies »
     ouvre le choix (cases à cocher, recherche) ; « Generate citation » en bas à droite.
   - Citation : une mention par anticorps (même catalogue = un seul anticorps, ses lots regroupés), dans un format au
     choix : modèle avec {marker}, {fluor}, {rrid}… ; ce qui est entre [ ] disparaît si un champ y est vide. Formats
     enregistrés partagés avec l'équipe (kind 'citefmt') ; dernier format utilisé gardé sur l'appareil.
   Utilise index.html ($, t, store, DB, toast, ask, ICON, openScan, thumbUrl, fmtDate, renderRegister…), boxes.js,
   inventory.js (keyOf), verify.js (rrid) et sync.js (log, user). */
(function(){
'use strict';
const lists = () => store.get('citations', []) || [];
const saveLists = v => store.set('citations', v);
const me = () => (window.Sync && Sync.user) || store.get('userId', '') || '';
const rridOf = r => (window.Verify && Verify.rrid(r)) || '';
const nameOf = r => { const f = r.fields || {}; return [f.marker, f.fluor].filter(Boolean).join(' · ') || (f.cat ? 'Cat ' + f.cat : '?'); };
const dateOnly = d => new Date(d).toLocaleDateString(prefs.lang === 'fr' ? 'fr-FR' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
const log = (a, name, d) => { if (window.Sync) Sync.log(a, name, d || {}); };
let openId = null;

/* ---------- Onglet : listes, puis une liste ---------- */
function render(list, recs){
  const main = list.closest('.rp-main'); main.classList.add('cite');
  const c = openId && lists().find(x => x.id === openId);
  if (c) return renderList(list, recs, c);
  openId = null;
  const head = document.createElement('li'); head.className = 'cthead';
  const add = document.createElement('button'); add.type = 'button'; add.className = 'btn primary'; add.textContent = t('citeNew'); add.onclick = create;
  const p = document.createElement('p'); p.className = 'ctmeta'; p.textContent = t('citeIntro');
  head.append(add, p); list.append(head);
  const all = lists().slice().sort((a, b) => (b.date || 0) - (a.date || 0));
  if (!all.length){ const e = document.createElement('li'); e.className = 'empty'; e.textContent = t('citeNone'); list.append(e); return; }
  const admin = !!(window.Sync && Sync.all), tname = id => ((window.Sync && Sync.teams.find(x => x.id === id)) || {}).name || '';
  for (const x of all){
    const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.className = 'rrow';
    b.innerHTML = '<i class="noimg" aria-hidden="true">' + ICON.review + '</i><div><b></b><span class="l2"></span><span class="l3"></span></div>';
    b.querySelector('b').textContent = x.name || t('citeUntitled');
    b.querySelector('.l2').textContent = t('citeBy', { d: dateOnly(x.date || Date.now()), s: x.by || '?' }) + (admin && tname(Sync.tidOf(x)) ? ' · ' + tname(Sync.tidOf(x)) : '');
    b.querySelector('.l3').textContent = t('citeN', { n: (x.ids || []).length });
    b.onclick = () => { openId = x.id; renderRegister(); };
    li.append(b); list.append(li);
  }
}
function renderList(list, recs, c){
  const byUid = new Map(recs.map(r => [r.uid, r])), bs = new Map(Boxes.list().map(b => [b.id, b]));
  const head = document.createElement('li'); head.className = 'cthead';
  const back = document.createElement('button'); back.type = 'button'; back.className = 'btn sm'; back.textContent = t('citeBack'); back.onclick = () => { openId = null; renderRegister(); };
  const h = document.createElement('h3'); h.textContent = c.name || t('citeUntitled');
  const pen = document.createElement('button'); pen.type = 'button'; pen.className = 'btn sm iconbtn'; pen.innerHTML = ICON.pen; pen.title = pen.ariaLabel = t('citeRename'); pen.onclick = () => rename(c.id);
  const sp = document.createElement('span'); sp.className = 'fsp';
  const add = document.createElement('button'); add.type = 'button'; add.className = 'btn primary'; add.textContent = t('citeAdd'); add.onclick = () => pick(c.id);
  const del = document.createElement('button'); del.type = 'button'; del.className = 'btn sm iconbtn danger'; del.innerHTML = ICON.trash; del.title = del.ariaLabel = t('citeDelete'); del.onclick = () => remove(c.id);
  const meta = document.createElement('p'); meta.className = 'ctmeta';
  meta.innerHTML = t('citeMeta', { d: '<b></b>', s: '<b></b>' }); const bb = meta.querySelectorAll('b'); bb[0].textContent = dateOnly(c.date || Date.now()); bb[1].textContent = c.by || '?';
  head.append(back, h, pen, sp, add, del, meta); list.append(head);
  const ids = c.ids || [];
  if (!ids.length){ const e = document.createElement('li'); e.className = 'empty'; e.textContent = t('citeEmpty'); list.append(e); }
  for (const uid of ids){
    const r = byUid.get(uid), li = document.createElement('li'); li.className = 'ctab';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rrow ctab';
    if (!r){ b.innerHTML = '<b></b><span class="sub"></span>'; b.querySelector('b').textContent = t('citeGone'); b.querySelector('.sub').textContent = t('citeGoneTip'); b.disabled = true; }
    else {
      const f = r.fields || {}, x = rridOf(r), box = bs.get(r.box);
      b.innerHTML = '<b></b><span class="rr"></span><span class="loc"></span><span class="sub"></span>';
      b.querySelector('b').textContent = nameOf(r); b.querySelector('b').title = nameOf(r);
      const rr = b.querySelector('.rr'); rr.textContent = x || t('citeNoRrid'); rr.classList.toggle('none', !x);
      const loc = b.querySelector('.loc');
      if (r.status === 'consumed') loc.textContent = t('citeUsed');
      else if (r.pos){ loc.innerHTML = ICON.box + '<strong></strong><span></span>'; loc.querySelector('strong').textContent = r.pos; loc.querySelector('span').textContent = [r.boxName || (box && box.name), box && box.room].filter(Boolean).join(' · '); }
      else loc.textContent = t('locNone');
      b.querySelector('.sub').textContent = [f.clone && 'clone ' + f.clone, f.maker, f.cat && 'Cat ' + f.cat, f.lot && 'Lot ' + f.lot].filter(Boolean).join(' · ');
      b.onclick = () => openScan(r, thumbUrl(r));
    }
    const x = document.createElement('button'); x.type = 'button'; x.className = 'ctx'; x.textContent = '✕'; x.title = x.ariaLabel = t('citeRemove');
    x.onclick = () => setIds(c.id, (lists().find(y => y.id === c.id) || {}).ids.filter(u => u !== uid));
    li.append(b, x); list.append(li);
  }
  const n = cited(ids.map(u => byUid.get(u)).filter(Boolean)).length;
  $('citeCount').textContent = ids.length ? t('citeCount', { n: ids.length, a: n }) : '';
  $('btnCite').disabled = !n; $('btnCite').onclick = () => generate(c.id);
  $('citeBar').classList.remove('hidden');
}

/* ---------- Créer, renommer, supprimer, choisir ---------- */
async function create(){
  const name = await ask({ title: t('citeNew'), text: t('citeNameAsk'), value: t('citeDefName', { d: dateOnly(Date.now()) }) });
  if (name == null) return;
  const c = { id: crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random(), name: name.trim() || t('citeUntitled'), date: Date.now(), by: me(), ids: [] };
  saveLists([...lists(), c]); log('citation-new', c.name); openId = c.id; await renderRegister(); pick(c.id);
}
async function rename(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const name = await ask({ title: t('citeRename'), value: c.name || '' }); if (name == null || !name.trim() || name.trim() === c.name) return;
  saveLists(lists().map(x => x.id === id ? { ...x, name: name.trim() } : x)); log('citation-rename', name.trim(), { from: c.name }); renderRegister();
}
async function remove(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const ok = await choose({ title: t('citeDelete'), text: t('citeDelAsk', { s: c.name }), options: [{ label: t('citeDelete'), value: 1, primary: true }] });
  if (!ok) return;
  saveLists(lists().filter(x => x.id !== id)); log('citation-delete', c.name); openId = null; renderRegister();
}
function setIds(id, ids){ saveLists(lists().map(x => x.id === id ? { ...x, ids } : x)); renderRegister(); }

// choix des fioles : toutes celles de l'inventaire (consommées comprises : elles ont pu servir à la manip), en stock
// d'abord ; cochées = déjà dans la liste ; recherche dans les champs, la boîte et la case
async function pick(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const recs = (await DB.all()).filter(r => r.uid && (r.fields || r.manual));
  const sel = new Set(c.ids || []), d = $('citePickDlg'), list = $('cpList');
  const bs = new Map(Boxes.list().map(b => [b.id, b]));
  const where = r => r.status === 'consumed' ? t('citeUsed') : r.pos ? [r.pos, r.boxName, (bs.get(r.box) || {}).room].filter(Boolean).join(' · ') : t('locNone');
  const hay = r => [...Object.values(r.fields || {}), r.boxName, r.pos, rridOf(r)].join(' ').toLowerCase();
  recs.sort((a, b) => (a.status === 'consumed') - (b.status === 'consumed') || nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true, sensitivity: 'base' }));
  // menu des boîtes (v1.08) : une boîte choisie → ses fioles dans l'ordre des cases, et « Tout cocher »
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  const boxSel = $('cpBox'); boxSel.innerHTML = '';
  const opt = (v, txt) => { const o = document.createElement('option'); o.value = v; o.textContent = txt; boxSel.append(o); };
  opt('', t('cpAnyBox'));
  for (const b of Boxes.list().slice().sort(byName)){ const n = recs.filter(r => r.box === b.id && r.pos && r.status !== 'consumed').length; if (n) opt(b.id, `${b.name}${b.room ? ' · ' + b.room : ''} (${n})`); }
  if (recs.some(r => !(r.box && r.pos) && r.status !== 'consumed')) opt('-', t('cpNoBox'));
  const posKey = p => { const m = /^([A-Z]+)(\d+)/.exec(p || ''); return m ? [m[1].length, m[1], +m[2]] : [9, p || '', 0]; };
  const byPos = (a, b) => { const x = posKey(a.pos), y = posKey(b.pos); return x[0] - y[0] || x[1].localeCompare(y[1]) || x[2] - y[2]; };
  let onlySel = false, shown = [];
  const draw = () => {
    const q = $('cpSearch').value.trim().toLowerCase(), bx = boxSel.value; list.innerHTML = '';
    shown = recs.filter(r => (!q || hay(r).includes(q)) && (!onlySel || sel.has(r.uid))
      && (!bx || (bx === '-' ? !(r.box && r.pos) && r.status !== 'consumed' : r.box === bx && r.pos && r.status !== 'consumed')));
    if (bx && bx !== '-') shown.sort(byPos);
    const all = $('cpAll'), todo = shown.filter(r => !sel.has(r.uid)).length;
    all.classList.toggle('hidden', !bx || !shown.length); all.textContent = t('cpAll', { n: shown.length }); all.disabled = !todo;
    if (!shown.length){ const e = document.createElement('p'); e.className = 'small'; e.textContent = t('sfNone'); list.append(e); }
    for (const r of shown.slice(0, 400)){
      const l = document.createElement('label'), cb = document.createElement('input'), s = document.createElement('span'), b = document.createElement('b'), sm = document.createElement('small');
      cb.type = 'checkbox'; cb.checked = sel.has(r.uid); cb.onchange = () => { cb.checked ? sel.add(r.uid) : sel.delete(r.uid); upd(); };
      b.textContent = nameOf(r); const f = r.fields || {};
      sm.textContent = [rridOf(r) || t('citeNoRrid'), f.cat && 'Cat ' + f.cat, f.lot && 'Lot ' + f.lot, where(r)].filter(Boolean).join(' · ');
      s.append(b, sm); l.append(cb, s); list.append(l);
    }
  };
  const upd = () => { $('cpOk').textContent = t('cpOk', { n: sel.size }); $('cpSel').classList.toggle('primary', onlySel); const all = $('cpAll'); if (!all.classList.contains('hidden')) all.disabled = shown.every(r => sel.has(r.uid)); };
  $('cpSearch').value = ''; $('cpSearch').oninput = draw; boxSel.value = ''; boxSel.onchange = draw;
  $('cpSel').onclick = () => { onlySel = !onlySel; upd(); draw(); };
  $('cpStock').onclick = () => { $('cpSearch').value = ''; boxSel.value = ''; onlySel = false; upd(); draw(); };
  $('cpAll').onclick = () => { for (const r of shown) sel.add(r.uid); draw(); upd(); };
  draw(); upd();
  let finished = false;
  const end = v => { if (finished) return; finished = true; d.removeEventListener('close', onClose); if (d.open) d.close(); if (v){
    // ordre gardé : celles déjà dans la liste d'abord, les nouvelles ensuite dans l'ordre affiché
    const cur = (lists().find(x => x.id === id) || {}).ids || [];
    const ids = [...cur.filter(u => sel.has(u)), ...recs.map(r => r.uid).filter(u => sel.has(u) && !cur.includes(u))];
    setIds(id, ids); log('citation-edit', c.name, { n: ids.length });
  } };
  const onClose = () => { if (!d.open) end(false); };
  $('cpOk').onclick = () => end(true); $('cpCancel').onclick = () => end(false);
  d.addEventListener('close', onClose); d.showModal();
}

/* ---------- Citation ---------- */
// Une mention par anticorps : les fioles de même clé (catalogue, à défaut marqueur + fluorochrome + fabricant) n'en font
// qu'une ; ses lots sont regroupés ; le RRID est celui d'une des fioles s'il y en a un.
function cited(recs){
  const by = new Map();
  for (const r of recs){
    const k = (window.Inventory && Inventory.keyOf(r)) || 'id:' + r.uid, f = r.fields || {};
    if (!by.has(k)) by.set(k, { f: { ...f }, lots: [], rrid: '' });
    const g = by.get(k);
    if (f.lot && !g.lots.includes(f.lot)) g.lots.push(f.lot);
    if (!g.rrid) g.rrid = rridOf(r);
    for (const x of Object.keys(f)) if (!g.f[x] && f[x]) g.f[x] = f[x];
  }
  return [...by.values()];
}
// Formats de départ. Dans un modèle : {marker} {fluor} {clone} {maker} {cat} {lot} {rrid} {species} {exp} ; ce qui est
// entre [ ] disparaît si un des champs qu'il contient est vide ; virgules et parenthèses orphelines sont nettoyées.
const PRESETS = [
  { id: 'journal', tpl: '[anti-{species} ]{marker} {fluor} ([clone {clone}], [{maker}], [Cat# {cat}], [{rrid}])', sep: '; ' },
  { id: 'markfluo', tpl: '{marker}-{fluor} [({rrid})]', sep: ', ' },
  { id: 'rridonly', tpl: '{marker} {fluor}: [{rrid}]', sep: '\\n' },
  { id: 'table', tpl: '{marker}\t{fluor}\t{clone}\t{maker}\t{cat}\t{lot}\t{rrid}', sep: '\\n' },
];
const customs = () => store.get('citeFormats', []) || [];
const TOK = /\{(marker|fluor|clone|maker|cat|lot|rrid|species|exp)\}/g;
function valOf(g, k){
  if (k === 'rrid') return g.rrid;
  if (k === 'lot') return g.lots.join(', ');
  if (k === 'species') return String(g.f.reactivity || '').toLowerCase();   // « anti-mouse », comme dans les articles
  return g.f[k] || '';
}
function fill(tpl, g){
  // [ … ] : gardé seulement si tous ses champs sont remplis
  let s = tpl.replace(/\[([^\[\]]*)\]/g, (m, inner) => { let ok = true; const out = inner.replace(TOK, (x, k) => { const v = valOf(g, k); if (!v) ok = false; return v; }); return ok ? out : ''; });
  s = s.replace(TOK, (x, k) => valOf(g, k));
  if (/\t/.test(tpl)) return s;   // tableau : les colonnes vides restent à leur place
  // ponctuation laissée par les parties vides : « ( , BioLegend, ) » → « (BioLegend) », « (, , ) » → rien
  for (let prev = ''; prev !== s;){ prev = s;
    s = s.replace(/([,;])(\s*[,;])+/g, '$1').replace(/\(\s*[,;]\s*/g, '(').replace(/\s*[,;]\s*\)/g, ')').replace(/\(\s*\)/g, ''); }
  return s.replace(/\s+([,;.)])/g, '$1').replace(/ {2,}/g, ' ').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '').trim();
}
function text(groups, tpl, sep){
  const s = sep === '\\n' ? '\n' : sep, parts = groups.map(g => fill(tpl, g)).filter(Boolean);
  if (s === '\n') return parts.join('\n');
  return parts.join(s) + (parts.length ? '.' : '');
}
async function generate(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const all = await DB.all(), byUid = new Map(all.map(r => [r.uid, r]));
  const groups = cited((c.ids || []).map(u => byUid.get(u)).filter(Boolean));
  if (!groups.length){ toast(t('citeEmpty')); return; }
  const d = $('citeGenDlg'), sel = $('cgFmt'), tpl = $('cgTpl'), sepEl = $('cgSep'), out = $('cgOut');
  const last = { fmt: 'journal', ...store.get('citeFmt', {}) };
  const options = () => {
    sel.innerHTML = '';
    const og = (lbl, items) => { const g = document.createElement('optgroup'); g.label = lbl; for (const [v, txt] of items){ const o = document.createElement('option'); o.value = v; o.textContent = txt; g.append(o); } sel.append(g); };
    og(t('cgPresets'), PRESETS.map(p => [p.id, t('cf_' + p.id)]));
    if (customs().length) og(t('cgMine'), customs().map(x => ['u:' + x.id, x.name + (x.by ? ` (${x.by})` : '')]));
    const o = document.createElement('option'); o.value = 'custom'; o.textContent = t('cgCustom'); sel.append(o);
  };
  const fmtOf = v => v.startsWith('u:') ? customs().find(x => 'u:' + x.id === v) : PRESETS.find(p => p.id === v);
  const show = () => {
    out.value = text(groups, tpl.value, sepEl.value);
    const miss = groups.filter(g => !g.rrid).length, usesR = /\{rrid\}/.test(tpl.value);
    $('cgWarn').textContent = usesR && miss ? t('cgNoRrid', { n: miss, t: groups.length }) : ''; $('cgWarn').classList.toggle('hidden', !(usesR && miss));
    $('cgDel').classList.toggle('hidden', !sel.value.startsWith('u:'));
    store.set('citeFmt', { fmt: sel.value, tpl: tpl.value, sep: sepEl.value });
  };
  const choose_ = v => { const f = fmtOf(v); if (f){ tpl.value = f.tpl; sepEl.value = f.sep; } sel.value = v; show(); };
  options(); $('cgAdv').open = false;
  if (last.fmt === 'custom' || !fmtOf(last.fmt)){ sel.value = 'custom'; tpl.value = last.tpl || PRESETS[0].tpl; sepEl.value = last.sep || '; '; show(); }
  else choose_(last.fmt);
  sel.onchange = () => { if (sel.value === 'custom'){ $('cgAdv').open = true; show(); } else choose_(sel.value); };
  // modèle changé à la main : c'est un format perso (à enregistrer si on veut le garder)
  tpl.oninput = () => { const f = fmtOf(sel.value); if (f && f.tpl !== tpl.value) sel.value = 'custom'; show(); };
  sepEl.onchange = () => { const f = fmtOf(sel.value); if (f && f.sep !== sepEl.value) sel.value = 'custom'; show(); };
  $('cgSave').onclick = async () => {
    const name = await ask({ title: t('cgSave'), text: t('cgSaveAsk') }); if (name == null || !name.trim()) return;
    const f = { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), name: name.trim(), tpl: tpl.value, sep: sepEl.value, by: me(), date: Date.now() };
    store.set('citeFormats', [...customs(), f]); options(); choose_('u:' + f.id); toast(t('cgSaved'));
  };
  $('cgDel').onclick = async () => {
    const f = fmtOf(sel.value); if (!f || !sel.value.startsWith('u:')) return;
    const ok = await choose({ title: t('cgDel'), text: f.name, options: [{ label: t('cgDel'), value: 1, primary: true }] }); if (!ok) return;
    store.set('citeFormats', customs().filter(x => x.id !== f.id)); options(); choose_('journal');
  };
  $('cgCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(out.value); } catch (e){ out.focus(); out.select(); try { document.execCommand('copy'); } catch (e2){} }
    toast(t('cgCopied')); log('citation-copy', c.name, { n: groups.length });
  };
  $('cgClose').onclick = () => d.close();
  d.showModal();
}

window.Citations = { render, home(){ openId = null; }, cited, fill, text, PRESETS };
})();
