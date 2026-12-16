/* Base partagée (Supabase) : connexion par équipe et synchronisation de l'inventaire.
   - Connexion : on choisit son équipe dans un menu et on tape le mot de passe de l'équipe (un compte Supabase par
     équipe, adresse technique abscanner-team-…@malaghan.org.nz). L'équipe « Admin » crée, renomme, supprime les équipes et change leur
     mot de passe. Aucun mot de passe dans le code.
   - Le téléphone garde une copie complète (IndexedDB) : l'app marche sans réseau. Toutes les 30 s, au retour du réseau
     et après chaque modification, les changements partent vers la table `items` (fioles, boîtes, formats, rappels) et
     ceux des autres téléphones de l'équipe arrivent. En cas de conflit, la modification la plus récente gagne.
   - Images des étiquettes : stockage « labels », dossier de l'équipe ; téléchargées à la demande sur les autres téléphones.
   Script SQL de la base : supabase/setup.sql. */
(function(){
'use strict';
const SB_URL = 'https://mzvtqxodajmwakkjngzb.supabase.co';
const SB_KEY = 'sb_publishable_HWYrBFstjxyFHxn0MY8BrA_1pi5IDXA';   // clé publique, faite pour être dans l'app (accès réglé par RLS)
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';

let sb = null, team = store.get('team', null), syncing = false, again = false, soon = null, teams = [];
/* Admin (v0.64) : il voit et modifie l'inventaire de TOUTES les équipes en même temps, sans « travailler pour » une
   équipe. Sa copie locale contient tout ; chaque fiole garde son équipe (rec.team), chaque boîte, pièce, format ou rappel
   la sienne (team_id) ; chaque envoi part vers l'équipe de l'élément. Une fiole rangée dans la boîte d'une autre équipe
   change d'équipe (retag → moveFrom : copie dans la nouvelle équipe, suppression notée dans l'ancienne). */
const ALL = () => !!(team && team.is_admin);
const tidOf = x => (x && (x.team || x.team_id)) || (team && team.id);
// ancien mode « Working for » (v0.56–0.63) : on revient à l'équipe Admin, et on repart d'une copie complète
if (team && team.is_admin && team.home){ team = { id: team.home, name: team.homeName || 'Admin', is_admin: true }; store.set('team', team); store.set('needWipe', true); }
// ID de la personne (« lhenry » pour lhenry@malaghan.org.nz) : déclaré à la connexion, gardé sur le téléphone. Il signe
// les modifications et le journal ; il n'est pas vérifié (le mot de passe est celui de l'équipe).
const DOMAIN = '@malaghan.org.nz';
let user = store.get('userId', '');
const cleanId = v => String(v || '').trim().toLowerCase().replace(/@.*$/, '').replace(/[^a-z0-9._-]/g, '');
const iso = ms => new Date(ms || 0).toISOString();
const toMs = s => Date.parse(s) || 0;
let libP = null;
function lib(){
  return libP || (libP = new Promise((ok, ko) => {
    if (window.supabase) return ok();
    const s = document.createElement('script'); s.src = LIB; s.onload = ok; s.onerror = () => { libP = null; ko(new Error('offline')); }; document.head.appendChild(s);
  }).then(() => { if (!sb) sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'abs-auth' } }); return sb; }));
}

/* ---------- Fluorochromes (table de référence, v0.85) ----------
   Canal du pic sur 8 cytomètres Cytek (supabase/fluorochromes.sql, v1.22). Lisible sans compte ; gardée sur l'appareil
   (store « fluoros », v: 2) : [[nom, catégorie, laser principal, { aurora_5l: { ch, nm, pct }, … }], …]. */
async function loadFluors(){
  await lib();
  const { data, error } = await sb.from('fluorochromes').select('name, category, primary_laser, peaks').order('name');
  if (error) throw error;   // ancienne table (v0.85) : colonnes absentes → l'app prend le CSV du dépôt
  const rows = (data || []).map(x => [x.name, x.category || '', x.primary_laser || '', x.peaks || {}]);
  if (rows.length) store.set('fluoros', { v: 2, at: Date.now(), rows });
  return rows;
}

/* ---------- Connexion ---------- */
async function loadTeams(){
  await lib();
  const { data, error } = await sb.from('teams').select('id, name, login_email, is_admin').order('is_admin').order('name');
  if (error) throw error;
  teams = data || [];
  const sel = $('lgTeam'); sel.innerHTML = '';
  for (const tm of teams){ const o = document.createElement('option'); o.value = tm.id; o.textContent = tm.name; sel.appendChild(o); }
  const last = store.get('lastTeam', ''); if (last && teams.some(x => x.id === last)) sel.value = last;
}
async function showLogin(){
  $('loginPage').classList.remove('hidden'); document.body.classList.add('loggingin'); $('lgMsg').textContent = '';
  // l'app installée garde parfois l'ancien réglage « paysage » de son manifeste : on demande toutes les orientations
  // (accepté sur Android pour une app installée ; sans effet ailleurs)
  try { screen.orientation?.lock?.('any')?.catch?.(() => {}); } catch (e){} $('lgPass').value = ''; $('lgUser').value = user;
  try { await loadTeams(); } catch (e){ $('lgMsg').textContent = t('lgOffline'); }
}
// page de connexion : utilisable en portrait (l'écran « tournez le téléphone » est masqué tant qu'elle est ouverte)
function hideLogin(){ $('loginPage').classList.add('hidden'); document.body.classList.remove('loggingin'); }
async function signIn(){
  const tm = teams.find(x => x.id === $('lgTeam').value), pass = $('lgPass').value, id = cleanId($('lgUser').value);
  if (!id){ $('lgMsg').textContent = t('lgNeedId'); $('lgUser').focus(); return; }
  if (!tm || !pass) return;
  user = id; store.set('userId', id);
  $('lgGo').disabled = true; $('lgMsg').textContent = '';
  try {
    await lib();
    const { error } = await sb.auth.signInWithPassword({ email: tm.login_email, password: pass });
    // message précis : « Wrong password » seul cachait la vraie cause (compte non confirmé, compte absent…)
    if (error){
      const m = String(error.message || '').toLowerCase();
      $('lgMsg').textContent = m.includes('not confirmed') ? t('lgUnconfirmed') : m.includes('invalid login') ? t('lgWrong') : t('lgErr', { s: error.message });
      return;
    }
    const prevId = (team && team.id) || store.get('lastTeam', '');
    team = { id: tm.id, name: tm.name, is_admin: tm.is_admin };
    // autre équipe que la dernière sur ce téléphone : on repart d'une copie vide (l'ancienne équipe est déjà dans la
    // base). v1.02 : comparé à la dernière équipe connectée (avant, jamais vidé : l'ancienne équipe restait visible)
    if (prevId && prevId !== team.id){ await wipeLocal(); for (const k of ['logQueue', 'metaSent', 'imgClean']) rawSet(k, null); }
    store.set('team', team); store.set('lastTeam', team.id); store.set('offline', false);
    hideLogin(); $('lgPass').value = '';
    toast(t('lgHello', { s: team.name })); renderAccount(); log('sign-in', team.name); syncNow();
  } catch (e){ $('lgMsg').textContent = t('lgOffline'); }
  finally { $('lgGo').disabled = false; }
}
async function signOut(){
  if (!confirm(t('lgOutAsk'))) return;
  if (!(await readyToWipe())) return;
  try { await lib(); await sb.auth.signOut(); } catch (e){}
  await wipeLocal(); team = null; store.set('team', null); renderAccount(); renderRegister(); showLogin();
}
async function wipeLocal(){
  for (const r of await DB.allRaw()) await DB.delRaw(r.id);
  for (const k of ['roomsTs', 'roomQ', 'boxes', 'boxPresets', 'reminders', 'rooms', 'citations', 'citeFormats', 'metaTs', 'pendingDel', 'pullTs']) rawSet(k, null);
}
$('lgGo').onclick = signIn;
$('lgPass').onkeydown = e => { if (e.key === 'Enter') signIn(); };
// sans compte : l'app marche sur ce téléphone seulement ; « Se connecter » dans les Paramètres plus tard (le stock local est alors envoyé à l'équipe)
$('lgOffline').onclick = () => {
  const id = cleanId($('lgUser').value); if (!id){ $('lgMsg').textContent = t('lgNeedId'); $('lgUser').focus(); return; }
  user = id; store.set('userId', id); store.set('offline', true); hideLogin(); renderAccount();
};

/* ---------- Suivi des modifications locales ---------- */
// boîtes, formats et rappels vivent dans localStorage : on note quand chaque élément change, et ce qui est supprimé
const META = { boxes: { kind: 'box', id: b => b.id, list: v => v || [] }, boxPresets: { kind: 'preset', id: p => p.id || p.name, list: v => v || [] },
  reminders: { kind: 'reminder', id: null, list: v => Object.entries(v || {}).map(([k, x]) => ({ ...x, _key: k })) },
  // pièces : plus ici depuis v1.49 (communes à toutes les équipes : table « rooms », pushRooms / pullRooms)
  citations: { kind: 'citation', id: c => c.id, list: v => v || [] },   // listes de citation (v1.07)
  citeFormats: { kind: 'citefmt', id: f => f.id, list: v => v || [] } };   // formats de citation enregistrés (v1.07)
const keyOf = (m, x) => m.id ? m.id(x) : x._key;
const rawSet = store.set.bind(store);
store.set = (k, v) => {
  if (k === 'rooms') noteRooms(store.get('rooms', []) || [], v || []);
  const m = META[k];
  if (m){
    const old = new Map(m.list(store.get(k, null)).map(x => [keyOf(m, x), x])), before = new Map([...old].map(([id, x]) => [id, JSON.stringify(x)])), after = m.list(v), ts = store.get('metaTs', {}), now = Date.now();
    for (const x of after){ const id = keyOf(m, x); if (before.get(id) !== JSON.stringify(x)) ts[m.kind + ':' + id] = now; before.delete(id); }
    for (const id of before.keys()){ queueDel(m.kind, id, old.get(id).team_id); delete ts[m.kind + ':' + id]; }
    rawSet('metaTs', ts); later();
  }
  return rawSet(k, v);
};
// Pièces communes (v1.49) : table « rooms » (name, deleted, updated_at, updated_by), lisible par tous les comptes.
// Chaque ajout / retrait local est noté dans roomQ, envoyé au prochain tour ; ce qui a changé depuis roomsTs est reçu.
// Table absente (supabase/rooms.sql pas lancé) : rien n'est envoyé ni reçu, les pièces restent sur l'appareil.
let roomsOff = false;
const nm = r => (r && r.name || '').trim();
function noteRooms(a, b){
  const A = new Set(a.map(nm).filter(Boolean)), B = new Set(b.map(nm).filter(Boolean)), q = store.get('roomQ', {}), now = Date.now();
  let ch = false;
  for (const x of B) if (!A.has(x)){ q[x] = { deleted: false, at: now }; ch = true; }
  for (const x of A) if (!B.has(x)){ q[x] = { deleted: true, at: now }; ch = true; }
  if (ch){ rawSet('roomQ', q); later(); }
}
const roomsMissing = e => e && (e.code === 'PGRST205' || e.code === '42P01' || /rooms/.test(e.message || '') && /exist|schema cache/.test(e.message || ''));
async function pushRooms(){
  if (roomsOff) return;
  // une fois par appareil : les pièces connues ici (liste et boîtes) sont ajoutées à la table, sans rien écraser
  if (!store.get('roomsSeeded', false)){
    const names = [...new Set([...(store.get('rooms', []) || []).map(nm), ...(store.get('boxes', []) || []).map(b => (b.room || '').trim())].filter(Boolean))];
    if (names.length){
      const { error } = await sb.from('rooms').upsert(names.map(name => ({ name, deleted: false, updated_at: iso(1), updated_by: user })), { onConflict: 'name', ignoreDuplicates: true });
      if (error){ if (roomsMissing(error)){ roomsOff = true; return; } throw error; }
    }
    rawSet('roomsSeeded', true);
  }
  const q = store.get('roomQ', {}), rows = Object.entries(q).map(([name, x]) => ({ name, deleted: !!x.deleted, updated_at: iso(x.at), updated_by: user }));
  if (!rows.length) return;
  const { error } = await sb.from('rooms').upsert(rows, { onConflict: 'name' });
  if (error){ if (roomsMissing(error)){ roomsOff = true; return; } throw error; }
  const q2 = store.get('roomQ', {}); for (const [name, x] of Object.entries(q)) if (q2[name] && q2[name].at === x.at) delete q2[name]; rawSet('roomQ', q2);
}
async function pullRooms(){
  if (roomsOff) return;
  const since = store.get('roomsTs', iso(0));
  const { data, error } = await sb.from('rooms').select('name,deleted,updated_at').gt('updated_at', since).order('updated_at').limit(2000);
  if (error){ if (roomsMissing(error)){ roomsOff = true; return; } throw error; }
  if (!data.length) return;
  const q = store.get('roomQ', {}); let v = [...(store.get('rooms', []) || [])], last = since, ch = false;
  for (const row of data){
    if (row.updated_at > last) last = row.updated_at;
    const name = (row.name || '').trim(); if (!name || q[name]) continue;   // changement local pas encore envoyé : il l'emporte
    const has = v.some(r => nm(r) === name);
    if (row.deleted && has){ v = v.filter(r => nm(r) !== name); ch = true; }
    else if (!row.deleted && !has){ v.push({ name, created: toMs(row.updated_at) }); ch = true; }
  }
  if (ch){ rawSet('rooms', v); renderRegister(); }
  rawSet('roomsTs', last);
}
function queueDel(kind, id, tid){ const p = store.get('pendingDel', []); p.push({ kind, id, tid: tid || '', at: Date.now(), by: user }); rawSet('pendingDel', p); later(); }
const add0 = DB.add.bind(DB), put0 = DB.put.bind(DB), del0 = DB.del.bind(DB);
DB.add = async rec => { const r = await add0(rec); later(); return r; };
DB.put = async rec => { const r = await put0(rec); later(); return r; };
DB.del = async id => { const r = await DB.get(id); if (r && r.uid) queueDel('vial', r.uid, r.team); return del0(id); };
// admin : la fiole passe à l'équipe tid (rangée dans une boîte de cette équipe) ; envoyée là-bas au prochain tour
function retag(r, tid){
  if (!ALL() || !r || !tid || tidOf(r) === tid) return r;
  if (r.syncedAt && !r.moveFrom) r.moveFrom = tidOf(r);
  r.team = tid; if (r.moveFrom === tid) delete r.moveFrom;
  return r;
}
function later(){ if (!team) return; clearTimeout(soon); soon = setTimeout(syncNow, 3000); }

/* ---------- Synchronisation ---------- */
const strip = r => { const { blob, id, syncedAt, imgUp, needImg, moveFrom, team: _t, ...d } = r; return { ...d, hasImg: !!(r.blob || r.needImg) }; };
async function syncNow(){
  if (!team) return;
  if (typeof appStale === 'function' && appStale()){ location.reload(); return; }   // une version plus récente est ouverte
  if (syncing){ again = true; return; }
  if (!navigator.onLine){ setSyncNote('offline'); return; }
  syncing = true; setSyncNote('busy');
  try {
    await lib();
    const { data: { session } } = await sb.auth.getSession();
    if (!session){ team = null; store.set('team', null); renderAccount(); showLogin(); return; }
    await pushDeletes(); await pushVials(); await pushMeta(); await pushRooms(); await pushLogs(); await pull(); await pullRooms(); await pullImages(); await cleanOrphans(); await refreshTeam();
    store.set('lastSync', Date.now()); setSyncNote('ok');
  } catch (e){ setSyncNote('err', e.message || String(e)); }
  finally { syncing = false; if (again){ again = false; setTimeout(syncNow, 500); } }
}
async function upsert(rows){
  for (let i = 0; i < rows.length; i += 200){
    const { error } = await sb.from('items').upsert(rows.slice(i, i + 200), { onConflict: 'team_id,kind,id' });
    if (error) throw error;
  }
}
async function pushDeletes(){
  const p = store.get('pendingDel', []); if (!p.length) return;
  const tidD = d => (ALL() && d.tid) || team.id;
  await upsert(p.map(d => ({ team_id: tidD(d), kind: d.kind, id: d.id, data: {}, deleted: true, updated_at: iso(d.at), updated_by: d.by || '' })));
  rawSet('pendingDel', []);
  // fiole supprimée : son image ne sert plus à rien (les consommées gardent la leur, elles restent consultables)
  const imgs = p.filter(d => d.kind === 'vial').map(d => `${tidD(d)}/${d.id}.png`);
  for (let i = 0; i < imgs.length; i += 100) await sb.storage.from('labels').remove(imgs.slice(i, i + 100));
}
// une fois par équipe : efface les images des fioles supprimées avant la v0.38 (elles restaient dans le stockage).
// Seulement celles dont la fiole est marquée supprimée dans la base, jamais une image sans fiche connue (envoi en cours).
async function cleanOrphans(){
  const done = store.get('imgClean', {}); if (done[team.id]) return;
  const ids = [];
  for (let page = 0; page < 50; page++){
    const { data, error } = await sb.from('items').select('id').eq('team_id', team.id).eq('kind', 'vial').eq('deleted', true).range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    ids.push(...data.map(x => x.id)); if (data.length < 1000) break;
  }
  for (let i = 0; i < ids.length; i += 100){
    const { error } = await sb.storage.from('labels').remove(ids.slice(i, i + 100).map(id => `${team.id}/${id}.png`));
    if (error) throw error;
  }
  done[team.id] = Date.now(); rawSet('imgClean', done);
}
async function pushVials(){
  const recs = (await DB.allRaw()).filter(ALL()
    ? r => r.uid && (!r.syncedAt || (r.updatedAt || 0) > r.syncedAt || !r.team || r.moveFrom)
    : r => (!r.team || r.team === team.id) && r.uid && (!r.syncedAt || (r.updatedAt || 0) > r.syncedAt || r.team !== team.id));
  if (recs.length){
    const tidV = r => ALL() ? tidOf(r) : team.id;
    await upsert(recs.map(r => ({ team_id: tidV(r), kind: 'vial', id: r.uid, data: strip(r), deleted: false, updated_at: iso(r.updatedAt || r.date), updated_by: r.updatedBy || '' })));
    // admin : fiole passée à une autre équipe → image copiée, ligne de l'ancienne équipe notée supprimée
    const moved = recs.filter(r => ALL() && r.moveFrom && r.moveFrom !== tidV(r));
    for (const r of moved) if (r.imgUp) await sb.storage.from('labels').copy(`${r.moveFrom}/${r.uid}.png`, `${tidV(r)}/${r.uid}.png`);
    if (moved.length){
      await upsert(moved.map(r => ({ team_id: r.moveFrom, kind: 'vial', id: r.uid, data: {}, deleted: true, updated_at: iso(Date.now()), updated_by: user })));
      await sb.storage.from('labels').remove(moved.filter(r => r.imgUp).map(r => `${r.moveFrom}/${r.uid}.png`));
    }
    // Sur la version À JOUR de la fiole (relue), pas sur la copie prise avant l'envoi : la lecture de l'étiquette finit
    // souvent pendant l'envoi, et réécrire la vieille copie effaçait ses résultats (« Not read yet » après un scan).
    // syncedAt = la version envoyée : si la fiole a changé entre-temps, elle repartira au prochain tour.
    for (const r of recs) await touch(r.id, cur => { cur.syncedAt = r.updatedAt || r.date; cur.team = tidV(r); if (cur.moveFrom === r.moveFrom) delete cur.moveFrom; });
  }
  // images pas encore envoyées
  for (const r of (await DB.allRaw()).filter(x => (ALL() ? !!x.team : x.team === team.id) && x.blob && !x.imgUp).slice(0, 15)){
    const { error } = await sb.storage.from('labels').upload(`${ALL() ? tidOf(r) : team.id}/${r.uid}.png`, r.blob, { upsert: true, contentType: 'image/png' });
    if (error) throw error;
    await touch(r.id, cur => { cur.imgUp = true; });
  }
}
// modifie seulement des champs de synchronisation, sur la version locale actuelle de la fiole
async function touch(id, fn){ const cur = await DB.get(id); if (!cur) return; fn(cur); await DB.putRaw(cur); }
async function pushMeta(){
  const ts = store.get('metaTs', {}), sent = store.get('metaSent', {}), rows = [];
  for (const [k, m] of Object.entries(META)) for (const x of m.list(store.get(k, null))){
    const id = keyOf(m, x), key = m.kind + ':' + id, at = ts[key] || 1;
    if ((sent[key] || 0) >= at) continue;
    const { _key, ...d } = x; rows.push({ team_id: ALL() ? tidOf(d) : team.id, kind: m.kind, id, data: d, deleted: false, updated_at: iso(at), updated_by: user }); sent[key] = at;
  }
  if (rows.length){ await upsert(rows); rawSet('metaSent', sent); }
}
// Ce qui a changé depuis le dernier passage. Pages lues à partir d'un même instant de départ (décalage) : avec « plus
// récent que la dernière ligne lue », des lignes de même instant (boîte déplacée, équipe restaurée) étaient sautées.
async function pull(){
  const key = ALL() ? 'all' : team.id, since0 = store.get('pullTs', {})[key] || iso(0);
  let last = since0;
  for (let page = 0; page < 200; page++){
    let q = sb.from('items').select('*'); if (!ALL()) q = q.eq('team_id', team.id);
    const { data, error } = await q.gt('updated_at', since0).order('updated_at').order('id').range(page * 500, page * 500 + 499);
    if (error) throw error;
    if (!data.length) break;
    const local = new Map((await DB.allRaw()).map(r => [r.uid, r]));
    let metaChanged = false;
    for (const row of data){
      const at = toMs(row.updated_at), tid = row.team_id;
      if (row.kind === 'vial'){
        if (!row.data) row.data = {};
        const l0 = local.get(row.id), l = l0 ? await DB.get(l0.id) : null;
        // admin : une suppression ne concerne que la fiole de cette équipe (après un changement d'équipe, l'ancienne
        // équipe garde une ligne « supprimée » de même identifiant)
        if (row.deleted){ if (l && tidOf(l) === tid) await DB.delRaw(l.id); continue; }
        if (!l){ const rec = { ...row.data, uid: row.id, team: tid, updatedAt: at, syncedAt: at, imgUp: true, needImg: !!row.data.hasImg, blob: null }; delete rec.id; rec.id = await DB.addRaw(rec); local.set(row.id, rec); }
        else if (at > (l.updatedAt || 0) && !l.moveFrom) await DB.putRaw({ ...l, ...row.data, id: l.id, uid: row.id, blob: l.blob, team: tid, updatedAt: at, syncedAt: at, imgUp: l.imgUp || !!row.data.hasImg, needImg: !l.blob && !!row.data.hasImg });
      } else if (applyMeta(row, at)) metaChanged = true;
      if (row.updated_at > last) last = row.updated_at;
    }
    if (metaChanged) Inventory.refreshBell();
    renderRegister();
    if (data.length < 500) break;
  }
  const pt = store.get('pullTs', {}); pt[key] = last; rawSet('pullTs', pt);
}
// élément de boîte, format ou rappel venu d'un autre téléphone : appliqué s'il est plus récent que la version locale
function applyMeta(row, at){
  const entry = Object.entries(META).find(([, m]) => m.kind === row.kind); if (!entry) return false;
  const [k, m] = entry, ts = store.get('metaTs', {}), key = row.kind + ':' + row.id;
  if ((ts[key] || 0) >= at) return false;
  // admin : chaque élément garde son équipe ; une suppression venue d'une autre équipe ne touche pas celui-ci
  const data = ALL() ? { ...row.data, team_id: row.team_id } : row.data, mineDel = x => !ALL() || tidOf(x) === row.team_id;
  if (k === 'reminders'){
    const v = { ...store.get(k, {}) }; if (row.deleted){ if (v[row.id] && mineDel(v[row.id])) delete v[row.id]; } else v[row.id] = data; rawSet(k, v);
  } else {
    const cur = (store.get(k, []) || []).find(x => keyOf(m, x) === row.id);
    if (row.deleted && cur && !mineDel(cur)) return false;
    const v = (store.get(k, []) || []).filter(x => keyOf(m, x) !== row.id); if (!row.deleted) v.push(data); rawSet(k, v);
  }
  if (row.deleted) delete ts[key]; else ts[key] = at;
  const sent = store.get('metaSent', {}); sent[key] = at; rawSet('metaSent', sent); rawSet('metaTs', ts);
  return true;
}
// image d'une fiole tout de suite (relire une boîte sur un ordinateur qui n'a pas encore reçu les images)
async function fetchImage(id){
  const r = await DB.get(id); if (!r) return false; if (r.blob) return true;
  if (!team || !r.needImg || !navigator.onLine) return false;
  await lib(); const { data, error } = await sb.storage.from('labels').download(`${ALL() ? tidOf(r) : team.id}/${r.uid}.png`);
  if (error) return false;
  await touch(r.id, cur => { cur.blob = data; cur.needImg = false; cur.imgUp = true; }); return true;
}
async function pullImages(){
  for (const r of (await DB.allRaw()).filter(x => (ALL() || x.team === team.id) && x.needImg && !x.blob).slice(0, 20)){
    const { data, error } = await sb.storage.from('labels').download(`${ALL() ? tidOf(r) : team.id}/${r.uid}.png`);
    if (error) continue;
    await touch(r.id, cur => { cur.blob = data; cur.needImg = false; cur.imgUp = true; });
  }
}

/* ---------- Journal d'activité ----------
   Chaque action importante (scan, correction, rangement, consommation…) est notée avec la personne et l'heure ; la
   file attend sur le téléphone et part à la synchronisation suivante. Le journal ne se modifie pas (règles SQL). */
function log(action, target, details){
  const q = store.get('logQueue', []); q.push({ at: Date.now(), who: user, action, target: target || '', details: details || {} });
  rawSet('logQueue', q.slice(-2000)); later();
}
async function pushLogs(){
  const q = store.get('logQueue', []); if (!q.length) return;
  for (let i = 0; i < q.length; i += 200){
    const { error } = await sb.from('logs').insert(q.slice(i, i + 200).map(l => ({ team_id: team.id, at: iso(l.at), who: l.who, action: l.action, target: l.target, details: l.details })));
    if (error) throw error;
  }
  rawSet('logQueue', []);
}
/* Journal : lecture (v1.14 : par période, pages de 1000 lignes ; sans période, les 300 dernières à l'écran) */
const dayMs = v => v ? new Date(v + 'T00:00').getTime() : 0;
function logPeriod(from, to){ return { from: dayMs(from), to: to ? dayMs(to) + 864e5 : 0 }; }
async function fetchLogs({ from = 0, to = 0, max = 300 } = {}){
  let rows = store.get('logQueue', []).map(l => ({ ...l, local: true }));
  if (team && navigator.onLine){
    await lib();
    const names = new Map(teams.map(x => [x.id, x.name]));
    for (let p = 0; p * 1000 < max; p++){
      let q = sb.from('logs').select('at, who, action, target, details, team_id').order('at', { ascending: false });
      if (from) q = q.gte('at', iso(from)); if (to) q = q.lt('at', iso(to));
      const n = Math.min(1000, max - p * 1000), { data, error } = await q.range(p * 1000, p * 1000 + n - 1);
      if (error) throw error;
      rows = rows.concat(data.map(l => ({ ...l, at: toMs(l.at), team: team.is_admin ? names.get(l.team_id) : '' })));
      if (data.length < n) break;
    }
  }
  return rows.filter(l => (!from || l.at >= from) && (!to || l.at < to)).sort((x, y) => y.at - x.at);
}
const logAction = l => I18N.en['act_' + l.action] ? t('act_' + l.action) : l.action;
const logDetails = l => l.details && Object.keys(l.details).length ? Object.entries(l.details).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' → ') : v}`).join(', ') : '';
async function openLogs(){
  const list = $('lgList'); list.innerHTML = `<li class="empty">${t('syncBusy')}</li>`;
  $('logsPage').classList.add('open');
  const { from, to } = logPeriod($('lgFrom').value, $('lgTo').value);
  let rows = [];
  try { rows = await fetchLogs({ from, to, max: from || to ? 3000 : 300 }); }
  catch (e){ toast(t('syncErr', { s: e.message })); rows = store.get('logQueue', []).map(l => ({ ...l, local: true })); }
  const q = ($('lgFilter').value || '').trim().toLowerCase();
  if (q) rows = rows.filter(l => [l.who, l.action, logAction(l), l.target, l.team].join(' ').toLowerCase().includes(q));
  list.innerHTML = '';
  if (!rows.length) list.innerHTML = `<li class="empty">${t('logsNone')}</li>`;
  for (const l of rows){
    const li = document.createElement('li'); li.className = 'logrow';
    li.innerHTML = '<span class="lw"></span><b></b><span class="lt"></span>';
    li.querySelector('.lw').textContent = `${fmtDate(l.at)} · ${l.who || '?'}${l.team ? ' · ' + l.team : ''}${l.local ? ' · ' + t('logsPending') : ''}`;
    li.querySelector('b').textContent = logAction(l);
    const det = logDetails(l);
    li.querySelector('.lt').textContent = (l.target || '') + (det ? ' — ' + det : '');
    list.appendChild(li);
  }
}
/* Export PDF du journal (v1.14) : tout, ou une période. jsPDF (cdnjs) chargé à la demande ; polices de base du PDF,
   donc les caractères hors Latin-1 (→, lettres grecques) sont remplacés. */
const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
function loadPdf(){
  return window.jspdf ? Promise.resolve() : new Promise((ok, ko) => { const x = document.createElement('script'); x.src = JSPDF; x.onload = ok; x.onerror = () => ko(new Error('jsPDF')); document.head.appendChild(x); });
}
// lettres grecques écrites en toutes lettres (FcεRIα → Fc epsilon RI alpha) : les polices de base du PDF ne les ont pas
const GREEK_W = { 'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon', 'ζ': 'zeta', 'η': 'eta', 'θ': 'theta', 'ι': 'iota', 'κ': 'kappa', 'λ': 'lambda', 'μ': 'mu', 'ν': 'nu', 'ξ': 'xi', 'π': 'pi', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau', 'υ': 'upsilon', 'φ': 'phi', 'χ': 'chi', 'ψ': 'psi', 'ω': 'omega' };
const ungreek = s => s.replace(/[\u0370-\u03FF]/g, g => { const w = GREEK_W[g.toLowerCase()]; return w ? ' ' + (g === g.toLowerCase() ? w : w[0].toUpperCase() + w.slice(1)) + ' ' : g; })
  .replace(/ {2,}/g, ' ').replace(/ ([,)\]:;-])/g, '$1').replace(/([(\[-]) /g, '$1').trim();
const latin = s => ungreek(String(s == null ? '' : s)).replace(/→/g, '->').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
  .normalize('NFC').replace(/[^\x00-\xFF]/g, '?');
window.loadPdf = loadPdf; window.latin = latin; window.loadZip = (...a) => loadZip(...a);   // loadZip aussi pour les panels (v1.64)   // aussi pour boxlabel.js (v1.36)
const fmtDay = v => new Date(v + 'T00:00').toLocaleDateString(prefs.lang === 'fr' ? 'fr-FR' : 'en-GB');
async function logsPdf(){
  const d = $('lgPdfDlg'); $('lgpFrom').value = $('lgFrom').value; $('lgpTo').value = $('lgTo').value;
  d.querySelector(`input[name=lgpWhat][value=${$('lgFrom').value || $('lgTo').value ? 'range' : 'all'}]`).checked = true;
  const go = await new Promise(done => { $('lgpOk').onclick = () => { d.close(); done(true); }; $('lgpCancel').onclick = () => { d.close(); done(false); }; d.onclose = () => done(false); d.showModal(); });
  if (!go) return;
  const range = d.querySelector('input[name=lgpWhat]:checked').value === 'range';
  const fv = range ? $('lgpFrom').value : '', tv = range ? $('lgpTo').value : '';
  if (range && !fv && !tv){ toast(t('lgpNeed')); return; }
  toast(t('syncBusy'));
  let rows;
  try { await loadPdf(); rows = await fetchLogs({ ...logPeriod(fv, tv), max: 50000 }); }
  catch (e){ toast(t('syncErr', { s: e.message })); return; }
  const { jsPDF } = window.jspdf, doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = 297, M = 12, admin = !!(team && team.is_admin);
  const cols = [['date', 30], ['who', 34], ...(admin ? [['team', 16]] : []), ['action', 34], ['what', 0]];
  const used = cols.reduce((s, c) => s + c[1], 0); cols[cols.length - 1][1] = W - 2 * M - used;
  const head = { date: t('lgpDate'), who: t('lgpWho'), team: t('lgpTeam'), action: t('lgpAction'), what: t('lgpWhat') };
  const period = range ? `${fv ? fmtDay(fv) : '...'} - ${tv ? fmtDay(tv) : '...'}` : t('lgpAll');
  let y = M, page = 1;
  const header = () => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(latin(t('logs') + (team ? ' · ' + team.name : '')), M, y + 4);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.text(latin(`${period} · ${rows.length} ${t('lgpN')} · ${fmtDate(Date.now())}`), M, y + 9.5);
    doc.text(String(page), W - M, 205, { align: 'right' });
    y += 15; doc.setFont('helvetica', 'bold'); let x = M;
    for (const [k, w] of cols){ doc.text(latin(head[k]), x, y); x += w; }
    doc.setLineWidth(.3); doc.line(M, y + 1.3, W - M, y + 1.3); y += 5; doc.setFont('helvetica', 'normal');
  };
  header();
  for (const l of rows){
    const val = { date: fmtDate(l.at), who: l.who || '?', team: l.team || '', action: logAction(l), what: [l.target, logDetails(l)].filter(Boolean).join(' — ') + (l.local ? ' (' + t('logsPending') + ')' : '') };
    const lines = cols.map(([k, w]) => doc.splitTextToSize(latin(val[k]), w - 2)), h = Math.max(...lines.map(x => x.length)) * 3.6 + 1.2;
    if (y + h > 200){ doc.addPage(); page++; y = M; header(); }
    let x = M; cols.forEach(([k, w], i) => { doc.text(lines[i], x, y); x += w; });
    y += h; doc.setDrawColor(210); doc.setLineWidth(.1); doc.line(M, y - 3, W - M, y - 3); doc.setDrawColor(0);
  }
  if (!rows.length) doc.text(latin(t('logsNone')), M, y + 2);
  const blob = doc.output('blob');
  await giveFile(new Blob([blob], { type: 'application/pdf' }), `activity_log_${range ? (fv || 'start') + '_' + (tv || 'now') : 'all'}_${stamp()}.pdf`);
}
$('lgPdf').onclick = logsPdf;
$('lgFrom').onchange = $('lgTo').onchange = () => openLogs();
$('lgClear').onclick = () => { $('lgFrom').value = $('lgTo').value = ''; openLogs(); };
$('lgFilter').oninput = () => { clearTimeout(openLogs.t); openLogs.t = setTimeout(openLogs, 300); };
$('logsClose').onclick = () => $('logsPage').classList.remove('open');
$('accLogs').onclick = () => { closeSheets(); openLogs(); };

/* ---------- Compte, dans les Paramètres ---------- */
function setSyncNote(st, msg){
  const last = store.get('lastSync', 0);
  $('syncNote').textContent = st === 'busy' ? t('syncBusy') : st === 'offline' ? t('syncOffline') : st === 'err' ? t('syncErr', { s: msg || '' }) : t('syncOk', { d: last ? fmtDate(last) : '—' });
}
function renderAccount(){
  $('accTeam').textContent = (team ? t('accTeam', { s: team.name }) : t('accNone')) + (user ? ' · ' + user + DOMAIN : '');
  $('accIn').classList.toggle('hidden', !!team); $('accOut').classList.toggle('hidden', !team); $('accSync').classList.toggle('hidden', !team);
  $('accTeams').classList.toggle('hidden', !(team && team.is_admin)); $('accRooms').classList.toggle('hidden', !(team && team.is_admin));
  $('accActRow').classList.toggle('hidden', !(team && team.is_admin)); $('accActAs').classList.add('hidden');   // v0.64 : plus de « Working for »
  if (team && team.is_admin) $('accActAs').textContent = t('actAs', { s: team.name });
  $('workFor').classList.toggle('hidden', !(team && team.is_admin));
  $('viewBtn').classList.toggle('hidden', !(team && team.is_admin));
  // v1.14 : bascule vue admin (toutes les équipes) / vue d'équipe (comme un membre de cette équipe)
  if (team && team.is_admin){
    const v = store.get('viewAs', ''), vn = v && (teams.find(x => x.id === v) || {}).name;
    $('workFor').classList.toggle('asteam', !!v); $('viewBtn').classList.toggle('asteam', !!v);
    $('viewBtn').title = v ? t('viewAsTxt', { s: vn || '?' }) : t('allTeams');
    $('workForTxt').textContent = v ? t('viewAsTxt', { s: vn || '?' }) : t('allTeams');
    $('workForBtn').textContent = v ? t('viewAdmin') : t('viewTeam'); $('workForBtn').classList.remove('hidden');
  }
  if (team) setSyncNote('ok'); else $('syncNote').textContent = t('accLocal');
}
$('accIn').onclick = () => { closeSheets(); showLogin(); };
$('accOut').onclick = signOut;
$('accSync').onclick = syncNow;
$('accTeams').onclick = () => { closeSheets(); openTeams(); };
$('workForBtn').onclick = async () => {
  if (!team || !team.is_admin) return;
  if (store.get('viewAs', '')){ store.set('viewAs', ''); }
  else {
    try { await loadTeams(); } catch (e){}
    const id = await choose({ title: t('viewTeamT'), text: t('viewTeamX'), options: teams.filter(x => !x.is_admin).map(x => ({ label: x.name, value: x.id })) });
    if (!id) return; store.set('viewAs', id);
  }
  if (window.Inventory) Inventory.home(); renderAccount(); renderRegister();
};
// téléphone (v1.26) : bouton œil → petite fenêtre : vue admin (toutes les équipes) ou une équipe ; la vue en cours en noir
$('viewBtn').onclick = async () => {
  if (!team || !team.is_admin) return;
  try { await loadTeams(); } catch (e){}
  const cur = store.get('viewAs', '');
  const id = await choose({ title: t('viewPickT'), text: t('viewPickX'), options: [{ label: t('allTeams'), value: '@admin', primary: !cur },
    ...teams.filter(x => !x.is_admin).map(x => ({ label: x.name, value: x.id, primary: x.id === cur }))] });
  if (!id) return;
  const v = id === '@admin' ? '' : id; if (v === cur) return;
  store.set('viewAs', v);
  if (window.Inventory) Inventory.home(); renderAccount(); renderRegister();
};
// admin : la copie locale est refaite depuis la base (rien n'est supprimé dans la base) ; dit ce que la base contient
async function reloadAll(){
  if (!ALL() || !confirm(t('reloadAsk'))) return;
  try {
    if (!(await readyToWipe())) return;
    await wipeLocal(); renderRegister();
    const { count } = await sb.from('items').select('id', { count: 'exact', head: true }).eq('kind', 'vial').eq('deleted', false);
    await syncNow();
    toast(t('reloadDone', { n: count || 0, l: (await DB.allRaw()).length })); renderRegister();
  } catch (e){ toast(t('syncErr', { s: e.message })); }
}
$('accReload').onclick = reloadAll;
$('accActAs').onclick = async () => {
  if (!team || !team.is_admin) return;
  try { await loadTeams(); } catch (e){ toast(t('lgOffline')); return; }
  const id = await choose({ title: t('actAsTitle'), text: t('actAsText'), options: teams.map(x => ({ label: x.name, value: x.id, primary: x.id === team.id })) });
  if (id) await switchTeam(id);
};

/* ---------- Admin : travailler pour une équipe, déplacer une boîte ----------
   L'équipe Admin n'a pas d'inventaire à elle : l'admin choisit l'équipe dont il voit et modifie l'inventaire (les règles
   d'accès de la base l'y autorisent). Changer d'équipe = tout envoyer, vider la copie locale, recevoir l'autre équipe. */
const wait = ms => new Promise(ok => setTimeout(ok, ms));
async function flush(){
  for (let i = 0; i < 40 && syncing; i++) await wait(250);
  await syncNow();
  // images pas encore envoyées (15 par tour) : quelques tours de plus
  for (let i = 0; i < 10 && (await DB.allRaw()).some(r => r.blob && !r.imgUp); i++) await syncNow();
}
// Ce qui n'est pas encore parti vers la base : fioles modifiées, images, suppressions, boîtes / pièces / rappels, journal
async function pendingCount(){
  const vials = (await DB.allRaw()).filter(r => r.uid && (!r.syncedAt || (r.updatedAt || 0) > r.syncedAt || r.moveFrom || (r.blob && !r.imgUp))).length;
  const ts = store.get('metaTs', {}) || {}, sent = store.get('metaSent', {}) || {}, meta = Object.keys(ts).filter(k => (sent[k] || 0) < ts[k]).length;
  return vials + (store.get('pendingDel', []) || []).length + meta + (store.get('logQueue', []) || []).length;
}
// Avant de vider la copie locale (déconnexion, Reload everything) : tout envoyer, et ne rien vider s'il reste des envois,
// sauf accord explicite (v1.02 ; avant, ce qui n'était pas parti était perdu)
async function readyToWipe(){
  if (navigator.onLine) await flush();
  const n = await pendingCount();
  return n === 0 || confirm(t('wipePending', { n }));
}
async function switchTeam(id){
  if (!team || !team.is_admin || id === team.id) return;
  if (!teams.length) await loadTeams();
  const tm = teams.find(x => x.id === id); if (!tm) return;
  if (!(await readyToWipe())) return;
  await wipeLocal();
  const home = team.home || team.id;
  team = { id: tm.id, name: tm.name, is_admin: true, home, homeName: team.homeName || team.name };
  store.set('team', team); renderAccount(); renderRegister();
  log('admin-switch', tm.name); toast(t('actAsDone', { s: tm.name }));
  await syncNow(); renderRegister();
}
// Déplacer une boîte (et ses fioles en stock) vers une autre équipe : copie dans la nouvelle équipe, suppression notée
// dans l'ancienne (ses téléphones la retirent à leur synchronisation), images copiées puis effacées.
async function moveBox(boxId, toId){
  if (!ALL() || !toId) return false;
  await flush();
  const box = (store.get('boxes', []) || []).find(b => b.id === boxId); if (!box) return false;
  const from = tidOf(box); if (from === toId) return false;
  const vials = (await DB.allRaw()).filter(r => r.box === boxId), at = iso(Date.now());
  for (const r of vials) if (r.blob || r.needImg) await sb.storage.from('labels').copy(`${tidOf(r)}/${r.uid}.png`, `${toId}/${r.uid}.png`);
  const rows = [...vials.map(r => ({ kind: 'vial', id: r.uid, data: strip(r) })), { kind: 'box', id: boxId, data: { ...box, team_id: toId } }];
  if (box.room) rows.push({ kind: 'room', id: box.room, data: { name: box.room, created: Date.now() } });
  await upsert(rows.map(x => ({ team_id: toId, ...x, deleted: false, updated_at: at, updated_by: user })));
  await upsert(rows.filter(x => x.kind !== 'room').map(x => ({ team_id: from, kind: x.kind, id: x.id, data: {}, deleted: true, updated_at: at, updated_by: user })));
  const imgs = vials.map(r => `${tidOf(r)}/${r.uid}.png`);
  for (let i = 0; i < imgs.length; i += 100) await sb.storage.from('labels').remove(imgs.slice(i, i + 100));
  // l'admin voit toutes les équipes : la boîte et ses fioles restent affichées, sous leur nouvelle équipe
  for (const r of vials) await touch(r.id, cur => { cur.team = toId; delete cur.moveFrom; });
  rawSet('boxes', (store.get('boxes', []) || []).map(b => b.id === boxId ? { ...b, team_id: toId } : b));
  log('box-team', box.name, { to: (teams.find(x => x.id === toId) || {}).name || toId, vials: vials.length });
  return true;
}

// Déplacer un panel vers une autre équipe (admin, v1.69) : ligne écrite dans la nouvelle équipe, suppression notée dans
// l'ancienne (ses appareils le retirent à leur synchronisation). Les fioles du panel ne bougent pas.
async function movePanel(id, toId){
  if (!ALL() || !toId) return false;
  await flush();
  const c = (store.get('citations', []) || []).find(x => x.id === id); if (!c) return false;
  const from = tidOf(c); if (from === toId) return false;
  const at = iso(Date.now()), data = { ...c, team_id: toId };
  await upsert([{ team_id: toId, kind: 'citation', id, data, deleted: false, updated_at: at, updated_by: user }]);
  await upsert([{ team_id: from, kind: 'citation', id, data: {}, deleted: true, updated_at: at, updated_by: user }]);
  rawSet('citations', (store.get('citations', []) || []).map(x => x.id === id ? data : x));
  log('panel-team', c.name, { to: (teams.find(x => x.id === toId) || {}).name || toId });
  return true;
}

/* ---------- Équipes (Admin) ---------- */
// Un compte se crée avec un client à part (sans session), pour que l'admin reste connecté. Changer un mot de passe =
// nouveau compte relié à la même équipe (l'app n'a pas la clé de service qui permettrait de le modifier directement).
function tmpClient(){ return window.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'abs-tmp' } }); }
// adresse technique du compte d'une équipe : domaine du labo (Supabase refuse @example.com : « email address invalid ») ;
// aucune boîte réelle derrière, aucun e-mail envoyé (confirmation désactivée)
// Le nom de l'équipe est dans l'adresse (et dans « Display name ») pour s'y retrouver dans Supabase > Users ; après un
// renommage, l'adresse garde l'ancien nom (la table teams, elle, est toujours à jour).
const slug = n => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'team';
const fakeEmail = name => `abscanner-${slug(name)}-${Math.random().toString(36).slice(2, 6)}@malaghan.org.nz`;
async function newAccount(pass, name){
  const email = fakeEmail(name), { data, error } = await tmpClient().auth.signUp({ email, password: pass, options: { data: { display_name: name, team: name } } });
  if (error) throw error;
  if (!data.user) throw new Error('no user');
  return { email, userId: data.user.id };
}
async function openTeams(){
  await lib(); await loadTeams();
  const list = $('tmList'); list.innerHTML = '';
  for (const tm of teams){
    const li = document.createElement('li'); li.className = 'remrow tmrow' + (tm.is_admin ? ' adminrow' : '');   // Admin : fond orange pastel
    li.innerHTML = '<div><b></b><span></span></div><button class="btn sm tm-who" type="button"></button><button class="btn sm" type="button"></button><button class="btn sm" type="button"></button><button class="btn sm danger" type="button"></button><ul class="tmwho hidden"></ul>';
    // qui utilise cette équipe : les ID déclarés à la connexion (pas de comptes personnels), d'après le journal
    const bWho = li.querySelector('.tm-who'), ul = li.querySelector('.tmwho'); bWho.textContent = t('tmWho');
    // la liste s'affiche d'office sous l'équipe ; « People » la masque ou la remontre
    const showWho = async () => {
      ul.innerHTML = `<li class="note">${t('syncBusy')}</li>`; ul.classList.remove('hidden');
      try { renderWho(ul, await teamPeople(tm.id)); } catch (e){ ul.innerHTML = ''; const x = document.createElement('li'); x.className = 'note'; x.textContent = t('tmErr', { s: e.message }); ul.appendChild(x); }
    };
    bWho.onclick = () => { if (ul.classList.contains('hidden')) showWho(); else ul.classList.add('hidden'); };
    showWho();
    li.querySelector('b').textContent = tm.name; li.querySelector('div span').textContent = tm.is_admin ? 'Admin' : '…';
    if (!tm.is_admin) teamCounts(tm.id).then(c => { li.querySelector('div span').textContent = t('tmCounts', c); }).catch(() => {});
    const [, bRen, bPw, bDel] = li.querySelectorAll('.btn');
    bRen.textContent = t('tmRename'); bPw.textContent = t('tmPass'); bDel.textContent = t('remDelete');
    // renommer : boîtes, fioles et journal sont rattachés à l'identifiant de l'équipe, pas à son nom : tout suit. Les
    // téléphones de l'équipe prennent le nouveau nom à leur prochaine synchronisation (refreshTeam).
    bRen.onclick = async () => {
      const n = (await ask({ title: tm.name, text: t('tmNameAsk'), value: tm.name }) || '').trim(); if (!n || n === tm.name) return;
      const { error } = await sb.from('teams').update({ name: n }).eq('id', tm.id); if (error){ toast(error.message); return; }
      log('team-rename', tm.name, { name: [tm.name, n] });
      if (team && team.id === tm.id){ team.name = n; store.set('team', team); renderAccount(); }
      openTeams();
    };
    bPw.onclick = async () => {
      const p = await ask({ title: tm.name, text: t('tmPassAsk', { s: tm.name }), type: 'password' }); if (!p) return;
      try {
        const acc = await newAccount(p, tm.name);
        let r = await sb.from('team_accounts').delete().eq('team_id', tm.id); if (r.error) throw r.error;
        r = await sb.from('team_accounts').insert({ user_id: acc.userId, team_id: tm.id }); if (r.error) throw r.error;
        r = await sb.from('teams').update({ login_email: acc.email }).eq('id', tm.id); if (r.error) throw r.error;
        toast(t('tmPassDone', { s: tm.name })); log('team-password', tm.name);
      } catch (e){ toast(t('tmErr', { s: e.message })); }
    };
    bDel.disabled = tm.is_admin;
    // supprimer : si l'équipe a un inventaire, le déplacer vers une autre équipe ou tout effacer (sinon la base
    // effacerait boîtes et fioles avec l'équipe, sans rien demander)
    bDel.onclick = async () => {
      let c; try { c = await teamCounts(tm.id); } catch (e){ toast(t('tmErr', { s: e.message })); return; }
      let to = null;
      if (c.v || c.b){
        const k = await choose({ title: t('tmDelTitle', { s: tm.name }), text: t('tmDelHas', c), options: [
          { label: t('tmDelMove'), value: 'move', primary: true }, { label: t('tmDelAll', c), value: 'all' }] });
        if (!k) return;
        if (k === 'move'){
          to = await choose({ title: t('tmDelMove'), options: teams.filter(x => !x.is_admin && x.id !== tm.id).map(x => ({ label: x.name, value: x.id })) });
          if (!to) return;
        } else if (!confirm(t('tmDelAllSure', { ...c, s: tm.name }))) return;
      } else if (!confirm(t('tmDelAsk', { s: tm.name }))) return;
      bDel.disabled = true;
      try {
        if (team && team.id === tm.id && team.home) await switchTeam(team.home);   // l'admin travaillait pour cette équipe
        await moveTeam(tm.id, to);
        const { error } = await sb.from('teams').delete().eq('id', tm.id); if (error) throw error;
        log('team-delete', tm.name, to ? { movedTo: (teams.find(x => x.id === to) || {}).name, ...c } : c);
        toast(t('tmDeleted', { s: tm.name }));
      } catch (e){ toast(t('tmErr', { s: e.message })); }
      openTeams();
    };
    list.appendChild(li);
  }
  $('teamsPage').classList.add('open');
}
// personnes d'une équipe : chaque ID du journal, avec sa première et sa dernière action, et son nombre d'actions
async function teamPeople(id){
  const by = new Map();
  for (let page = 0; page < 20; page++){
    const { data, error } = await sb.from('logs').select('who, at, action').eq('team_id', id).order('at', { ascending: false }).range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    for (const l of data){
      const k = l.who || '?', p = by.get(k) || { who: k, last: toMs(l.at), first: toMs(l.at), n: 0 };
      p.n++; p.first = Math.min(p.first, toMs(l.at)); by.set(k, p);
    }
    if (data.length < 1000) break;
  }
  return [...by.values()].sort((a, b) => b.last - a.last);
}
function renderWho(ul, people){
  ul.innerHTML = '';
  if (!people.length){ const x = document.createElement('li'); x.className = 'note'; x.textContent = t('tmWhoNone'); ul.appendChild(x); return; }
  for (const p of people){
    const x = document.createElement('li'); x.innerHTML = '<b></b><span class="note"></span>';
    x.querySelector('b').textContent = p.who + (p.who === '?' ? '' : DOMAIN);
    x.querySelector('span').textContent = t('tmWhoLine', { l: fmtDate(p.last), f: fmtDate(p.first), n: p.n });
    ul.appendChild(x);
  }
}
// admin : les boîtes de toutes les équipes, avec le nombre de fioles rangées (en stock) dans chacune
async function allBoxes(){
  await lib(); await loadTeams();
  const page = async (q) => { const out = []; for (let p = 0; p < 100; p++){ const { data, error } = await q().range(p * 1000, p * 1000 + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; } return out; };
  const boxes = await page(() => sb.from('items').select('team_id, id, data').eq('kind', 'box').eq('deleted', false));
  const vials = await page(() => sb.from('items').select('box:data->>box, pos:data->>pos, status:data->>status').eq('kind', 'vial').eq('deleted', false));
  const n = new Map(); for (const v of vials) if (v.box && v.pos && v.status !== 'consumed') n.set(v.box, (n.get(v.box) || 0) + 1);
  return { teams: teams.slice(), boxes: boxes.map(r => ({ ...r.data, id: r.id, team_id: r.team_id, n: n.get(r.id) || 0 })).sort((a, b) => (b.created || 0) - (a.created || 0)) };
}
/* ---------- Admin : sauvegarde complète ----------
   Un fichier .zip avec tout ce que contient la base : data.json (équipes, comptes d'équipe, tous les éléments — fioles,
   boîtes, pièces, formats, rappels, y compris les lignes marquées supprimées —, tout le journal) et toutes les images
   des étiquettes, telles quelles (labels/<équipe>/<fiole>.png). Les mots de passe ne sont nulle part dans la base. */
const JSZIP = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
function loadZip(){
  return window.JSZip ? Promise.resolve() : new Promise((ok, ko) => { const x = document.createElement('script'); x.src = JSZIP; x.onload = ok; x.onerror = () => ko(new Error('JSZip')); document.head.appendChild(x); });
}
async function allRows(table, order){
  const out = [];
  for (let p = 0; p < 1000; p++){
    let q = sb.from(table).select('*'); if (order) q = q.order(order);
    const { data, error } = await q.range(p * 1000, p * 1000 + 999); if (error) throw error;
    out.push(...data); if (data.length < 1000) break;
  }
  return out;
}
async function listImages(folder){
  const out = [];
  for (let off = 0; ; off += 1000){
    const { data, error } = await sb.storage.from('labels').list(folder, { limit: 1000, offset: off }); if (error) throw error;
    out.push(...data.filter(f => f.name && /\.png$/i.test(f.name)).map(f => `${folder}/${f.name}`)); if (data.length < 1000) break;
  }
  return out;
}
let backingUp = false;
async function backupAll(){
  if (!team || !team.is_admin || backingUp) return;
  backingUp = true;
  try {
    await lib(); await loadZip(); await flush();
    toast(t('bkStep', { s: 'data' }));
    const data = { app: 'antibody-scanner', kind: 'all-teams', version: VERSION, date: Date.now(), by: user,
      teams: await allRows('teams', 'name'), team_accounts: await allRows('team_accounts'), items: await allRows('items', 'updated_at'), logs: await allRows('logs', 'id') };
    const zip = new window.JSZip(); zip.file('data.json', JSON.stringify(data));
    const paths = []; for (const tm of data.teams) paths.push(...await listImages(tm.id));
    let done = 0, miss = 0;
    const next = async () => { while (paths.length){ const path = paths.shift();
      const { data: b, error } = await sb.storage.from('labels').download(path);
      if (error || !b) miss++; else zip.file('labels/' + path, b);
      if (++done % 10 === 0) toast(t('bkImgs', { i: done, n: done + paths.length })); } };
    await Promise.all([next(), next(), next(), next()]);   // 4 téléchargements à la fois
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, m => { if (Math.round(m.percent) % 20 === 0) toast(t('bkZip', { p: Math.round(m.percent) })); });
    await giveFile(blob, `antibody-scanner_all-teams_${stamp()}.zip`);
    toast(t('bkDone', { t: data.teams.length, v: data.items.length, l: data.logs.length, i: done - miss, m: miss }));
    log('backup-all', '', { teams: data.teams.length, items: data.items.length, images: done - miss });
  } catch (e){ toast(t('bkFail', { s: e.message })); }
  finally { backingUp = false; }
}
// Restaurer une équipe depuis la sauvegarde complète : ses éléments non supprimés et ses images, dans l'équipe choisie
// (la même si elle existe encore). Upsert : un élément de même identifiant prend la version sauvegardée.
async function restoreAll(file){
  if (!team || !team.is_admin){ toast(t('raOnlyAdmin')); return; }
  try {
    await lib(); await loadZip(); await loadTeams();
    const zip = await window.JSZip.loadAsync(file), data = JSON.parse(await zip.file('data.json').async('string'));
    if (data.app !== 'antibody-scanner' || data.kind !== 'all-teams') throw new Error('format');
    const src = await choose({ title: t('raTitle'), text: t('raText', { d: new Date(data.date).toLocaleString() }),
      options: data.teams.filter(x => !x.is_admin || data.items.some(i => i.team_id === x.id)).map(x => ({ label: `${x.name} (${data.items.filter(i => i.team_id === x.id && !i.deleted).length})`, value: x.id })) });
    if (!src) return;
    const srcName = (data.teams.find(x => x.id === src) || {}).name;
    let to = teams.some(x => x.id === src) ? src : null;
    if (!to) to = await choose({ title: t('raInto', { s: srcName }), options: teams.filter(x => !x.is_admin).map(x => ({ label: x.name, value: x.id })) });
    if (!to) return;
    const rows = data.items.filter(i => i.team_id === src && !i.deleted), imgs = Object.keys(zip.files).filter(k => k.startsWith(`labels/${src}/`) && !zip.files[k].dir);
    const toName = (teams.find(x => x.id === to) || {}).name;
    if (!confirm(t('raSure', { n: rows.length, i: imgs.length, s: srcName, t: toName }))) return;
    const at = iso(Date.now());
    await upsert(rows.map(r => ({ team_id: to, kind: r.kind, id: r.id, data: r.data, deleted: false, updated_at: at, updated_by: user })));
    let n = 0;
    for (const k of imgs){
      const b = await zip.file(k).async('blob'), name = k.split('/').pop();
      const { error } = await sb.storage.from('labels').upload(`${to}/${name}`, b, { upsert: true, contentType: 'image/png' });
      if (!error) n++; if (n % 10 === 0) toast(t('bkImgs', { i: n, n: imgs.length }));
    }
    log('restore-all', toName, { from: srcName, items: rows.length, images: n });
    toast(t('raDone', { n: rows.length, i: n, t: toName }));
    if (team.id === to){ const pt = store.get('pullTs', {}); delete pt[team.id]; rawSet('pullTs', pt); await syncNow(); renderRegister(); }
  } catch (e){ toast(t('restoreFail') + e.message); }
}
// nombre de boîtes et de fioles (en stock ou consommées) d'une équipe
async function teamCounts(id){
  const n = async kind => { const { count, error } = await sb.from('items').select('id', { count: 'exact', head: true }).eq('team_id', id).eq('kind', kind).eq('deleted', false); if (error) throw error; return count || 0; };
  return { b: await n('box'), v: await n('vial') };
}
// tout l'inventaire d'une équipe (boîtes, fioles, pièces, formats, rappels) vers une autre (to), images comprises ;
// sans « to », seules les images sont effacées (les lignes partent avec l'équipe)
async function moveTeam(from, to){
  const rows = [];
  for (let page = 0; page < 100; page++){
    const { data, error } = await sb.from('items').select('*').eq('team_id', from).eq('deleted', false).range(page * 1000, page * 1000 + 999);
    if (error) throw error; rows.push(...data); if (data.length < 1000) break;
  }
  const imgs = rows.filter(r => r.kind === 'vial' && r.data && r.data.hasImg).map(r => r.id);
  if (to){
    for (const id of imgs) await sb.storage.from('labels').copy(`${from}/${id}.png`, `${to}/${id}.png`);
    const at = iso(Date.now());
    await upsert(rows.map(r => ({ team_id: to, kind: r.kind, id: r.id, data: r.data, deleted: false, updated_at: at, updated_by: user })));
  }
  for (let i = 0; i < imgs.length; i += 100) await sb.storage.from('labels').remove(imgs.slice(i, i + 100).map(id => `${from}/${id}.png`));
}
// nom de l'équipe changé par l'admin : repris à la synchronisation ; équipe supprimée : on le dit
async function refreshTeam(){
  const { data, error } = await sb.from('teams').select('name').eq('id', team.id).maybeSingle();
  if (error || !team) return;
  if (!data){ setSyncNote('err', t('tmGone')); return; }
  if (data.name !== team.name){ team.name = data.name; store.set('team', team); renderAccount(); }
}
$('tmAdd').onclick = async () => {
  const name = $('tmName').value.trim(), pass = $('tmNewPass').value;
  if (!name || !pass) return;
  try {
    const acc = await newAccount(pass, name);
    const { data, error } = await sb.from('teams').insert({ name, login_email: acc.email }).select('id').single(); if (error) throw error;
    const r = await sb.from('team_accounts').insert({ user_id: acc.userId, team_id: data.id }); if (r.error) throw r.error;
    $('tmName').value = ''; $('tmNewPass').value = ''; toast(t('tmAdded', { s: name })); log('team-add', name); openTeams();
  } catch (e){ toast(t('tmErr', { s: e.message })); }
};
$('tmClose').onclick = () => $('teamsPage').classList.remove('open');

/* ---------- Démarrage ---------- */
// appel d'une fonction de la base (verify.js : ab_lookup)
async function rpc(name, args){ await lib(); const { data, error } = await sb.rpc(name, args); if (error) throw error; return data || []; }
window.Sync = { syncNow, log, rpc, fetchImage, loadFluors, backupAll, switchTeam, moveBox, movePanel, loadTeams, allBoxes, restoreAll, retag, tidOf, get all(){ return ALL() && !store.get('viewAs', ''); }, get realAll(){ return ALL(); }, get teams(){ return teams; }, get team(){ return team; }, get user(){ return user; } };
renderAccount();
if (!team && !store.get('offline', false)) showLogin();
// v0.66 : réparation unique — le démarrage de la v0.64 a pu effacer des fioles juste reçues en notant pourtant « tout
// reçu » : on redemande tout une fois (rien n'est effacé ; les fioles déjà là ne bougent pas, les absentes reviennent)
if (team && !store.get('repull66', false)){ const pt = store.get('pullTs', {}) || {}; delete pt.all; delete pt[team.id]; rawSet('pullTs', pt); store.set('repull66', true); }
else if (team && store.get('needWipe', false)){ store.set('needWipe', false); wipeLocal().then(() => syncNow()); }
else if (team) syncNow();
setInterval(syncNow, 30000);
window.addEventListener('online', syncNow);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
})();
