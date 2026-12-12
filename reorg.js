/* Réorganiser des boîtes (v1.19) : un BROUILLON, rien ne change dans l'inventaire avant la confirmation finale.
   1. Ranger : une ou plusieurs boîtes (« + Reorganise multiple boxes »), ‹ › pour passer de l'une à l'autre. Un appui
      prend une fiole (dans la grille ou la liste), un 2e appui la pose, dans la même boîte ou une autre (case prise :
      échange). Undo / Redo, Reset. « New sorting » replace toutes les fioles des boîtes selon des critères, avec des
      cases vides entre les groupes.
   2. Déplacer : liste des mouvements à faire dans la vraie vie, dans un ordre où la case d'arrivée est toujours libre.
      Une boucle (A → B, B → A) passe par une case libre dont personne n'a besoin, sinon par une boîte de transit
      (T1, T2… : vide à la fin). On coche chaque mouvement.
   3. Vérifier : les boîtes telles qu'elles doivent être, puis « Confirm » écrit les nouvelles places (journal : move).
   Le brouillon est gardé sur l'appareil (localStorage « reorgDraft », jamais synchronisé). Si les boîtes changent entre-
   temps (scan, déplacement, consommation), un bandeau le dit et propose de repartir des boîtes telles qu'elles sont.
   Utilise index.html ($, t, store, DB, toast, choose, ICON, fluoInfo, logAct, renderRegister) et boxes.js. */
(function(){
'use strict';
const KEY = 'reorgDraft';
let D = null, sel = null, recs = [], stale = 0;
const nameOf = r => { const f = r.fields || {}; return [f.marker, f.fluor].filter(Boolean).join(' · ') || (f.cat ? 'Cat ' + f.cat : '?'); };
const inStock = r => r.status !== 'consumed' && !r.partial;
const same = (a, b) => !!a && !!b && a.box === b.box && a.pos === b.pos;
const kk = p => p.box + '|' + p.pos;
const clone = o => JSON.parse(JSON.stringify(o));
const bx = id => store.get('boxes', []).find(b => b.id === id);
const tidOf = x => (window.Sync && Sync.tidOf ? Sync.tidOf(x) : '') || '';
const save = () => { if (D) store.set(KEY, D); };
const drop = () => { D = null; sel = null; localStorage.removeItem(KEY); };
const draft = () => store.get(KEY, null);
// cases fusionnées ignorées (v1.20) : grille simple ; une fiole d'une case fusionnée (« A1-B2 ») est dans sa case en haut à gauche
const lay = id => { const b = bx(id); return b ? { ...b.layout, merges: [] } : null; };
const cell = p => String(p || '').split('-')[0];
const merged = () => D.boxes.filter(id => ((bx(id) || {}).layout || {}).merges && bx(id).layout.merges.length);
const slotIdx = id => { const L = lay(id); return new Map(L ? Boxes.slotsOf(L).map((s, i) => [s.label, i]) : []); };
const byId = () => new Map(recs.map(r => [String(r.id), r]));
const where = p => !p ? '—' : p.box === 'T' ? t('roTransitBox') + ' T' + p.pos : `${(bx(p.box) || {}).name || '?'} ${p.pos}`;

function fresh(ids){
  const orig = {};
  for (const r of recs) if (inStock(r) && r.box && r.pos && ids.includes(r.box)) orig[r.id] = { box: r.box, pos: cell(r.pos) };
  return { v: 1, boxes: ids.slice(), cur: 0, orig, pos: clone(orig), hist: [], at: 0, phase: 'edit', plan: null, done: [], started: Date.now() };
}
// la réalité a-t-elle changé depuis le début ? En rangement, une fiole consommée ou supprimée sort du brouillon, une
// fiole ajoutée sur une case libre du brouillon y entre ; le reste (fiole déplacée pour de vrai, case prise) est compté.
function reconcile(fix){
  const m = byId(), taken = new Set(Object.values(D.pos).map(kk)); let n = 0;
  for (const id of Object.keys(D.orig)){
    const r = m.get(id), o = D.orig[id];
    if (!r || !inStock(r) || !r.box || !r.pos){ if (fix && D.phase === 'edit'){ delete D.orig[id]; delete D.pos[id]; taken.clear(); Object.values(D.pos).forEach(p => taken.add(kk(p))); } else n++; continue; }
    if (r.box !== o.box || cell(r.pos) !== o.pos) n++;
  }
  for (const r of recs) if (inStock(r) && r.box && r.pos && D.boxes.includes(r.box) && !D.orig[r.id]){
    const p = { box: r.box, pos: cell(r.pos) };
    if (fix && D.phase === 'edit' && !taken.has(kk(p)) && !Object.values(D.orig).some(o => same(o, p))){ D.orig[r.id] = p; D.pos[r.id] = clone(p); taken.add(kk(p)); }
    else n++;
  }
  return n;
}

async function open(boxId){
  recs = await DB.all();
  const cur = draft();
  D = null; sel = null;
  if (cur && cur.boxes && cur.boxes.some(bx)){
    if (boxId && !cur.boxes.includes(boxId)){
      const c = await choose({ title: t('reorg'), text: t('roOther', { s: cur.boxes.map(id => (bx(id) || {}).name || '?').join(', ') }),
        options: [{ label: t('roResumeIt'), value: 'r', primary: true }, { label: t('roDiscardIt'), value: 'd' }] });
      if (!c) return;
      if (c === 'r') D = cur; else drop();
    } else { D = cur; if (boxId && D.phase === 'edit') D.cur = D.boxes.indexOf(boxId); }
  }
  if (!D){ if (!boxId) return; D = fresh([boxId]); }
  save(); $('reorgPage').classList.add('open'); draw();
}
function close(){ sel = null; D = null; $('reorgPage').classList.remove('open'); renderRegister(); }

/* ---------- Affichage ---------- */
async function draw(){
  if (!D) return;
  recs = await DB.all();
  D.boxes = D.boxes.filter(bx);
  if (!D.boxes.length){ drop(); close(); return; }
  D.cur = Math.max(0, Math.min(D.boxes.length - 1, D.cur | 0));
  stale = reconcile(true); save();
  const page = $('reorgPage'), ph = D.phase, edit = ph === 'edit';
  page.className = 'reorg open ph-' + ph;
  page.querySelectorAll('.ro-steps li').forEach(li => li.classList.toggle('on', li.dataset.s === ph));
  $('roStale').classList.toggle('hidden', !stale);
  $('roStaleTxt').textContent = t('roStale', { n: stale });
  const mg = merged(); $('roMerge').classList.toggle('hidden', !mg.length);
  $('roMerge').textContent = mg.length ? t('roMerged', { s: mg.map(id => bx(id).name).join(', ') }) : '';
  drawActs(); drawChips(); drawSide(); drawGrid();
  $('roAdd').classList.toggle('hidden', !edit);
  $('roHistRow').classList.toggle('hidden', !edit);
  if (edit){
    $('roCount').textContent = t('roCount', { n: D.at });
    $('roUndo').disabled = D.at === 0; $('roRedo').disabled = D.at >= D.hist.length;
  }
  $('roPrev').disabled = $('roNext').disabled = D.boxes.length < 2;
}
function btn(label, cls, fn, dis){ const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + (cls || ''); b.textContent = label; b.onclick = fn; b.disabled = !!dis; return b; }
function drawActs(){
  const a = $('roActs'); a.innerHTML = '';
  const moved = Object.keys(D.pos).filter(id => !same(D.pos[id], D.orig[id])).length;
  if (D.phase === 'edit'){
    a.append(btn(t('roDiscard'), 'chcancel', discard), btn(t('roReset'), '', reset, !D.hist.length && !moved), btn(t('roLater'), '', close), btn(t('roToPlan'), 'primary', toPlan, !!stale));
  } else if (D.phase === 'plan'){
    const all = D.done.length && D.done.every(Boolean);
    a.append(btn(t('roBackEdit'), '', backEdit), btn(t('roLater'), '', close), btn(t('roToVerify'), 'primary', () => { if (!all){ toast(t('roNeedAll')); return; } D.phase = 'verify'; D.cur = 0; save(); draw(); }, !!stale));
    if (!all) a.lastChild.classList.add('soft');
  } else {
    a.append(btn(t('roBackPlan'), '', () => { D.phase = 'plan'; save(); draw(); }), btn(t('roLater'), '', close), btn(t('roConfirm'), 'primary', confirmAll, !!stale));
  }
}
function drawChips(){
  const c = $('roChips'); c.innerHTML = '';
  D.boxes.forEach((id, i) => {
    const b = bx(id), n = Object.values(D.phase === 'plan' ? physical() : D.pos).filter(p => p.box === id).length;
    const ch = document.createElement('button'); ch.type = 'button'; ch.className = 'ro-chip' + (i === D.cur ? ' on' : '');
    ch.innerHTML = ICON.box + '<span><b></b><small></small></span>';
    ch.querySelector('b').textContent = b.name; ch.querySelector('small').textContent = t('roFill', { n, t: Boxes.slotsOf(lay(id)).length });
    ch.onclick = () => { D.cur = i; save(); draw(); };
    if (D.phase === 'edit' && D.boxes.length > 1){
      const x = document.createElement('i'); x.className = 'x'; x.textContent = '✕'; x.title = t('roRemove');
      x.onclick = e => { e.stopPropagation(); removeBox(id); }; ch.appendChild(x);
    }
    c.appendChild(ch);
  });
}
// liste à côté de la grille : les anticorps (rangement, vérification) ou les mouvements à faire
function drawSide(){
  const s = $('roSide'), hd = $('roSideHead'); s.innerHTML = ''; hd.innerHTML = '';
  $('roSort').classList.toggle('hidden', D.phase !== 'edit');
  const m = byId();
  if (D.phase === 'plan') return drawPlan(s, m, hd);
  const tot = Object.keys(D.pos).length;
  const h = document.createElement('p'); h.className = 'ro-shead'; h.textContent = t('roList', { n: tot }); hd.appendChild(h);
  for (const id of D.boxes){
    const b = bx(id), idx = slotIdx(id);
    const items = Object.entries(D.pos).filter(([, p]) => p.box === id).sort((x, y) => (idx.get(x[1].pos) ?? 1e9) - (idx.get(y[1].pos) ?? 1e9));
    const g = document.createElement('h4'); g.innerHTML = ICON.box + '<span></span>'; g.querySelector('span').textContent = `${b.name} · ${items.length}`; s.appendChild(g);
    for (const [vid, p] of items){
      const r = m.get(vid); if (!r) continue;
      const o = D.orig[vid], mv = !same(o, p);
      const it = document.createElement('button'); it.type = 'button'; it.className = 'ro-it' + (vid === sel ? ' sel' : '') + (mv ? ' mv' : '');
      it.innerHTML = '<b></b><span></span>' + (mv ? '<em></em>' : '');
      it.querySelector('b').textContent = p.pos; it.querySelector('span').textContent = nameOf(r);
      if (mv) it.querySelector('em').textContent = t('roWas', { p: o.box === p.box ? o.pos : where(o) });
      if (D.phase === 'edit') it.onclick = () => { sel = sel === vid ? null : vid; D.cur = D.boxes.indexOf(p.box); save(); draw(); };
      else it.onclick = () => { D.cur = D.boxes.indexOf(p.box); save(); draw(); };
      s.appendChild(it);
    }
  }
}
function drawPlan(s, m, hd){
  const P = D.plan || [], nd = D.done.filter(Boolean).length, nTr = new Set(P.filter(x => x.to.box === 'T').map(x => x.to.pos)).size;
  hd.insertAdjacentHTML('beforeend', '<p class="ro-shead"></p><p class="small ro-ptxt"></p>' + (nTr ? '<p class="ro-transit"></p>' : '') + '<div class="ro-prog"><i><b></b></i><span></span></div>');
  hd.querySelector('.ro-shead').textContent = t('roPlanTitle', { n: P.length });
  hd.querySelector('.ro-ptxt').textContent = t('roPlanTxt');
  if (nTr) hd.querySelector('.ro-transit').textContent = t('roTransit', { n: nTr });
  hd.querySelector('.ro-prog b').style.width = (100 * nd / Math.max(1, P.length)) + '%';
  hd.querySelector('.ro-prog span').textContent = t('roPlanDone', { n: nd, t: P.length });
  const nx = D.done.findIndex(x => !x);
  P.forEach((st, i) => {
    const r = m.get(st.id);
    const row = document.createElement('label'); row.className = 'ro-mv' + (D.done[i] ? ' done' : '') + (i === nx ? ' next' : '');
    row.innerHTML = '<input type="checkbox"><span class="n"></span><span class="w"><b></b><span class="fr"></span></span>';
    row.querySelector('input').checked = !!D.done[i];
    row.querySelector('.n').textContent = (i + 1) + '.';
    row.querySelector('b').textContent = r ? nameOf(r) : '?';
    row.querySelector('.fr').textContent = `${where(st.from)} → ${where(st.to)}` + (st.tmp ? ` (${t('roTemp')})` : '');
    row.querySelector('input').onchange = e => {
      D.done[i] = e.target.checked;
      const n2 = D.done.findIndex(x => !x), nxt = P[n2];
      if (nxt){ const p = nxt.from.box !== 'T' ? nxt.from : nxt.to; if (p.box !== 'T') D.cur = D.boxes.indexOf(p.box); }
      save(); draw();
    };
    row.onmouseenter = () => { if (!D.done[i]){ const p = st.from.box !== 'T' ? st.from : st.to; if (p.box !== 'T' && D.boxes.indexOf(p.box) !== D.cur){ D.cur = D.boxes.indexOf(p.box); drawChips(); drawGrid(i); } else drawGrid(i); } };
    s.appendChild(row);
  });
  const n = s.querySelector('.ro-mv.next'); if (n && !drawPlan.scrolled){ drawPlan.scrolled = true; setTimeout(() => n.scrollIntoView({ block: 'nearest' }), 0); }
}
// état réel des boîtes pendant la liste des mouvements : places d'origine + mouvements cochés
function physical(){
  const p = clone(D.orig); (D.plan || []).forEach((st, i) => { if (D.done[i]) p[st.id] = st.to; });
  return p;
}
function drawGrid(focus){
  const id = D.boxes[D.cur], b = bx(id), m = byId();
  const pos = D.phase === 'plan' ? physical() : D.pos, occ = new Map(), at = new Map();
  for (const [vid, p] of Object.entries(pos)) if (p.box === id){ const r = m.get(vid); if (!r) continue; const f = r.fields || {}; occ.set(p.pos, { id: vid, short: f.marker || '•', sub: f.fluor || '', long: nameOf(r), dot: Inventory.dotOf(r) }); at.set(p.pos, vid); }
  let from = null, to = null, hint = '', on = false;
  if (D.phase === 'edit'){
    const r = sel && m.get(sel); if (!r || !D.pos[sel]) sel = null;
    hint = sel ? t('roDrop', { s: nameOf(r), p: where(D.pos[sel]) }) : t('roPick'); on = !!sel;
  } else if (D.phase === 'plan'){
    const i = typeof focus === 'number' ? focus : D.done.findIndex(x => !x), st = D.plan[i];
    if (st){ from = st.from.box === id ? st.from.pos : null; to = st.to.box === id ? st.to.pos : null; const r = m.get(st.id); hint = `${i + 1}. ${r ? nameOf(r) : '?'} : ${where(st.from)} → ${where(st.to)}`; on = true; }
    else hint = t('roAllDone');
  } else hint = t('roVerTxt');
  $('roHint').textContent = hint; $('roHint').classList.toggle('on', on);
  // portrait (v1.21) : la page défile et la grille prend toute la largeur ; sa hauteur suit la largeur
  const gw = $('roGrid').parentElement, L = lay(id);
  if (matchMedia('(orientation:portrait)').matches){ const W = gw.clientWidth, c = Math.floor((W - 4 * L.cols) / (L.cols + .6)); gw.style.height = Math.ceil(c * (L.rows + .6) + 4 * (L.rows + 1) + 2) + 'px'; }
  else gw.style.height = '';
  Boxes.drawGrid($('roGrid'), L, { occupied: occ, selected: s => D.phase === 'edit' && !!sel && D.pos[sel].box === id && D.pos[sel].pos === s.label, onTap: s => tap(s, at.get(s.label)) });
  const mark = (p, c) => { const e = p && $('roGrid').querySelector(`[data-pos="${CSS.escape(p)}"]`); if (e) e.classList.add(c); };
  if (D.phase !== 'plan') for (const [vid, p] of Object.entries(D.pos)) if (p.box === id && !same(p, D.orig[vid])) mark(p.pos, 'ro-moved');
  mark(from, 'ro-from'); mark(to, 'ro-to');
  placeNav();
}
// ‹ › : petits carrés juste à gauche et à droite de la grille (v1.20)
function placeNav(){
  const g = $('roGrid').querySelector('.bgrid'), w = $('roGrid').parentElement; if (!g) return;
  const W = w.getBoundingClientRect(), R = g.getBoundingClientRect(), top = R.top - W.top + R.height / 2 - $('roPrev').offsetHeight / 2;
  $('roPrev').style.left = Math.max(0, R.left - W.left - $('roPrev').offsetWidth - 8) + 'px'; $('roNext').style.left = Math.min(W.width - $('roNext').offsetWidth, R.right - W.left + 8) + 'px';
  $('roPrev').style.top = $('roNext').style.top = Math.max(0, top) + 'px';
}

/* ---------- Rangement (brouillon) ---------- */
function apply(step, w){ for (const m of step) if (D.pos[m.id]) D.pos[m.id] = clone(m[w]); }
function push(step){ apply(step, 'b'); D.hist = D.hist.slice(0, D.at); D.hist.push(step); D.at++; sel = null; save(); draw(); }
function tap(s, vid){
  if (D.phase !== 'edit') return;
  const id = D.boxes[D.cur];
  if (!sel){ if (vid){ sel = vid; draw(); } return; }
  if (vid === sel){ sel = null; draw(); return; }
  const A = clone(D.pos[sel]), B = { box: id, pos: s.label };
  push([{ id: sel, a: A, b: B }, ...(vid ? [{ id: vid, a: B, b: A }] : [])]);
}
function step(dir){
  const h = dir < 0 ? D.hist[D.at - 1] : D.hist[D.at]; if (!h) return;
  apply(h, dir < 0 ? 'a' : 'b'); D.at += dir; sel = null; save(); draw();
}
function reset(){ if (!confirm(t('roResetAsk'))) return; D.pos = clone(D.orig); D.hist = []; D.at = 0; sel = null; save(); draw(); }
function discard(){ if (!confirm(t('roDiscardAsk'))) return; drop(); close(); }
async function addBox(){
  const tid = tidOf(bx(D.boxes[0]) || {});
  const list = Boxes.list().filter(b => !D.boxes.includes(b.id) && tidOf(b) === tid).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  if (!list.length){ toast(t('roAddNone')); return; }
  const n = new Map(); for (const r of recs) if (inStock(r) && r.box && r.pos) n.set(r.box, (n.get(r.box) || 0) + 1);
  const id = await choose({ title: t('roAddTitle'), options: list.map(b => ({ label: `${b.name}${b.room ? ' · ' + b.room : ''} (${n.get(b.id) || 0}/${Boxes.slotsOf({ ...b.layout, merges: [] }).length})`, value: b.id })) });
  if (!id || !D) return;
  for (const r of recs) if (inStock(r) && r.box === id && r.pos){ D.orig[r.id] = { box: id, pos: cell(r.pos) }; D.pos[r.id] = { box: id, pos: cell(r.pos) }; }
  D.boxes.push(id); D.cur = D.boxes.length - 1; save(); draw();
}
function removeBox(id){
  const mixed = Object.keys(D.pos).some(v => (D.pos[v].box === id) !== (D.orig[v].box === id));
  if (mixed){ toast(t('roRemoveNo', { s: (bx(id) || {}).name || '' })); return; }
  for (const v of Object.keys(D.pos)) if (D.orig[v].box === id){ delete D.pos[v]; delete D.orig[v]; }
  D.hist = D.hist.map(s => s.filter(m => D.pos[m.id])).filter(s => s.length); D.at = Math.min(D.at, D.hist.length);
  D.boxes = D.boxes.filter(x => x !== id); D.cur = 0; sel = null; save(); draw();
}

/* ---------- Nouveau tri ---------- */
const LASERS = ['UV', 'V', 'B', 'YG', 'R'];
const CRIT = ['marker', 'fluor', 'laser', 'maker', 'exp'];
const fl = r => { const f = (r.fields || {}).fluor || ''; return (window.LabelReader && LabelReader.fluorOf(f)) || f; };
function laserOf(r){ const p = (typeof fluoInfo === 'function' && fluoInfo((r.fields || {}).fluor)) || null, pk = p && p.peak ? String(p.peak) : ''; const m = pk.match(/^([A-Z]+)(\d*)/); return m ? { l: m[1], n: +m[2] || 0 } : null; }
function expKey(r){ const s = String((r.fields || {}).exp || ''), y = s.match(/(?:19|20)\d\d/); if (!y) return ''; const rest = s.replace(y[0], ' '), mo = (rest.match(/\b(0?[1-9]|1[0-2])\b/) || [])[1] || '0'; return y[0] + String(mo).padStart(2, '0'); }
function val(r, c){
  const f = r.fields || {};
  if (c === 'marker') return f.marker || '';
  if (c === 'fluor') return fl(r);
  if (c === 'maker') return f.maker || '';
  if (c === 'exp') return expKey(r);
  if (c === 'laser'){ const l = laserOf(r); if (!l) return ''; const i = LASERS.indexOf(l.l); return String(i < 0 ? 9 : i) + String(l.n).padStart(3, '0'); }
  return '';
}
function group(r, c){
  const v = val(r, c); if (!v) return '';
  if (c === 'marker'){ const ch = v.trim()[0].toUpperCase(); return /[A-Z]/.test(ch) ? ch : '#'; }
  if (c === 'laser') return (laserOf(r) || {}).l || '';
  if (c === 'exp') return v.slice(0, 4);
  return v.toLowerCase().replace(/[^a-z0-9]/g, '');
}
const cmpV = (a, b) => (!a && b) ? 1 : (a && !b) ? -1 : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
function sortPlan(by, then, space, newRow, every){
  const m = byId(), ids = Object.keys(D.pos).filter(id => m.get(id));
  const cur = id => { const p = D.pos[id]; return D.boxes.indexOf(p.box) * 1e4 + (slotIdx(p.box).get(p.pos) ?? 0); };
  ids.sort((a, b) => { const A = m.get(a), B = m.get(b); return cmpV(val(A, by), val(B, by)) || (then ? cmpV(val(A, then), val(B, then)) : 0) || cmpV(val(A, 'marker'), val(B, 'marker')) || cur(a) - cur(b); });
  // marqueur : pas de vraies catégories, un groupe toutes les « every » fioles
  const gk = (id, k) => by === 'marker' ? Math.floor(k / Math.max(1, every)) : group(m.get(id), by);
  const slotsFor = list => { const out = []; for (const b of list){ Boxes.slotsOf(lay(b)).forEach((s, i) => out.push({ box: b, pos: s.label, first: i === 0, c0: s.c0 })); } return out; };
  // place les fioles dans les cases ; entre deux groupes : « space » cases vides, puis (newRow) début de la ligne suivante
  const fit = slots => {
    const out = []; let i = 0, prev = null, groups = 0;
    for (let k = 0; k < ids.length; k++){
      const id = ids[k], g = gk(id, k);
      if (prev !== null && g !== prev){
        for (let n = 0; n < space && i < slots.length && !slots[i].first; n++) i++;
        if (newRow) while (i < slots.length && slots[i].c0 !== 0 && !slots[i].first) i++;
      }
      if (prev === null || g !== prev) groups++;
      prev = g;
      if (i >= slots.length) return null;
      out.push({ id, a: clone(D.pos[id]), b: { box: slots[i].box, pos: slots[i].pos } }); i++;
    }
    return { out, used: i, groups };
  };
  const slots = slotsFor(D.boxes), r = fit(slots);
  if (!r){
    // place nécessaire : on ajoute des boîtes fictives comme la dernière jusqu'à ce que tout tienne
    const extra = D.boxes.slice(); let x = null;
    for (let k = 0; k < 60 && !x; k++){ extra.push(D.boxes[D.boxes.length - 1]); x = fit(slotsFor(extra)); }
    return { full: true, need: x ? x.used : 0, total: slots.length, groups: x ? x.groups : 0 };
  }
  return { moves: r.out.filter(x => !same(x.a, x.b)), used: r.used, total: slots.length, groups: r.groups, n: ids.length };
}
function openSort(){
  const d = $('roSortDlg'), last = { by: 'laser', then: 'marker', space: 0, newRow: true, every: 10, ...store.get('reorgSort', {}) };
  const fill = (sel, none) => { sel.innerHTML = ''; if (none){ const o = document.createElement('option'); o.value = ''; o.textContent = '—'; sel.appendChild(o); } for (const c of CRIT){ const o = document.createElement('option'); o.value = c; o.textContent = t('roK_' + c); sel.appendChild(o); } };
  fill($('roBy'), false); fill($('roThen'), true);
  $('roBy').value = last.by; $('roThen').value = last.then; $('roSpace').value = last.space; $('roNewRow').checked = last.newRow !== false; $('roEvery').value = last.every;
  $('roSortTxt').textContent = t('roSortTxt', { n: D.boxes.length });
  const upd = () => {
    const by = $('roBy').value, sp = Math.max(0, Math.min(50, parseInt($('roSpace').value, 10) || 0)), ev = Math.max(1, Math.min(200, parseInt($('roEvery').value, 10) || 10));
    $('roEveryRow').classList.toggle('hidden', by !== 'marker');
    $('roGroups').textContent = t('roGroupOf', { g: t('roG_' + by, { x: ev }) });
    const r = sortPlan(by, $('roThen').value, sp, $('roNewRow').checked, ev);
    $('roSum').textContent = r.full ? t('roSortFull', { u: r.need, t: r.total }) : t('roSortSum', { v: r.n, g: r.groups, u: r.used, t: r.total });
    $('roSum').classList.toggle('bad', !!r.full); $('roSortOk').disabled = !!r.full;
    return r;
  };
  $('roBy').onchange = $('roThen').onchange = $('roSpace').oninput = $('roNewRow').onchange = $('roEvery').oninput = upd;
  $('roEvM').onclick = () => { $('roEvery').value = Math.max(1, (parseInt($('roEvery').value, 10) || 10) - 1); upd(); };
  $('roEvP').onclick = () => { $('roEvery').value = Math.min(200, (parseInt($('roEvery').value, 10) || 10) + 1); upd(); };
  $('roSpM').onclick = () => { $('roSpace').value = Math.max(0, (parseInt($('roSpace').value, 10) || 0) - 1); upd(); };
  $('roSpP').onclick = () => { $('roSpace').value = Math.min(50, (parseInt($('roSpace').value, 10) || 0) + 1); upd(); };
  $('roSortCancel').onclick = () => d.close();
  $('roSortOk').onclick = () => {
    const r = upd(); if (r.full) return;
    store.set('reorgSort', { by: $('roBy').value, then: $('roThen').value, space: parseInt($('roSpace').value, 10) || 0, newRow: $('roNewRow').checked, every: parseInt($('roEvery').value, 10) || 10 });
    d.close(); if (r.moves.length) push(r.moves); else toast(t('roSortSame'));
  };
  upd(); d.showModal();
}

/* ---------- Liste des mouvements ---------- */
// Ordre où la case d'arrivée est toujours libre. Après chaque mouvement, on propose d'abord la fiole qui va dans la case
// qu'on vient de libérer (on suit la chaîne). Il ne reste que des boucles : une fiole de la boucle va dans une case libre
// dont personne n'a besoin (de préférence dans sa boîte), sinon dans la boîte de transit.
function makePlan(){
  const occ = new Map(); for (const [id, p] of Object.entries(D.orig)) occ.set(kk(p), id);
  const ord = p => D.boxes.indexOf(p.box) * 1e4 + (slotIdx(p.box).get(p.pos) ?? 0);
  let pending = Object.keys(D.orig).filter(id => D.pos[id] && !same(D.orig[id], D.pos[id])).map(id => ({ id, cur: D.orig[id], to: D.pos[id] })).sort((a, b) => ord(a.cur) - ord(b.cur));
  const out = [], free = p => !occ.has(kk(p)); let freed = null, guard = 0;
  const go = (m, to, tmp) => { occ.delete(kk(m.cur)); freed = m.cur; occ.set(kk(to), m.id); out.push({ id: m.id, from: m.cur, to, tmp: !!tmp }); m.cur = to; };
  while (pending.length && guard++ < 20000){
    let m = freed && pending.find(x => same(x.to, freed));
    if (!m || !free(m.to)) m = pending.find(x => free(x.to));
    if (m){ go(m, m.to); pending = pending.filter(x => x !== m); continue; }
    const ids = new Map(pending.map(x => [x.id, x])); let c = pending[0];
    for (let i = 0; i < pending.length; i++) c = ids.get(occ.get(kk(c.to))) || c;   // une fiole dans la boucle
    const need = new Set(pending.map(x => kk(x.to))); let spot = null;
    for (const bid of [c.cur.box, ...D.boxes.filter(b => b !== c.cur.box)]){
      const b = bx(bid); if (!b) continue;
      for (const s of Boxes.slotsOf(lay(bid))){ const p = { box: bid, pos: s.label }; if (!occ.has(kk(p)) && !need.has(kk(p))){ spot = p; break; } }
      if (spot) break;
    }
    if (!spot){ let n = 1; while (occ.has('T|' + n)) n++; spot = { box: 'T', pos: String(n) }; }
    go(c, spot, true);
  }
  return out;
}
function toPlan(){
  if (stale){ toast(t('roStaleNo')); return; }
  const plan = makePlan();
  if (!plan.length){ toast(t('roNoChange')); return; }
  D.plan = plan; D.done = plan.map(() => false); D.phase = 'plan'; sel = null; drawPlan.scrolled = false;
  const p = plan[0].from; if (p.box !== 'T') D.cur = D.boxes.indexOf(p.box);
  save(); draw();
}
function backEdit(){
  if (D.done.some(Boolean) && !confirm(t('roBackAsk'))) return;
  D.phase = 'edit'; D.plan = null; D.done = []; save(); draw();
}
async function confirmAll(){
  recs = await DB.all();
  if (reconcile(false)){ toast(t('roStaleNo')); draw(); return; }
  const m = byId(), ids = Object.keys(D.pos).filter(id => !same(D.pos[id], D.orig[id]));
  const mg = merged();
  if (!confirm(t('roConfirmAsk', { n: ids.length }) + (mg.length ? '\n\n' + t('roMergedOk', { s: mg.map(id => bx(id).name).join(', ') }) : ''))) return;
  if (mg.length){
    const all = store.get('boxes', []);
    for (const b of all) if (mg.includes(b.id)){ b.layout = { ...b.layout, merges: [] }; if (window.Sync) Sync.log('box-unmerge', b.name, { all: true }); }
    store.set('boxes', all);
    for (const x of recs) if (inStock(x) && mg.includes(x.box) && x.pos && x.pos !== cell(x.pos) && !ids.includes(String(x.id))){ x.pos = cell(x.pos); await DB.put(x); }
  }
  const names = new Set();
  for (const id of ids){
    const x = m.get(id), p = D.pos[id], b = bx(p.box); if (!x || !b) continue;
    const det = { fromBox: x.boxName || '', fromPos: x.pos || '', toBox: b.name, toPos: p.pos };
    x.box = p.box; x.boxName = b.name; x.pos = p.pos; await DB.put(x); logAct('move', x, det); names.add(b.name);
  }
  if (window.Sync) Sync.log('reorganise', [...new Set(D.boxes.map(id => (bx(id) || {}).name))].join(', '), { vials: ids.length });
  drop(); close(); toast(t('roApplied', { n: ids.length }));
}

/* ---------- Boutons fixes ---------- */
$('roUndo').innerHTML = ICON.undo; $('roRedo').innerHTML = ICON.redo;
$('roUndo').onclick = () => step(-1); $('roRedo').onclick = () => step(1);
$('roAddIc').innerHTML = ICON.plus; $('roAdd').onclick = addBox;
$('roSort').onclick = openSort;
$('roRestart').onclick = () => { if (!D) return; const ids = D.boxes.slice(); D = fresh(ids); sel = null; save(); draw(); };
const nav = d => { if (!D) return; D.cur = (D.cur + d + D.boxes.length) % D.boxes.length; save(); draw(); };
$('roPrev').onclick = () => nav(-1); $('roNext').onclick = () => nav(1);
document.addEventListener('keydown', e => {
  if (!D || !$('reorgPage').classList.contains('open') || document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape'){ if (sel){ sel = null; draw(); } else close(); }
  else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) nav(e.key === 'ArrowLeft' ? -1 : 1);
});
addEventListener('resize', () => { if (D && $('reorgPage').classList.contains('open')){ clearTimeout(draw.t); draw.t = setTimeout(() => drawGrid(), 150); } });

window.Reorg = {
  open,
  // boîtes d'un brouillon en cours (bouton « Resume » des boîtes, bandeau de la liste des boîtes)
  boxes(){ const d = draft(); return d && d.boxes ? d.boxes.filter(bx) : []; }
};
})();
