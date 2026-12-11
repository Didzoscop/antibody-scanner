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
// Admin : sa copie locale contient toutes les équipes (sync.js, v0.64) ; les boîtes sont rangées par équipe.
let teamsAsked = false;
async function renderBoxes(list, recs){
  const bs = Boxes.list(), admin = !!(window.Sync && Sync.all);
  if (openBox){ const b = bs.find(x => x.id === openBox); if (b) return renderBox(list, recs, b); openBox = null; }
  const n = new Map(); for (const r of recs) if (inStock(r) && r.box && r.pos) n.set(r.box, (n.get(r.box) || 0) + 1);
  const boxRow = b => {
    const L = b.layout, k = n.get(b.id) || 0, tot = Boxes.slotsOf(L).length;
    const el = row(list, b.name, t('boxFill', { n: k, t: tot }), [b.room || t('roomNone'), L.preset || L.rows + ' × ' + L.cols].join(' · '), () => { openBox = b.id; renderRegister(); }, '', 'box');
    // barre de remplissage sous les lignes de la boîte (v0.89, de nouveau en v0.92) ; orange à 90 %, rouge pleine
    const bar = document.createElement('i'), pc = Math.round(100 * k / Math.max(1, tot)); bar.className = 'fillbar' + (pc >= 100 ? ' full' : pc >= 90 ? ' high' : '');
    bar.innerHTML = '<b></b>'; bar.firstChild.style.width = Math.min(100, pc) + '%'; bar.title = pc + ' %';
    el.querySelector('div').appendChild(bar);
  };
  if (!bs.length){ list.innerHTML = `<li class="empty">${t('noBoxes')}</li>`; return; }
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  if (!admin){ for (const b of bs.slice().sort(byName)) boxRow(b); return; }
  if (!Sync.teams.length && !teamsAsked){ teamsAsked = true; Sync.loadTeams().then(renderRegister).catch(() => {}); }
  const groups = new Map(); for (const b of bs.slice().sort(byName)){ const k = Sync.tidOf(b); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); }
  const name = id => (Sync.teams.find(x => x.id === id) || {}).name || '…';
  for (const id of [...groups.keys()].sort((a, b) => name(a).localeCompare(name(b)))){
    const li = document.createElement('li'); li.className = 'teamhead'; li.textContent = name(id); list.appendChild(li);
    for (const b of groups.get(id)) boxRow(b);
  }
}
// point d'état en bas à droite de chaque case : rouge = lecture ratée (scan partiel ou rien lu), vert = vérifiée par
// la personne ou confirmée par Antibody Registry, orange = vérification manuelle nécessaire ; rien sinon (pas encore lu
// ou vérifié, type « else »)
function dotOf(r){
  const f = r.fields || {};
  if (r.todo) return 'list';   // dans la checklist : violet, quel que soit le reste
  if (r.partial || (r.read && !r.manual && !['marker', 'cat', 'lot', 'fluor'].some(k => f[k]))) return 'bad';
  if (isChecked(r) || (window.Verify && Verify.state(r) === 'confirmed')) return 'ok';
  if (window.Verify && Verify.state(r) === 'check') return 'warn';
  // pas vérifiable par le registre (pas de catalogue, type « else ») : vérification manuelle → orange (v0.78 ; avant,
  // aucune pastille) ; vérification pas encore faite (en attente du réseau) : gris
  if (r.type === 'else' || String(f.cat || '').replace(/[^A-Za-z0-9]/g, '').length < 4) return 'warn';
  return 'wait';
}
async function renderBox(list, recs, b){
  const li = document.createElement('li'); li.className = 'boxview';
  // Disposition A (v0.96, choix de l'utilisateur) : la grille au centre, sur toute la hauteur ; à gauche ce qui décrit la
  // boîte (retour, nom, pièce, équipe, jauge, lasers), à droite les actions, Delete box en bas ; « + » carré collé à
  // droite de la grille. Les boutons + / Backup / CSV de la barre de l'inventaire sont masqués pendant ce temps.
  li.innerHTML = '<div class="bv-left"><button class="btn sm bv-back" type="button"></button>'
    + '<div class="bv-title"><b></b><span class="bv-rm"></span><button class="btn sm bv-pen" type="button">✎</button></div>'
    + '<form class="bv-edit hidden"><input class="bv-name" autocomplete="off"><input class="bv-roomin" list="roomList" autocomplete="off">'
    + '<button class="btn sm primary" type="submit"></button><button class="btn sm bv-cancel" type="button"></button></form>'
    + '<div class="bv-tools hidden"><button class="btn sm bv-merge" type="button"></button><button class="btn sm bv-unmerge" type="button"></button><span class="note bv-hint"></span><button class="btn sm primary bv-mgok hidden" type="button"></button></div>'
    + '<button class="btn sm bv-team hidden" type="button"></button>'
    + '<div class="bv-leg"><span class="bv-gauge"><i><b></b></i><em></em></span><span class="bv-lasers"></span></div><button class="btn sm bv-reorg" type="button"></button></div>'
    + '<div class="bv-center"><div class="bv-gwrap"><div class="bv-grid"></div><button class="btn iconbtn bv-add" type="button"></button></div></div>'
    + '<div class="bv-right"><button class="btn sm bv-review" type="button"></button><button class="btn sm bv-reread hidden" type="button"></button>'
    + '<button class="btn sm bv-backup" type="button"></button><button class="btn sm bv-csv" type="button"></button><span class="bv-sp"></span>'
    + '<button class="btn sm danger bv-del" type="button"></button></div>';
  document.querySelector('.rp-main').classList.add('boxopen');
  const add = li.querySelector('.bv-add'); add.innerHTML = ICON.plus; add.setAttribute('aria-label', t('addManual')); add.title = t('addManual');
  add.onclick = () => addInBox(b);   // ajout à la main directement dans cette boîte (choix de la case)
  const ic = (sel, icon, txt) => { const x = li.querySelector(sel); x.innerHTML = ICON[icon] + '<span></span>'; x.lastChild.textContent = txt; return x; };   // icône + texte (v1.00)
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
  li.querySelector('b').textContent = b.name; li.querySelector('.bv-rm').textContent = b.room ? '· ' + b.room : '· ' + t('roomNone');
  li.querySelector('.bv-pen').setAttribute('aria-label', t('boxEdit'));
  ni.placeholder = t('boxName'); ri.placeholder = t('roomPh');
  form.querySelector('[type=submit]').textContent = t('save'); li.querySelector('.bv-cancel').textContent = t('cancel');
  // crayon : nom, pièce, et en haut Merge / Unmerge pour les cases (le mode reste ouvert d'un rendu à l'autre)
  const tools = li.querySelector('.bv-tools'), hint = li.querySelector('.bv-hint'), mgok = li.querySelector('.bv-mgok');
  const openEdit = () => { ni.value = b.name; ri.value = b.room || ''; Boxes.fillRooms(); title.classList.add('hidden'); form.classList.remove('hidden'); tools.classList.remove('hidden'); };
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
    if (name !== b.name) await Boxes.rename(b.id, name);
    toast(t('boxEdited')); editBox = null; gridMode = null; renderRegister();
  };
  li.querySelector('.bv-reorg').textContent = t('reorg'); li.querySelector('.bv-reorg').onclick = () => openReorg(b.id);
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
  ctr.style.height = avail + 'px'; g.style.height = avail + 'px'; g.style.width = Math.max(200, ctr.clientWidth - 64) + 'px';
  // Un appui sur une fiole ouvre sa fiche (étiquette + champs modifiables). Déplacer : appui long (téléphone), clic droit
  // (ordinateur) ou bouton « Move » de la fiche : croix de flèches ; chaque flèche pousse la fiole d'une case (échange si
  // la case est prise), un appui sur une case vide l'y envoie.
  if (moveSel && (moveSel.box !== b.id || !byPos.has(moveSel.pos))) moveSel = null;   // fiole prise ailleurs : lâchée (la session continue)
  const cellsOf = s => { const out = []; for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) out.push(r + ',' + c); return out; };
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
/* Réorganiser une boîte (v1.14) : page plein écran avec la grille seule. Un appui prend une fiole, un 2e appui sur une
   case la pose (case prise : les deux fioles s'échangent ; la même fiole : reposée). Plusieurs fioles à la suite, Undo /
   Redo, « Done » (ou Échap) ramène à la boîte. Chaque déplacement est écrit tout de suite (journal : move). */
let reorg = null;   // { box, sel: id de la fiole prise, hist: [[{ id, a, b }]], at }
async function setPos(moves){   // moves : [{ id, to: { box, boxName, pos } }], appliqués ensemble (échange possible)
  const all = await DB.all(), ids = new Set(moves.map(m => m.id));
  for (const m of moves) if (all.some(r => !ids.has(r.id) && r.box === m.to.box && r.pos === m.to.pos && inStock(r))){ toast(t('swTaken', { p: m.to.pos })); return false; }
  for (const m of moves){
    const x = all.find(r => r.id === m.id); if (!x) return false;
    const det = { fromBox: x.boxName || '', fromPos: x.pos || '', toBox: m.to.boxName, toPos: m.to.pos };
    x.box = m.to.box; x.boxName = m.to.boxName; x.pos = m.to.pos; await DB.put(x); logAct('move', x, det);
  }
  return true;
}
function openReorg(boxId){
  reorg = { box: boxId, sel: null, hist: [], at: 0 };
  $('reorgPage').classList.add('open'); drawReorg();
}
function closeReorg(){ if (!reorg) return; reorg = null; $('reorgPage').classList.remove('open'); renderRegister(); }
let roBusy = false;
async function drawReorg(){
  if (!reorg) return;
  const b = Boxes.list().find(x => x.id === reorg.box); if (!b){ closeReorg(); return; }
  const recs = await DB.all(), occ = new Map(), byPos = new Map();
  for (const r of recs) if (inStock(r) && r.box === b.id && r.pos){ const f = r.fields || {}; occ.set(r.pos, { id: r.id, short: f.marker || '•', sub: f.fluor || '', long: nameOf(r), dot: dotOf(r) }); byPos.set(r.pos, r); }
  const cur = reorg.sel && recs.find(r => r.id === reorg.sel && r.box === b.id && r.pos);
  if (!cur) reorg.sel = null;
  $('roTitle').textContent = t('roTitle', { s: b.name });
  $('roHint').textContent = cur ? t('roDrop', { s: nameOf(cur), p: cur.pos }) : t('roPick');
  $('roHint').classList.toggle('on', !!cur);
  $('roCount').textContent = t('roCount', { n: reorg.at });
  $('roUndo').innerHTML = ICON.undo; $('roRedo').innerHTML = ICON.redo;
  $('roCancel').disabled = reorg.at === 0;
  $('roUndo').disabled = reorg.at === 0; $('roRedo').disabled = reorg.at >= reorg.hist.length;
  Boxes.drawGrid($('roGrid'), b.layout, { occupied: occ, selected: s => !!cur && s.label === cur.pos,
    onTap: async s => {
      if (roBusy || !reorg) return;
      const r = byPos.get(s.label);
      if (!cur){ if (r){ reorg.sel = r.id; drawReorg(); } return; }
      if (r && r.id === cur.id){ reorg.sel = null; drawReorg(); return; }
      const A = { box: b.id, boxName: b.name, pos: cur.pos }, B = { box: b.id, boxName: b.name, pos: s.label };
      const step = [{ id: cur.id, a: A, b: B }, ...(r ? [{ id: r.id, a: B, b: A }] : [])];
      roBusy = true;
      try { if (await setPos(step.map(m => ({ id: m.id, to: m.b })))){ reorg.hist = reorg.hist.slice(0, reorg.at); reorg.hist.push(step); reorg.at++; reorg.sel = null; } }
      finally { roBusy = false; }
      drawReorg();
    } });
}
async function roStep(dir){
  if (!reorg || roBusy) return; const h = dir < 0 ? reorg.hist[reorg.at - 1] : reorg.hist[reorg.at]; if (!h) return;
  roBusy = true;
  try { if (await setPos(h.map(m => ({ id: m.id, to: dir < 0 ? m.a : m.b })))){ reorg.at += dir; reorg.sel = null; } }
  finally { roBusy = false; }
  drawReorg();
}
$('roUndo').onclick = () => roStep(-1); $('roRedo').onclick = () => roStep(1);
$('roDone').onclick = closeReorg;
// Tout annuler (v1.15) : chaque fiole déplacée revient à sa place d'avant la page Réorganiser, puis on sort
$('roCancel').onclick = async () => {
  if (!reorg || roBusy) return;
  const first = new Map(), last = new Map();
  for (const step of reorg.hist.slice(0, reorg.at)) for (const m of step){ if (!first.has(m.id)) first.set(m.id, m.a); last.set(m.id, m.b); }
  const moves = [...first].filter(([id, a]) => a.pos !== last.get(id).pos).map(([id, a]) => ({ id, to: a }));
  if (moves.length && !confirm(t('roCancelAsk', { n: moves.length }))) return;
  roBusy = true; try { if (moves.length) await setPos(moves); } finally { roBusy = false; }
  closeReorg();
};
document.addEventListener('keydown', e => { if (reorg && e.key === 'Escape'){ if (reorg.sel){ reorg.sel = null; drawReorg(); } else closeReorg(); } });
addEventListener('resize', () => { if (reorg){ clearTimeout(drawReorg.t); drawReorg.t = setTimeout(drawReorg, 150); } });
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
const reminders = () => store.get('reminders', {});
async function alerts(){
  const rs = reminders(), recs = (await DB.all()).filter(inStock), n = new Map();
  for (const r of recs){ const k = keyOf(r); if (k) n.set(k, (n.get(k) || 0) + 1); }
  return Object.entries(rs).map(([k, v]) => ({ key: k, ...v, count: n.get(k) || 0 })).map(a => ({ ...a, low: a.count <= a.threshold }));
}
async function refreshBell(){
  const low = (await alerts()).filter(a => a.low);
  $('bellDot').classList.toggle('hidden', !low.length);
  $('bellMsg').classList.toggle('hidden', !low.length);
  if (low.length) $('bellMsg').textContent = low.length > 1 ? t('manyLow', { n: low.length }) : low[0].count ? t('onlyLeft', { n: low[0].count, s: low[0].label }) : t('noneLeft', { s: low[0].label });
}
async function setReminder(r){
  const k = keyOf(r); if (!k){ toast(t('remNoKey')); return; }
  const rs = reminders(), cur = rs[k] ? rs[k].threshold : 1;
  const v = await ask({ title: t('remTitle', { s: nameOf(r) }), text: t('remAskShort'), value: cur, type: 'number', min: 0 }); if (v === null) return;
  const n = Math.max(0, parseInt(v, 10) || 0);
  rs[k] = { threshold: n, label: nameOf(r), cat: (r.fields || {}).cat || '' }; store.set('reminders', rs);
  logAct('reminder', r, { threshold: n }); toast(t('remSet', { s: nameOf(r), n })); refreshBell();
}
async function openReminders(){
  const list = $('remList'), all = (await alerts()).sort((a, b) => b.low - a.low || a.label.localeCompare(b.label));
  list.innerHTML = '';
  if (!all.length) list.innerHTML = `<li class="empty">${t('noReminders')}</li>`;
  for (const a of all){
    const li = document.createElement('li'); li.className = 'remrow' + (a.low ? ' low' : '');
    li.innerHTML = '<div><b></b><span></span></div><label><span></span><input type="number" min="0" inputmode="numeric"></label><button class="btn sm" type="button"></button>';
    li.querySelector('b').textContent = (a.low ? '! ' : '') + a.label;
    li.querySelector('div span').textContent = (a.cat ? 'Cat ' + a.cat + ' · ' : '') + t('inStock', { n: a.count });
    li.querySelector('label span').textContent = t('remWhen');
    const inp = li.querySelector('input'); inp.value = a.threshold;
    inp.onchange = () => { const rs = reminders(); if (rs[a.key]){ rs[a.key].threshold = Math.max(0, parseInt(inp.value, 10) || 0); store.set('reminders', rs); refreshBell(); openReminders(); } };
    const del = li.querySelector('.btn'); del.textContent = t('remDelete');
    del.onclick = () => { const rs = reminders(); delete rs[a.key]; store.set('reminders', rs); if (window.Sync) Sync.log('reminder-delete', a.label); refreshBell(); openReminders(); };
    list.appendChild(li);
  }
  $('remPage').classList.add('open');
}
$('btnBell').onclick = openReminders;
$('bellMsg').onclick = openReminders;
$('remClose').onclick = () => $('remPage').classList.remove('open');

window.Inventory = {
  renderTab, keyOf, inStock, consume, startMove, dotOf,
  // pour la recherche (index.html) : une ligne de boîte, et ouvrir une boîte
  boxRow(list, b, cnt, go){ const L = b.layout; row(list, b.name, t('boxFill', { n: cnt, t: Boxes.slotsOf(L).length }), [b.room || t('roomNone'), L.preset || L.rows + ' × ' + L.cols].join(' · '), go, '', 'box'); },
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
  home(){ moveSel = null; moveSess = null; $('movePad').classList.add('hidden'); tab = 'boxes'; openBox = null; markTab('boxes'); }, restore, consumeScan, setReminder, refreshBell,
  get tab(){ return tab; }, setTab, get openBoxId(){ return tab === 'boxes' ? openBox : null; },
  exportData: () => ({ reminders: reminders() }),
  importData(d){ if (d && d.reminders) store.set('reminders', { ...d.reminders, ...reminders() }); refreshBell(); }
};
refreshBell();
})();
