/* Box scan : ranger chaque fiole scannée dans une case d'une boîte.
   - Formats : 9 × 9 (par défaut, v0.42), 10 × 10, 5 × 5, et des formats perso (lignes × colonnes, cases fusionnées en
     rectangles) enregistrés sous un nom.
   - Boîtes : un nom (« Antibody box 1 ») et un format ; on peut reprendre une boîte commencée.
   - Après chaque scan, la boîte s'affiche en grand ; la prochaine case libre (ligne par ligne) est présélectionnée ;
     une case occupée demande confirmation avant d'être remplacée. Position : « B4 », ou « A1-B2 » pour une case fusionnée.
   Formats et boîtes sont gardés dans localStorage (petits) et dans la sauvegarde ; la case de chaque scan est gardée
   avec le scan (rec.box, rec.boxName, rec.pos). Utilise les fonctions de index.html ($, t, store, DB, toast…). */
(function(){
'use strict';
const BUILTIN = [
  { id: 'p9', name: '9 × 9', rows: 9, cols: 9, merges: [] },
  { id: 'p10', name: '10 × 10', rows: 10, cols: 10, merges: [] },
  { id: 'p5', name: '5 × 5', rows: 5, cols: 5, merges: [] }
];
const rowName = i => { let s = ''; i++; while (i > 0){ const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const cellLabel = (r, c) => rowName(r) + (c + 1);
const labelOf = m => m.r0 === m.r1 && m.c0 === m.c1 ? cellLabel(m.r0, m.c0) : cellLabel(m.r0, m.c0) + '-' + cellLabel(m.r1, m.c1);
// cases d'un format, ligne par ligne (une case fusionnée compte une fois, à sa case en haut à gauche)
function slotsOf(L){
  const owner = new Map(), out = [];
  for (const m of L.merges) for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) owner.set(r + ',' + c, m);
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++){
    const m = owner.get(r + ',' + c);
    if (m){ if (m.r0 === r && m.c0 === c) out.push({ ...m, label: labelOf(m) }); }
    else out.push({ r0: r, c0: c, r1: r, c1: c, label: cellLabel(r, c) });
  }
  return out;
}
const presets = () => [...BUILTIN, ...store.get('boxPresets', [])];
const boxes = () => store.get('boxes', []);
const saveBoxes = b => store.set('boxes', b);
// Pièce où est rangée une boîte (« 2.21 Lung Lab ») : une pièce tapée une fois est gardée dans la liste « rooms »
// (partagée avec l'équipe par la synchronisation) et proposée à tout le monde ensuite, même sans boîte dedans.
const rooms = () => [...new Set([...store.get('rooms', []).map(r => r.name), ...boxes().map(b => b.room)].map(r => (r || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
function keepRoom(room){
  room = (room || '').trim(); const list = store.get('rooms', []);
  if (room && !list.some(r => r.name.toLowerCase() === room.toLowerCase())) store.set('rooms', [...list, { name: room, created: Date.now() }]);
}
function fillRooms(){ const dl = $('roomList'); dl.innerHTML = ''; for (const r of rooms()){ const o = document.createElement('option'); o.value = r; dl.appendChild(o); } }
// renommer une boîte : chaque fiole garde aussi le nom de sa boîte (boxName, pour le CSV et la fiche) : mis à jour
async function rename(id, name){
  const bs = boxes(), b = bs.find(x => x.id === id); if (!b || !name || b.name === name) return;
  const old = b.name; b.name = name; saveBoxes(bs); if (current && current.id === id) current.name = name;
  for (const r of await DB.all()) if (r.box === id && r.boxName !== name){ r.boxName = name; await DB.put(r); }
  if (window.Sync) Sync.log('boxrename', name, { from: old });
}
function setRoom(id, room){
  const bs = boxes(), b = bs.find(x => x.id === id); if (!b) return;
  room = room.trim(); if ((b.room || '') === room) return;
  b.room = room; saveBoxes(bs); keepRoom(room); if (current && current.id === id) current.room = room;
  if (window.Sync) Sync.log('boxroom', b.name, { room });
  fillRooms();
}

/* ---------- Grille (aperçu, édition, placement) ----------
   La plus grande possible dans son conteneur ; numéros de colonnes en haut, lettres de lignes à gauche. */
function drawGrid(el, L, opt = {}){
  const box = el.getBoundingClientRect(), hdr = .6;
  const cell = Math.max(14, Math.floor(Math.min(box.width / (L.cols + hdr), box.height / (L.rows + hdr))));
  el.innerHTML = '';
  const g = document.createElement('div'); g.className = 'bgrid';
  g.style.gridTemplateColumns = `${Math.round(cell * hdr)}px repeat(${L.cols}, ${cell}px)`;
  g.style.gridTemplateRows = `${Math.round(cell * hdr)}px repeat(${L.rows}, ${cell}px)`;
  g.style.fontSize = Math.max(9, Math.min(15, cell * .28)) + 'px';
  g.appendChild(document.createElement('i'));
  for (let c = 0; c < L.cols; c++){ const h = document.createElement('b'); h.textContent = c + 1; g.appendChild(h); }
  for (let r = 0; r < L.rows; r++){ const h = document.createElement('b'); h.textContent = rowName(r); h.style.gridRow = r + 2; h.style.gridColumn = 1; g.appendChild(h); }
  for (const s of slotsOf(L)){
    const b = document.createElement('button'); b.type = 'button'; b.className = 'slot';
    b.style.gridRow = `${s.r0 + 2} / ${s.r1 + 3}`; b.style.gridColumn = `${s.c0 + 2} / ${s.c1 + 3}`;
    const occ = opt.occupied && opt.occupied.get(s.label);
    b.innerHTML = '<span></span>'; b.querySelector('span').textContent = occ ? occ.short : (cell >= 34 ? s.label : '');
    if (occ) b.classList.add('occ');
    if (occ && occ.dot){ const d = document.createElement('i'); d.className = 'dot ' + occ.dot; b.appendChild(d); }
    if (s.r1 > s.r0 || s.c1 > s.c0) b.classList.add('merged');
    if (opt.selected && opt.selected(s)) b.classList.add('sel');
    b.title = s.label + (occ ? ' · ' + occ.long : '');
    // appui long (téléphone) ou clic droit (ordinateur) : opt.onHold ; l'appui simple qui suit un appui long est ignoré
    let held = false, timer = null;
    if (opt.onTap) b.onclick = () => { if (held){ held = false; return; } opt.onTap(s); };
    if (opt.onHold){
      b.oncontextmenu = e => { e.preventDefault(); if (!held) opt.onHold(s); };
      b.onpointerdown = e => { if (e.pointerType === 'mouse') return; held = false; clearTimeout(timer); timer = setTimeout(() => { held = true; navigator.vibrate && navigator.vibrate(30); opt.onHold(s); }, 500); };
      b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(timer);
      b.style.webkitTouchCallout = 'none'; b.style.userSelect = 'none';
    }
    g.appendChild(b);
  }
  el.appendChild(g);
}

/* ---------- Choix de la boîte ---------- */
let layout = null, layoutName = '', selMode = false, sel = new Set(), editing = false;
async function counts(){   // fioles rangées (en stock) par boîte
  const recs = await DB.all(), n = new Map();
  for (const r of recs) if (r.box && r.pos && r.status !== 'consumed') n.set(r.box, (n.get(r.box) || 0) + 1);
  return n;
}
async function openBoxSetup(){
  editing = false; selMode = false; sel.clear();
  usePreset(presets()[0]);
  $('bsName').value = t('boxDefault', { n: boxes().length + 1 });
  fillRooms(); $('bsRoom').value = store.get('lastRoom', '');
  // boîtes commencées
  const list = $('bsBoxes'), n = await counts(); list.innerHTML = '';
  const bs = boxes().slice().reverse();
  $('bsContinue').classList.toggle('hidden', !bs.length);
  for (const b of bs){
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn sm';
    btn.textContent = `${b.name} — ${n.get(b.id) || 0}/${slotsOf(b.layout).length}`;
    btn.onclick = () => { closeBoxSetup(); startBox(b); };
    list.appendChild(btn);
  }
  $('boxSetup').classList.remove('hidden');
  renderSetup();
}
function closeBoxSetup(){ $('boxSetup').classList.add('hidden'); }
function usePreset(p){
  layout = { rows: p.rows, cols: p.cols, merges: (p.merges || []).map(m => ({ ...m })) }; layoutName = p.name; editing = false; sel.clear(); selMode = false;
}
function renderSetup(){
  const chips = $('bsPresets'); chips.innerHTML = '';
  for (const p of presets()){
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn sm' + (!editing && layoutName === p.name ? ' primary' : '');
    b.textContent = p.name; b.onclick = () => { usePreset(p); renderSetup(); }; chips.appendChild(b);
  }
  const cu = document.createElement('button'); cu.type = 'button'; cu.className = 'btn sm' + (editing ? ' primary' : ''); cu.textContent = t('boxCustom');
  cu.onclick = () => { editing = true; layoutName = ''; renderSetup(); }; chips.appendChild(cu);
  $('bsCustom').classList.toggle('hidden', !editing);
  $('bsRows').value = layout.rows; $('bsCols').value = layout.cols;
  $('bsSelect').classList.toggle('primary', selMode); $('bsSelect').textContent = t(selMode ? 'boxSelecting' : 'boxSelect');
  const m = mergeCandidate(); $('bsMerge').disabled = !m; $('bsUnmerge').disabled = !unmergeCandidate();
  drawGrid($('bsGrid'), layout, {
    selected: s => selMode && cellsOf(s).every(k => sel.has(k)),
    onTap: editing && selMode ? s => { const ks = cellsOf(s), on = ks.every(k => sel.has(k)); ks.forEach(k => on ? sel.delete(k) : sel.add(k)); renderSetup(); } : null
  });
}
const cellsOf = s => { const out = []; for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) out.push(r + ',' + c); return out; };
// sélection fusionnable : un rectangle complet de 2 cases ou plus, qui ne coupe aucune case déjà fusionnée
function mergeCandidate(){
  if (sel.size < 2) return null;
  const pts = [...sel].map(k => k.split(',').map(Number)), r0 = Math.min(...pts.map(p => p[0])), r1 = Math.max(...pts.map(p => p[0])), c0 = Math.min(...pts.map(p => p[1])), c1 = Math.max(...pts.map(p => p[1]));
  if ((r1 - r0 + 1) * (c1 - c0 + 1) !== sel.size) return null;
  for (const m of layout.merges){
    const inside = m.r0 >= r0 && m.r1 <= r1 && m.c0 >= c0 && m.c1 <= c1, apart = m.r1 < r0 || m.r0 > r1 || m.c1 < c0 || m.c0 > c1;
    if (!inside && !apart) return null;
  }
  return { r0, c0, r1, c1 };
}
const unmergeCandidate = () => layout.merges.find(m => { const ks = cellsOf(m); return ks.length === sel.size && ks.every(k => sel.has(k)); });
function setSize(rows, cols){
  layout.rows = Math.max(1, Math.min(26, rows)); layout.cols = Math.max(1, Math.min(26, cols));
  layout.merges = layout.merges.filter(m => m.r1 < layout.rows && m.c1 < layout.cols); sel.clear(); renderSetup();
}

/* ---------- Placement après chaque scan ---------- */
let current = null, placeId = null, placeSel = null, whatTimer = null, onPlaced = null;
function startBox(b){
  current = b; window.scanMode = 'box';
  $('boxInfo').classList.remove('hidden'); $('miniBox').classList.remove('hidden'); updateInfo();
  window.startRun();
}
async function updateInfo(){
  if (!current) return;
  const n = await counts(); $('boxInfo').textContent = t('boxInfo', { name: current.name, n: n.get(current.id) || 0, t: slotsOf(current.layout).length });
  drawMini();
}
// Plan de la boîte dans le panneau du scan : un point par case, plein si occupée, vide sinon ; la prochaine case libre
// (celle qui sera proposée après le scan) est entourée. Juste pour voir où on en est pendant qu'on tourne la fiole.
async function drawMini(){
  const el = $('miniBox'); if (!current){ el.innerHTML = ''; return; }
  const L = current.layout, occ = await occupancy(), slots = slotsOf(L), next = slots.find(x => !occ.has(x.label));
  const cell = Math.max(5, Math.min(8, Math.floor(72 / Math.max(L.cols, L.rows))));   // petit, en haut à droite du panneau
  const g = document.createElement('div'); g.className = 'mgrid';
  g.style.gridTemplateColumns = `repeat(${L.cols}, ${cell}px)`; g.style.gridTemplateRows = `repeat(${L.rows}, ${cell}px)`;
  for (const x of slots){
    const d = document.createElement('i');
    d.style.gridRow = `${x.r0 + 1} / ${x.r1 + 2}`; d.style.gridColumn = `${x.c0 + 1} / ${x.c1 + 2}`;
    if (occ.has(x.label)) d.className = 'on'; else if (next && x.label === next.label) d.className = 'next';
    if (x.r1 > x.r0 || x.c1 > x.c0) d.classList.add('m');
    g.appendChild(d);
  }
  el.innerHTML = ''; el.appendChild(g);
}
async function occupancy(){
  const map = new Map();
  for (const r of await DB.all()) if (r.box === current.id && r.pos && r.id !== placeId && r.status !== 'consumed'){
    const f = r.fields || {};
    map.set(r.pos, { id: r.id, short: f.marker || '•', long: [f.marker, f.fluor].filter(Boolean).join(' · ') || '?' });
  }
  return map;
}
// ouvre la boîte pour la fiole qu'on vient de scanner ; done() quand elle est placée (ou passée)
async function placeScan(id, done){
  placeId = id; onPlaced = done;
  const occ = await occupancy(), free = slotsOf(current.layout).find(s => !occ.has(s.label));
  placeSel = free ? free.label : null;
  $('boxPlace').classList.remove('hidden'); $('bpBox').textContent = current.name + (current.room ? ' · ' + current.room : '');
  await drawPlace(); showWhat();
  clearInterval(whatTimer); whatTimer = setInterval(showWhat, 1000);   // la lecture de l'étiquette arrive après le scan
}
async function drawPlace(){
  const occ = await occupancy();
  $('bpSel').textContent = placeSel || '—'; $('bpOk').disabled = !placeSel;
  drawGrid($('bpGrid'), current.layout, { occupied: occ, selected: s => s.label === placeSel, onTap: s => { if (!saving){ placeSel = s.label; drawPlace(); } } });
}
async function showWhat(){
  const r = await DB.get(placeId); if (!r) return;
  const f = r.fields || {};
  $('bpWhat').textContent = [f.marker, f.fluor].filter(Boolean).join(' · ') || t('lastReading');
  $('bpWhat2').textContent = [f.cat && 'Cat ' + f.cat, f.lot && 'Lot ' + f.lot].filter(Boolean).join(' · ');
}
// un seul enregistrement à la fois : un double appui sur Confirm rangeait deux fois (la 2e fois ailleurs)
let saving = false;
async function confirmPlace(){
  if (!placeSel || saving || placeId === null) return;
  saving = true;
  try { await doPlace(); } finally { saving = false; }
}
async function doPlace(){
  const occ = await occupancy(), other = occ.get(placeSel);
  if (other && !confirm(t('boxReplace', { s: other.long, p: placeSel }))) return;
  if (other){ const o = await DB.get(other.id); if (o){ o.pos = ''; await DB.put(o); logAct('unplace', o, { box: current.name, pos: placeSel }); } }   // l'ancien anticorps n'a plus de case
  const r = await DB.get(placeId); if (r){ r.box = current.id; r.boxName = current.name; r.pos = placeSel; await DB.put(r); logAct('place', r, { box: current.name, pos: placeSel }); }
  toast(t('boxPlaced', { p: placeSel }));
  closePlace();
}
function closePlace(){
  clearInterval(whatTimer); $('boxPlace').classList.add('hidden'); placeId = null; updateInfo(); renderRegister();
  const d = onPlaced; onPlaced = null; if (d) d();
}

/* ---------- Boutons ---------- */
$('bsCancel').onclick = closeBoxSetup;
$('bsRows').onchange = () => setSize(+$('bsRows').value, layout.cols);
$('bsCols').onchange = () => setSize(layout.rows, +$('bsCols').value);
$('bsSelect').onclick = () => { selMode = !selMode; sel.clear(); renderSetup(); };
$('bsMerge').onclick = () => {
  const m = mergeCandidate(); if (!m) return;
  layout.merges = layout.merges.filter(o => !(o.r0 >= m.r0 && o.r1 <= m.r1 && o.c0 >= m.c0 && o.c1 <= m.c1)); layout.merges.push(m);
  sel.clear(); selMode = false; renderSetup();
};
$('bsUnmerge').onclick = () => { const m = unmergeCandidate(); if (!m) return; layout.merges = layout.merges.filter(o => o !== m); sel.clear(); renderSetup(); };
$('bsSave').onclick = () => {
  const name = $('bsPresetName').value.trim(); if (!name){ $('bsPresetName').focus(); return; }
  const list = store.get('boxPresets', []).filter(p => p.name !== name);
  list.push({ id: 'c' + Date.now(), name, rows: layout.rows, cols: layout.cols, merges: layout.merges });
  store.set('boxPresets', list); layoutName = name; editing = false; toast(t('boxPresetSaved', { s: name })); renderSetup();
};
$('bsStart').onclick = () => {
  const name = $('bsName').value.trim() || t('boxDefault', { n: boxes().length + 1 });
  const room = $('bsRoom').value.trim(); store.set('lastRoom', room); keepRoom(room);
  const b = { id: 'b' + Date.now(), name, room, layout: { rows: layout.rows, cols: layout.cols, merges: layout.merges, preset: layoutName }, created: Date.now() };
  saveBoxes([...boxes(), b]); closeBoxSetup(); startBox(b);
};
$('bpOk').onclick = confirmPlace;
$('bpSkip').onclick = () => { if (!saving && placeId !== null) closePlace(); };
window.addEventListener('resize', () => {
  if (!$('boxSetup').classList.contains('hidden')) renderSetup();
  if (!$('boxPlace').classList.contains('hidden')) drawPlace();
  if (current) drawMini();
});

window.Boxes = {
  openSetup: openBoxSetup, place: placeScan, slotsOf, drawGrid, list: boxes, rooms, fillRooms, setRoom, rename,
  counts,
  get current(){ return current; }, stop(){ current = null; window.scanMode = 'batch'; $('boxInfo').classList.add('hidden'); $('miniBox').classList.add('hidden'); },
  exportData: () => ({ boxes: boxes(), boxPresets: store.get('boxPresets', []) }),
  importData(d){
    if (!d) return;
    const have = new Set(boxes().map(b => b.id)); saveBoxes([...boxes(), ...(d.boxes || []).filter(b => !have.has(b.id))]);
    const hp = new Set(store.get('boxPresets', []).map(p => p.name)); store.set('boxPresets', [...store.get('boxPresets', []), ...(d.boxPresets || []).filter(p => !hp.has(p.name))]);
  }
};
})();
