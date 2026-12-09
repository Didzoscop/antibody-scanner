/* Contrôle de cohérence : chaque fiole lue est comparée à Antibody Registry (antibodyregistry.org), en arrière-plan.
   - Recherche par n° de catalogue, par la fonction ab_lookup de la base partagée (supabase/abcheck.sql) : le registre
     refuse les requêtes d'une page web. Seul le catalogue est envoyé.
   - On compare la fiche du registre à ce qui a été lu : fluorochrome (noms normalisés : « A647 » = « Alexa Fluor 647 »),
     marqueur, clone, fabricant. Confirmé si le catalogue existe, que rien ne le contredit, et que le fluorochrome ou
     le marqueur concorde. Sinon « vérification manuelle », avec les raisons. Si le catalogue est introuvable, on essaie
     les confusions de lecture (6/8, 3/8…) : une variante qui concorde est proposée, jamais appliquée seule.
   - Le lot n'est dans aucune base publique : il n'est pas vérifié ici.
   - Une fiole à la fois, jamais pendant le traitement d'une image : le scan n'attend rien. Le résultat (rec.verify)
     est partagé avec l'équipe par la synchronisation ; une fiole est revérifiée si son catalogue, son marqueur, son
     fluorochrome, son clone ou son fabricant change. */
(function(){
'use strict';
const N = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const sig = f => [f.cat, f.marker, f.fluor, f.clone, f.maker].map(N).join('|');
const tokens = s => String(s || '').split(/[^A-Za-z0-9-]+/).map(N).filter(Boolean);
const MARKER_SKIP = new Set(['AND', 'ANTI', 'MOUSE', 'HUMAN', 'RAT', 'THE']);
// marqueurs : grec écrit en latin (FcεRIα = FceRIa), et l / 1 / I, 0 / O confondus à la lecture, des deux côtés
const greek = s => String(s || '').replace(/ε|epsilon/gi, 'e').replace(/α|alpha/gi, 'a').replace(/β|beta/gi, 'b').replace(/γ|gamma/gi, 'g');
// noms du registre écrits avec les lettres grecques (« Fc epsilon RI alpha » → FcεRIα, « TNF alpha » → TNFα ; v0.56)
const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', kappa: 'κ', lambda: 'λ' };
// Collée au mot d'avant s'il est court (Fc, TNF, IFN, FcεRI) et au suivant s'il est court (RI, 4) : FcεRIα, TNFα,
// IFNγ receptor, Integrin α4.
const greekify = s => {
  let out = String(s || '');
  for (const [w, g] of Object.entries(GREEK)) out = out.replace(new RegExp(`(\\S*)\\s*\\b${w}\\b\\s*(\\S*)`, 'gi'), (m, prev, next) =>
    prev + (prev && prev.length > 5 ? ' ' : '') + g + (next && next.length > 3 ? ' ' : '') + next);
  return out;
};
const regName = it => greekify(String(it.target || '').replace(/\s*antibody\s*$/i, '').trim());
const MK = s => N(greek(s)).replace(/[L1]/g, 'I').replace(/0/g, 'O');
// Correction automatique (v0.45) : seulement des confusions de lecture connues, caractère par caractère, au plus 2,
// même longueur (CD1iC → CD11c, RB8-8C5 → RB6-8C5, BMS → BM8).
const LK = s => N(greek(s)).replace(/[L1]/g, 'I').replace(/[0Q]/g, 'O').replace(/5/g, 'S').replace(/2/g, 'Z').replace(/[86]/g, 'B');
// digits : accepte 6 ↔ 8 (chiffre contre chiffre). Pour un clone oui (le marqueur confirme déjà l'anticorps) ; pour un
// marqueur non : CD8 / CD6 sont deux anticorps, et le fluorochrome ou le fabricant ne suffisent pas à trancher.
function lookalike(a, b, digits = true){
  const x = N(a), y = N(b); if (!x || x === y || x.length !== y.length || x.length < 3 || LK(x) !== LK(y)) return false;
  let d = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]){ d++; if (!digits && /\d/.test(x[i]) && /\d/.test(y[i])) return false; }
  return d <= 2;
}
// fabricants : une marque et sa maison mère comptent pour un (eBioscience, Caltag… sont aujourd'hui Thermo Fisher)
const VENDORS = [/INVITROGEN|EBIOSCIENCE|THERMO|LIFETECH|CALTAG|MOLECULARPROBES|AFFYMETRIX|APPLIEDBIO/, /^BD|BECTON|PHARMINGEN/, /R&?DSYSTEMS|^RD|BIOTECHNE|NOVUS/, /BIOLEGEND/];
const vgroup = s => { const n = String(s || '').toUpperCase().replace(/[^A-Z&]/g, ''); const i = VENDORS.findIndex(re => re.test(n)); return i < 0 ? n.replace(/&/g, '') : 'G' + i; };

// compare une fiche du registre à ce qui a été lu : true / false / null (on ne peut pas dire)
function compare(f, it){
  const ourF = LabelReader.fluorOf(f.fluor), regF = LabelReader.fluorOf(`${it.conj || ''} ${it.name || ''}`);
  const fluor = ourF && regF ? ourF.toUpperCase() === regF.toUpperCase() : null;
  const mk = tokens(greek(f.marker)).filter(x => x.length >= 2 && !MARKER_SKIP.has(x)).map(MK), regM = MK(it.target) + ' ' + MK(it.name);
  const marker = mk.length && (it.target || it.name) ? mk.some(x => regM.includes(x)) : null;
  const regC = N(String(it.clone || '').replace(/^\s*clone\s*/i, ''));
  const clone = f.clone && regC ? N(f.clone) === regC : null;
  const a = vgroup(f.maker), b = vgroup(it.vendor);
  const vendor = a && b ? a === b || (a[0] !== 'G' && b.includes(a.slice(0, 6))) : null;
  return { fluor, marker, clone, vendor, regF, it };
}
// verdict pour une fiole, d'après les fiches trouvées pour son catalogue
function judge(f, items){
  const cat = N(f.cat), raw = items.filter(it => tokens(it.cat).includes(cat));
  if (!raw.length) return { state: 'check', reasons: ['notFound'] };
  // un même anticorps (RRID) a souvent une fiche complète et une presque vide : on les fusionne avant de comparer
  // (sinon la fiche vide « confirmait » un clone mal lu, 30-F1 au lieu de 30-F11)
  const byId = new Map();
  for (const it of raw){ const m = byId.get(it.rrid) || {}; for (const k in it) if (m[k] == null || m[k] === '') m[k] = it[k]; byId.set(it.rrid, m); }
  const hits = [...byId.values()];
  // la fiche dont le catalogue principal est celui lu passe avant celle qui le cite en second (« 108420 (also 108418) »)
  const score = c => [c.fluor, c.marker, c.clone, c.vendor].reduce((s, v) => s + (v === true ? 2 : v === false ? -3 : 0), 0) + (tokens(c.it.cat)[0] === cat ? 1 : 0);
  const best = hits.map(it => compare(f, it)).sort((a, b) => score(b) - score(a))[0];
  // Le catalogue désigne l'anticorps : si la seule différence est une confusion de lecture (lookalike), on corrige.
  // Jamais le catalogue (c'est lui l'ancre), ni le lot ni la date (absents du registre).
  // fluorochrome lu à moitié (« PE » pour PE-Cy5, « APC » pour APC-Cy7 : le tandem écrit « PE/Cyanine5 ») : le marqueur
  // concorde → c'est le registre qui a raison (v0.78)
  // (aussi l'autre moitié : « eFluor 780 » pour APC-eFluor 780, v0.89)
  const half = String(LabelReader.fluorOf(f.fluor) || '').toUpperCase(), whole = String(best.regF || '').toUpperCase();
  if (best.fluor === false && best.marker === true && best.vendor !== false && half && (whole.startsWith(half + '-') || whole.endsWith('-' + half))) best.fluor = 'tandem';
  const orig = { clone: best.clone, marker: best.marker }, fix = {}, regClone = String(best.it.clone || '').replace(/^\s*clone\s*/i, '').trim();
  if (best.clone === false && best.marker === true && lookalike(f.clone, regClone)){ fix.clone = regClone; best.clone = true; }
  // catalogue + marqueur + fluorochrome concordent, fabricant pas contredit : l'anticorps est identifié, le clone du
  // registre l'emporte même très différent de la lecture (« 83103 » → CXCR3-173, « 4512 » → 4B12 ; v0.45)
  else if (best.clone === false && best.marker === true && best.fluor === true && best.vendor !== false && regClone){ fix.clone = regClone; best.clone = true; }
  if (f.marker){
    const words = `${best.it.target || ''} ${best.it.name || ''}`.split(/[^A-Za-z0-9\-]+/).filter(Boolean);
    let m = f.marker;
    for (const tok of f.marker.split(/[^A-Za-z0-9\-]+/).filter(x => x.length >= 3)){
      const w = words.find(w => lookalike(tok, w, false) && N(w) !== N(tok)); if (w) m = m.replace(tok, w);
    }
    if (m !== f.marker){ fix.marker = m; best.marker = true; }
  }
  // il faut au moins un autre champ qui concorde de lui-même (fluorochrome, fabricant…) : sinon on ne corrige rien
  if (Object.keys(fix).length && !['fluor', 'vendor', 'clone', 'marker'].some(k => !(k in fix) && best[k] === true)){
    for (const k in fix){ best[k] = orig[k]; delete fix[k]; }
  }
  // Marqueur reconnu (en tout ou en partie) pour ce catalogue : l'anticorps est identifié, ses champs prennent les noms
  // du registre (marqueur, clone, fluorochrome, fabricant) pour que l'inventaire parle d'une seule voix. Jamais le
  // catalogue, le lot ni la date. Rien si le fabricant, le fluorochrome ou le clone contredisent (v0.56).
  if (best.marker === true && best.vendor !== false && best.fluor !== false && best.clone !== false){
    const want = { marker: regName(best.it), clone: regClone, fluor: best.regF || '', maker: best.it.vendor || '' };
    for (const [k, v] of Object.entries(want)) if (v && v !== f[k] && !(k in fix)) fix[k] = v;
  }
  if (best.fluor === 'tandem'){ fix.fluor = best.regF; best.fluor = true; }
  const reasons = [];
  if (best.vendor === false) reasons.push('vendor');
  if (best.fluor === false) reasons.push('fluor');
  if (best.marker === false) reasons.push('marker');
  if (best.clone === false) reasons.push('clone');
  const it = best.it, ref = { reactivity: LabelReader.reactivityOf(it.name) || LabelReader.reactivityOf('anti-' + (it.targetSpecies || '')), rrid: it.rrid, vendor: it.vendor || '', name: it.name || '', fluor: best.regF || '', clone: String(it.clone || '').replace(/^\s*clone\s*/i, ''), target: it.target || '' };
  if (!reasons.length && (best.fluor === true || best.marker === true)) return { state: 'confirmed', ref, ...(Object.keys(fix).length ? { fix } : {}) };
  if (!reasons.length) reasons.push('tooLittle');
  return { state: 'check', reasons, ref };
}
// variantes d'un catalogue par confusion de lecture d'un seul chiffre (6/8 d'abord)
function variants(cat){
  const swaps = { 6: '8', 8: '63', 3: '85', 0: '9', 9: '0', 5: '36', 1: '7' }, out = [];
  // d'abord les confusions 6 ↔ 8 (les plus fréquentes), une ou deux à la fois (v0.80)
  const pos = [...cat].map((c, i) => c === '6' || c === '8' ? i : -1).filter(i => i >= 0), sw = (s, i) => s.slice(0, i) + (s[i] === '6' ? '8' : '6') + s.slice(i + 1);
  for (const i of pos) out.push(sw(cat, i));
  for (let a = 0; a < pos.length; a++) for (let b = a + 1; b < pos.length; b++) out.push(sw(sw(cat, pos[a]), pos[b]));
  for (let i = 0; i < cat.length; i++) for (const r of swaps[cat[i]] || '') out.push(cat.slice(0, i) + r + cat.slice(i + 1));
  return [...new Set(out)].filter(v => v !== cat).slice(0, 12);
}
// ne diffère que par des 6 ↔ 8 : la confusion de lecture la plus courante
const only68 = (a, b) => a.length === b.length && a !== b && [...a].every((c, i) => c === b[i] || ('68'.includes(c) && '68'.includes(b[i])));

let busy = false, broken = false, timer = null;
async function lookup(cat){ return Sync.rpc('ab_lookup', { p_query: cat }); }
async function checkOne(r){
  // la table des fluorochromes d'abord : sans elle, V450, Qdot… ne sont pas reconnus (et donc pas complétés)
  if (!LabelReader.tableSize && typeof loadFluoros === 'function') await loadFluoros().catch(() => 0);
  const f = r.fields || {}, cat = N(f.cat);
  let res = judge(f, await lookup(cat));
  if (res.state === 'check' && res.reasons[0] === 'notFound' && /^[A-Z]{0,3}\d{4,8}[A-Z]?$/.test(cat)){   // R&D : IC259A lu IC253A
    // la variante garde la forme du catalogue lu (tirets de « 12-5453-82 »)
    const shape = v => { let i = 0; return String(f.cat).replace(/[A-Za-z0-9]/g, () => v[i++] || ''); };
    for (const v0 of variants(cat)){
      const v = shape(v0), alt = judge({ ...f, cat: v }, await lookup(v));
      if (alt.state === 'confirmed'){
        // 6 ↔ 8 seulement et tout le reste concorde : on corrige le catalogue et on confirme ; sinon, simple proposition
        if (only68(cat, v0)){ res = { ...alt, fix: { ...(alt.fix || {}), cat: v } }; }
        else res.suggest = { cat: v, ref: alt.ref };
        break;
      }
    }
  }
  return { ...res, sig: sig(f), at: Date.now(), ver: 3 };
}
// Confirmé : les champs restés vides sont complétés par la fiche du registre (jamais un champ déjà rempli ; le lot et
// la péremption n'y sont pas). Ils sont marqués « registry » (bord vert, comme ce qui vient d'un code-barres).
const FILL = { maker: 'vendor', clone: 'clone', fluor: 'fluor', marker: 'target', reactivity: 'reactivity' };
// fiches du registre enregistrées avant la v0.80 : pas d'espèce, on la tire de leur nom (« APC anti-mouse CD19 »)
const refOf = r => { const ref = r.verify.ref; if (ref && !ref.reactivity && ref.name) ref.reactivity = LabelReader.reactivityOf(ref.name); return ref; };
const fillable = r => r.type !== 'else' && r.fields && r.verify && r.verify.state === 'confirmed' && r.verify.ref
  && Object.entries(FILL).some(([k, x]) => !r.fields[k] && refOf(r)[x]);
function fill(r){
  const done = [];
  for (const [k, x] of Object.entries(FILL)) if (!r.fields[k] && r.verify.ref[x]){ r.fields[k] = k === 'marker' ? greekify(r.verify.ref[x]) : r.verify.ref[x]; (r.conf = r.conf || {})[k] = 'registry'; done.push(k); }
  r.verify.sig = sig(r.fields);   // les champs ajoutés viennent du registre : pas besoin de revérifier
  return done;
}
// ver : les fioles en « vérification manuelle » d'avant la v0.78 sont revérifiées une fois (tandems lus à moitié) ;
// v0.89 : aussi, une fois, celles restées en vérification manuelle ou sans fluorochrome (V450, Qdot… pas reconnus avant)
const needs = r => r.type !== 'else' && r.fields && N(r.fields.cat).length >= 4 && !r.partial && (!r.verify || r.verify.sig !== sig(r.fields)
  || ((r.verify.ver || 0) < 3 && (r.verify.state === 'check' || !r.fields.fluor)));
async function run(){
  if (busy || broken || !window.Sync || !Sync.team || !navigator.onLine) return;
  busy = true;
  try {
    for (const r0 of (await DB.all()).filter(needs).slice(0, 10)){
      const v = await checkOne(r0);
      const r = await DB.get(r0.id); if (!r || !r.fields || sig(r.fields) !== v.sig) continue;   // modifiée entre-temps : au prochain tour
      // écrit sans changer « modifié par » ; updatedAt avancé pour que le résultat parte vers l'équipe
      r.verify = v; const done = [];
      if (v.state === 'confirmed' && v.fix){   // corrections sûres : appliquées, l'ancienne valeur est gardée et notée au journal
        r.autofix = r.autofix || {};
        // un champ remis à la main après une correction n'est plus touché (la personne a le dernier mot)
        for (const k of Object.keys(v.fix)) if (r.autofix[k] && r.fields[k] !== r.autofix[k].to) delete v.fix[k];
        for (const [k, val] of Object.entries(v.fix)){ r.autofix[k] = { from: r.fields[k], to: val }; r.fields[k] = val; (r.conf = r.conf || {})[k] = 'registry'; done.push(k); }
        if (done.length && typeof logAct === 'function') logAct('autofix', r, Object.fromEntries(done.map(k => [k, [r.autofix[k].from, r.fields[k]]])));
        v.sig = sig(r.fields);
      }
      if (fillable(r)) done.push(...fill(r));
      r.updatedAt = Date.now(); await DB.putRaw(r); shown(r, done);
      await new Promise(ok => setTimeout(ok, 400));
    }
    // fioles confirmées avant la v0.41 : complétées sans nouvelle recherche
    for (const r of (await DB.all()).filter(fillable)){ const done = fill(r); r.updatedAt = Date.now(); await DB.putRaw(r); shown(r, done); }
    // espèce manquante (fioles lues avant la v0.80) : tirée du texte déjà lu sur l'étiquette (« Anti-Mouse »), sinon du
    // nom de la fiche registre ; sans nouvelle lecture ni recherche. Une seule tentative par fiole (reactivityTried).
    for (const r of (await DB.all()).filter(r => r.fields && !r.fields.reactivity && !r.reactivityTried && r.type !== 'else' && (r.ocr || (r.verify && r.verify.ref)))){
      const sp = (r.ocr && LabelReader.parseText(r.ocr).reactivity) || (r.verify && r.verify.ref && LabelReader.reactivityOf(r.verify.ref.name)) || '';
      r.reactivityTried = true; if (sp){ r.fields.reactivity = sp; (r.conf = r.conf || {}).reactivity = r.ocr && LabelReader.parseText(r.ocr).reactivity ? 'unsure' : 'registry'; r.updatedAt = Date.now(); }
      if (r.verify) r.verify.sig = sig(r.fields);
      await DB.putRaw(r); if (sp) shown(r, ['reactivity']);
    }
  } catch (e){
    // fonction absente de la base (abcheck.sql pas encore lancé) : on s'arrête jusqu'au prochain démarrage
    if (/ab_lookup|PGRST202|function/i.test(String(e.message || e.code || ''))) broken = true;
  } finally { busy = false; }
}
// fiche ouverte : seuls les champs ajoutés changent à l'écran (ce que l'utilisateur tape ailleurs n'est pas touché)
function shown(r, done){
  if (typeof viewing !== 'undefined' && viewing && viewing.id === r.id){
    showVerify(r); const form = $('fields');
    for (const k of done){ const el = form.elements[k]; if (el && (!el.value || (r.autofix && r.autofix[k] && el.value === r.autofix[k].from))){ el.value = r.fields[k]; el.classList.add('code'); el.classList.remove('missing', 'unsure'); el.title = r.autofix && r.autofix[k] ? t('fixedReg', { s: r.autofix[k].from }) : t('fromReg'); } }
    viewing.fields = r.fields; viewing.conf = r.conf; viewing.verify = r.verify;
    // pas compté comme une modification de la personne dans le journal
    if (typeof viewSnap !== 'undefined' && viewSnap && viewSnap.fields) for (const k of done) viewSnap.fields[k] = r.fields[k];
  }
  renderRegister();
}
function soon(){ clearTimeout(timer); timer = setTimeout(run, 1500); }

// ligne de vérification dans la fiche et la relecture
function verifyText(r){
  const v = r.verify; if (!v || r.type === 'else') return '';
  if (v.state === 'confirmed'){ const x = v.ref || {}; return t('vfOk', { s: [x.vendor, x.name, x.clone && 'clone ' + x.clone].filter(Boolean).join(' · '), r: x.rrid || '' }); }
  const why = (v.reasons || []).map(k => t('vf_' + k, { s: k === 'fluor' ? (v.ref || {}).fluor : k === 'marker' ? (v.ref || {}).target : k === 'clone' ? (v.ref || {}).clone : (v.ref || {}).vendor })).join(' ');
  return t('vfCheck', { s: why });
}
function showVerify(r){
  for (const [el, btn] of [[$('verifyNote'), $('btnSuggest')], [$('rvVerify'), null]]){
    if (!el) continue;
    const v = r.type === 'else' ? null : r.verify;
    // modifiée et pas encore revérifiée : petite roue le temps de la recherche dans le registre
    if (needs(r) && !broken && window.Sync && Sync.team && navigator.onLine){ el.innerHTML = '<i class="spin-sm"></i>'; el.append(t('vfBusy')); el.className = 'vnote busy'; }
    else { el.textContent = verifyText(r); el.className = 'vnote ' + (v ? v.state : ''); }
    if (btn){
      btn.classList.toggle('hidden', !(v && v.suggest));
      if (v && v.suggest){
        btn.textContent = t('vfUse', { s: v.suggest.cat });
        btn.onclick = async () => { const f = $('fields').elements; f.cat.value = v.suggest.cat; f.cat.dispatchEvent(new Event('input', { bubbles: true })); btn.classList.add('hidden'); };
      }
    }
  }
}
const state = r => r.verify && r.type !== 'else' ? r.verify.state : '';

window.Verify = { run, soon, showVerify, state, judge, greekify };
setInterval(run, 20000);
window.addEventListener('online', soon);
setTimeout(run, 5000);
})();
