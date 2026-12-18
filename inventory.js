/* Inventaire : boîtes à parcourir dans le registre, fioles consommées, rappels de stock.
   - Un anticorps = un n° de catalogue (sans catalogue : marqueur + fluorochrome + fabricant). Ses fioles en stock sont
     les scans de même clé qui ne sont pas consommés (`status !== 'consumed'`).
   - Consommer une fiole : elle passe au registre Consumed avec sa date et son ancienne place (`prevBox`, `prevPos`) ;
     sa case redevient libre. Soit en la scannant (mode Consumed : l'app montre toutes les fioles en stock de cet
     anticorps, on touche celle qu'on vient de finir), soit depuis la grille d'une boîte, soit depuis sa fiche.
   - Rappel : « préviens-moi quand il reste X fioles ou moins » ; la cloche de l'accueil porte un « ! » tant qu'un
     anticorps est sous son seuil (elle s'éteint quand on rescanne une fiole ou qu'on supprime le rappel).
   Utilise les fonctions de index.html ($, t, store, DB, toast, openScan, renderRegister…) et de boxes.js. */
(function(){
'use strict';
const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
// clé d'un anticorps : catalogue, ou à défaut marqueur + fluorochrome + fabricant
const keyOf = r => { const f = r.fields || {}; return f.cat ? 'cat:' + norm(f.cat).replace(/[^a-z0-9]/g, '') : (f.marker || f.fluor) ? 'mf:' + [f.marker, f.fluor, f.maker].map(norm).join('|') : ''; };
const nameOf = r => { const f = r.fields || {}; return [f.marker, f.fluor].filter(Boolean).join(' · ') || (f.cat ? 'Cat ' + f.cat : '?'); };
const inStock = r => r.status !== 'consumed' && !r.partial;
const place = r => r.pos ? `${r.boxName || ''} ${r.pos}`.trim() : '';

async function consume(id, quiet){
  const r = await DB.get(id); if (!r) return;
  r.status = 'consumed'; r.consumedAt = Date.now(); r.prevBox = r.pos ? r.boxName || '' : ''; r.prevPos = r.pos || ''; r.box = ''; r.pos = '';
  await DB.put(r); logAct('consume', r, r.prevPos ? { from: `${r.prevBox} ${r.prevPos}` } : {});
  if (!quiet){ toast(t('consumedDone', { s: nameOf(r) })); renderRegister(); refreshBell(); }
}
async function restore(id){
  const r = await DB.get(id); if (!r) return;
  r.status = 'stock'; r.consumedAt = null; await DB.put(r); logAct('restore', r); toast(t('restoredStock', { s: nameOf(r) })); renderRegister(); refreshBell();
}

/* ---------- Registre : onglets ---------- */
let tab = 'scans', openBox = null;
function setTab(v){ tab = v; openBox = null; if (v === 'cite' && window.Citations) Citations.home(); markTab(v); renderRegister(); }
// onglet actif (v0.84 : onglets en haut de la liste, classe « on »)
function markTab(v){ document.querySelectorAll('.rp-tabs [data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === v); b.setAttribute('aria-selected', b.dataset.tab === v); }); }
document.querySelectorAll('.rp-tabs [data-tab]').forEach(b => b.onclick = () => setTab(b.dataset.tab));

// rendu des onglets Boxes et Consumed dans la liste du registre ; renvoie false pour l'onglet Scans (rendu par index.html)
async function renderTab(list, recs){
  const nTodo = recs.filter(r => r.todo && r.status !== 'consumed').length, tb = document.querySelector('.rp-tabs [data-tab="todo"]');
  if (tb) tb.textContent = t('tabTodo') + (nTodo ? ` (${nTodo})` : '');
  if (!(tab === 'boxes' && openBox)){ moveSel = null; $('movePad').classList.add('hidden'); }
  if (tab === 'boxes') return renderBoxes(list, recs), true;
  if (tab === 'consumed') return renderConsumed(list, recs), true;
  if (tab === 'todo') return renderTodo(list, recs), true;
  if (tab === 'cite' && window.Citations) return Citations.render(list, recs), true;   // listes de citation (citations.js, v1.07)
  return false;
}
// icon : 'box' (boîtes) ou 'pen' (fiole sans image)
function row(list, title, l2, l3, onClick, img, icon = 'pen'){
  const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.className = 'rrow';
  b.innerHTML = (img ? '<img alt="" loading="lazy">' : `<i class="noimg ${icon}" aria-hidden="true">${ICON[icon]}</i>`) + '<div><b></b><span class="l2"></span><span class="l3"></span></div>';
  if (img) b.querySelector('img').replaceWith(thumbImg(img));   // vignette gardée d'un affichage à l'autre (v1.03)
  b.querySelector('b').textContent = title; b.querySelector('.l2').textContent = l2; b.querySelector('.l3').textContent = l3;
  b.onclick = onClick; li.appendChild(b); list.appendChild(li); return b;
}
// Pièces (v1.38) : une couleur pastel par pièce, tirée de son nom (la même partout et sur tous les appareils), un
// en-tête par pièce dans l'onglet Boxes, et un filtre « toutes les pièces / une pièce » gardé sur l'appareil.
// couleurs des boîtes (v1.64 ; v1.71 : 12 pastels bien distincts, tour du cercle des couleurs, aucun proche du bleu du fond)
const BOX_COL = ['#F9D3D0', '#FBDDBF', '#FDF0B5', '#E4F1BF', '#C8EBCF', '#BDE7E1', '#CCD6F7', '#DED0F6', '#F3CCEA', '#EBDCC6', '#D5E3CF', '#D9DEE6'];
const ROOM_COL = ['#F7E39A', '#C8E6B5', '#BFD9F2', '#F5C6D6', '#D9CCF2', '#F7CFA8', '#B9E2D8', '#F2B8B5', '#E0E5A6', '#E8D7BE'];   // 10 pastels bien distincts
const roomOf = b => (b.room || '').trim();
const roomHash = r => { let h = 2166136261; for (const c of r.toLowerCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % ROOM_COL.length; };
// chaque pièce prend la couleur tirée de son nom ; si elle est déjà prise par une autre pièce, la suivante libre
// (pièces parcourues par ordre alphabétique : le résultat ne dépend que de la liste des pièces)
let roomMap = { key: '', map: new Map() };
// couleur un peu plus foncée (v1.72) : chaque composante multipliée par k
function shade(hex, k){ const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex; const n = parseInt(m[1], 16); return '#' + [16, 8, 0].map(s => Math.round(((n >> s) & 255) * k).toString(16).padStart(2, '0')).join(''); }
function roomCol(r){
  if (!r) return '#E7EAED';
  const all = [...new Set([...Boxes.rooms(), r].map(x => x.toLowerCase()))].sort(), key = all.join('\n');
  if (roomMap.key !== key){
    const map = new Map(), used = new Set();
    for (const x of all){ let i = roomHash(x); for (let k = 0; k < ROOM_COL.length && used.has(i); k++) i = (i + 1) % ROOM_COL.length; used.add(i); map.set(x, ROOM_COL[i]); }
    roomMap = { key, map };
  }
  return roomMap.map.get(r.toLowerCase());
}
const roomSort = (a, b) => !a ? (b ? 1 : 0) : !b ? -1 : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const NOROOM = '\u0000';   // valeur du filtre pour « pas de pièce »
// filtre en cours (null = toutes les pièces) ; une pièce qui n'a plus de boîte remet « toutes »
function roomFilter(bs){
  const f = store.get('roomFilter', null);
  if (f == null) return null;
  return bs.some(b => (roomOf(b) || NOROOM) === f) || Boxes.rooms().includes(f) ? f : null;   // v1.46 : une pièce sans boîte reste choisissable
}
const roomPass = (b, f) => f == null || (roomOf(b) || NOROOM) === f;
// boîtes groupées par pièce (pièces par ordre alphabétique, « pas de pièce » en dernier), chaque groupe par nom
function byRoom(bs){
  const g = new Map(); for (const b of bs){ const r = roomOf(b); if (!g.has(r)) g.set(r, []); g.get(r).push(b); }
  return [...g.keys()].sort(roomSort).map(r => [r, g.get(r).sort(byName)]);
}
function roomHead(list, room, n, sub){
  const li = document.createElement('li'); li.className = 'roomhead' + (sub ? ' sub' : '');
  li.innerHTML = '<i class="rsw"></i><span class="ric"></span><b></b><em></em>';
  li.querySelector('.rsw').style.background = roomCol(room); li.querySelector('.ric').innerHTML = ICON.room;
  li.querySelector('b').textContent = room || t('roomNone'); li.querySelector('em').textContent = t(n === 1 ? 'roomBox1' : 'roomBoxes', { n });
  list.appendChild(li);
}
// barre de filtre : « Toutes les pièces » puis une puce par pièce (pastille de couleur, nombre de boîtes)
function roomBar(list, bs, f){
  const li = document.createElement('li'); li.className = 'roomfilter';
  const lab = document.createElement('span'); lab.className = 'rflab'; lab.innerHTML = ICON.room + '<span></span>'; lab.lastChild.textContent = t('rfLabel'); li.appendChild(lab);
  const chip = (txt, val, n, col) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rfchip' + (val === f ? ' on' : '');
    b.innerHTML = (col ? '<i class="rsw"></i>' : '') + '<span></span><em></em>';
    if (col) b.querySelector('.rsw').style.background = col;
    b.querySelector('span').textContent = txt; b.querySelector('em').textContent = n;
    b.onclick = () => { store.set('roomFilter', val); renderRegister(); };
    li.appendChild(b);
  };
  chip(t('rfAll'), null, bs.length);
  for (const [r, arr] of byRoom(bs)) chip(r || t('roomNone'), r || NOROOM, arr.length, roomCol(r));
  // pièces sans boîte (créées avec le « + », ou vidées) : puce à 0
  for (const r of Boxes.rooms()) if (!bs.some(b => roomOf(b) === r)) chip(r, r, 0, roomCol(r));
  // « + » : nouvelle pièce, dans une fenêtre dédiée (v1.46)
  const add = document.createElement('button'); add.type = 'button'; add.className = 'rfadd'; add.innerHTML = ICON.plus; add.title = t('nrTitle'); add.setAttribute('aria-label', t('nrTitle'));
  add.onclick = async () => { const r = await Boxes.newRoom(); if (r){ store.set('roomFilter', r); renderRegister(); } };
  li.appendChild(add);
  list.appendChild(li);
}
// Admin : sa copie locale contient toutes les équipes (sync.js, v0.64) ; les boîtes sont rangées par équipe.
let teamsAsked = false;
async function renderBoxes(list, recs){
  const bs = Boxes.list(), admin = !!(window.Sync && Sync.all);
  if (openBox){ const b = bs.find(x => x.id === openBox); if (b) return renderBox(list, recs, b); openBox = null; }
  const n = new Map(); for (const r of recs) if (inStock(r) && r.box && r.pos) n.set(r.box, (n.get(r.box) || 0) + 1);
  const low = lowBoxes(recs);
  const boxRow = b => {
    const L = b.layout, k = n.get(b.id) || 0, tot = Boxes.slotsOf(L).length;
    const el = row(list, b.name, t('boxFill', { n: k, t: tot }), [b.room || t('roomNone'), L.preset || L.rows + ' × ' + L.cols].join(' · '), () => { openBox = b.id; renderRegister(); }, '', 'box');
    el.style.setProperty('--rc', roomCol(roomOf(b))); el.classList.add('roomed');
    const lw = low.get(b.id); if (lw){ const be = document.createElement('span'); be.className = 'pbell low boxbell'; be.innerHTML = ICON.bellf + '<i></i>'; be.title = be.ariaLabel = t('boxLowTip', { s: [...lw].join(', ') }); el.appendChild(be); }   // v1.74
    if (b.color){ el.style.setProperty('--bc', b.color); el.style.setProperty('--bd', shade(b.color, .86)); el.classList.add('boxcol'); }   // v1.72 : icône un ton plus foncé que le fond   // couleur choisie pour la boîte (v1.64)   // icône de la boîte à la couleur de sa pièce (v1.38)
    // barre de remplissage sous les lignes de la boîte (v0.89, de nouveau en v0.92) ; orange à 90 %, rouge pleine
    const bar = document.createElement('i'), pc = Math.round(100 * k / Math.max(1, tot)); bar.className = 'fillbar' + (pc >= 100 ? ' full' : pc >= 90 ? ' high' : '');
    bar.innerHTML = '<b></b>'; bar.firstChild.style.width = Math.min(100, pc) + '%'; bar.title = pc + ' %';
    el.querySelector('div').appendChild(bar);
  };
  // case « + Nouvelle boîte » en dernier (v1.23) : boîte vide, ou remplie tout de suite avec des anticorps d'autres boîtes (fill.js)
  // v1.41 : plus de case « + » dans la liste (elle semblait appartenir à la dernière pièce) : bouton unique en haut (#btnNewBox)
  const newTile = () => {};
  const newTile0 = team => { const li = document.createElement('li'); li.className = 'newbox'; const b = document.createElement('button'); b.type = 'button'; b.className = 'rrow'; b.innerHTML = ICON.box + ICON.plus + '<span></span>'; b.lastChild.textContent = t('nbTile'); b.onclick = () => newBox(team); li.appendChild(b); list.appendChild(li); };
  if (!bs.length){ list.innerHTML = `<li class="empty">${t('noBoxes')}</li>`; return; }
  // réorganisation en cours sur cet appareil (v1.19) : bandeau pour la reprendre
  const rb = window.Reorg ? Reorg.boxes() : [];
  if (rb.length){ const li = document.createElement('li'); li.className = 'roprog'; const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = t('roInProg', { s: rb.map(id => (bs.find(x => x.id === id) || {}).name || '?').join(', ') }) + ' · ' + t('roResume').replace(/^⇅ /, ''); b.onclick = () => Reorg.open(''); li.appendChild(b); list.appendChild(li); }
  const f = roomFilter(bs); roomBar(list, bs, f);
  if (f != null && !bs.some(b => roomPass(b, f))){ const li = document.createElement('li'); li.className = 'empty'; li.textContent = t('roomEmpty'); list.appendChild(li); return; }
  if (!admin){ for (const [r, arr] of byRoom(bs.filter(b => roomPass(b, f)))){ roomHead(list, r, arr.length); arr.forEach(boxRow); } newTile(); return; }
  if (!Sync.teams.length && !teamsAsked){ teamsAsked = true; Sync.loadTeams().then(renderRegister).catch(() => {}); }
  const groups = new Map(); for (const b of bs.filter(b => roomPass(b, f)).sort(byName)){ const k = Sync.tidOf(b); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); }
  const name = id => (Sync.teams.find(x => x.id === id) || {}).name || '…';
  for (const id of [...groups.keys()].sort((a, b) => name(a).localeCompare(name(b)))){
    const li = document.createElement('li'); li.className = 'teamhead'; li.textContent = name(id); list.appendChild(li);
    for (const [r, arr] of byRoom(groups.get(id))){ roomHead(list, r, arr.length, true); arr.forEach(boxRow); }
    newTile(id);   // « + » à la fin de chaque équipe (admin) : l'équipe est pré-remplie
  }
}
// ordre des boîtes de la liste (flèches ‹ › de la boîte ouverte) : par nom ; admin : par équipe puis par nom
// v1.38 : même ordre que la liste (pièce, puis nom) et même filtre de pièce
function boxOrder(){
  const all = Boxes.list(), f = roomFilter(all), bs = all.filter(b => roomPass(b, f)).sort((a, b) => roomSort(roomOf(a), roomOf(b)) || byName(a, b));
  if (!(window.Sync && Sync.all)) return bs;
  const name = id => (Sync.teams.find(x => x.id === id) || {}).name || '…';
  return bs.sort((a, b) => name(Sync.tidOf(a)).localeCompare(name(Sync.tidOf(b))) || roomSort(roomOf(a), roomOf(b)) || byName(a, b));
}
async function newBox(team){
  const c = await choose({ title: t('nbTitle'), text: t('nbText'), options: [{ label: t('nbFill'), value: 'fill', primary: true }, { label: t('nbEmpty'), value: 'empty' }] });
  if (!c) return;
  Boxes.openSetup({ team, onCreate: b => { if (c === 'fill' && window.Fill) Fill.open(b.id); else { openBox = b.id; renderRegister(); } } });
}
// point d'état en bas à droite de chaque case : rouge = lecture ratée (scan partiel ou rien lu), vert = vérifiée par
// la personne ou confirmée par Antibody Registry, orange = vérification manuelle nécessaire ; rien sinon (pas encore lu
// ou vérifié, type « else »)
function dotOf(r){
  const f = r.fields || {};
  if (r.todo) return 'list';   // dans la checklist : violet, quel que soit le reste
  if (r.partial || (r.read && !r.manual && !['marker', 'cat', 'lot', 'fluor'].some(k => f[k]))) return 'bad';
  if (settled(r)) return 'ok';   // v1.43 : approuvée (par la personne ou seule)
  if (window.Verify && ['check', 'confirmed'].includes(Verify.state(r))) return 'warn';   // à relire
  // pas vérifiable par le registre (pas de catalogue, type « else ») : vérification manuelle → orange (v0.78 ; avant,
  // aucune pastille) ; vérification pas encore faite (en attente du réseau) : gris
  if (r.type === 'else' || String(f.cat || '').replace(/[^A-Za-z0-9]/g, '').length < 4) return 'warn';
  return 'wait';
}
/* v1.78 : la grille est dessinée à la taille de la boîte au moment de l'affichage. Téléphone tourné (scan en paysage puis
   retour en portrait) ou inventaire affiché alors qu'il était caché : elle gardait l'ancienne taille et débordait sur les
   boutons. La largeur de la boîte est surveillée ; si elle change, la boîte est redessinée (défilement gardé). */
let boxRO = null, roT = null, boxLi = null, boxW = 0;
function boxResized(){
  const li = boxLi; if (!li || !li.isConnected) return;
  const w = Math.round(li.getBoundingClientRect().width); if (!w || Math.abs(w - boxW) < 3) return;
  clearTimeout(roT); roT = setTimeout(async () => {
    if (!li.isConnected || tab !== 'boxes' || !openBox) return;
    const list = li.parentElement, sc = [list.scrollTop, document.scrollingElement ? document.scrollingElement.scrollTop : 0];
    await renderRegister(); list.scrollTop = sc[0]; if (document.scrollingElement) document.scrollingElement.scrollTop = sc[1];
  }, 200);
}
function watchWidth(li){
  boxLi = li; boxW = Math.round(li.getBoundingClientRect().width);
  if (!window.ResizeObserver) return;
  if (boxRO) boxRO.disconnect(); boxRO = new ResizeObserver(boxResized); boxRO.observe(li);
}
addEventListener('resize', boxResized);
async function renderBox(list, recs, b){
  const li = document.createElement('li'); li.className = 'boxview';
  // Disposition A (v0.96, choix de l'utilisateur) : la grille au centre, sur toute la hauteur ; à gauche ce qui décrit la
  // boîte (retour, nom, pièce, équipe, jauge, lasers), à droite les actions, Delete box en bas ; « + » carré collé à
  // droite de la grille. Les boutons + / Backup / CSV de la barre de l'inventaire sont masqués pendant ce temps.
  li.innerHTML = '<div class="bv-left"><button class="btn sm bv-back" type="button"></button>'
    + '<div class="bv-title"><b></b><span class="bv-rm"></span><button class="btn sm bv-pen" type="button">✎</button></div>'
    + '<form class="bv-edit hidden"><input class="bv-name" autocomplete="off"><input type="hidden" class="bv-roomin"><button class="btn sm roompick bv-roompick" type="button"></button><div class="bv-colors"></div>'
    + '<button class="btn sm primary" type="submit"></button><button class="btn sm bv-cancel" type="button"></button></form>'
    + '<div class="bv-tools hidden"><button class="btn sm bv-merge" type="button"></button><button class="btn sm bv-unmerge" type="button"></button><span class="note bv-hint"></span><button class="btn sm primary bv-mgok hidden" type="button"></button></div>'
    + '<button class="btn sm bv-team hidden" type="button"></button>'
    + '<div class="bv-leg"><span class="bv-gauge"><i><b></b></i><em></em></span><span class="bv-lasers"></span></div><button class="btn sm bv-reorg" type="button"></button></div>'
    + '<div class="bv-center"><div class="bv-gwrap"><button class="btn bv-nav bv-prev" type="button">‹</button><div class="bv-grid"></div><button class="btn iconbtn bv-add" type="button"></button><button class="btn bv-nav bv-next" type="button">›</button></div></div>'
    + '<div class="bv-right"><button class="btn sm bv-review" type="button"></button><button class="btn sm bv-reread hidden" type="button"></button>'
    + '<button class="btn sm bv-map" type="button"></button><button class="btn sm bv-backup" type="button"></button><button class="btn sm bv-csv" type="button"></button><span class="bv-sp"></span>'
    + '<button class="btn sm danger bv-del" type="button"></button></div>';
  document.querySelector('.rp-main').classList.add('boxopen');
  // ‹ › : boîte précédente / suivante, dans l'ordre de la liste (en boucle) ; aussi les flèches du clavier
  const order = boxOrder(), oi = order.findIndex(x => x.id === b.id);
  for (const [sel, d, k] of [['.bv-prev', -1, 'bvPrev'], ['.bv-next', 1, 'bvNext']]){
    const nb = li.querySelector(sel); nb.title = t(k); nb.setAttribute('aria-label', t(k)); nb.classList.toggle('hidden', order.length < 2);
    nb.onclick = async () => { const x = order[(oi + d + order.length) % order.length]; if (!x) return;
      const sc = [list, document.scrollingElement].map(e => e ? e.scrollTop : 0);   // v1.32 : on garde la position de défilement
      openBox = x.id; moveSel = null; editBox = null; gridMode = null; await renderRegister();
      list.scrollTop = sc[0]; if (document.scrollingElement) document.scrollingElement.scrollTop = sc[1]; };
  }
  const add = li.querySelector('.bv-add'); add.innerHTML = ICON.addvial; add.setAttribute('aria-label', t('addManual')); add.title = t('addManual');
  add.onclick = () => addInBox(b);   // ajout à la main directement dans cette boîte (choix de la case)
  const ic = (sel, icon, txt) => { const x = li.querySelector(sel); x.innerHTML = ICON[icon] + '<span></span>'; x.lastChild.textContent = txt; return x; };   // icône + texte (v1.00)
  ic('.bv-map', 'print', t('bmBtn')).onclick = () => window.BoxLabel && BoxLabel.open(b);   // v1.36 : étiquette pour le couvercle
  ic('.bv-backup', 'backup', t('backup')).onclick = () => $('btnBoxBackup').click();
  li.querySelector('.bv-csv').innerHTML = ICON.download + '<span>CSV</span>'; li.querySelector('.bv-csv').onclick = () => $('btnCsv').click();
  // admin : relire toutes les fioles de la boîte (après une amélioration de la lecture) ; celles déjà vérifiées ou
  // corrigées à la main sont laissées telles quelles
  const rr = li.querySelector('.bv-reread'); rr.innerHTML = ICON.reread + '<span></span>'; rr.lastChild.textContent = t('rereadAll').replace(/^↻\s*/, '');
  rr.classList.toggle('hidden', !(window.Sync && Sync.team && Sync.team.is_admin));
  rr.onclick = () => rereadBox(b);
  // admin : changer l'équipe de la boîte (elle part avec ses fioles)
  const tb = li.querySelector('.bv-team'), admin = !!(window.Sync && Sync.all);
  tb.classList.toggle('hidden', !admin);
  if (admin){
    const cur = Sync.tidOf(b), tname = id => (Sync.teams.find(x => x.id === id) || {}).name || '…';
    tb.textContent = t('boxTeamBtn', { s: tname(cur) });
    tb.onclick = async () => {
      try { await Sync.loadTeams(); } catch (e){ toast(t('lgOffline')); return; }
      const n = recs.filter(r => r.box === b.id).length;
      const to = await choose({ title: t('boxMoveTitle'), text: t('boxMoveText', { n, s: tname(cur) }),
        options: Sync.teams.filter(x => !x.is_admin && x.id !== cur).map(x => ({ label: x.name, value: x.id })) });
      if (!to) return;
      tb.disabled = true;
      try { if (await Sync.moveBox(b.id, to)){ toast(t('boxMoved', { s: tname(to) })); renderRegister(); } }
      catch (e){ toast(t('syncErr', { s: e.message })); } finally { tb.disabled = false; }
    };
  }
  // relire seulement cette boîte (même page de relecture que le bouton Review)
  const nRv = recs.filter(r => r.box === b.id && r.pos && !r.todo && needsReview(r)).length;
  ic('.bv-review', 'review', t('boxReview', { n: nRv }));
  li.querySelector('.bv-review').onclick = () => nRv ? openReview(false, b.id) : toast(t('boxReviewNone'));
  // nom et pièce : affichés en titre ; le crayon ouvre leur modification (pièce choisie parmi les existantes ou nouvelle)
  const title = li.querySelector('.bv-title'), form = li.querySelector('.bv-edit'), ni = li.querySelector('.bv-name'), ri = li.querySelector('.bv-roomin');
  li.querySelector('b').textContent = b.name; li.querySelector('b').title = b.name; li.querySelector('.bv-rm').textContent = b.room || t('roomNone'); li.querySelector('.bv-rm').style.background = roomCol(roomOf(b)); li.querySelector('.bv-title b').style.background = b.color || ''; li.querySelector('.bv-title b').classList.toggle('bcol', !!b.color);   // pièce en pastille de sa couleur (v1.38)
  li.querySelector('.bv-pen').setAttribute('aria-label', t('boxEdit'));
  ni.placeholder = t('boxName'); ri.placeholder = t('roomPh');
  form.querySelector('[type=submit]').textContent = t('save'); li.querySelector('.bv-cancel').textContent = t('cancel');
  // crayon : nom, pièce, et en haut Merge / Unmerge pour les cases (le mode reste ouvert d'un rendu à l'autre)
  const tools = li.querySelector('.bv-tools'), hint = li.querySelector('.bv-hint'), mgok = li.querySelector('.bv-mgok');
  let pickCol = b.color || '';
  const paintCols = () => { const w = li.querySelector('.bv-colors'); w.innerHTML = '<span class="bvc-l"></span>'; w.firstChild.textContent = t('boxColor');
    // v1.71 : seulement les couleurs qu'aucune autre boîte de l'équipe n'a (toutes si elles sont toutes prises)
    const tid = window.Sync ? Sync.tidOf(b) : '', taken = new Set(Boxes.list().filter(x => x.id !== b.id && x.color && (!window.Sync || Sync.tidOf(x) === tid)).map(x => x.color.toUpperCase()));
    const free = BOX_COL.filter(c => !taken.has(c) || c === pickCol), shown = free.length ? free : BOX_COL;
    if (pickCol && !shown.includes(pickCol)) shown.push(pickCol);
    for (const c of ['', ...shown]){ const k = document.createElement('button'); k.type = 'button'; k.className = 'bvc' + (c === pickCol ? ' on' : '') + (c ? '' : ' none');
      if (c) k.style.background = c; k.title = k.ariaLabel = c || t('boxColorNone'); k.onclick = () => { pickCol = c; paintCols(); }; w.append(k); } };
  const openEdit = () => { pickCol = b.color || ''; paintCols(); ni.value = b.name; ri.value = b.room || ''; Boxes.fillRooms(); Boxes.bindRoomBtn(li.querySelector('.bv-roompick'), ri, () => window.Sync && Sync.tidOf(b)); title.classList.add('hidden'); form.classList.remove('hidden'); tools.classList.remove('hidden'); };
  li.querySelector('.bv-pen').onclick = () => { editBox = b.id; gridMode = null; openEdit(); ni.focus(); };
  li.querySelector('.bv-cancel').onclick = () => { editBox = null; gridMode = null; renderRegister(); };
  li.querySelector('.bv-merge').textContent = t('mgMerge'); li.querySelector('.bv-unmerge').textContent = t('mgUnmerge');
  li.querySelector('.bv-merge').classList.toggle('primary', !!gridMode && gridMode.mode === 'merge');
  li.querySelector('.bv-unmerge').classList.toggle('primary', !!gridMode && gridMode.mode === 'unmerge');
  li.querySelector('.bv-merge').onclick = () => { gridMode = gridMode && gridMode.mode === 'merge' ? null : { box: b.id, mode: 'merge', sel: new Set() }; renderRegister(); };
  li.querySelector('.bv-unmerge').onclick = () => { gridMode = gridMode && gridMode.mode === 'unmerge' ? null : { box: b.id, mode: 'unmerge' }; renderRegister(); };
  if (gridMode && gridMode.box !== b.id) gridMode = null;
  hint.textContent = !gridMode ? '' : gridMode.mode === 'merge' ? t('mgHint', { n: gridMode.sel.size }) : t('unmgHint');
  mgok.textContent = t('mgOk'); mgok.classList.toggle('hidden', !(gridMode && gridMode.mode === 'merge' && gridMode.sel.size >= 2));
  mgok.onclick = async () => {
    const res = await Boxes.mergeCells(b.id, gridMode.sel);
    if (res.err){ toast(t(res.err, { n: res.n })); return; }
    toast(t('mgDone', { s: res.label })); gridMode.sel = new Set(); renderRegister();
  };
  if (editBox === b.id) openEdit();
  form.onsubmit = async e => {
    e.preventDefault();
    const name = ni.value.trim() || b.name, room = ri.value.trim();
    if (room !== (b.room || '')) Boxes.setRoom(b.id, room);
    if (pickCol !== (b.color || '')) Boxes.setColor(b.id, pickCol);
    if (name !== b.name) await Boxes.rename(b.id, name);
    toast(t('boxEdited')); editBox = null; gridMode = null; renderRegister();
  };
  li.querySelector('.bv-reorg').textContent = t(window.Reorg && Reorg.boxes().includes(b.id) ? 'roResume' : 'reorg'); li.querySelector('.bv-reorg').onclick = () => Reorg.open(b.id);
  li.querySelector('.bv-back').textContent = t('backBoxes'); li.querySelector('.bv-back').onclick = () => { openBox = null; renderRegister(); };
  ic('.bv-del', 'trash', t('boxDelete')); li.querySelector('.bv-del').onclick = () => askDeleteBox(b);
  list.appendChild(li);
  const occ = new Map(), byPos = new Map();
  for (const r of recs) if (inStock(r) && r.box === b.id && r.pos){ const f = r.fields || {}; occ.set(r.pos, { id: r.id, short: f.marker || '•', sub: f.fluor || '', long: nameOf(r), dot: dotOf(r) }); byPos.set(r.pos, r); }
  const g = li.querySelector('.bv-grid');
  // hauteur restante sous l'en-tête et la légende (qui peuvent passer sur deux lignes)
  // (au moins ~26 px par case : sur un téléphone couché, la liste défile plutôt que des cases illisibles)
  // la grille prend toute la place de la colonne du milieu (moins le « + »), puis la boîte se resserre sur elle pour que
  // le « + » lui soit collé ; le tout est centré dans la hauteur disponible
  const ctr = li.querySelector('.bv-center'), avail = Math.max(26 * (b.layout.rows + .6) + 4 * b.layout.rows, list.clientHeight - (ctr.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop) - 22);
  if (matchMedia('(max-width:760px)').matches){   // téléphone debout (v1.31) : « + » au-dessus, ‹ › en dessous, grille sur toute la largeur
    const w = Math.max(200, ctr.clientWidth - 4), L = b.layout;
    ctr.style.height = ''; g.style.width = w + 'px'; g.style.height = Math.round(w * (L.rows + .6) / (L.cols + .6)) + 'px';
  } else { ctr.style.height = avail + 'px'; g.style.height = avail + 'px'; g.style.width = Math.max(200, ctr.clientWidth - 64 - (order.length < 2 ? 0 : 2 * 48)) + 'px'; }
  // Un appui sur une fiole ouvre sa fiche (étiquette + champs modifiables). Déplacer : appui long (téléphone), clic droit
  // (ordinateur) ou bouton « Move » de la fiche : croix de flèches ; chaque flèche pousse la fiole d'une case (échange si
  // la case est prise), un appui sur une case vide l'y envoie.
  if (moveSel && (moveSel.box !== b.id || !byPos.has(moveSel.pos))) moveSel = null;   // fiole prise ailleurs : lâchée (la session continue)
  const cellsOf = s => { const out = []; for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) out.push(r + ',' + c); return out; };
  watchWidth(li);
  Boxes.drawGrid(g, b.layout, { occupied: occ,
    selected: s => gridMode && gridMode.mode === 'merge' ? cellsOf(s).every(k => gridMode.sel.has(k)) : !!moveSel && s.label === moveSel.pos,
    blocked: s => !!moveSel && occ.has(s.label) && s.label !== moveSel.pos,
    onTap: async s => {   // appui simple : la fiche (étiquette + champs) ; case vide pendant un déplacement : la fiole y va
      if (gridMode && gridMode.mode === 'merge'){   // choisir les cases à fusionner
        const ks = cellsOf(s), on = ks.every(k => gridMode.sel.has(k)); ks.forEach(k => on ? gridMode.sel.delete(k) : gridMode.sel.add(k)); renderRegister(); return;
      }
      if (gridMode && gridMode.mode === 'unmerge'){
        if (s.r1 === s.r0 && s.c1 === s.c0){ toast(t('unmgNot')); return; }
        if (!confirm(t('unmgAsk', { s: s.label }))) return;
        await Boxes.unmergeSlot(b.id, s.label); toast(t('unmgDone', { s: s.label })); renderRegister(); return;
      }
      const r = byPos.get(s.label);
      if (moveSel){   // en déplacement : case libre → la fiole y va ; case prise → refusé
        if (r && r.id !== moveSel.id) toast(t('mvTaken', { p: s.label })); else if (!r) moveTo(b, s.label);
        return;
      }
      if (r) openRec(r.id);
      else toast(t('emptySlot', { p: s.label }));
    },
    onHold: async (s, at) => {  // clic droit (ordinateur) / appui long (téléphone) : menu contextuel Open / Move, à l'endroit du clic
      const r = byPos.get(s.label); if (!r || moveSel) return;
      const k = await ctxMenu(at, [{ label: t('mvOpen'), value: 'open' }, { label: t('mvMove'), value: 'move' }]);
      if (k === 'open') openRec(r.id);
      else if (k === 'move'){ startMoveSel(r); renderBox0(); }
    } });
  showPad(moveSess ? b : null, byPos);
  const bg = g.querySelector('.bgrid'); if (bg){ g.style.width = bg.offsetWidth + 'px'; g.style.height = bg.offsetHeight + 'px'; }
  legend(li, g, b, occ.size);
}
// Au-dessus de la grille (v0.88) : jauge de remplissage, puis les lasers présents dans la boîte ; un appui sur un laser
// n'affiche que ses fioles (les autres s'estompent), un 2e appui remet tout. Le filtre reste d'une boîte à l'autre.
const LASERS = [['UV', 'UV 355'], ['V', 'Violet 405'], ['B', 'Blue 488'], ['YG', 'YG 561'], ['R', 'Red 640'], ['', 'noLaser']];
let laserOn = null;
function legend(li, g, b, n){
  const total = Boxes.slotsOf(b.layout).length;
  li.querySelector('.bv-gauge b').style.width = Math.round(100 * n / Math.max(1, total)) + '%';
  li.querySelector('.bv-gauge em').textContent = n + '/' + total;
  const have = new Set([...g.querySelectorAll('.slot.occ')].map(x => x.dataset.l || ''));
  if (laserOn !== null && !have.has(laserOn)) laserOn = null;
  const box = li.querySelector('.bv-lasers'); box.innerHTML = '';
  // v1.33 : téléphone debout : la légende des lasers passe sous la grille (entre ‹ › et les boutons Review, Backup…)
  if (matchMedia('(max-width:760px) and (orientation:portrait)').matches && li.querySelector('.bv-right')) li.insertBefore(box, li.querySelector('.bv-right'));
  const apply = () => {
    g.querySelector('.bgrid').classList.toggle('dim', laserOn !== null);
    g.querySelectorAll('.slot.occ').forEach(x => x.classList.toggle('hit', laserOn !== null && (x.dataset.l || '') === laserOn));
    box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.l === laserOn));
  };
  for (const [k, name] of LASERS) if (have.has(k)){
    const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'lz l-' + (k || 'none'); bt.dataset.l = k;
    bt.innerHTML = '<i></i><span></span>'; bt.lastChild.textContent = k ? name : t(name); bt.title = bt.lastChild.textContent;
    bt.onclick = () => { laserOn = laserOn === k ? null : k; apply(); };
    box.appendChild(bt);
  }
  apply();
}
const renderBox0 = () => renderRegister();
// Déplacement (v1.00) : une SESSION commence au premier clic droit → Move. moveSel = fiole prise (en attente de sa
// nouvelle case, cases prises grisées) ; moveSess.hist = déplacements faits pendant la session ({ id, a, b }), at = où
// on en est (Undo / Redo). Après un rangement, la session continue : clic droit → Move sur une autre fiole. Change box…
// = page à deux boîtes ; la fiole rangée, l'inventaire ouvre la boîte d'arrivée. Tout annuler remet toutes les fioles
// de la session à leur place d'origine ; Done garde tout.
let moveSel = null, moveSess = null;
function startMoveSel(r){ if (!moveSess) moveSess = { hist: [], at: 0 }; moveSel = { box: r.box, id: r.id, pos: r.pos }; }
function pushMove(e){ moveSess.hist = moveSess.hist.slice(0, moveSess.at); moveSess.hist.push(e); moveSess.at = moveSess.hist.length; }
let mvBusy = false;
async function mvStep(dir){
  if (!moveSess || mvBusy) return; const h = dir < 0 ? moveSess.hist[moveSess.at - 1] : moveSess.hist[moveSess.at]; if (!h) return;
  mvBusy = true;
  try { const to = dir < 0 ? h.a : h.b; if (await Boxes.placeAt(h.id, to)){ moveSess.at += dir; moveSel = null; openBox = to.box; } }
  finally { mvBusy = false; }
  renderRegister();
}
async function cancelAll(){
  if (!moveSess || mvBusy) return; mvBusy = true; let n = 0;
  try { for (let i = moveSess.at - 1; i >= 0; i--){ const h = moveSess.hist[i]; if (await Boxes.placeAt(h.id, h.a)){ n++; openBox = h.a.box; } } }
  finally { mvBusy = false; }
  moveSess = null; moveSel = null; if (n) toast(t('mvBack', { n })); renderRegister();
}
function showPad(b, byPos){
  const pad = $('movePad'), on = !!moveSess; pad.classList.toggle('hidden', !on || !b);
  if (!on || !b) return;
  const r = moveSel && byPos.get(moveSel.pos), nm = r ? nameOf(r) : '';
  $('mpWhat').textContent = moveSel ? t('mvPick', { s: nm }) : t('mvSession', { n: moveSess.at });
  $('mpBox').innerHTML = ICON.swap + '<span></span>'; $('mpBox').lastChild.textContent = t('mvBox'); $('mpBox').classList.toggle('hidden', !moveSel);
  $('mpUndo').innerHTML = ICON.undo; $('mpRedo').innerHTML = ICON.redo;
  $('mpUndo').disabled = moveSess.at === 0; $('mpRedo').disabled = moveSess.at >= moveSess.hist.length;
  $('mpUndo').onclick = () => mvStep(-1); $('mpRedo').onclick = () => mvStep(1);
  $('mpBox').onclick = () => {
    const m = moveSel; if (!m) return; pad.classList.add('hidden');
    Boxes.openSwap(m.box, { id: m.id, pos: m.pos, onPlaced: e => { pushMove(e); moveSel = null; openBox = e.b.box; renderRegister(); }, onEnd: () => renderRegister() });
  };
  $('mpCancel').onclick = cancelAll;
  $('mpDone').onclick = () => { moveSess = null; moveSel = null; renderRegister(); };
}
async function moveTo(b, label){
  if (!moveSel || mvBusy) return;
  const x = await DB.get(moveSel.id); if (!x) return;
  const a = { box: x.box, boxName: x.boxName, pos: x.pos }, to = { box: b.id, boxName: b.name, pos: label };
  if (await Boxes.placeAt(moveSel.id, to)){ pushMove({ id: moveSel.id, a, b: to }); moveSel = null; }
  renderRegister();
}
async function openRec(id){ const r = await DB.get(id); if (r) openScan(r, r.blob ? URL.createObjectURL(r.blob) : ''); }
// bouton « Move » de la fiche : la boîte de la fiole s'ouvre dans le registre, fiole sélectionnée, flèches prêtes
function startMove(r){
  if (!r.box || !r.pos) return;
  openSheet('sheetRegister'); setTab('boxes'); openBox = r.box; startMoveSel(r); renderRegister();
}
let rereading = false, editBox = null, gridMode = null;   // gridMode : { box, mode: 'merge' | 'unmerge', sel }
async function rereadBox(b){
  if (rereading) return;
  const all = (await DB.all()).filter(r => inStock(r) && r.box === b.id && r.pos);
  const todo = all.filter(r => !isChecked(r) && !r.manual && (r.blob || r.needImg));
  if (!todo.length){ toast(t('rereadNone')); return; }
  if (!confirm(t('rereadAsk', { n: todo.length, k: all.length - todo.length }))) return;
  rereading = true;
  try {
    let i = 0;
    for (const r of todo){
      toast(t('rereadProg', { i: ++i, n: todo.length }));
      if (window.Sync && !(await Sync.fetchImage(r.id))) continue;
      await readInto(r.id);
    }
    toast(t('rereadDone', { n: todo.length })); if (window.Verify) Verify.soon();
  } finally { rereading = false; }
}
/* Supprimer une boîte : n'importe quel membre de l'équipe (le mot de passe d'équipe suffit). Si elle contient des
   anticorps : les supprimer, les marquer consommés (ils gardent leur ancienne place) ou les garder sans emplacement. */
async function askDeleteBox(b){
  const inside = (await DB.all()).filter(r => inStock(r) && r.box === b.id && r.pos);
  $('bdTitle').textContent = t('boxDeleteAsk', { s: b.name });
  $('bdText').textContent = inside.length ? t('boxDeleteHas', { n: inside.length }) : t('boxDeleteEmpty');
  $('bdDel').classList.toggle('hidden', !inside.length); $('bdConsume').classList.toggle('hidden', !inside.length);
  $('bdKeep').textContent = t(inside.length ? 'bdKeep' : 'boxDelete');
  const go = async mode => {
    $('boxDelDlg').close();
    for (const r of inside){
      if (mode === 'delete'){ logAct('delete', r, { box: b.name, pos: r.pos }); await DB.del(r.id); }
      else if (mode === 'consume') await consume(r.id, true);
      else { const x = await DB.get(r.id); if (x){ const was = x.pos; x.box = ''; x.boxName = ''; x.pos = ''; await DB.put(x); logAct('unplace', x, { box: b.name, pos: was }); } }
    }
    store.set('boxes', store.get('boxes', []).filter(x => x.id !== b.id));
    if (Boxes.current && Boxes.current.id === b.id) Boxes.stop();
    if (window.Sync) Sync.log('box-delete', b.name, { antibodies: inside.length, kept: mode || 'empty' });
    toast(t('boxDeleted', { s: b.name })); openBox = null; renderRegister(); refreshBell();
  };
  $('bdDel').onclick = () => { if (confirm(t('bdDelSure', { n: inside.length }))) go('delete'); };
  $('bdConsume').onclick = () => go('consume');
  $('bdKeep').onclick = () => go(inside.length ? 'keep' : '');
  $('bdCancel').onclick = () => $('boxDelDlg').close();
  $('boxDelDlg').showModal();
}
// actions sur une case occupée : ouvrir la fiche, marquer consommée
function slotActions(r, pos, boxName){
  const f = r.fields || {};
  $('slTitle').textContent = `${boxName} · ${pos}`;
  $('slWhat').textContent = nameOf(r);
  $('slInfo').textContent = [f.cat && 'Cat ' + f.cat, f.lot && 'Lot ' + f.lot, f.maker].filter(Boolean).join(' · ');
  $('slOpen').onclick = async () => { $('slotDlg').close(); const rec = await DB.get(r.id); const u = rec.blob ? URL.createObjectURL(rec.blob) : ''; openScan(rec, u); };
  $('slConsume').onclick = async () => { if (!confirm(t('consumeAsk', { s: nameOf(r), p: pos }))) return; $('slotDlg').close(); await consume(r.id); };
  $('slCancel').onclick = () => $('slotDlg').close();
  $('slotDlg').showModal();
}
// Checklist : fioles à revoir au labo, rangées par pièce, boîte, case ; un appui ouvre la fiche (rescanner, saisir à la
// main) ; « Checked » dans la fiche la retire de la liste, la fiole reste à sa place dans sa boîte
function renderTodo(list, recs){
  const bs = new Map(Boxes.list().map(b => [b.id, b])), roomOf = r => (bs.get(r.box) || {}).room || '';
  const c = recs.filter(r => r.todo && r.status !== 'consumed')
    .sort((a, b) => roomOf(a).localeCompare(roomOf(b)) || (a.boxName || '').localeCompare(b.boxName || '') || (a.pos || '').localeCompare(b.pos || '', undefined, { numeric: true }));
  if (!c.length){ list.innerHTML = `<li class="empty">${t('todoNone')}</li>`; return; }
  for (const r of c){
    const f = r.fields || {}, u = thumbUrl(r);
    row(list, nameOf(r), whereOf(r), [f.cat && 'Cat ' + f.cat, f.lot && 'Lot ' + f.lot].filter(Boolean).join(' · '), () => openScan(r, u), u);
  }
}
function renderConsumed(list, recs){
  const c = recs.filter(r => r.status === 'consumed').sort((a, b) => (b.consumedAt || 0) - (a.consumedAt || 0));
  if (!c.length){ list.innerHTML = `<li class="empty">${t('noConsumed')}</li>`; return; }
  for (const r of c){
    const f = r.fields || {}, u = thumbUrl(r);
    row(list, nameOf(r), [f.cat && 'Cat ' + f.cat, f.lot && 'Lot ' + f.lot, f.maker].filter(Boolean).join(' · '),
      t('consumedOn', { d: fmtDate(r.consumedAt || r.date) }) + (r.prevPos ? ' · ' + t('wasIn', { p: `${r.prevBox} ${r.prevPos}`.trim() }) : ''),
      () => openScan(r, u), u);
  }
}

/* ---------- Mode Consumed : scanner la fiole finie ---------- */
let cTarget = null, cDone = null, cCands = [];
async function consumeScan(canvas, codes, done){
  cDone = done; cTarget = null; cCands = [];
  $('conPage').classList.remove('hidden');
  $('conWhat').textContent = t('lastReading'); $('conWhat2').textContent = ''; $('conList').innerHTML = ''; $('conSearch').value = '';
  $('conOk').disabled = true;
  let fields = {};
  try { fields = (await LabelReader.readLabel(canvas, codes)).fields; } catch (e){}
  $('conWhat').textContent = [fields.marker, fields.fluor].filter(Boolean).join(' · ') || '?';
  $('conWhat2').textContent = [fields.cat && 'Cat ' + fields.cat, fields.lot && 'Lot ' + fields.lot].filter(Boolean).join(' · ');
  const key = keyOf({ fields }), recs = (await DB.all()).filter(inStock);
  cCands = key ? recs.filter(r => keyOf(r) === key) : [];
  // même lot d'abord, puis les fioles rangées dans une boîte, puis les plus anciennes
  cCands.sort((a, b) => ((b.fields || {}).lot === fields.lot) - ((a.fields || {}).lot === fields.lot) || !!b.pos - !!a.pos || a.date - b.date);
  drawCands(fields.lot);
}
function drawCands(lot){
  const list = $('conList'); list.innerHTML = '';
  if (!cCands.length){ list.innerHTML = `<p class="note">${t('noMatch')}</p>`; return; }
  for (const r of cCands){
    const f = r.fields || {}, b = document.createElement('button'); b.type = 'button'; b.className = 'btn cand' + (cTarget === r.id ? ' primary' : '');
    b.innerHTML = '<b></b><span></span>';
    b.querySelector('b').textContent = place(r) || t('notInBox');
    b.querySelector('span').textContent = [nameOf(r), f.lot && 'Lot ' + f.lot + (lot && f.lot === lot ? ' ✓' : ''), fmtDate(r.date)].filter(Boolean).join(' · ');
    b.onclick = () => { cTarget = r.id; $('conOk').disabled = false; drawCands(lot); };
    list.appendChild(b);
  }
}
// recherche à la main (catalogue, marqueur…) si l'étiquette a été mal lue
$('conSearch').oninput = async () => {
  const q = norm($('conSearch').value); if (q.length < 2) return;
  cCands = (await DB.all()).filter(r => inStock(r) && Object.values(r.fields || {}).some(v => norm(v).includes(q))).slice(0, 30);
  cTarget = null; $('conOk').disabled = true; drawCands('');
};
let cSaving = false;
$('conOk').onclick = async () => {
  if (!cTarget || cSaving) return; cSaving = true;
  try { await consume(cTarget); closeConsume(); } finally { cSaving = false; }
};
$('conCancel').onclick = () => closeConsume();
function closeConsume(){ $('conPage').classList.add('hidden'); const d = cDone; cDone = null; if (d) d(); }

/* ---------- Rappels ---------- */
// v1.73 : un rappel peut ignorer des boîtes (rs[k].ignore = [id de boîte], '-' = fioles sans boîte) : leurs fioles ne comptent
// pas dans le stock, mais l'alerte dit où elles sont (« also 2 in Box 1 · 2.21 Lung Lab (not counted) »). Nouvelle boîte = comptée.
const reminders = () => store.get('reminders', {});
const boxKey = (r, bs) => r.box && bs.has(r.box) ? r.box : '-';
function alertsFrom(all){
  const rs = reminders(), bs = new Map(store.get('boxes', []).map(b => [b.id, b])), by = new Map();
  for (const r of all) if (inStock(r)){ const k = keyOf(r); if (!k) continue; if (!by.has(k)) by.set(k, new Map()); const m = by.get(k), bk = boxKey(r, bs); m.set(bk, (m.get(bk) || 0) + 1); }
  return Object.entries(rs).map(([k, v]) => {
    const ign = new Set(v.ignore || []), m = by.get(k) || new Map(); let count = 0; const elsewhere = [];
    for (const [bk, n] of m){ if (!ign.has(bk)) count += n; else { const b = bs.get(bk); elsewhere.push({ n, box: b ? b.name : t('remNoBox'), room: b ? roomOf(b) : '' }); } }
    return { key: k, ...v, count, elsewhere, low: count <= v.threshold };
  });
}
async function alerts(){ return alertsFrom(await DB.all()); }
// v1.74 : index des rappels (clé → alerte), refait à chaque rendu de l'inventaire (remIndex) et à chaque refreshBell
let remIdx = new Map();
function remIndex(all){ remIdx = new Map(alertsFrom(all).map(a => [a.key, a])); return remIdx; }
const remOf = r => { const k = keyOf(r); return k ? remIdx.get(k) || null : null; };
// pastille « fiole + seuil » en haut à droite d'une carte d'anticorps (rouge si le seuil est atteint) ; null sans rappel
function remTag(r){
  const a = remOf(r); if (!a) return null;
  const e = document.createElement('i'); e.className = 'remtag' + (a.low ? ' low' : ''); e.innerHTML = ICON.vial + '<b></b>';
  e.querySelector('b').textContent = a.threshold; e.title = t(a.low ? 'remTagLow' : 'remTagTip', { n: a.threshold, c: a.count }); return e;
}
// boîtes (comptées par le rappel) qui contiennent un anticorps à son seuil : id de boîte → [noms]
function lowBoxes(all){
  const m = new Map();
  for (const r of all){ if (!inStock(r) || !r.box) continue; const a = remOf(r); if (!a || !a.low || (a.ignore || []).includes(r.box)) continue;
    if (!m.has(r.box)) m.set(r.box, new Set()); m.get(r.box).add(a.label); }
  return m;
}
function paintRemBtn(r){ const b = $('btnRemind'); if (!b) return; const on = !!(keyOf(r) && reminders()[keyOf(r)]); b.innerHTML = '<span></span>' + (on ? ICON.check : ''); b.firstChild.textContent = t('remSetBtn'); b.classList.toggle('remon', on); }
const elseTxt = a => a.elsewhere.length ? t('remElse', { s: a.elsewhere.map(e => t('remElseOne', { n: e.n, b: e.box + (e.room ? ' · ' + e.room : '') })).join(', ') }) : '';
async function refreshBell(){
  const al = alertsFrom(await DB.all()); remIdx = new Map(al.map(a => [a.key, a])); const low = al.filter(a => a.low);
  $('bellDot').classList.toggle('hidden', !low.length); const rb = document.querySelector('#regBell .rbdot'); if (rb) rb.classList.toggle('hidden', !low.length);
  $('bellMsg').classList.toggle('hidden', !low.length);
  if (low.length){ const a = low[0], e = elseTxt(a); $('bellMsg').textContent = low.length > 1 ? t('manyLow', { n: low.length }) : (a.count ? t('onlyLeft', { n: a.count, s: a.label }) : t('noneLeft', { s: a.label })) + (e ? ' · ' + e : ''); }
}
// Fenêtre du rappel : seuil + boîtes comptées. keys : clés d'anticorps (le nombre de fioles de chaque boîte est affiché).
// Renvoie { threshold, ignore } ou null.
function remDialog({ title, text, value = 1, ignore = [], keys = [] }){
  return new Promise(done => {
    const d = $('remDlg'), list = $('rdList'), inp = $('rdN'), ks = new Set(keys), ign = new Set(ignore);
    $('rdTitle').textContent = title; $('rdText').textContent = text; inp.value = value;
    const step = k => { inp.value = Math.max(0, (parseInt(inp.value, 10) || 0) + k); };
    $('rdMinus').onclick = () => step(-1); $('rdPlus').onclick = () => step(1);
    DB.all().then(all => {
      const bsAll = new Map(store.get('boxes', []).map(b => [b.id, b])), n = new Map();
      for (const r of all) if (inStock(r) && ks.has(keyOf(r))){ const bk = boxKey(r, bsAll); n.set(bk, (n.get(bk) || 0) + 1); }
      list.innerHTML = '';
      const row = (id, label, sub) => {
        const l = document.createElement('label'), c = document.createElement('input'), sp = document.createElement('span'), sm = document.createElement('small');
        c.type = 'checkbox'; c.value = id; c.checked = !ign.has(id); sp.textContent = label; if (sub) sp.title = sub;
        const k = n.get(id) || 0; sm.textContent = k ? t('remHas', { n: k }) : ''; l.classList.toggle('has', !!k);
        l.append(c, sp, sm); list.appendChild(l);
      };
      // boîtes groupées par pièce ; celles qui contiennent l'anticorps d'abord dans chaque pièce
      const g = new Map();
      for (const b of Boxes.list()){ const r = roomOf(b); if (!g.has(r)) g.set(r, []); g.get(r).push(b); }
      for (const r of [...g.keys()].sort(roomSort)){
        const h = document.createElement('div'); h.className = 'rdroom'; h.textContent = r || t('remNoRoom'); list.appendChild(h);
        for (const b of g.get(r).sort((x, y) => (n.get(y.id) || 0) - (n.get(x.id) || 0) || x.name.localeCompare(y.name, undefined, { numeric: true }))) row(b.id, b.name);
      }
      const h = document.createElement('div'); h.className = 'rdroom'; h.textContent = '—'; list.appendChild(h); row('-', t('remNoBox'));
    });
    const boxes = () => [...list.querySelectorAll('input')];
    $('rdAll').onclick = () => boxes().forEach(c => c.checked = true);
    $('rdNone').onclick = () => boxes().forEach(c => c.checked = false);
    let finished = false;
    const end = v => { if (finished) return; finished = true; d.removeEventListener('close', onClose); if (d.open) d.close(); done(v); };
    const onClose = () => { if (!d.open) end(null); };
    $('rdOk').onclick = () => {
      // ignorées = décochées ; une boîte que la personne ne voit pas (autre équipe) garde son état
      const shown = boxes(), seen = new Set(shown.map(c => c.value));
      end({ threshold: Math.max(0, parseInt(inp.value, 10) || 0), ignore: [...[...ign].filter(x => !seen.has(x)), ...shown.filter(c => !c.checked).map(c => c.value)] });
    };
    $('rdCancel').onclick = () => end(null);
    d.addEventListener('close', onClose);
    d.showModal();
  });
}
async function setReminder(r){
  const k = keyOf(r); if (!k){ toast(t('remNoKey')); return; }
  const rs = reminders(), cur = rs[k] || {};
  const v = await remDialog({ title: t('remTitle', { s: nameOf(r) }), text: t('remAskShort'), value: cur.threshold != null ? cur.threshold : 1, ignore: cur.ignore || [], keys: [k] }); if (!v) return;
  const rs2 = reminders(); rs2[k] = { ...(rs2[k] || {}), threshold: v.threshold, ignore: v.ignore, label: nameOf(r), cat: (r.fields || {}).cat || '' }; store.set('reminders', rs2);
  logAct('reminder', r, { threshold: v.threshold, ignored: v.ignore.length }); toast(t('remSet', { s: nameOf(r), n: v.threshold })); await refreshBell(); paintRemBtn(r); renderRegister();
}
// Tous les anticorps d'un panel d'un coup (citations.js) : recs = fioles du panel. Renvoie le nombre de rappels posés.
async function setReminders(recs, title){
  const by = new Map(); for (const r of recs){ const k = keyOf(r); if (k && !by.has(k)) by.set(k, r); }
  if (!by.size){ toast(t('pnRemNone')); return 0; }
  const rs = reminders(), ex = [...by.keys()].map(k => rs[k]).filter(Boolean);
  const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
  const ign = ex.length && ex.every(x => same(x.ignore, ex[0].ignore)) ? ex[0].ignore || [] : [];
  const th = ex.length && ex.every(x => x.threshold === ex[0].threshold) ? ex[0].threshold : 1;
  const v = await remDialog({ title: t('pnRemT', { s: title }), text: t('pnRemX', { n: by.size }), value: th, ignore: ign, keys: [...by.keys()] }); if (!v) return 0;
  const rs2 = reminders();
  for (const [k, r] of by) rs2[k] = { ...(rs2[k] || {}), threshold: v.threshold, ignore: v.ignore, label: nameOf(r), cat: (r.fields || {}).cat || '' };
  store.set('reminders', rs2);
  if (window.Sync) Sync.log('panel-reminders', title, { n: by.size, threshold: v.threshold, ignored: v.ignore.length });
  toast(t('remSetMany', { n: by.size, t: v.threshold })); await refreshBell(); return by.size;
}
// retirer les rappels de tous les anticorps d'un panel (v1.74)
async function clearReminders(recs, title){
  const rs = reminders(), ks = [...new Set(recs.map(keyOf).filter(k => k && rs[k]))]; if (!ks.length) return 0;
  const ok = await choose({ title: t('pnRemOffT', { s: title }), text: t('pnRemOffX', { n: ks.length }), options: [{ label: t('pnRemOffGo', { n: ks.length }), value: 1, primary: true }] }); if (!ok) return 0;
  const rs2 = reminders(); for (const k of ks) delete rs2[k]; store.set('reminders', rs2);
  if (window.Sync) Sync.log('panel-reminders-off', title, { n: ks.length });
  toast(t('pnRemOffDone', { n: ks.length })); await refreshBell(); return ks.length;
}
// État de la cloche d'un panel : null (rien à suivre), 'off' (un anticorps sans rappel), 'ok', 'low' (seuil atteint). Synchrone.
function bellOf(recs, all){
  const ks = new Set(recs.map(keyOf).filter(Boolean)); if (!ks.size) return null;
  const rs = reminders(), missing = [...ks].filter(k => !rs[k]).length;
  if (missing) return { st: 'off', n: missing };
  const low = alertsFrom(all).filter(a => a.low && ks.has(a.key)).length;
  return low ? { st: 'low', n: low } : { st: 'ok', n: 0 };
}
async function openReminders(){
  const list = $('remList'), all = (await alerts()).sort((a, b) => b.low - a.low || a.label.localeCompare(b.label));
  list.innerHTML = '';
  if (!all.length) list.innerHTML = `<li class="empty">${t('noReminders')}</li>`;
  for (const a of all){
    const li = document.createElement('li'); li.className = 'remrow' + (a.low ? ' low' : '');
    li.innerHTML = '<div><b></b><span></span><span class="relse"></span></div><label><span></span><input type="number" min="0" inputmode="numeric"></label><button class="btn sm rbx" type="button"></button><button class="btn sm rdel" type="button"></button>';
    li.querySelector('b').textContent = (a.low ? '! ' : '') + a.label;
    const ni = (a.ignore || []).length;
    li.querySelector('div span').textContent = (a.cat ? 'Cat ' + a.cat + ' · ' : '') + t('inStock', { n: a.count }) + ' · ' + (ni ? t('remIgnoring', { n: ni }) : t('remAllBoxes'));
    const e = li.querySelector('.relse'); e.textContent = elseTxt(a); e.classList.toggle('hidden', !a.elsewhere.length);
    li.querySelector('label span').textContent = t('remWhen');
    const inp = li.querySelector('input'); inp.value = a.threshold;
    inp.onchange = () => { const rs = reminders(); if (rs[a.key]){ rs[a.key].threshold = Math.max(0, parseInt(inp.value, 10) || 0); store.set('reminders', rs); refreshBell(); openReminders(); } };
    const bx = li.querySelector('.rbx'); bx.textContent = t('remBoxesBtn');
    bx.onclick = async () => {
      const v = await remDialog({ title: t('remTitle', { s: a.label }), text: t('remAskShort'), value: a.threshold, ignore: a.ignore || [], keys: [a.key] }); if (!v) return;
      const rs = reminders(); if (!rs[a.key]) return; rs[a.key].threshold = v.threshold; rs[a.key].ignore = v.ignore; store.set('reminders', rs);
      if (window.Sync) Sync.log('reminder', a.label, { threshold: v.threshold, ignored: v.ignore.length }); refreshBell(); openReminders();
    };
    const del = li.querySelector('.rdel'); del.textContent = t('remDelete');
    del.onclick = () => { const rs = reminders(); delete rs[a.key]; store.set('reminders', rs); if (window.Sync) Sync.log('reminder-delete', a.label); refreshBell(); openReminders(); };
    list.appendChild(li);
  }
  $('remPage').classList.add('open');
}
$('btnBell').onclick = openReminders;
$('bellMsg').onclick = openReminders;
$('remClose').onclick = () => $('remPage').classList.remove('open');

// ---------- Pièces (admin, Réglages → Rooms, v1.48 ; communes à toutes les équipes depuis v1.49) ----------
// Une seule liste de pièces pour tout le monde (table Supabase « rooms »). Chaque pièce avec ses boîtes ; une boîte peut
// changer de pièce d'ici. Renommer change la pièce de chaque boîte (vers une pièce existante : les deux sont réunies) ;
// supprimer met ses boîtes en « no room ». Les fioles n'ont pas de pièce à elles : elles suivent leur boîte.
function allRooms(){
  const n = new Map();
  for (const r of store.get('rooms', [])) if ((r.name || '').trim()) n.set(r.name.trim(), []);
  for (const b of store.get('boxes', [])){ const r = roomOf(b); if (r){ if (!n.has(r)) n.set(r, []); n.get(r).push(b); } }
  return [...n].sort((a, b) => roomSort(a[0], b[0]));
}
// boîtes de la pièce « from » → pièce « to » ('' = no room) ; « from » retirée de la liste des pièces
function moveRoom(from, to){
  const bs = store.get('boxes', []); let n = 0;
  for (const b of bs) if (roomOf(b) === from){ b.room = to; n++; }
  if (n) store.set('boxes', bs);
  let rs = store.get('rooms', []).filter(r => (r.name || '').trim() !== from);
  if (to && !rs.some(r => r.name.trim().toLowerCase() === to.toLowerCase())) rs = [...rs, { name: to, created: Date.now() }];
  store.set('rooms', rs);
  if (store.get('lastRoom', '') === from) store.set('lastRoom', to);
  if (store.get('roomFilter', null) === from) store.set('roomFilter', to || null);
  return n;
}
async function openRooms(){
  const admin = !!(window.Sync && Sync.all);
  if (admin && !Sync.teams.length){ try { await Sync.loadTeams(); } catch (e){} }
  const teamName = b => admin ? (Sync.teams.find(x => x.id === Sync.tidOf(b)) || {}).name || '' : '';
  const list = $('rmList'); list.innerHTML = '';
  const rooms = allRooms(), none = store.get('boxes', []).filter(b => !roomOf(b)).sort(byName);
  const boxLine = (ul, b) => {
    const li = document.createElement('li'); li.className = 'rmbox';
    li.innerHTML = '<span class="ric"></span><b></b><em></em><button class="btn sm" type="button"></button>';
    li.querySelector('.ric').innerHTML = ICON.box; li.querySelector('b').textContent = b.name; li.querySelector('em').textContent = teamName(b);
    const mv = li.querySelector('.btn'); mv.textContent = t('rmMoveBox');
    mv.onclick = async () => {
      const r = mv.getBoundingClientRect(), v = await Boxes.pickRoom({ x: r.left, y: r.bottom + 2 }, roomOf(b));
      if (v == null || v === roomOf(b)) return;
      Boxes.setRoom(b.id, v); toast(t('rmBoxMoved', { b: b.name, s: v || t('roomNone') })); openRooms(); renderRegister();
    };
    ul.appendChild(li);
  };
  const group = (name, boxes) => {
    const li = document.createElement('li'); li.className = 'rmroom';
    li.innerHTML = '<div class="rmhead"><i class="rsw"></i><span class="ric"></span><b></b><span class="rmn"></span></div><ul></ul>';
    li.querySelector('.rsw').style.background = roomCol(name); li.querySelector('.ric').innerHTML = ICON.room;
    li.querySelector('b').textContent = name || t('roomNoneItem');
    li.querySelector('.rmn').textContent = t(boxes.length === 1 ? 'roomBox1' : 'roomBoxes', { n: boxes.length });
    if (name){
      const head = li.querySelector('.rmhead');
      const bRen = document.createElement('button'), bDel = document.createElement('button');
      bRen.type = bDel.type = 'button'; bRen.className = 'btn sm'; bDel.className = 'btn sm danger'; bRen.textContent = t('tmRename'); bDel.textContent = t('remDelete');
      head.append(bRen, bDel);
      bRen.onclick = async () => {
        const v = ((await ask({ title: name, text: t('rmRenAsk'), value: name })) || '').trim(); if (!v || v === name) return;
        const ex = rooms.find(x => x[0].toLowerCase() === v.toLowerCase() && x[0] !== name);
        if (ex && !confirm(t('rmMerge', { s: name, d: ex[0] }))) return;
        const to = ex ? ex[0] : v, n = moveRoom(name, to);
        if (window.Sync) Sync.log('room-rename', name, { to, boxes: n });
        toast(t('rmRenamed', { s: to })); openRooms(); renderRegister();
      };
      bDel.onclick = async () => {
        if (!confirm(boxes.length ? t('rmDelHas', { s: name, n: boxes.length }) : t('rmDelAsk', { s: name }))) return;
        const n = moveRoom(name, '');
        if (window.Sync) Sync.log('room-delete', name, { boxes: n });
        toast(t('rmDeleted', { s: name })); openRooms(); renderRegister();
      };
    }
    const ul = li.querySelector('ul');
    if (!boxes.length){ const e = document.createElement('li'); e.className = 'note'; e.textContent = t('rmNoBox'); ul.appendChild(e); }
    for (const b of boxes.sort(byName)) boxLine(ul, b);
    list.appendChild(li);
  };
  if (!rooms.length){ const li = document.createElement('li'); li.className = 'note'; li.textContent = t('rmNone'); list.appendChild(li); }
  for (const [name, boxes] of rooms) group(name, boxes);
  if (none.length) group('', none);
  $('roomsPage').classList.add('open');
}
$('rmAdd').innerHTML = ICON.plus + '<span></span>'; $('rmAdd').lastChild.textContent = t('nrItem');
$('rmAdd').onclick = async () => { if (await Boxes.newRoom()){ openRooms(); renderRegister(); } };
$('accRooms').onclick = () => { closeSheets(); openRooms(); };
$('rmClose').onclick = () => $('roomsPage').classList.remove('open');

window.Inventory = {
  renderTab, keyOf, inStock, consume, startMove, dotOf,
  // pour la recherche (index.html) : une ligne de boîte, et ouvrir une boîte
  boxRow(list, b, cnt, go){ const L = b.layout; row(list, b.name, t('boxFill', { n: cnt, t: Boxes.slotsOf(L).length }), [b.room || t('roomNone'), L.preset || L.rows + ' × ' + L.cols].join(' · '), go, '', 'box'); },
  newBox: () => newBox(),   // bouton « + New box » en haut de l'onglet Boxes (v1.41)
  openBoxView(id){ tab = 'boxes'; openBox = id; markTab('boxes'); renderRegister(); },
  // la case reste entourée de rouge ~5 s puis s'efface (la grille est dessinée après le rendu : on l'attend)
  async showInBox(id, pos){
    tab = 'boxes'; openBox = id; moveSel = null; markTab('boxes'); await renderRegister();
    for (let i = 0; i < 60; i++){
      const el = document.querySelector(`.bv-grid .slot[data-pos="${CSS.escape(pos)}"]`);
      // v1.16 : les autres fioles sont grisées 1 s puis reviennent à la normale en 1 s, en plus du cadre rouge
      const bg = el && el.closest('.bgrid'); if (bg){ bg.classList.remove('spot'); void bg.offsetWidth; bg.classList.add('spot'); setTimeout(() => bg.classList.remove('spot'), 2300); }
      if (el){ el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); setTimeout(() => el.classList.remove('flash'), 7000); return; }
      await new Promise(r => setTimeout(r, 50));
    }
  },
  dropPick(){ moveSel = null; renderRegister(); },
  home(){ moveSel = null; moveSess = null; $('movePad').classList.add('hidden'); tab = 'boxes'; openBox = null; markTab('boxes'); }, restore, consumeScan, setReminder, setReminders, clearReminders, bellOf, remIndex, remTag, paintRemBtn, refreshBell,
  // v1.80 : vue de l'inventaire (onglet, boîte ouverte), gardée pendant un rescan pour y revenir ensuite
  view(){ return { tab, openBox }; }, setView(v){ if (!v) return; tab = v.tab; openBox = v.openBox; markTab(tab); },
  get tab(){ return tab; }, setTab, get openBoxId(){ return tab === 'boxes' ? openBox : null; },
  exportData: () => ({ reminders: reminders() }),
  importData(d){ if (d && d.reminders) store.set('reminders', { ...d.reminders, ...reminders() }); refreshBell(); }
};
refreshBell();
})();
