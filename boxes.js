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
// boîtes visibles (admin en vue d'équipe : celles de cette équipe) ; boxes() reste la liste complète pour les écritures
const vboxes = () => boxes().filter(b => typeof inView !== 'function' || inView(b));
// Pièce où est rangée une boîte (« 2.21 Lung Lab ») : une pièce tapée une fois est gardée dans la liste « rooms »
// (partagée avec l'équipe par la synchronisation) et proposée à tout le monde ensuite, même sans boîte dedans.
const rooms = () => [...new Set([...store.get('rooms', []).map(r => r.name), ...vboxes().map(b => b.room)].map(r => (r || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
// pièces communes à toutes les équipes (v1.49) : tid n'est plus utilisé
function keepRoom(room, tid){
  room = (room || '').trim(); const list = store.get('rooms', []);
  if (room && !list.some(r => r.name.toLowerCase() === room.toLowerCase())) store.set('rooms', [...list, { name: room, created: Date.now() }]);
}
// Nouvelle pièce (v1.46) : toujours par une fenêtre dédiée, jamais en tapant dans un champ (la pièce était enregistrée
// sans que ce soit clair). Une pièce qui existe déjà (casse ignorée) est reprise telle quelle.
async function newRoom(tid){
  const v = await ask({ title: t('nrTitle'), text: t('nrText') }); const name = (v || '').trim(); if (!name) return null;
  const ex = rooms().find(r => r.toLowerCase() === name.toLowerCase());
  if (ex){ toast(t('nrExists', { s: ex })); return ex; }
  keepRoom(name, tid); fillRooms(); if (window.Sync) Sync.log('room-add', name); toast(t('nrAdded', { s: name })); return name;
}
// choix d'une pièce dans un menu (comme le menu ⋯) : pièces existantes, « No room », « + New room… » ; null = rien choisi
async function pickRoom(at, cur, tid){
  const items = rooms().map(r => ({ label: r, value: { r }, on: r === cur }));
  items.push({ label: t('roomNoneItem'), value: { r: '' }, on: !cur }, { label: '+ ' + t('nrItem'), value: 'new' });
  const c = await ctxMenu(at, items); if (c == null) return null;
  return c === 'new' ? newRoom(tid) : c.r;
}
// bouton qui montre la pièce choisie (épingle, nom ou « Choose a room… », ▾)
function paintRoomBtn(btn, v){ btn.innerHTML = ICON.room + '<span></span><i>▾</i>'; btn.querySelector('span').textContent = v || t('roomChoose'); btn.classList.toggle('empty', !v); }
function bindRoomBtn(btn, inp, tidFn){
  paintRoomBtn(btn, inp.value);
  btn.onclick = async () => { const r = btn.getBoundingClientRect(), v = await pickRoom({ x: r.left, y: r.bottom + 2 }, inp.value, tidFn && tidFn()); if (v != null){ inp.value = v; paintRoomBtn(btn, v); } };
}
function fillRooms(){ const dl = $('roomList'); dl.innerHTML = ''; for (const r of rooms()){ const o = document.createElement('option'); o.value = r; dl.appendChild(o); } }
// renommer une boîte : chaque fiole garde aussi le nom de sa boîte (boxName, pour le CSV et la fiche) : mis à jour
async function rename(id, name){
  const bs = boxes(), b = bs.find(x => x.id === id); if (!b || !name || b.name === name) return;
  const old = b.name; b.name = name; saveBoxes(bs); if (current && current.id === id) current.name = name;
  for (const r of await DB.all()) if (r.box === id && r.boxName !== name){ r.boxName = name; await DB.put(r); }
  if (window.Sync) Sync.log('boxrename', name, { from: old });
}
// couleur d'une boîte (v1.64) : '' = aucune (la carte reste blanche)
function setColor(id, color){
  const bs = boxes(), b = bs.find(x => x.id === id); if (!b || (b.color || '') === (color || '')) return;
  if (color) b.color = color; else delete b.color; saveBoxes(bs); if (current && current.id === id) current.color = color;
  if (window.Sync) Sync.log('boxcolor', b.name, { color: color || 'none' });
}
function setRoom(id, room){
  const bs = boxes(), b = bs.find(x => x.id === id); if (!b) return;
  room = room.trim(); if ((b.room || '') === room) return;
  keepRoom(b.room);   // v1.49 : la pièce quittée reste dans la liste même vide
  b.room = room; saveBoxes(bs); keepRoom(room, window.Sync && Sync.tidOf(b)); if (current && current.id === id) current.room = room;
  if (window.Sync) Sync.log('boxroom', b.name, { room });
  fillRooms();
}

/* ---------- Grille (aperçu, édition, placement) ----------
   La plus grande possible dans son conteneur ; numéros de colonnes en haut, lettres de lignes à gauche. */
// Fiole = petite étiquette (v0.88, maquette C) : marqueur en grand, bande du bas à la couleur du laser de son fluorochrome
// (fluorochrome · canal du pic, table Aurora 5L), point d'état en haut à gauche ; fiole à traiter (à vérifier, ratée,
// checklist) entourée de sa couleur. data-l = laser (filtre de la légende).
const laserKey = fl => { const p = fl && typeof fluoInfo === 'function' ? fluoInfo(fl) : null; return p && p.peak ? (String(p.peak).match(/^[A-Z]+/) || [''])[0] : ''; };
function drawGrid(el, L, opt = {}){
  const box = el.getBoundingClientRect(), hdr = .6, gap = 4;
  const cell = Math.max(14, Math.floor(Math.min((box.width - gap * L.cols) / (L.cols + hdr), (box.height - gap * L.rows) / (L.rows + hdr))));
  el.innerHTML = '';
  const g = document.createElement('div'); g.className = 'bgrid';
  g.style.gridTemplateColumns = `${Math.round(cell * hdr)}px repeat(${L.cols}, ${cell}px)`;
  g.style.gridTemplateRows = `${Math.round(cell * hdr)}px repeat(${L.rows}, ${cell}px)`;
  g.style.fontSize = Math.max(9, Math.min(15, cell * .28)) + 'px'; g.style.gap = gap + 'px';
  g.appendChild(document.createElement('i'));
  for (let c = 0; c < L.cols; c++){ const h = document.createElement('b'); h.textContent = c + 1; g.appendChild(h); }
  for (let r = 0; r < L.rows; r++){ const h = document.createElement('b'); h.textContent = rowName(r); h.style.gridRow = r + 2; h.style.gridColumn = 1; g.appendChild(h); }
  for (const s of slotsOf(L)){
    const b = document.createElement('button'); b.type = 'button'; b.className = 'slot'; b.dataset.pos = s.label;
    b.style.gridRow = `${s.r0 + 2} / ${s.r1 + 3}`; b.style.gridColumn = `${s.c0 + 2} / ${s.c1 + 3}`;
    const occ = opt.occupied && opt.occupied.get(s.label);
    // nom de la fiole sur plusieurs lignes s'il ne tient pas (v1.14) : <span> centre, <em> coupe aux mots, 3 lignes au plus
    b.innerHTML = occ ? '<span><em></em></span>' : '<span></span>'; (b.querySelector('em') || b.querySelector('span')).textContent = occ ? occ.short : (cell >= 34 ? s.label : '');
    if (occ){
      const lk = laserKey(occ.sub); b.classList.add('occ', 'l-' + (lk || 'none')); b.dataset.l = lk;
      const x = document.createElement('small'); x.className = 'fl';   // bande du laser (une simple couleur si la case est petite)
      const w = cell * (s.c1 - s.c0 + 1), h = cell * (s.r1 - s.r0 + 1);   // taille réelle (case fusionnée)
      if (w >= 30 && h >= 30){ const pk = typeof peakOf === 'function' ? peakOf(occ.sub) : ''; x.textContent = occ.sub ? occ.sub + (pk && w >= 56 ? ' · ' + pk : '') : '—'; }
      b.appendChild(x);
      // nom : autant de lignes que la case en contient (3 au plus) ; un nom long est écrit un peu plus petit
      const fs = Math.max(9, Math.min(15, cell * .28)), em = b.querySelector('em'), long = (occ.short || '').length * fs * .62 > w - 6;
      const k = long ? .85 : 1, band = w >= 30 && h >= 30 ? fs * .72 * 1.4 + 4 : 7;
      em.style.fontSize = k + 'em'; em.style.webkitLineClamp = Math.max(1, Math.min(3, Math.floor((h - 6 - band) / (fs * k * 1.12))));
    }
    if (occ && occ.dot){ const d = document.createElement('i'); d.className = 'dot ' + occ.dot; b.appendChild(d); b.classList.add('st-' + occ.dot); }
    if (s.r1 > s.r0 || s.c1 > s.c0) b.classList.add('merged');
    if (opt.selected && opt.selected(s)) b.classList.add('sel');
    if (opt.blocked && opt.blocked(s)) b.classList.add('blocked');   // déplacement : case prise, impossible d'y poser
    b.title = s.label + (occ ? ' · ' + occ.long : '');
    // appui long (téléphone) ou clic droit (ordinateur) : opt.onHold ; l'appui simple qui suit un appui long est ignoré
    let held = false, timer = null;
    if (opt.onTap) b.onclick = () => { if (held){ held = false; return; } opt.onTap(s); };
    if (opt.onHold){
      // la position du clic ou du doigt est transmise : le menu s'ouvre là (v0.99)
      b.oncontextmenu = e => { e.preventDefault(); if (!held) opt.onHold(s, { x: e.clientX, y: e.clientY }); };
      b.onpointerdown = e => { if (e.pointerType === 'mouse') return; held = false; clearTimeout(timer); const at = { x: e.clientX, y: e.clientY }; timer = setTimeout(() => { held = true; navigator.vibrate && navigator.vibrate(30); opt.onHold(s, at); }, 500); };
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
// onCreate : créer la boîte seulement (pas de scan), pour « Swap box » ; la boîte va à l'équipe en cours
let createCb = null;
async function openBoxSetup(opts = {}){
  createCb = opts.onCreate || null;
  editing = false; selMode = false; sel.clear();
  usePreset(presets()[0]);
  $('bsName').value = t('boxDefault', { n: boxes().length + 1 });
  fillRooms(); $('bsRoom').value = store.get('lastRoom', ''); bindRoomBtn($('bsRoomBtn'), $('bsRoom'), () => window.Sync && Sync.all ? $('bsTeam').value : '');
  // équipe : celle de la personne, sans choix ; l'admin choisit (l'équipe Admin n'a pas d'inventaire)
  const admin = !!(window.Sync && Sync.all); $('bsTeamRow').classList.toggle('hidden', !admin);
  if (admin){
    try { await Sync.loadTeams(); } catch (e){}
    const sel = $('bsTeam'); sel.innerHTML = `<option value="">${t('boxTeamPick')}</option>`;
    for (const tm of Sync.teams.filter(x => !x.is_admin)){ const o = document.createElement('option'); o.value = tm.id; o.textContent = tm.name; sel.appendChild(o); }
    sel.value = opts.team && Sync.teams.some(x => x.id === opts.team) ? opts.team : '';   // « + » d'une équipe (admin) : pré-rempli, modifiable
  }
  // boîtes commencées
  const list = $('bsBoxes'), n = await counts(); list.innerHTML = '';
  const bs = vboxes().slice().reverse();
  $('bsContinue').classList.toggle('hidden', !bs.length || !!createCb);
  $('bsStart').textContent = t(createCb ? 'boxCreate' : 'boxStart');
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
// pbox : boîte choisie depuis la fiche d'une fiole hors boîte (v1.05), à la place de la boîte du Box scan
let pbox = null;
const P = () => pbox || current;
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
  const L = current.layout, occ = await occupancy(), slots = slotsOf(L), next = nextFree(occ);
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
  const B = P(); for (const r of await DB.all()) if (r.box === B.id && r.pos && r.id !== placeId && r.status !== 'consumed'){
    const f = r.fields || {};
    map.set(r.pos, { id: r.id, short: f.marker || '•', sub: f.fluor || '', long: [f.marker, f.fluor].filter(Boolean).join(' · ') || '?' });
  }
  return map;
}
// ouvre la boîte pour la fiole qu'on vient de scanner ; done() quand elle est placée (ou passée)
// case proposée : celle à droite de la dernière fiole rangée dans cette boîte, puis la ligne suivante depuis le début
// (ordre de lecture) ; la première case libre à partir de là, en faisant le tour si besoin (v0.56)
function nextFree(occ){
  const B = P(), slots = slotsOf(B.layout), last = (store.get('lastPos', {}) || {})[B.id], i0 = slots.findIndex(x => x.label === last) + 1;
  for (let k = 0; k < slots.length; k++){ const x = slots[(i0 + k) % slots.length]; if (!occ.has(x.label)) return x; }
  return null;
}
async function placeScan(id, done){
  placeId = id; onPlaced = done;
  const occ = await occupancy(), free = nextFree(occ);
  placeSel = free ? free.label : null;
  $('boxPlace').classList.remove('hidden'); $('bpBox').textContent = P().name + (P().room ? ' · ' + P().room : '');
  $('bpSkip').textContent = t(pbox ? 'cancel' : 'boxSkip');
  await drawPlace(); showWhat();
  clearInterval(whatTimer); whatTimer = setInterval(showWhat, 1000);   // la lecture de l'étiquette arrive après le scan
}
async function drawPlace(){
  const occ = await occupancy();
  $('bpSel').textContent = placeSel || '—'; $('bpOk').disabled = !placeSel;
  drawGrid($('bpGrid'), P().layout, { occupied: occ, selected: s => s.label === placeSel, onTap: s => { if (!saving){ placeSel = s.label; drawPlace(); } } });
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
  const B = P();
  if (other){ const o = await DB.get(other.id); if (o){ o.pos = ''; await DB.put(o); logAct('unplace', o, { box: B.name, pos: placeSel }); } }   // l'ancien anticorps n'a plus de case
  const r = await DB.get(placeId); if (r){ r.box = B.id; r.boxName = B.name; r.pos = placeSel; if (window.Sync) Sync.retag(r, B.team_id); await DB.put(r); logAct('place', r, { box: B.name, pos: placeSel }); }
  store.set('lastPos', { ...(store.get('lastPos', {}) || {}), [B.id]: placeSel });
  toast(t('boxPlaced', { p: placeSel }));
  if (placedOk){ placedOk(); placedOk = null; }
  closePlace();
}
function closePlace(){
  clearInterval(whatTimer); $('boxPlace').classList.add('hidden'); placeId = null; pbox = null; updateInfo(); renderRegister();
  const d = onPlaced; onPlaced = null; placedOk = null; if (d) d();
}

/* ---------- Boutons ---------- */
$('bsCancel').onclick = () => { createCb = null; closeBoxSetup(); };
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
$('bsStart').onclick = async () => {
  // admin : la boîte appartient à l'équipe choisie (obligatoire), sans changer ce qu'il voit
  let teamId = '';
  if (window.Sync && Sync.all){ teamId = $('bsTeam').value; if (!teamId){ toast(t('boxTeamNeed')); $('bsTeam').focus(); return; } }
  else if (typeof viewAs === 'function' && viewAs()) teamId = viewAs();   // vue d'équipe : la boîte va à cette équipe
  const name = $('bsName').value.trim() || t('boxDefault', { n: boxes().length + 1 });
  const room = $('bsRoom').value.trim(); store.set('lastRoom', room); keepRoom(room, teamId);
  const b = { id: 'b' + Date.now(), name, room, ...(teamId ? { team_id: teamId } : {}), layout: { rows: layout.rows, cols: layout.cols, merges: layout.merges, preset: layoutName }, created: Date.now() };
  saveBoxes([...boxes(), b]); closeBoxSetup();
  if (createCb){ const cb = createCb; createCb = null; cb(b); return; }
  startBox(b);
};
$('bpOk').onclick = confirmPlace;
$('bpSkip').onclick = () => { if (!saving && placeId !== null) closePlace(); };
window.addEventListener('resize', () => {
  if (!$('boxSetup').classList.contains('hidden')) renderSetup();
  if (!$('boxPlace').classList.contains('hidden')) drawPlace();
  if (current) drawMini();
});

/* ---------- Changer de boîte (« Swap box ») ----------
   Deux boîtes côte à côte : « From… » (d'où on prend) et « To… » (une boîte existante, ou une nouvelle créée avec la
   fenêtre habituelle). Un appui sur une fiole la sélectionne (dans l'une ou l'autre boîte), un appui sur une case vide
   l'y range ; on peut en déplacer autant qu'on veut, dans les deux sens. */
let swFrom = null, swTo = null, swSel = null, swBusy = false, swHist = [], swAt = 0;   // swHist : déplacements, pour ↶ ↷
// from : boîte déjà choisie en « From… » (celle ouverte dans l'inventaire), modifiable comme les autres
// v0.98 : la page à deux boîtes sert au déplacement d'UNE fiole vers une autre boîte (« Change box… » du mode
// déplacement). mv = { id, pos, orig, done, onEnd } : « From… » = boîte d'origine (fixe), « To… » à choisir ; cases
// prises grisées ; un appui sur une case libre y range la fiole ; Cancel la remet à sa place d'origine, Done ferme.
let swMove = null;
function openSwap(from, mv){
  swFrom = from && boxes().some(b => b.id === from) ? from : null; swTo = null; swHist = []; swAt = 0;
  swMove = mv || null; swSel = mv ? { id: mv.id, box: from, pos: mv.pos } : null;
  $('swapPage').classList.toggle('moving', !!mv); $('swapPage').classList.remove('hidden'); drawSwap();
}
function closeSwap(){ $('swapPage').classList.add('hidden'); swSel = null; const end = swMove && swMove.onEnd; swMove = null; if (end) end(); else renderRegister(); }
// v1.00 : déplacement → la page se ferme dès que la fiole est rangée dans la boîte d'arrivée (mv.onPlaced), et
// l'inventaire ouvre cette boîte ; Cancel ferme sans rien ranger
$('swCancel').onclick = () => closeSwap();
$('swDone').onclick = () => closeSwap();
/* Ranger une fiole hors boîte depuis sa fiche (v1.05) : on choisit la boîte dans la liste (par pièce, avec le nombre de
   fioles), puis la case sur sa grille, comme au Box scan (case libre suivante proposée). « + Nouvelle boîte » en crée
   une. done(true) une fois rangée, done(false) si annulé. */
async function placeIn(id, done){
  const bs = vboxes().sort((a, b) => (a.room || '').localeCompare(b.room || '', undefined, { sensitivity: 'base' }) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })), n = await counts();
  const opts = bs.map(b => ({ label: `${b.name}${b.room ? ' · ' + b.room : ''} (${n.get(b.id) || 0}/${slotsOf(b.layout).length})`, value: b.id }));
  opts.unshift({ label: t('swNew'), value: '+new', primary: true });
  const v = await choose({ title: t('plBoxT'), options: opts }); if (!v){ done && done(false); return; }
  const go = b => { let ok = false; pbox = b; placedOk = () => { ok = true; }; placeScan(id, () => done && done(ok)); };
  if (v === '+new'){ openBoxSetup({ onCreate: b => go(boxes().find(x => x.id === b.id) || b) }); return; }
  go(bs.find(b => b.id === v));
}
let placedOk = null;
async function pickBox(which){
  if (swMove && which === 'from') return;   // déplacement : la boîte d'origine ne change pas
  const bs = vboxes().filter(b => b.id !== (which === 'from' ? swTo : swFrom)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })), n = await counts();
  const opts = bs.map(b => ({ label: `${b.name}${b.room ? ' · ' + b.room : ''} (${n.get(b.id) || 0})`, value: b.id }));
  if (which === 'to') opts.unshift({ label: t('swNew'), value: '+new', primary: true });
  const v = await choose({ title: t(which === 'from' ? 'swFromT' : 'swToT'), options: opts }); if (!v) return;
  if (v === '+new'){ openBoxSetup({ onCreate: b => { swTo = b.id; drawSwap(); } }); return; }
  if (which === 'from') swFrom = v; else swTo = v;
  if (!swMove) swSel = null; drawSwap();
}
async function drawSwap(){
  const recs = (await DB.all()).filter(r => r.status !== 'consumed' && !r.partial && r.box && r.pos), bs = boxes();
  for (const [which, id] of [['from', swFrom], ['to', swTo]]){
    const b = bs.find(x => x.id === id), btn = $(which === 'from' ? 'swFrom' : 'swTo'), g = $(which === 'from' ? 'swFromGrid' : 'swToGrid');
    btn.textContent = b ? `${t(which === 'from' ? 'swFromL' : 'swToL')} ${b.name}${b.room ? ' · ' + b.room : ''}` : t(which === 'from' ? 'swFromT' : 'swToT');
    btn.classList.toggle('primary', !b);
    g.classList.toggle('empty', !b); g.innerHTML = '';
    if (!b) continue;
    const occ = new Map(), byPos = new Map();
    for (const r of recs) if (r.box === b.id){ const f = r.fields || {}; occ.set(r.pos, { id: r.id, short: f.marker || '•', sub: f.fluor || '', long: [f.marker, f.fluor].filter(Boolean).join(' · ') || '?', dot: Inventory.dotOf(r) }); byPos.set(r.pos, r); }
    drawGrid(g, b.layout, { occupied: occ, selected: s => !!swSel && swSel.box === b.id && swSel.pos === s.label, onTap: s => swapTap(b, s.label, byPos),
      blocked: s => !!swMove && !swMove.done && occ.has(s.label) && !(swSel && swSel.box === b.id && swSel.pos === s.label) });
  }
  const r = swSel && recs.find(x => x.id === swSel.id), f = r ? r.fields || {} : {};
  $('swUndo').disabled = swAt === 0; $('swRedo').disabled = swAt >= swHist.length;
  const nm = [f.marker, f.fluor].filter(Boolean).join(' · ') || '?';
  $('swInfo').textContent = swMove ? (swMove.done ? t('mvDone', { s: nm, p: `${(bs.find(x => x.id === swSel.box) || {}).name || ''} ${swSel.pos}` }) : !swTo ? t('mvPickTo', { s: nm }) : t('mvPick', { s: nm }))
    : !swFrom || !swTo ? t('swHelp0') : r ? t('swHelpSel', { s: nm, p: swSel.pos }) : t('swHelp1');
}
async function swapTap(b, label, byPos){
  if (swBusy) return;
  const r = byPos.get(label);
  if (swMove){   // une seule fiole : case libre → elle y va ; case prise → refusé
    if (swMove.done || (r && r.id === swMove.id)) return;
    if (r){ toast(t('mvTaken', { p: label })); return; }
    swBusy = true;
    let ok = false;
    const x = await DB.get(swMove.id), a = x ? { box: x.box, boxName: x.boxName, pos: x.pos } : null, to = { box: b.id, boxName: b.name, pos: label };
    try { ok = !!a && await place(swMove.id, to); } finally { swBusy = false; }
    if (!ok) return drawSwap();
    const mv = swMove; swMove = null; $('swapPage').classList.add('hidden'); swSel = null;
    if (mv.onPlaced) mv.onPlaced({ id: mv.id, a, b: to });
    return;
  }
  if (r){ swSel = { id: r.id, box: b.id, pos: label }; return drawSwap(); }
  if (!swSel) return;
  swBusy = true;
  try {
    const x = await DB.get(swSel.id); if (!x) return;
    const a = { box: x.box, boxName: x.boxName, pos: x.pos }, to = { box: b.id, boxName: b.name, pos: label };
    if (!(await place(x.id, to))) return;
    swHist = swHist.slice(0, swAt); swHist.push({ id: x.id, a, b: to }); swAt = swHist.length;
    swSel = { id: x.id, box: b.id, pos: label };   // reste sélectionnée : on peut la reposer ailleurs
  } finally { swBusy = false; }
  drawSwap();
}
// range une fiole à un endroit (boîte + case) ; refusé si la case a été prise entre-temps
async function place(id, at){
  const x = await DB.get(id); if (!x) return false;
  const taken = (await DB.all()).some(r => r.id !== id && r.box === at.box && r.pos === at.pos && r.status !== 'consumed');
  if (taken){ toast(t('swTaken', { p: at.pos })); return false; }
  const fromBox = x.boxName || '', fromPos = x.pos || '', b = boxes().find(y => y.id === at.box) || {};
  const tFrom = window.Sync ? Sync.tidOf(x) : '';
  x.box = at.box; x.boxName = at.boxName; x.pos = at.pos;
  if (window.Sync) Sync.retag(x, b.team_id);   // admin : boîte d'une autre équipe → la fiole change d'équipe
  await DB.put(x);
  const det = { fromBox, fromPos, toBox: at.boxName, toPos: at.pos };
  if (window.Sync && Sync.all && tFrom !== Sync.tidOf(x)){ const n = id => (Sync.teams.find(y => y.id === id) || {}).name || id; det.fromTeam = n(tFrom); det.toTeam = n(Sync.tidOf(x)); }
  logAct('move', x, det);
  return true;
}
async function swStep(dir){
  if (swBusy) return;
  const h = dir < 0 ? swHist[swAt - 1] : swHist[swAt]; if (!h) return;
  swBusy = true;
  try { if (await place(h.id, dir < 0 ? h.a : h.b)){ swAt += dir; swSel = { id: h.id, ...(dir < 0 ? h.a : h.b) }; } }
  finally { swBusy = false; }
  drawSwap();
}
$('swUndo').onclick = () => swStep(-1);
$('swRedo').onclick = () => swStep(1);
$('swFrom').onclick = () => pickBox('from');
$('swTo').onclick = () => pickBox('to');
$('swClose').onclick = closeSwap;
window.addEventListener('resize', () => { if (!$('swapPage').classList.contains('hidden')) drawSwap(); });

/* ---------- Fusionner / séparer des cases d'une boîte existante (v0.77) ----------
   cells : cases choisies (« r,c »). Elles doivent former un rectangle plein ; les fusions déjà dans ce rectangle y sont
   absorbées, une fusion qui en dépasse empêche l'opération. Au plus une fiole dans le rectangle : elle prend la nouvelle
   case. Séparer : la fiole d'une case fusionnée va dans sa case en haut à gauche. */
function setLayout(id, layout){ saveBoxes(boxes().map(b => b.id === id ? { ...b, layout } : b)); if (current && current.id === id) current.layout = layout; }
async function mergeCells(id, cells){
  const b = boxes().find(x => x.id === id); if (!b) return { err: 'mgNone' };
  const pts = [...cells].map(k => k.split(',').map(Number)); if (pts.length < 2) return { err: 'mgTwo' };
  const r0 = Math.min(...pts.map(p => p[0])), r1 = Math.max(...pts.map(p => p[0])), c0 = Math.min(...pts.map(p => p[1])), c1 = Math.max(...pts.map(p => p[1]));
  if ((r1 - r0 + 1) * (c1 - c0 + 1) !== cells.size) return { err: 'mgRect' };
  const L = b.layout, inside = m => m.r0 >= r0 && m.r1 <= r1 && m.c0 >= c0 && m.c1 <= c1, touch = m => !(m.r1 < r0 || m.r0 > r1 || m.c1 < c0 || m.c0 > c1);
  if (L.merges.some(m => touch(m) && !inside(m))) return { err: 'mgOverlap' };
  const old = slotsOf(L).filter(x => x.r0 >= r0 && x.r1 <= r1 && x.c0 >= c0 && x.c1 <= c1).map(x => x.label);
  const vials = (await DB.all()).filter(r => r.box === id && r.pos && old.includes(r.pos) && r.status !== 'consumed');
  if (vials.length > 1) return { err: 'mgVials', n: vials.length };
  const nm = { r0, c0, r1, c1 }, layout = { ...L, merges: [...L.merges.filter(m => !inside(m)), nm] };
  setLayout(id, layout);
  const label = labelOf(nm);
  for (const r of vials){ const was = r.pos; r.pos = label; await DB.put(r); logAct('move', r, { fromBox: b.name, fromPos: was, toBox: b.name, toPos: label }); }
  if (window.Sync) Sync.log('box-merge', b.name, { slot: label });
  return { label };
}
async function unmergeSlot(id, label){
  const b = boxes().find(x => x.id === id); if (!b) return;
  const m = b.layout.merges.find(x => labelOf(x) === label); if (!m) return;
  setLayout(id, { ...b.layout, merges: b.layout.merges.filter(x => x !== m) });
  const tl = cellLabel(m.r0, m.c0);
  for (const r of (await DB.all()).filter(r => r.box === id && r.pos === label)){ r.pos = tl; await DB.put(r); logAct('move', r, { fromBox: b.name, fromPos: label, toBox: b.name, toPos: tl }); }
  if (window.Sync) Sync.log('box-unmerge', b.name, { slot: label });
}

window.Boxes = { setColor,
  openSetup: openBoxSetup, openSwap, placeAt: place, placeIn, mergeCells, unmergeSlot, place: placeScan, slotsOf, drawGrid, list: vboxes, rooms, fillRooms, setRoom, rename, newRoom, pickRoom, bindRoomBtn,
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
