/* Remplir une nouvelle boîte (v1.23) : case « + » à la fin de la liste des boîtes → boîte vierge, ou boîte remplie avec des
   anticorps de l'équipe. Dans ce 2e cas, page à deux boîtes : à droite la nouvelle boîte (fixe), à gauche une boîte de
   l'équipe à choisir (menu, ‹ ›). Un appui prend une fiole, un 2e la pose, dans l'une ou l'autre boîte (case prise : les deux
   fioles s'échangent). C'est un BROUILLON : rien n'est écrit avant « Confirm… », qui montre la nouvelle boîte telle qu'elle
   doit être ; « Yes » écrit les nouvelles places (journal : move), « No » revient aux déplacements. Les cases fusionnées des
   boîtes sont respectées. Brouillon en mémoire seulement (la vérification de version ne recharge pas pendant ce temps).
   Utilise index.html ($, t, store, DB, toast, choose, ICON, logAct, renderRegister), boxes.js et inventory.js. */
(function(){
'use strict';
let F = null, recs = [];
const nameOf = r => { const f = r.fields || {}; return [f.marker, f.fluor].filter(Boolean).join(' · ') || (f.cat ? 'Cat ' + f.cat : '?'); };
const inStock = r => r.status !== 'consumed' && !r.partial;
const same = (a, b) => !!a && !!b && a.box === b.box && a.pos === b.pos;
const clone = o => JSON.parse(JSON.stringify(o));
const bx = id => store.get('boxes', []).find(b => b.id === id);
const tidOf = x => (window.Sync && Sync.tidOf ? Sync.tidOf(x) : '') || '';
const byId = () => new Map(recs.map(r => [String(r.id), r]));
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const sources = () => { const nb = bx(F.newId) || {}; return Boxes.list().filter(b => b.id !== F.newId && tidOf(b) === tidOf(nb)).sort(byName); };
const moved = () => Object.keys(F.pos).filter(id => !same(F.pos[id], F.orig[id]));

function load(id){ for (const r of recs) if (inStock(r) && r.box === id && r.pos && !F.orig[r.id]){ F.orig[r.id] = { box: id, pos: r.pos }; F.pos[r.id] = { box: id, pos: r.pos }; } }
async function open(newId){
  recs = await DB.all();
  F = { newId, src: '', orig: {}, pos: {}, hist: [], at: 0, sel: null };
  load(newId);
  const s = sources(); if (s.length){ F.src = s[0].id; load(F.src); }
  $('fillPage').classList.add('open'); draw();
}
function close(){ F = null; $('fillPage').classList.remove('open'); }

function draw(){
  if (!F) return;
  const nb = bx(F.newId); if (!nb){ close(); renderRegister(); return; }
  const src = sources(), sel = $('flSrc'); sel.innerHTML = '';
  if (!src.length){ const o = document.createElement('option'); o.value = ''; o.textContent = t('flNoSrc'); sel.appendChild(o); }
  for (const b of src){ const o = document.createElement('option'); o.value = b.id; o.textContent = `${b.name}${b.room ? ' · ' + b.room : ''}`; sel.appendChild(o); }
  sel.value = F.src;
  $('flPrev').disabled = $('flNext').disabled = src.length < 2;
  $('flNewName').textContent = nb.name;
  const n = Object.values(F.pos).filter(p => p.box === F.newId).length;
  $('flNewFill').textContent = t('boxFill', { n, t: Boxes.slotsOf(nb.layout).length });
  const m = byId(), cur = F.sel && m.get(F.sel);
  if (!cur || !F.pos[F.sel]) F.sel = null;
  const where = p => `${(bx(p.box) || {}).name || '?'} ${p.pos}`;
  $('flHint').textContent = F.sel ? t('flDrop', { s: nameOf(cur), p: where(F.pos[F.sel]) }) : t('flPick');
  $('flHint').classList.toggle('on', !!F.sel);
  const k = moved().length;
  $('flCount').textContent = t('roCount', { n: k });
  $('flUndo').disabled = F.at === 0; $('flRedo').disabled = F.at >= F.hist.length;
  grid($('flSrcGrid'), F.src); grid($('flNewGrid'), F.newId);
}
function occOf(id){
  const m = byId(), occ = new Map(), at = new Map();
  for (const [vid, p] of Object.entries(F.pos)) if (p.box === id){ const r = m.get(vid); if (!r) continue; const f = r.fields || {}; occ.set(p.pos, { id: vid, short: f.marker || '•', sub: f.fluor || '', long: nameOf(r), dot: Inventory.dotOf(r) }); at.set(p.pos, vid); }
  return { occ, at };
}
function grid(el, id){
  el.innerHTML = '';
  const b = id && bx(id); if (!b) return;
  const { occ, at } = occOf(id), L = b.layout;
  // portrait : la grille prend la largeur, sa hauteur suit
  el.style.height = matchMedia('(orientation:portrait)').matches ? Math.round((el.clientWidth - 4 * L.cols) * (L.rows + .6) / (L.cols + .6) + 4 * L.rows) + 'px' : '';
  Boxes.drawGrid(el, b.layout, { occupied: occ, selected: s => !!F.sel && F.pos[F.sel].box === id && F.pos[F.sel].pos === s.label, onTap: s => tap(id, s, at.get(s.label)) });
  for (const [vid, p] of Object.entries(F.pos)) if (p.box === id && !same(p, F.orig[vid])){ const e = el.querySelector(`[data-pos="${CSS.escape(p.pos)}"]`); if (e) e.classList.add('ro-moved'); }
}
function apply(step, w){ for (const m of step) if (F.pos[m.id]) F.pos[m.id] = clone(m[w]); }
function tap(boxId, s, vid){
  if (!F.sel){ if (vid){ F.sel = vid; draw(); } return; }
  if (vid === F.sel){ F.sel = null; draw(); return; }
  const A = clone(F.pos[F.sel]), B = { box: boxId, pos: s.label };
  const step = [{ id: F.sel, a: A, b: B }, ...(vid ? [{ id: vid, a: B, b: A }] : [])];
  apply(step, 'b'); F.hist = F.hist.slice(0, F.at); F.hist.push(step); F.at++; F.sel = null; draw();
}
function step(d){ const h = d < 0 ? F.hist[F.at - 1] : F.hist[F.at]; if (!h) return; apply(h, d < 0 ? 'a' : 'b'); F.at += d; F.sel = null; draw(); }
function pickSrc(id){ F.src = id; load(id); draw(); }

// Confirmer : la nouvelle boîte telle qu'elle doit être, puis Oui (écrit) / Non (retour aux déplacements)
function askOk(){
  const ids = moved(); if (!ids.length){ toast(t('roNoChange')); return; }
  const nb = bx(F.newId), d = $('flOkDlg');
  $('flOkTxt').textContent = t('flOkTxt', { s: nb.name, n: ids.length });
  d.showModal();
  // la grille tient dans la fenêtre (téléphone : avant, il fallait défiler de gauche à droite)
  const g = $('flOkGrid'), cs = getComputedStyle(d), cw = d.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  g.style.width = Math.max(150, Math.min(cw, 560)) + 'px'; g.style.height = Math.max(150, Math.min(innerHeight * .45, 480, cw * (nb.layout.rows + .6) / (nb.layout.cols + .6) + 4 * nb.layout.rows)) + 'px';
  const { occ } = occOf(F.newId); Boxes.drawGrid(g, nb.layout, { occupied: occ });
}
async function applyAll(){
  recs = await DB.all();
  const m = byId(), ids = moved(), draftIds = new Set(Object.keys(F.orig));
  // la réalité a-t-elle bougé depuis ? (fiole déplacée, consommée, supprimée ; case prise par une autre fiole)
  for (const id of ids){ const r = m.get(id); if (!r || !inStock(r) || r.box !== F.orig[id].box || r.pos !== F.orig[id].pos){ toast(t('flStale')); return false; } }
  for (const id of ids){ const p = F.pos[id]; if (recs.some(r => inStock(r) && !draftIds.has(String(r.id)) && r.box === p.box && r.pos === p.pos)){ toast(t('flStale')); return false; } }
  for (const id of ids){
    const x = m.get(id), p = F.pos[id], b = bx(p.box); if (!x || !b) continue;
    const det = { fromBox: x.boxName || '', fromPos: x.pos || '', toBox: b.name, toPos: p.pos };
    x.box = p.box; x.boxName = b.name; x.pos = p.pos; await DB.put(x); logAct('move', x, det);
  }
  if (window.Sync) Sync.log('fill-box', (bx(F.newId) || {}).name || '', { vials: ids.length });
  toast(t('roApplied', { n: ids.length }));
  return true;
}
$('flOkYes').onclick = async () => { const id = F && F.newId; if (!F || !(await applyAll())) return; $('flOkDlg').close(); close(); Inventory.openBoxView(id); };
$('flOkNo').onclick = () => $('flOkDlg').close();
$('flOk').onclick = askOk;
$('flUndo').innerHTML = ICON.undo; $('flRedo').innerHTML = ICON.redo;
$('flUndo').onclick = () => step(-1); $('flRedo').onclick = () => step(1);
$('flSrc').onchange = e => pickSrc(e.target.value);
const nav = d => { const s = sources(); if (s.length < 2) return; const i = s.findIndex(b => b.id === F.src); pickSrc(s[(i + d + s.length) % s.length].id); };
$('flPrev').onclick = () => nav(-1); $('flNext').onclick = () => nav(1);
$('flBoxIc').innerHTML = ICON.box;
// Annuler : déplacements oubliés ; la nouvelle boîte (vide) est gardée ou supprimée, au choix
$('flCancel').onclick = async () => {
  if (!F) return;
  if (moved().length && (await choose({ title: t('flCancelAsk'), options: [{ label: t('flDiscard'), value: 'y', primary: true }] })) !== 'y') return;
  const id = F.newId, b = bx(id); close();
  const realIn = (await DB.all()).some(r => inStock(r) && r.box === id && r.pos);
  if (b && !realIn){
    const c = await choose({ title: t('flKeepTitle', { s: b.name }), options: [{ label: t('flKeep'), value: 'keep', primary: true }, { label: t('flDelBox'), value: 'del' }] });
    if (c === 'del'){ store.set('boxes', store.get('boxes', []).filter(x => x.id !== id)); if (window.Sync) Sync.log('box-delete', b.name, { antibodies: 0, kept: 'empty' }); renderRegister(); return; }
  }
  Inventory.openBoxView(id);
};
document.addEventListener('keydown', e => {
  if (!F || !$('fillPage').classList.contains('open') || document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape' && F.sel){ F.sel = null; draw(); }
});
addEventListener('resize', () => { if (F){ clearTimeout(draw.t); draw.t = setTimeout(draw, 150); } });

window.Fill = { open, get active(){ return !!F; } };
})();
