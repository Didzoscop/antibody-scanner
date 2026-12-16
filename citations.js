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
let openId = null, lastOpen = null, verAsked = null;
// v1.67 : modification en brouillon (bouton Edit : nom + liste, Confirm / Cancel) et version affichée (une ancienne version se
// consulte sans rien changer ; les boutons du bas s'appliquent à la version affichée)
let draft = null, shownN = null;
const verOf = (c, n) => (c.versions || []).find(v => v.n === n);
const idsShown = c => draft && draft.id === c.id ? draft.ids : shownN != null && verOf(c, shownN) ? verOf(c, shownN).ids || [] : c.ids || [];
const teamName = c => { if (!window.Sync || !Sync.teams) return ''; const id = Sync.tidOf(c); return (Sync.teams.find(x => x.id === id) || {}).name || ''; };   // v1.69
// v1.73 : cloche du panel (Inventory.bellOf) : contour vide = un anticorps sans rappel, vert = tous suivis, rouge + point = seuil atteint
const BELL = ICON.bellf || '<svg viewBox="0 0 11 11" shape-rendering="crispEdges" aria-hidden="true"><path class="bf" d="M3 2h5v5H3z"/><path fill="currentColor" d="M5 0h1v1H5zM3 1h5v1H3zM2 2h1v5H2zM8 2h1v5H8zM1 7h9v1H1zM4 9h3v1H4z"/></svg>';
function bellEl(recs, all){
  const st = window.Inventory && Inventory.bellOf ? Inventory.bellOf(recs, all) : null; if (!st) return null;
  const e = document.createElement('span'); e.className = 'pbell ' + st.st; e.innerHTML = BELL + (st.st === 'low' ? '<i></i>' : '');
  e.title = e.ariaLabel = st.st === 'ok' ? t('pnBellOk') : st.st === 'low' ? t('pnBellLow', { n: st.n }) : t('pnBellOff', { n: st.n });
  return e;
}
const curN = c => (c.versions || []).reduce((m, v) => Math.max(m, v.n), 0) + 1;   // numéro de la version en cours

/* ---------- Onglet : listes, puis une liste ---------- */
function render(list, recs){
  const main = list.closest('.rp-main'); main.classList.add('cite');
  const c = openId && lists().find(x => x.id === openId);
  if (c) return renderList(list, recs, c);
  openId = null; lastOpen = null;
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
    b.querySelector('.l2').textContent = t('citeBy', { d: dateOnly(x.date || Date.now()), s: x.by || '?' }); void admin; void tname;
    const tn = teamName(x); if (tn){ const tg = document.createElement('span'); tg.className = 'ctteam'; tg.textContent = t('pnTeam', { s: tn }); b.querySelector('div').append(tg); }
    b.querySelector('.l3').textContent = t('citeN', { n: (x.ids || []).length });
    b.classList.add('ctcard'); const bu = new Map(recs.map(r => [r.uid, r])), be = bellEl((x.ids || []).map(u => bu.get(u)).filter(Boolean), recs); if (be) b.append(be);
    b.onclick = () => { openId = x.id; renderRegister(); };
    li.append(b); list.append(li);
  }
}
function renderList(list, recs, c){
  const byUid = new Map(recs.map(r => [r.uid, r])), bs = new Map(Boxes.list().map(b => [b.id, b]));
  const head = document.createElement('li'); head.className = 'cthead';
  const back = document.createElement('button'); back.type = 'button'; back.className = 'btn sm'; back.textContent = t('citeBack'); back.onclick = () => { openId = null; renderRegister(); };
  if (lastOpen !== c.id){ lastOpen = c.id; verAsked = null; draft = null; shownN = null; }   // autre panel : brouillon et version affichée oubliés
  if (shownN != null && !verOf(c, shownN)) shownN = null;
  const editing = !!(draft && draft.id === c.id);
  const h = document.createElement('h3'); h.textContent = c.name || t('citeUntitled');
  const pen = document.createElement('button'); pen.type = 'button'; pen.className = 'btn sm ctren'; pen.innerHTML = ICON.pen + '<span></span>'; pen.querySelector('span').textContent = t('pnEdit'); pen.title = pen.ariaLabel = t('pnEditTip');
  pen.onclick = () => { draft = { id: c.id, name: c.name || '', ids: [...(c.ids || [])] }; shownN = null; renderRegister(); };
  const sp = document.createElement('span'); sp.className = 'fsp';
  const add = document.createElement('button'); add.type = 'button'; add.className = 'btn'; add.textContent = t('citeAdd'); add.onclick = () => pick(c.id);
  const del = document.createElement('button'); del.type = 'button'; del.className = 'btn sm iconbtn danger'; del.innerHTML = ICON.trash; del.title = del.ariaLabel = t('citeDelete'); del.onclick = () => remove(c.id);
  const meta = document.createElement('p'); meta.className = 'ctmeta';
  meta.innerHTML = t('citeMeta', { d: '<b></b>', s: '<b></b>' }); const bb = meta.querySelectorAll('b'); bb[0].textContent = dateOnly(c.date || Date.now()); bb[1].textContent = c.by || '?';
  const tn = teamName(c);
  if (tn){ const tg = document.createElement('span'); tg.className = 'ctteam'; tg.textContent = t('pnTeam', { s: tn }); meta.append(' ', tg); }
  if (window.Sync && Sync.all && Sync.teams && Sync.teams.length > 1){
    const tb = document.createElement('button'); tb.type = 'button'; tb.className = 'btn sm'; tb.textContent = t('pnTeamChange'); tb.onclick = () => changeTeam(c.id); meta.append(' ', tb);
  }
  // versions (v1.64) : « Save version » garde la liste telle quelle ; choisir une version la rétablit (la liste en cours
  // est d'abord gardée comme version, rien n'est perdu)
  const vers = (c.versions || []).slice().sort((a, b) => b.n - a.n);
  const vrow = document.createElement('div'); vrow.className = 'ctvers';
  const vsel = document.createElement('select'); vsel.className = 'ctvsel'; vsel.title = vsel.ariaLabel = t('pnDisp');
  const vo = (v, txt) => { const o = document.createElement('option'); o.value = v; o.textContent = txt; vsel.append(o); };
  vo('', t('pnCurrent', { n: (c.ids || []).length, v: curN(c), s: c.verName ? ' · ' + c.verName : '' }));
  for (const v of vers) vo(v.n, t('pnVersion', { v: v.n, d: dateOnly(v.date), s: v.by || '?', n: (v.ids || []).length }) + (v.name ? ' · ' + v.name : ''));
  vsel.value = shownN != null ? String(shownN) : '';
  vsel.onchange = () => { shownN = vsel.value ? Number(vsel.value) : null; renderRegister(); };
  const vsave = document.createElement('button'); vsave.type = 'button'; vsave.className = 'btn sm'; vsave.textContent = t('pnSaveVer'); vsave.onclick = () => saveVersion(c.id);
  const vl = document.createElement('span'); vl.className = 'small'; vl.textContent = t('pnDisp');
  vrow.append(vl, vsel); void vsave;
  if (editing){
    // mode modification : nom, « + Antibodies », ✕ sur les cartes, Cancel / Confirm
    head.classList.add('editing');
    const nm = document.createElement('input'); nm.type = 'text'; nm.className = 'ctname'; nm.value = draft.name; nm.maxLength = 120; nm.ariaLabel = t('pnNameLbl'); nm.placeholder = t('citeUntitled');
    nm.oninput = () => { draft.name = nm.value; };
    const tag = document.createElement('span'); tag.className = 'cteditag'; tag.textContent = t('pnEditing');
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn'; cancel.textContent = t('pnCancel'); cancel.onclick = () => cancelEdit(c.id);
    const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn primary'; ok.textContent = t('pnConfirm'); ok.onclick = () => confirmEdit(c.id);
    head.append(tag, nm, add, sp, cancel, ok); list.append(head);
  } else {
    const mine = idsShown(c).map(u => byUid.get(u)).filter(Boolean), rb = document.createElement('button'); rb.type = 'button'; rb.className = 'btn sm ctbellbtn';
    const be = bellEl(mine, recs); if (be) rb.append(be); rb.append(t('pnRem')); rb.disabled = !mine.length;
    rb.onclick = async () => { if (await Inventory.setReminders(mine, c.name || t('citeUntitled'))) renderRegister(); };
    const rx = document.createElement('button'); rx.type = 'button'; rx.className = 'btn sm'; rx.textContent = t('pnRemOff');
    const rsNow = store.get('reminders', {}); rx.classList.toggle('hidden', !mine.some(r => rsNow[Inventory.keyOf(r)]));
    rx.onclick = async () => { if (await Inventory.clearReminders(mine, c.name || t('citeUntitled'))) renderRegister(); };
    head.append(back, h, pen, rb, rx, sp, del, meta, vrow); list.append(head);
    if (shownN != null){
      const v = verOf(c, shownN), ban = document.createElement('li'); ban.className = 'ctold';
      const p = document.createElement('span'); p.textContent = t('pnOld', { v: v.n, s: v.name ? ' · ' + v.name : '', d: dateOnly(v.date) });
      const rb = document.createElement('button'); rb.type = 'button'; rb.className = 'btn sm'; rb.textContent = t('pnMakeCur'); rb.onclick = () => restoreVersion(c.id, v);
      ban.append(p, rb); list.append(ban);
    }
  }
  const ids = idsShown(c);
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
      const rt = Inventory.remTag && Inventory.remTag(r); if (rt) b.append(rt);   // v1.74 : fiole + seuil
    }
    li.append(b);
    if (editing){
      const x = document.createElement('button'); x.type = 'button'; x.className = 'ctx'; x.textContent = '✕'; x.title = x.ariaLabel = t('citeRemove');
      x.onclick = () => { draft.ids = draft.ids.filter(u => u !== uid); renderRegister(); };
      li.append(x);
    }
    list.append(li);
  }
  const n = cited(ids.map(u => byUid.get(u)).filter(Boolean)).length;
  $('citeCount').textContent = ids.length ? t('citeCount', { n: ids.length, a: n }) : '';
  $('btnCite').disabled = !n; $('btnCite').onclick = () => generate(c.id);
  $('btnFinder').disabled = !ids.length; $('btnFinder').onclick = () => finder(c.id);
  $('btnCytomix').querySelector('.cmic').innerHTML = CMIC; $('btnCytomix').title = CYTOMIX;
  $('btnCytomix').disabled = !n; $('btnCytomix').onclick = () => cytomix(c.id);
  $('citeBar').classList.toggle('hidden', editing);
}

/* ---------- Créer, renommer, supprimer, choisir ---------- */
async function create(){
  const name = await ask({ title: t('citeNew'), text: t('citeNameAsk'), value: t('citeDefName', { d: dateOnly(Date.now()) }) });
  if (name == null) return;
  const c = { id: crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random(), name: name.trim() || t('citeUntitled'), date: Date.now(), by: me(), ids: [] };
  saveLists([...lists(), c]); log('citation-new', c.name); openId = c.id; lastOpen = c.id; shownN = null; draft = { id: c.id, name: c.name, ids: [] }; await renderRegister(); pick(c.id);
}
async function rename(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const name = await ask({ title: t('citeRename'), value: c.name || '' }); if (name == null || !name.trim() || name.trim() === c.name) return;
  saveLists(lists().map(x => x.id === id ? { ...x, name: name.trim() } : x)); log('citation-rename', name.trim(), { from: c.name }); renderRegister();
}
// Confirm (v1.67) : nom et liste écrits ensemble ; si la liste a changé (et n'était pas vide), on demande nouvelle version
// (nom facultatif) ou mise à jour de la version en cours
// Admin (v1.69) : changer l'équipe d'un panel
async function changeTeam(id){
  const c = lists().find(x => x.id === id); if (!c || !window.Sync || !Sync.all) return;
  const cur = Sync.tidOf(c);
  const to = await choose({ title: t('pnTeamChange'), text: t('pnTeamAsk', { s: c.name || t('citeUntitled') }),
    options: Sync.teams.filter(x => !x.is_admin || x.id === cur).map(x => ({ label: x.name + (x.id === cur ? ' ✓' : ''), value: x.id, primary: x.id === cur })) });
  if (!to || to === cur) return;
  try { if (await Sync.movePanel(id, to)){ toast(t('pnTeamDone', { s: (Sync.teams.find(x => x.id === to) || {}).name || '' })); renderRegister(); } }
  catch (e){ toast(t('pnTeamErr')); }
}
async function confirmEdit(id){
  const c = lists().find(x => x.id === id); if (!c || !draft || draft.id !== id) return;
  const name = draft.name.trim() || c.name || t('citeUntitled'), ids = draft.ids, old = c.ids || [];
  const listCh = JSON.stringify(old) !== JSON.stringify(ids), nameCh = name !== c.name;
  if (!listCh && !nameCh){ draft = null; renderRegister(); return; }
  let upd = { name, ids };
  if (listCh && old.length){
    const o = curN(c), v = o + 1;
    const ch = await choose({ title: t('pnChTitle'), text: t('pnChAsk', { o }), options: [{ label: t('pnChNew', { v }), value: 'new', primary: true }, { label: t('pnChKeep', { o }), value: 'keep' }] });
    if (!ch) return;                                   // retour à la modification
    if (ch === 'new'){
      const vn = await ask({ title: t('pnNewName', { v }), text: t('pnVerAsk'), value: '' }); if (vn == null) return;
      upd = { ...upd, versions: snapshot(c, c.verName || ''), verName: vn.trim() };
      log('panel-version', name, { v, name: vn.trim() }); toast(t('pnNewDone', { v }));
    }
  }
  saveLists(lists().map(x => x.id === id ? { ...x, ...upd } : x));
  if (nameCh) log('citation-rename', name, { from: c.name });
  if (listCh) log('citation-edit', name, { n: ids.length });
  draft = null; renderRegister();
}
async function cancelEdit(id){
  const c = lists().find(x => x.id === id);
  const changed = c && draft && (JSON.stringify(c.ids || []) !== JSON.stringify(draft.ids) || draft.name.trim() !== (c.name || ''));
  if (changed){ const ok = await choose({ title: t('pnDiscard'), options: [{ label: t('pnDiscardOk'), value: 1, primary: true }] }); if (!ok) return; }
  draft = null; renderRegister();
}
async function remove(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const ok = await choose({ title: t('citeDelete'), text: t('citeDelAsk', { s: c.name }), options: [{ label: t('citeDelete'), value: 1, primary: true }] });
  if (!ok) return;
  saveLists(lists().filter(x => x.id !== id)); log('citation-delete', c.name); openId = null; renderRegister();
}
// Liste des anticorps changée (v1.66) : on demande si c'est une nouvelle version (avec un nom facultatif) ou une simple mise à
// jour de la version en cours. Une seule question par visite du panel : les changements suivants vont dans la même version.
// Pas de question pour le premier remplissage d'un panel vide.
async function setIds(id, ids){
  const c = lists().find(x => x.id === id); if (!c) return;
  const old = c.ids || []; if (JSON.stringify(old) === JSON.stringify(ids)) return;
  let upd = { ids };
  if (old.length && verAsked !== id){
    verAsked = id;
    const o = curN(c), v = o + 1;
    const ch = await choose({ title: t('pnChTitle'), text: t('pnChAsk', { o }), options: [{ label: t('pnChNew', { v }), value: 'new', primary: true }, { label: t('pnChKeep', { o }), value: 'keep' }] });
    if (!ch){ verAsked = null; renderRegister(); return; }   // annulé : rien ne change
    if (ch === 'new'){
      const name = await ask({ title: t('pnNewName', { v }), text: t('pnVerAsk'), value: '' });
      if (name == null){ verAsked = null; renderRegister(); return; }
      upd = { ids, versions: snapshot(c, c.verName || ''), verName: name.trim() };
      log('panel-version', c.name, { v, name: name.trim() }); toast(t('pnNewDone', { v }));
    }
  }
  saveLists(lists().map(x => x.id === id ? { ...x, ...upd } : x)); renderRegister();
}

// choix des fioles : toutes celles de l'inventaire (consommées comprises : elles ont pu servir à la manip), en stock
// d'abord ; cochées = déjà dans la liste ; recherche dans les champs, la boîte et la case
async function pick(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const recs = (await DB.all()).filter(r => r.uid && (r.fields || r.manual));
  const inDraft = !!(draft && draft.id === id), sel = new Set(inDraft ? draft.ids : c.ids || []), d = $('citePickDlg'), list = $('cpList');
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
    const cur = inDraft ? draft.ids : (lists().find(x => x.id === id) || {}).ids || [];
    const ids = [...cur.filter(u => sel.has(u)), ...recs.map(r => r.uid).filter(u => sel.has(u) && !cur.includes(u))];
    if (inDraft && draft && draft.id === id){ draft.ids = ids; renderRegister(); } else { setIds(id, ids); log('citation-edit', c.name, { n: ids.length }); }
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
  const groups = cited(idsShown(c).map(u => byUid.get(u)).filter(Boolean));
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

/* ---------- Versions (v1.64) ---------- */
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random();
function snapshot(c, name){ const vs = c.versions || [], n = vs.reduce((m, v) => Math.max(m, v.n), 0) + 1; return [...vs, { n, date: Date.now(), by: me(), ids: [...(c.ids || [])], name: name || '' }]; }
async function saveVersion(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const name = await ask({ title: t('pnSaveVer'), text: t('pnVerAsk'), value: '' }); if (name == null) return;
  const versions = snapshot(c, name.trim());
  saveLists(lists().map(x => x.id === id ? { ...x, versions } : x)); log('panel-version', c.name, { v: versions[versions.length - 1].n });
  toast(t('pnVerSaved', { v: versions[versions.length - 1].n })); renderRegister();
}
async function restoreVersion(id, v){
  const c = lists().find(x => x.id === id); if (!c) return;
  const ok = await choose({ title: t('pnRestore', { v: v.n }), text: t('pnRestoreAsk', { v: v.n, d: dateOnly(v.date), n: (v.ids || []).length }), options: [{ label: t('pnRestore', { v: v.n }), value: 1, primary: true }] });
  if (!ok) return;
  const same = JSON.stringify(c.ids || []) === JSON.stringify(v.ids || []);
  const versions = same ? (c.versions || []) : snapshot(c, c.verName || t('pnAuto'));
  saveLists(lists().map(x => x.id === id ? { ...x, ids: [...(v.ids || [])], versions, verName: v.name || '' } : x)); verAsked = id; shownN = null; log('panel-restore', c.name, { v: v.n });
  toast(t('pnRestored', { v: v.n })); renderRegister();
}

/* ---------- Position finder (v1.64) : où sont les anticorps du panel, boîte par boîte, en PDF ----------
   Une page par boîte : nom du panel, boîte · pièce, la grille (cases prises par d'autres fioles en noir, cases vides en
   blanc, fioles du panel en couleur du laser avec leur nom), puis la liste des fioles du panel de cette boîte. */
const LCOL = { UV: '#E2D8F6', V: '#D3DDFA', B: '#CDEBF6', YG: '#E4EDC0', R: '#F8D3D3', '': '#E7EAED' };
const lkOf = fl => { const p = fl && typeof fluoInfo === 'function' ? fluoInfo(fl) : null; return p && p.peak ? (String(p.peak).match(/^[A-Z]+/) || [''])[0] : ''; };
const FORMATS = { a4: [210, 297], a5: [148, 210], sq: [148, 148] };
async function finder(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const all = await DB.all(), byUid = new Map(all.map(r => [r.uid, r])), bs = new Map(Boxes.list().map(b => [b.id, b]));
  const mine = idsShown(c).map(u => byUid.get(u)).filter(Boolean);
  const placed = mine.filter(r => r.status !== 'consumed' && r.box && r.pos && bs.has(r.box)), loose = mine.filter(r => !placed.includes(r));
  if (!placed.length){ toast(t('pfNone')); return; }
  const last = store.get('finderFmt', 'sq');
  const fmt = await choose({ title: t('pfTitle'), text: t('pfAsk'), options: [
    { label: t('pfSq'), value: 'sq', primary: last === 'sq' }, { label: 'A5', value: 'a5', primary: last === 'a5' }, { label: 'A4', value: 'a4', primary: last === 'a4' }] });
  if (!fmt) return;
  store.set('finderFmt', fmt);
  try { await loadPdf(); } catch (e){ toast(t('pfErr')); return; }
  const [W, H] = FORMATS[fmt], small = fmt !== 'a4', m = small ? 9 : 12;
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: [W, H], orientation: W > H ? 'landscape' : 'portrait' });
  const L = s => latin(s), boxIds = [...new Set(placed.map(r => r.box))];
  boxIds.sort((a, b) => bs.get(a).name.localeCompare(bs.get(b).name, undefined, { numeric: true, sensitivity: 'base' }));
  const fitText = (txt, maxW, size, min) => { let s = size; doc.setFontSize(s); while (s > min && doc.getTextWidth(txt) > maxW){ s -= .25; doc.setFontSize(s); } return s; };
  boxIds.forEach((bid, pi) => {
    if (pi) doc.addPage([W, H], W > H ? 'landscape' : 'portrait');
    const b = bs.get(bid), lay = b.layout, slots = Boxes.slotsOf(lay);
    const here = placed.filter(r => r.box === bid), mineAt = new Map(here.map(r => [r.pos, r]));
    const taken = new Set(all.filter(r => r.box === bid && r.pos && r.status !== 'consumed' && !r.partial).map(r => r.pos));
    // en-tête
    doc.setTextColor(26, 26, 26); doc.setFont('helvetica', 'bold');
    fitText(L(c.name || t('citeUntitled')), W - 2 * m, small ? 13 : 16, 8); doc.text(L(c.name || t('citeUntitled')), m, m + 5);
    doc.setFont('helvetica', 'normal'); const sub = [b.name, b.room].filter(Boolean).join(' · ');
    fitText(L(sub), W - 2 * m - 30, small ? 10 : 12, 7); doc.text(L(sub), m, m + 11);
    doc.setFontSize(small ? 7 : 8); doc.setTextColor(110); doc.text(L(new Date().toLocaleDateString('en-GB') + (boxIds.length > 1 ? '  ·  ' + (pi + 1) + '/' + boxIds.length : '')), W - m, m + 11, { align: 'right' });
    doc.setDrawColor(26); doc.setLineWidth(.5); doc.line(m, m + 14, W - m, m + 14);
    // légende sous la grille : les fioles du panel de cette boîte
    const extra = pi === 0 && loose.length ? 1 : 0, cols2 = small ? 2 : 3, lh = small ? 4 : 4.6;
    const legH = (Math.ceil(here.length / cols2) + extra * 2) * lh + 6;
    const top = m + 18, availW = W - 2 * m - 6, availH = H - top - m - legH - 6;
    const cs = Math.min(availW / lay.cols, availH / lay.rows), gw = cs * lay.cols, gx = m + 6 + (availW - gw) / 2, gy = top + 5;
    // repères A, B… et 1, 2…
    doc.setTextColor(26); doc.setFontSize(Math.min(9, cs * 1.6)); doc.setFont('helvetica', 'bold');
    for (let cI = 0; cI < lay.cols; cI++) doc.text(String(cI + 1), gx + (cI + .5) * cs, gy - 1.2, { align: 'center' });
    for (let rI = 0; rI < lay.rows; rI++) doc.text(String.fromCharCode(65 + rI), gx - 2, gy + (rI + .5) * cs + 1, { align: 'right' });
    const pad = Math.max(.35, cs * .06);
    for (const s of slots){
      const x = gx + s.c0 * cs + pad, y = gy + s.r0 * cs + pad, w = (s.c1 - s.c0 + 1) * cs - 2 * pad, h = (s.r1 - s.r0 + 1) * cs - 2 * pad;
      const r = mineAt.get(s.label);
      if (r){
        const f = r.fields || {}, col = LCOL[lkOf(f.fluor)] || LCOL[''];
        doc.setFillColor(col); doc.setDrawColor(26); doc.setLineWidth(.6); doc.rect(x, y, w, h, 'FD');
        doc.setTextColor(26); doc.setFont('helvetica', 'bold');
        const name = L(f.marker || '?'), sz = fitText(name, w - 1, Math.min(10, h * 1.4), 3.2);
        const lines = doc.getTextWidth(name) > w - 1 ? doc.splitTextToSize(name, w - 1).slice(0, 2) : [name];
        const lh2 = sz * .36; lines.forEach((ln, i) => doc.text(ln, x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * lh2 + sz * .12, { align: 'center' }));
      } else if (taken.has(s.label)){ doc.setFillColor(26, 26, 26); doc.rect(x, y, w, h, 'F'); }
      else { doc.setDrawColor(150); doc.setLineWidth(.25); doc.rect(x, y, w, h, 'S'); }
    }
    // liste
    let ly = gy + lay.rows * cs + 7; doc.setFontSize(small ? 7.5 : 8.5);
    const order = here.slice().sort((a, b2) => slots.findIndex(s => s.label === a.pos) - slots.findIndex(s => s.label === b2.pos)), colW = (W - 2 * m) / cols2;
    order.forEach((r, i) => {
      const f = r.fields || {}, x = m + (i % cols2) * colW, y = ly + Math.floor(i / cols2) * lh;
      doc.setFillColor(LCOL[lkOf(f.fluor)] || LCOL['']); doc.setDrawColor(26); doc.setLineWidth(.2); doc.rect(x, y - 2.6, 3, 3, 'FD');
      doc.setFont('helvetica', 'bold'); doc.setTextColor(26); doc.text(L(r.pos), x + 4, y);
      doc.setFont('helvetica', 'normal'); const txt = L([f.marker, f.fluor].filter(Boolean).join(' ')); fitText(txt, colW - 14, small ? 7.5 : 8.5, 5); doc.text(txt, x + 12, y); doc.setFontSize(small ? 7.5 : 8.5);
    });
    if (extra){
      const y = ly + Math.ceil(order.length / cols2) * lh + 2; doc.setTextColor(110); doc.setFont('helvetica', 'italic');
      const txt = L(t('pfLoose') + ' ' + loose.map(r => [r.fields && r.fields.marker, r.fields && r.fields.fluor].filter(Boolean).join(' ') + (r.status === 'consumed' ? ' (' + t('citeUsed') + ')' : '')).join(', '));
      doc.text(doc.splitTextToSize(txt, W - 2 * m).slice(0, 2), m, y);
    }
  });
  const safe = (c.name || 'panel').replace(/[^\w.-]+/g, '_').slice(0, 40);
  await giveFile(doc.output('blob'), `position_finder_${safe}_${fmt}.pdf`); log('panel-finder', c.name, { boxes: boxIds.length, fmt });
}

/* ---------- Cytomix / Atlascope (v1.64) : Excel du panel (même colonnes que le modèle de Cytomix), puis le site ---------- */
const CYTOMIX = 'https://app.getatlascope.com/cytomix/';
// logo de Cytomix en pixels (d'après le logo fourni par l'utilisateur)
const CMIC = '<svg viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="0" width="10" height="1" fill="#4CAF50"/><rect x="0" y="1" width="12" height="1" fill="#4CAF50"/><rect x="0" y="2" width="3" height="1" fill="#4CAF50"/><rect x="3" y="2" width="4" height="1" fill="#FFFFFF"/><rect x="7" y="2" width="5" height="1" fill="#4CAF50"/><rect x="0" y="3" width="2" height="1" fill="#4CAF50"/><rect x="2" y="3" width="2" height="1" fill="#FFFFFF"/><rect x="4" y="3" width="2" height="1" fill="#4CAF50"/><rect x="6" y="3" width="2" height="1" fill="#FFFFFF"/><rect x="8" y="3" width="4" height="1" fill="#4CAF50"/><rect x="0" y="4" width="2" height="1" fill="#4CAF50"/><rect x="2" y="4" width="2" height="1" fill="#FFFFFF"/><rect x="4" y="4" width="2" height="1" fill="#4CAF50"/><rect x="6" y="4" width="2" height="1" fill="#FFFFFF"/><rect x="8" y="4" width="4" height="1" fill="#4CAF50"/><rect x="0" y="5" width="2" height="1" fill="#4CAF50"/><rect x="2" y="5" width="2" height="1" fill="#FFFFFF"/><rect x="4" y="5" width="2" height="1" fill="#4CAF50"/><rect x="6" y="5" width="2" height="1" fill="#FFFFFF"/><rect x="8" y="5" width="4" height="1" fill="#4CAF50"/><rect x="0" y="6" width="2" height="1" fill="#4CAF50"/><rect x="2" y="6" width="2" height="1" fill="#FFFFFF"/><rect x="4" y="6" width="2" height="1" fill="#4CAF50"/><rect x="6" y="6" width="2" height="1" fill="#FFFFFF"/><rect x="8" y="6" width="4" height="1" fill="#4CAF50"/><rect x="0" y="7" width="2" height="1" fill="#4CAF50"/><rect x="2" y="7" width="2" height="1" fill="#FFFFFF"/><rect x="4" y="7" width="2" height="1" fill="#4CAF50"/><rect x="6" y="7" width="2" height="1" fill="#FFFFFF"/><rect x="8" y="7" width="4" height="1" fill="#4CAF50"/><rect x="0" y="8" width="2" height="1" fill="#4CAF50"/><rect x="2" y="8" width="2" height="1" fill="#FFFFFF"/><rect x="4" y="8" width="3" height="1" fill="#4CAF50"/><rect x="7" y="8" width="2" height="1" fill="#FFFFFF"/><rect x="9" y="8" width="2" height="1" fill="#A5D6A7"/><rect x="11" y="8" width="1" height="1" fill="#4CAF50"/><rect x="0" y="9" width="2" height="1" fill="#4CAF50"/><rect x="2" y="9" width="2" height="1" fill="#FFFFFF"/><rect x="4" y="9" width="4" height="1" fill="#4CAF50"/><rect x="8" y="9" width="3" height="1" fill="#A5D6A7"/><rect x="11" y="9" width="1" height="1" fill="#4CAF50"/><rect x="0" y="10" width="12" height="1" fill="#4CAF50"/><rect x="1" y="11" width="10" height="1" fill="#4CAF50"/></svg>';
const xesc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
async function xlsxBlob(rows){
  await loadZip(); const zip = new window.JSZip();
  const col = i => String.fromCharCode(65 + i);
  const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
    + rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => '<c r="' + col(ci) + (ri + 1) + '" t="inlineStr"><is><t>' + xesc(v) + '</t></is></c>').join('') + '</row>').join('')
    + '</sheetData></worksheet>';
  const zf = zip.file.bind(zip); zip.file = (n, d) => zf(n, d, { createFolders: false });   // pas d'entrées de dossier dans le .xlsx
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Panel" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', sheet);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function cytomixRows(groups){
  const head = ['Marker', 'Fluorochrome', 'Laser', 'Channel', 'Clone', 'Supplier', 'Cat #'];
  return [head, ...groups.map(g => { const f = g.f || {}, p = typeof fluoInfo === 'function' && f.fluor ? fluoInfo(f.fluor) : null, ch = p && p.peak || '';
    return [f.marker || '', f.fluor || '', (ch.match(/^[A-Z]+/) || [''])[0], ch, f.clone || '', f.maker || '', f.cat || '']; })];
}
// fichier de sauvegarde de Cytomix (.cytomix, JSON, cmx_version 2) : panel (marqueur + fluorochrome sous son nom Cytomix, tiré de
// la table des fluorochromes qui vient de Cytomix) et cytomètre des Réglages (mêmes clés : aurora_5l…) ; le reste = valeurs par défaut
// d'une sauvegarde vide de Cytomix
function cmxFile(name, groups){
  const tit = () => ({ ab: '', clone: '', startDil: '50', factor: '2', points: '6', volPerWell: '100', deadVolUL: '10', mode: 'dilution', stockUgMl: '200', chosen: null, kind: 'serial', custom: '', reps: '1', spareUL: '0', minPipUL: '1' });
  return {
    cmx_version: 2, save_name: name, instrument: (typeof cyto === 'function' && cyto()) || 'aurora_5l',
    rows: groups.map(g => { const f = g.f || {}, p = f.fluor && typeof fluoInfo === 'function' ? fluoInfo(f.fluor) : null; return { marker: f.marker || '', fluoro: (p && p.name) || f.fluor || '' }; }),
    mix: { tests: '8', volTest: '100', surplusPct: '0', rows: [], fixed: [], fmoTests: '1', bsbDismissed: false, minPipUL: '0.5', preK: '10',
      tubes: [{ id: 1, name: 'Master mix', tests: '', volTest: '' }], steps: [{ k: 'mix' }, { k: 'fmoAside' }, { k: 'fmoBack' }, { k: 'separate' }, { k: 'ss' }],
      sheetCols: {}, ssTests: '1', ssVolTest: '', fmoNames: {}, fmoFromMix: false, sheetSort: 'laser', diluentFirst: true, activeTube: 1 },
    titration: { ...tit(), archive: [] }, titrations: [tit()], titActive: 0, titArchive: [], titFormat: 'plate', titPos: {},
    titSheetShow: { tables: true, drawn: true, plan: true },
    gating: { species: 'Human', study: 'human_phenotyping', steps: [], sel: -1, origin: 'template', note: '', intent: '', stream: '', dropped: [], added: [], unreach: [], selU: null, view: 'plot', readouts: [], fig: {} },
    report: { title: '', author: '', notes: '', secs: { panel: true, spectra: true, similarity: true, quality: true, gating: true, mix: true, titration: true } }
  };
}
async function cytomix(id){
  const c = lists().find(x => x.id === id); if (!c) return;
  const all = await DB.all(), byUid = new Map(all.map(r => [r.uid, r]));
  const groups = cited(idsShown(c).map(u => byUid.get(u)).filter(Boolean)); if (!groups.length){ toast(t('citeEmpty')); return; }
  const cy = cytoName();
  const last = store.get('cmxFmt', 'cmx');
  const fmt = await choose({ title: t('cmBtn'), text: t('cmAsk'), options: [
    { label: t('cmFile', { s: cy }), value: 'cmx', primary: last === 'cmx' }, { label: t('cmXlsx'), value: 'xlsx', primary: last === 'xlsx' }] });
  if (!fmt) return; store.set('cmxFmt', fmt);
  const win = window.open('about:blank', '_blank');   // tout de suite après le clic (sinon le navigateur bloque la fenêtre après l'attente)
  const base = (c.name || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  let blob; try {
    blob = fmt === 'cmx' ? new Blob([JSON.stringify(cmxFile(c.name || 'Untitled panel', groups), null, 1)], { type: 'application/json' }) : await xlsxBlob(cytomixRows(groups));
  } catch (e){ if (win) win.close(); toast(t('pfErr')); return; }
  await giveFile(blob, base + (fmt === 'cmx' ? '.cytomix' : ' panel.xlsx'));
  // le panel voyage aussi dans l'adresse (#cmx=…, base64url du JSON réduit : cmx_version, save_name, instrument, rows) : après le # rien
  // n'est envoyé au serveur ; Cytomix l'ignore tant qu'il ne sait pas le lire, et l'ouvrira tout seul le jour où il le saura
  const cf = cmxFile(c.name || 'Untitled panel', groups), mini = { cmx_version: cf.cmx_version, save_name: cf.save_name, instrument: cf.instrument, rows: cf.rows };
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(mini)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const url = CYTOMIX + '#cmx=' + b64;
  if (win) win.location = url; else window.open(url, '_blank');
  toast(t(fmt === 'cmx' ? 'cmDoneF' : 'cmDone')); log('panel-cytomix', c.name, { n: groups.length });
}

window.Citations = { render, cytomixRows, xlsxBlob, cmxFile, home(){ openId = null; }, cited, fill, text, PRESETS };
})();
