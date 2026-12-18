/* Contrôle de cohérence : chaque fiole lue est comparée à Antibody Registry (antibodyregistry.org), en arrière-plan.
   - Recherche par n° de catalogue, par la fonction ab_lookup de la base partagée (supabase/abcheck.sql) : le registre
     refuse les requêtes d'une page web. Seul le catalogue est envoyé.
   - Règle v1.02 : quatre critères, marqueur, catalogue, fluorochrome (noms normalisés : « A647 » = « Alexa Fluor 647 »)
     et fabricant. Au moins 3 concordent avec une fiche du registre → confirmé. Sinon « vérification manuelle », avec
     une courte liste des anticorps du registre les plus proches (le plus probable d'abord), à appliquer d'un geste.
     Le marqueur se compare mot entier (CD4 ≠ CD44, CD45.1 ≠ CD45.2). Un champ tapé à la main (rec.userSet) ou une
     fiole cochée Checked ne sont jamais corrigés par le registre. Si le catalogue est introuvable, on essaie les
     confusions de lecture (6/8, 3/8…) ; seule une variante 6 ↔ 8 dont le marqueur et le fluorochrome concordent est
     appliquée d'elle-même, les autres rejoignent la liste.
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
// v1.78 : le registre écrit parfois le grec en code HTML (« IFN-&gamma; ») ; et γ est lu « y » sur l'étiquette (« IFN-y »,
// « RORyt », « TCR y ») : sans ça l'IFN-γ ne concordait jamais et partait en vérification manuelle
const ent = s => String(s || '').replace(/&(alpha|beta|gamma|delta|epsilon|kappa|lambda);/gi, ' $1').replace(/&[a-z]+;|&#\d+;/gi, ' ');
const greek = s => ent(s).replace(/\b(IFN|TCR|ROR)\s*-?\s*y(?=t?\b)/gi, '$1γ').replace(/ε|epsilon/gi, 'e').replace(/α|alpha/gi, 'a').replace(/β|beta/gi, 'b').replace(/γ|gamma/gi, 'g');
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
const regName = it => greekify(ent(it.target).replace(/\s+/g, ' ').replace(/-\s+/g, '-').replace(/^(mouse|human|rat|hamster)\s+(?=\S)/i, '').replace(/\s*antibody\s*$/i, '').trim());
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
const VENDORS = [/INVITROGEN|EBIOSCIENCE|THERMO|LIFETECH|CALTAG|MOLECULARPROBES|AFFYMETRIX|APPLIEDBIO/, /^BD|BECTON|PHARMINGEN/, /R(AND)?&?DSYSTEMS|^RD|BIOTECHNE|NOVUS/, /BIOLEGEND/];
const vgroup = s => { const n = String(s || '').toUpperCase().replace(/[^A-Z&]/g, ''); const i = VENDORS.findIndex(re => re.test(n)); return i < 0 ? n.replace(/&/g, '') : '#' + i; };

// marqueur : mots entiers, points gardés (CD45.1), grec écrit en latin, l / 1 / I et 0 / O confondus.
// Avant la v1.02 on cherchait des morceaux de texte : « CD4 » était trouvé dans « CD44 ».
const TK = s => greek(s).toUpperCase().split(/[\s,;:()\/]+/).map(x => x.replace(/[^A-Z0-9.]/g, '').replace(/^\.+|\.+$/g, '').replace(/[L1]/g, 'I').replace(/0/g, 'O')).filter(x => x.length >= 2 && !MARKER_SKIP.has(x));
function markerMatch(m, it){
  if (!N(m) || !(it.target || it.name)) return null;
  const reg = regName(it); if (MK(m) === MK(reg) || MK(m) === MK(it.target)) return true;
  const ours = TK(m), theirs = [...new Set([...TK(reg), ...TK(it.target), ...TK(it.name)])];
  if (!ours.length) return null;
  const hit = ours.filter(x => theirs.includes(x) || theirs.some(y => !/\./.test(x + y) && lookalike(x, y, false))).length;
  return hit * 2 >= ours.length;
}
// fluorochrome d'une fiche du registre. Les fiches BD donnent une famille avant le vrai conjugué : « Yellow dyes (eg
// Alexa 532); PE ». L'exemple entre parenthèses passait pour le fluorochrome (le nom le plus long gagne) : tous ces PE
// étaient lus Alexa Fluor 532 et partaient en vérification manuelle (v1.12). On enlève les exemples et les familles.
function regFluor(it){
  const conj = String(it.conj || '').replace(/\(\s*(e\.?\s?g\.?|ex\.?|such as|for example)\b[^)]*\)/gi, ' ')
    .split(';').filter(p => !/\b(dyes?|colou?rs?)\b/i.test(p) || LabelReader.fluorOf(p.replace(/.*\b(dyes?|colou?rs?)\b/i, ''))).join(' ');
  return LabelReader.fluorOf(`${conj} ${it.name || ''}`);
}
// compare une fiche du registre à ce qui a été lu : true / false / null (on ne peut pas dire)
function compare(f, it){
  const ourF = LabelReader.fluorOf(f.fluor), regF = regFluor(it);
  const fluor = ourF && regF ? ourF.toUpperCase() === regF.toUpperCase() : null;
  const marker = markerMatch(f.marker, it);
  const regC = N(String(it.clone || '').replace(/^\s*clone\s*/i, ''));
  // v1.78 : clone lu avec une confusion de lecture connue (11811 = 11B11, TRFKS = TRFK5) : concorde, comme pour le marqueur
  const clone = f.clone && regC ? N(f.clone) === regC || lookalike(f.clone, regC) : null;
  const a = vgroup(f.maker), b = vgroup(it.vendor);
  const vendor = a && b ? a === b || (a[0] !== '#' && b.includes(a.slice(0, 6))) : null;
  return { fluor, marker, clone, vendor, regF, it };
}
const CRIT = ['marker', 'cat', 'fluor', 'vendor'];
const nOk = c => CRIT.filter(k => c[k] === true).length;
// ordre des candidats : critères qui concordent, puis le moins de contradictions, puis le clone
const rank = c => nOk(c) * 10 - CRIT.filter(k => c[k] === false).length * 3 + (c.clone === true ? 2 : c.clone === false ? -1 : 0) + (c.primary ? 1 : 0);
// un même anticorps (RRID) a souvent une fiche complète et une presque vide : on les fusionne avant de comparer
function merge(items){
  const byId = new Map();
  for (const it of items || []){ const k = it.rrid || it.cat; const m = byId.get(k) || {}; for (const x in it) if (m[x] == null || m[x] === '') m[x] = it[x]; byId.set(k, m); }
  return [...byId.values()];
}
// note une fiche du registre sur les 4 critères
function score(f, it){
  const c = compare(f, it), cat = N(f.cat), ct = tokens(it.cat);
  c.cat = cat ? ct.includes(cat) : null; c.primary = !!cat && ct[0] === cat;
  // fluorochrome lu à moitié (« PE » pour PE-Cy5, « eFluor 780 » pour APC-eFluor 780) : pas une contradiction franche
  const half = String(LabelReader.fluorOf(f.fluor) || '').toUpperCase(), whole = String(c.regF || '').toUpperCase();
  c.half = c.fluor === false && !!half && (whole.startsWith(half + '-') || whole.endsWith('-' + half));
  c.n = nOk(c); return c;
}
// candidat qui vaut d'être montré : même catalogue, même marqueur ou même clone (le fabricant seul ne dit rien)
const useful = c => c.cat === true || c.marker === true || c.clone === true;
const regCloneOf = it => String(it.clone || '').replace(/^\s*clone\s*/i, '').trim();
const refOfIt = (it, regF) => ({ reactivity: LabelReader.reactivityOf(it.name) || LabelReader.reactivityOf('anti-' + (it.targetSpecies || '')), rrid: it.rrid, vendor: it.vendor || '', name: it.name || '', fluor: regF || '', clone: regCloneOf(it), target: it.target || '', cat: String(it.cat || '').split(/[\s,(]+/)[0] });
// candidat proposé à la personne : de quoi remplir la fiche d'un geste
const candOf = c => ({ cat: String(c.it.cat || '').split(/[\s,(]+/)[0], marker: regName(c.it), fluor: c.regF || '', clone: regCloneOf(c.it), maker: c.it.vendor || '', rrid: c.it.rrid || '', n: c.n });
// verdict pour une fiole, d'après des fiches du registre ; keep : champs à ne jamais corriger (tapés à la main, Checked)
function judge(f, items, keep = {}){
  const all = merge(items).map(it => score(f, it)).sort((a, b) => rank(b) - rank(a));
  if (!all.length) return { state: 'check', n: 0, reasons: ['notFound'] };
  const best = all[0], it = best.it, regClone = regCloneOf(it), ref = refOfIt(it, best.regF);
  // 3 critères sur 4 ; une contradiction franche sur le quatrième (autre fluorochrome, autre fabricant) n'est tolérée que
  // si c'est une lecture à moitié (tandem) : sinon le catalogue a pu être mal lu et tomber sur le produit voisin
  // v1.78 : autre fabricant toléré quand catalogue, marqueur et fluorochrome concordent tous (le registre cite parfois un
  // revendeur : RM90522 Invitrogen noté « Innovative Research ») ; ce n'est alors pas un produit voisin
  const hard = CRIT.some(k => best[k] === false && !(k === 'fluor' && best.half) && !(k === 'vendor' && best.cat === true && best.marker === true && best.fluor === true));
  if (best.n >= 3 && !hard){
    // Confirmé : les champs prennent les noms du registre (marqueur, clone, fluorochrome, fabricant) pour que l'inventaire
    // parle d'une seule voix. Jamais le catalogue, le lot ni la date ; jamais un champ tapé à la main.
    const fix = {}, want = { marker: best.marker === true ? regName(it) : '', clone: regClone, fluor: best.regF || '', maker: best.vendor === true ? it.vendor || '' : '' };
    for (const [k, v] of Object.entries(want)) if (v && f[k] && v !== f[k] && !keep[k]) fix[k] = v;
    // v1.43 : les 4 champs lus concordent tous (avant correction) → la fiole peut être approuvée seule (autoOk)
    // v1.80 : streptavidine : pas de clone à comparer (ni lu ni au registre), les trois autres suffisent
    const cloneOk = best.clone === true || (LabelReader.noClone(f.marker) && !regClone && !f.clone);
    const exact = ['marker', 'fluor', 'cat'].every(k => best[k] === true) && cloneOk;
    return { state: 'confirmed', n: best.n, ref, exact, m: { marker: best.marker, fluor: best.fluor, cat: best.cat, clone: best.clone }, ...(Object.keys(fix).length ? { fix } : {}) };
  }
  const reasons = [];
  // catalogue introuvable : les différences avec une autre fiche ne veulent rien dire, la liste des candidats suffit
  if (!all.some(c => c.cat)) return { state: 'check', n: best.n, reasons: ['notFound'], cands: all.filter(useful).slice(0, 5).map(candOf) };
  if (best.vendor === false) reasons.push('vendor');
  if (best.fluor === false) reasons.push('fluor');
  if (best.marker === false) reasons.push('marker');
  if (best.clone === false) reasons.push('clone');
  if (!reasons.length) reasons.push('tooLittle');
  return { state: 'check', n: best.n, reasons, ref, cands: all.filter(useful).slice(0, 5).map(candOf) };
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
// v1.13 : une fiole dont la recherche échoue attend 5 min (failed : id → heure de reprise) au lieu de bloquer toute la file ;
// avant, la même fiole en tête de file faisait tout échouer toutes les 20 s, et les autres restaient « Checking… »
const failed = new Map();
const waiting = r => (failed.get(r.id) || 0) > Date.now();
async function lookup(cat){ return Sync.rpc('ab_lookup', { p_query: cat }); }
// champs que le registre ne touche pas : tapés à la main, ou toute la fiole une fois cochée Checked
const keepOf = r => r.checked || r.edited ? Object.fromEntries(['marker', 'clone', 'fluor', 'maker', 'cat', 'reactivity'].map(k => [k, 1])) : (r.userSet || {});
async function checkOne(r){
  // la table des fluorochromes d'abord : sans elle, V450, Qdot… ne sont pas reconnus (et donc pas complétés)
  if (!LabelReader.tableSize && typeof loadFluoros === 'function') await loadFluoros().catch(() => 0);
  const f = r.fields || {}, cat = N(f.cat), keep = keepOf(r);
  const items = await lookup(cat);
  let res = judge(f, items, keep);
  if (res.state === 'check'){
    let pool = [...items];
    if (res.reasons[0] === 'notFound' && /^[A-Z]{0,3}\d{4,8}[A-Z]?$/.test(cat)){   // R&D : IC259A lu IC253A
      // la variante garde la forme du catalogue lu (tirets de « 12-5453-82 »)
      const shape = v => { let i = 0; return String(f.cat).replace(/[A-Za-z0-9]/g, () => v[i++] || ''); };
      for (const v0 of variants(cat)){
        const v = shape(v0), got = await lookup(v), alt = judge({ ...f, cat: v }, got, keep);
        pool.push(...got);
        if (alt.state !== 'confirmed') continue;
        // 6 ↔ 8 seulement, et le marqueur ET le fluorochrome concordent : on corrige le catalogue et on confirme
        const c = merge(got).map(it => score({ ...f, cat: v }, it)).sort((a, b) => rank(b) - rank(a))[0];
        if (only68(cat, v0) && c && c.marker === true && c.fluor === true && !keep.cat){ res = { ...alt, exact: false, fix: { ...(alt.fix || {}), cat: v } }; pool = null; }
        break;
      }
    }
    // pas assez pour confirmer : on cherche aussi par clone (souvent bien lu), et on garde les plus proches
    if (pool && N(f.clone).length >= 3 && res.state === 'check'){ try { pool.push(...await lookup(f.clone)); } catch (e){} }
    if (pool && res.state === 'check'){
      const cands = merge(pool).map(it => score(f, it)).filter(useful)
        .sort((a, b) => rank(b) - rank(a)).map(candOf).filter((c, i, a) => a.findIndex(x => x.rrid === c.rrid) === i).slice(0, 5);
      res.cands = cands;
    }
  }
  // RRID d'une fiole cochée Checked mais pas confirmée (v1.07) : la personne a validé ses champs ; on reprend les fiches du
  // registre au catalogue exact et on garde le RRID s'il n'y en a qu'un, sans contradiction sur le marqueur, le
  // fluorochrome (tandem lu à moitié toléré) ni le fabricant. Fait une fois (man) tant que les champs ne changent pas.
  if (res.state === 'check' && (r.checked || r.edited)){
    const ok = merge(items).map(it => score(f, it)).filter(c => c.cat === true && c.it.rrid && c.marker !== false && (c.fluor !== false || c.half) && c.vendor !== false);
    const ids = [...new Set(ok.map(c => c.it.rrid))];
    res.man = 1; if (ids.length === 1) res.rrid = ids[0];
  }
  return { ...res, sig: sig(f), at: Date.now(), ver: 7 };
}
// RRID d'une fiole, sous sa forme citable « RRID:AB_2562537 » : celui de la fiche du registre si la fiole est confirmée,
// sinon celui trouvé pour une fiole cochée Checked. Rien tant que les champs ont changé depuis la vérification.
function rrid(r){
  const v = r && r.type !== 'else' && r.verify; if (!v || !r.fields || v.sig !== sig(r.fields)) return '';
  const x = v.state === 'confirmed' ? (v.ref || {}).rrid : v.rrid;
  return x ? 'RRID:' + String(x).replace(/^RRID:\s*/i, '') : '';
}
// Confirmé : les champs restés vides sont complétés par la fiche du registre (jamais un champ déjà rempli ; le lot et
// la péremption n'y sont pas). Ils sont marqués « registry » (bord vert, comme ce qui vient d'un code-barres).
const FILL = { maker: 'vendor', clone: 'clone', fluor: 'fluor', marker: 'target', reactivity: 'reactivity' };
// fiches du registre enregistrées avant la v0.80 : pas d'espèce, on la tire de leur nom (« APC anti-mouse CD19 »)
const refOf = r => { const ref = r.verify.ref; if (ref && !ref.reactivity && ref.name) ref.reactivity = LabelReader.reactivityOf(ref.name); return ref; };
const fillable = r => r.type !== 'else' && r.fields && r.verify && r.verify.state === 'confirmed' && r.verify.ref
  && Object.entries(FILL).some(([k, x]) => !r.fields[k] && !(r.userSet && r.userSet[k]) && refOf(r)[x]);
function fill(r){
  const done = [];
  for (const [k, x] of Object.entries(FILL)) if (!r.fields[k] && !(r.userSet && r.userSet[k]) && r.verify.ref[x]){ r.fields[k] = k === 'marker' ? greekify(r.verify.ref[x]) : r.verify.ref[x]; (r.conf = r.conf || {})[k] = 'registry'; done.push(k); }
  r.verify.sig = sig(r.fields);   // les champs ajoutés viennent du registre : pas besoin de revérifier
  return done;
}
// ver : les fioles en « vérification manuelle » d'avant la v0.78 sont revérifiées une fois (tandems lus à moitié) ;
// v0.89 : aussi, une fois, celles restées en vérification manuelle ou sans fluorochrome (V450, Qdot… pas reconnus avant)
// v1.02 : toutes, une fois, avec la règle des 3 critères sur 4
// v1.07 : une fiole cochée Checked mais pas confirmée est recherchée une fois de plus pour son RRID (verify.man)
const needs = r => r.type !== 'else' && r.fields && N(r.fields.cat).length >= 4 && !r.partial && (!r.verify || r.verify.sig !== sig(r.fields)
  || (r.verify.ver || 0) < 7 || ((r.checked || r.edited) && r.verify.state === 'check' && !r.verify.man));
let again = false;
async function run(){
  if (busy){ again = true; return; }   // demandé pendant un lot : relancé juste après (fiche ouverte entre-temps)
  if (broken || !window.Sync || !Sync.team || !navigator.onLine) return;
  busy = true;
  try {
    // la fiche ouverte d'abord, puis les autres ; par lots de 25, le lot suivant 2 s après (revérification de tout
    // l'inventaire après une mise à jour : avant, 10 fioles toutes les 20 s)
    // v1.78 : la fiole ouverte en relecture aussi (rvRec), pour que ses corrections soient revérifiées tout de suite
    const open = typeof viewing !== 'undefined' && viewing ? viewing.id : typeof rvRec !== 'undefined' && rvRec ? rvRec.id : null;
    // v1.80 : streptavidine lue avant la v1.80 (marqueur vide, ou rempli par le registre) : marqueur repris du texte déjà
    // lu, puis revérifiée (pas de clone à attendre). Une seule tentative par fiole, jamais sur un champ tapé à la main.
    for (const r of (await DB.allRaw()).filter(r => r.fields && r.ocr && !r.saTried && r.type !== 'else' && !keepOf(r).marker && (!r.fields.marker || (r.conf || {}).marker === 'registry'))){
      if (LabelReader.parseText(r.ocr).marker !== 'Streptavidin') continue;
      r.saTried = true; r.fields.marker = 'Streptavidin'; (r.conf = r.conf || {}).marker = 'unsure';
      if (r.autofix) delete r.autofix.marker; if (r.verify) r.verify.ver = 0;
      r.updatedAt = Date.now(); await DB.putRaw(r); shown(r, ['marker']);
    }
    const queue = (await DB.allRaw()).filter(r => needs(r) && !waiting(r)).sort((a, b) => (b.id === open) - (a.id === open));
    if (queue.length > 25) setTimeout(soon, 2000);
    for (const r0 of queue.slice(0, 25)){
      let v;
      try { v = await checkOne(r0); failed.delete(r0.id); }
      catch (e){
        if (/ab_lookup|PGRST202|function/i.test(String(e.message || e.code || ''))) throw e;
        failed.set(r0.id, Date.now() + 5 * 60e3); shown(r0, []); continue;
      }
      const r = await DB.get(r0.id); if (!r || !r.fields || sig(r.fields) !== v.sig) continue;   // modifiée entre-temps : au prochain tour
      // écrit sans changer « modifié par » ; updatedAt avancé pour que le résultat parte vers l'équipe
      const before = r.verify ? JSON.stringify([r.verify.state, (r.verify.ref || {}).rrid, r.verify.rrid, r.verify.reasons, r.verify.cands, !!r.verify.exact]) : '';
      r.verify = v; const done = [];
      if (v.state === 'confirmed' && v.fix){   // corrections sûres : appliquées, l'ancienne valeur est gardée et notée au journal
        r.autofix = r.autofix || {};
        // un champ remis à la main après une correction n'est plus touché (la personne a le dernier mot)
        for (const k of Object.keys(v.fix)) if ((r.autofix[k] && r.fields[k] !== r.autofix[k].to) || keepOf(r)[k]) delete v.fix[k];
        for (const [k, val] of Object.entries(v.fix)){ r.autofix[k] = { from: r.fields[k], to: val, ...(v.m && v.m[k] === true ? { ren: 1 } : {}) }; r.fields[k] = val; (r.conf = r.conf || {})[k] = 'registry'; done.push(k); }
        if (done.length && typeof logAct === 'function') logAct('autofix', r, Object.fromEntries(done.map(k => [k, [r.autofix[k].from, r.fields[k]]])));
        v.sig = sig(r.fields);
      }
      if (fillable(r)) done.push(...fill(r));
      // résultat identique à l'ancien (revérification) : écrit sur cet appareil sans dater la fiole « modifiée », pour ne
      // pas écraser une modification faite ailleurs entre-temps
      if (done.length || before !== JSON.stringify([v.state, (v.ref || {}).rrid, v.rrid, v.reasons, v.cands, !!v.exact])) r.updatedAt = Date.now();
      await DB.putRaw(r); shown(r, done);
      await new Promise(ok => setTimeout(ok, 150));
    }
    // fioles confirmées avant la v0.41 : complétées sans nouvelle recherche
    for (const r of (await DB.allRaw()).filter(fillable)){ const done = fill(r); r.updatedAt = Date.now(); await DB.putRaw(r); shown(r, done); }
    // espèce manquante (fioles lues avant la v0.80) : tirée du texte déjà lu sur l'étiquette (« Anti-Mouse »), sinon du
    // nom de la fiche registre ; sans nouvelle lecture ni recherche. Une seule tentative par fiole (reactivityTried).
    for (const r of (await DB.allRaw()).filter(r => r.fields && !r.fields.reactivity && !r.reactivityTried && r.type !== 'else' && (r.ocr || (r.verify && r.verify.ref)))){
      const sp = (r.ocr && LabelReader.parseText(r.ocr).reactivity) || (r.verify && r.verify.ref && LabelReader.reactivityOf(r.verify.ref.name)) || '';
      r.reactivityTried = true; if (sp){ r.fields.reactivity = sp; (r.conf = r.conf || {}).reactivity = r.ocr && LabelReader.parseText(r.ocr).reactivity ? 'unsure' : 'registry'; r.updatedAt = Date.now(); }
      if (r.verify) r.verify.sig = sig(r.fields);
      await DB.putRaw(r); if (sp) shown(r, ['reactivity']);
    }
  } catch (e){
    // fonction absente de la base (abcheck.sql pas encore lancé) : on s'arrête jusqu'au prochain démarrage
    if (/ab_lookup|PGRST202|function/i.test(String(e.message || e.code || ''))) broken = true;
  } finally { busy = false; if (again){ again = false; soon(); } }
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
  // v1.78 : fiole ouverte en relecture : le verdict du registre (et les champs qu'il complète) s'affiche sans changer de fiole
  if (typeof rvRec !== 'undefined' && rvRec && rvRec.id === r.id){
    const form = $('rvFields');
    for (const k of done){ const el = form.elements[k]; if (el && (!el.value || (r.autofix && r.autofix[k] && el.value === r.autofix[k].from))){ el.value = r.fields[k]; el.classList.remove('missing', 'unsure'); } }
    rvRec.fields = r.fields; rvRec.conf = r.conf; rvRec.verify = r.verify; rvRec.autofix = r.autofix;
    showVerify(r); if (typeof markConf === 'function') markConf(form, r);
  }
  renderRegister();
}
function soon(){ clearTimeout(timer); timer = setTimeout(run, 1500); }
// fiche ouverte qui attend sa vérification : elle passe en tête de la file
function showing(r){ if (r && needs(r) && !waiting(r)) soon(); }

// ligne de vérification dans la fiche et la relecture
function verifyText(r){
  const v = r.verify; if (!v || r.type === 'else') return '';
  if (v.state === 'confirmed'){ const x = v.ref || {}; return t('vfOk', { s: [x.vendor, x.name, x.clone && 'clone ' + x.clone].filter(Boolean).join(' · '), r: x.rrid || '' }); }
  const why = (v.reasons || []).map(k => t('vf_' + k, { s: k === 'fluor' ? (v.ref || {}).fluor : k === 'marker' ? (v.ref || {}).target : k === 'clone' ? (v.ref || {}).clone : (v.ref || {}).vendor })).join(' ');
  return t('vfCheck', { s: why });
}
// candidats du registre : un bouton par anticorps (marqueur · fluorochrome, puis fabricant et catalogue en petit) ;
// le toucher remplit la fiche avec ses valeurs, comme une saisie à la main, et la vérification repart
function showCands(box, form, v){
  if (!box) return;
  box.textContent = ''; const list = v && v.state === 'check' && !(form && form.closest('.hidden')) ? v.cands || [] : [];
  box.classList.toggle('hidden', !list.length); if (!list.length) return;
  const h = document.createElement('p'); h.className = 'small'; h.textContent = t('vfCands'); box.append(h);
  for (const c of list){
    const b = document.createElement('button'); b.type = 'button'; b.className = 'vcand';
    const m = document.createElement('b'); m.textContent = [c.marker, c.fluor].filter(Boolean).join(' · ') || c.cat;
    const s = document.createElement('small'); s.textContent = [c.maker, c.cat && 'Cat ' + c.cat, c.clone && 'clone ' + c.clone].filter(Boolean).join(' · ');
    b.append(m, s);
    b.onclick = () => {
      const el = form.elements;
      for (const k of ['cat', 'marker', 'fluor', 'clone', 'maker']) if (c[k] && el[k]) el[k].value = c[k];
      box.classList.add('hidden'); form.dispatchEvent(new Event('input', { bubbles: true })); toast(t('vfApplied'));
    };
    box.append(b);
  }
}
function showVerify(r){
  for (const [el, box, form] of [[$('verifyNote'), $('vfCands'), $('fields')], [$('rvVerify'), $('rvCands'), $('rvFields')]]){
    if (!el) continue;
    const v = r.type === 'else' ? null : r.verify, busyNow = needs(r) && !waiting(r) && !broken && window.Sync && Sync.team && navigator.onLine;
    if (needs(r) && waiting(r)){ el.textContent = t('vfErr'); el.className = 'vnote check'; showCands(box, form, null); continue; }
    // modifiée et pas encore revérifiée : petite roue le temps de la recherche dans le registre
    if (busyNow){ el.innerHTML = '<i class="spin-sm"></i>'; el.append(t('vfBusy')); el.className = 'vnote busy'; }
    else { el.textContent = verifyText(r); el.className = 'vnote ' + (v ? v.state : ''); }
    showCands(box, form, needs(r) ? null : v);   // champs changés depuis : l'ancienne liste ne vaut plus
    if (typeof showRrid === 'function') showRrid(form, r);   // RRID en gris dans la case catalogue (v1.07)
    // v1.44 : fiole confirmée mais à relire : ce qui n'a pas concordé, en clair, et les champs en cause entourés d'orange
    let wb = el.nextElementSibling; if (!wb || !wb.classList.contains('vwhy')){ wb = document.createElement('div'); wb.className = 'vwhy'; el.after(wb); }
    const why = typeof reviewWhy === 'function' && !busyNow ? reviewWhy(r) : [];
    wb.textContent = ''; if (why.length){ const h = document.createElement('b'); h.textContent = t('whyHead'); const ul = document.createElement('ul'); for (const w of why){ const li = document.createElement('li'); li.textContent = w.msg; ul.append(li); } wb.append(h, ul); }
    if (form) for (const k of ['marker', 'fluor', 'cat', 'clone', 'lot']){ const e = form.elements[k]; if (e) e.classList.toggle('why', why.some(w => w.k === k)); }
  }
}
const state = r => r.verify && r.type !== 'else' ? r.verify.state : '';

window.Verify = { run, soon, showing, showVerify, state, judge, greekify, checkOne, rrid };
setInterval(run, 20000);
window.addEventListener('online', soon);
setTimeout(run, 5000);
})();
