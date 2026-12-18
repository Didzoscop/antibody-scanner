/* Lecture de l'étiquette à plat, sur l'appareil : rien n'est envoyé ailleurs.
   - Code 2D (DataMatrix, QR…) : zxing-wasm (github.com/Sec-ant/zxing-wasm). Les codes GS1 des fabricants donnent
     référence commerciale (GTIN), lot et péremption sans erreur de lecture. Marche aussi sur iPhone, où Safari n'a pas
     de lecteur de codes intégré.
   - Texte : Tesseract.js (github.com/naptha/tesseract.js), puis des règles simples (« Cat », « Lot », « Clone »…) et
     des listes de fluorochromes et de fabricants.
   Les deux bibliothèques ne sont téléchargées (jsDelivr) qu'à la première lecture, puis gardées par le navigateur.
   La valeur du code l'emporte sur celle du texte quand les deux existent. */
(function(){
'use strict';
const ZXING = 'https://cdn.jsdelivr.net/npm/zxing-wasm@3.1.7/dist/iife/reader/index.js';
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';

const loaded = {};
function loadScript(src){
  return loaded[src] || (loaded[src] = new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = ok; s.onerror = () => { delete loaded[src]; ko(new Error('chargement impossible : ' + src)); };
    document.head.appendChild(s);
  }));
}

// image agrandie, en gris, contraste étiré : Tesseract lit mal du texte de moins de ~20 px de haut
function prepare(canvas, k){
  const w = Math.round(canvas.width * k), h = Math.round(canvas.height * k), c = document.createElement('canvas');
  c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, w, h);
  const im = x.getImageData(0, 0, w, h), d = im.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4){ const g = (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) | 0; d[i] = g; hist[g]++; }
  let lo = 0, hi = 255, acc = 0; const n = w * h;
  for (let v = 0; v < 256; v++){ acc += hist[v]; if (acc > n * .01){ lo = v; break; } }
  acc = 0; for (let v = 255; v >= 0; v--){ acc += hist[v]; if (acc > n * .01){ hi = v; break; } }
  const sc = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4){ const g = Math.max(0, Math.min(255, (d[i] - lo) * sc)); d[i] = d[i + 1] = d[i + 2] = g; }
  x.putImageData(im, 0, 0);
  return c;
}

/* ---------- codes 2D ---------- */
async function readCode(canvas){
  await loadScript(ZXING);
  const Z = window.ZXingWASM, results = [];
  for (const k of [1, 2]){   // un petit DataMatrix se lit mieux agrandi
    const c = k === 1 ? canvas : prepare(canvas, k);
    const im = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
    const r = await Z.readBarcodes(im, { tryHarder: true, maxNumberOfSymbols: 4, textMode: 'HRI' });
    for (const b of r) if (b.isValid !== false && b.text && !results.some(o => o.text === b.text)) results.push({ text: b.text, format: b.format });
    if (results.length) break;
  }
  return results;
}
// Code lu sur une image brute du scan (pleine résolution, pendant la rotation). Sur l'étiquette à plat, le code est
// souvent coupé par la jonction ou déformé par l'assemblage ; sur une image brute il est entier. Vidéo BioLegend CD183 :
// lu sur 7 images sur 179, la 1re 2,3 s après la pose, ~4 ms par image. Renvoie { text, format } ou null.
// Pas d'attente : tant que la bibliothèque se charge, on renvoie null (le scan ne doit pas ralentir).
let zxingReady = false;
async function scanCode(imageData){
  if (!zxingReady){ loadScript(ZXING).then(() => { zxingReady = true; }).catch(() => {}); return null; }
  // tous les formats (1D et 2D) : les fioles portent des DataMatrix, des QR, des GS1-128, des GS1 DataBar, des EAN…
  const r = await window.ZXingWASM.readBarcodes(imageData, { tryHarder: true, maxNumberOfSymbols: 4, textMode: 'HRI' });
  const b = r.filter(o => o.text && o.isValid !== false).map(o => ({ text: o.text, format: o.format }));
  return b.length ? b : null;
}
// Contenu d'un code : GS1 (BD, Invitrogen…), GTIN seul (EAN/UPC, ITF-14), ou « catalogue   lot » (BioLegend :
// « 126528   B350197 »)
// Thermo / eBioscience : « 12-5453-82 E17936-104 2017-09 » (catalogue, lot, péremption ; v0.39, boîte de décembre 2026)
const THERMO_CAT = /^\d{2}-\d{4}-\d{2,3}$/;
function parseCode(text){
  if (/\(\d{2,4}\)/.test(text)) return parseGS1(text);
  if (/^\d{12,14}$/.test(text.trim())) return { gtin: text.trim().padStart(14, '0') };
  const tok = text.trim().split(/\s+/);
  if (tok.length === 3 && (/^\d{4,8}$/.test(tok[0]) || THERMO_CAT.test(tok[0])) && /^[A-Z0-9-]{4,}$/i.test(tok[1]) && /^\d{4}-\d{2}(-\d{2})?$/.test(tok[2]))
    return { ref: tok[0], lot: tok[1], exp: tok[2], full: true };
  if (tok.length === 2 && (/^\d{4,8}$/.test(tok[0]) || THERMO_CAT.test(tok[0])) && /^[A-Z0-9-]{4,}$/i.test(tok[1])) return { ref: tok[0], lot: tok[1] };
  return {};
}
// Morceaux d'un code sans étiquettes (« 126528   B350197 », « 126528/B350197 »…) : candidats catalogue ou lot
const codeTokens = text => [...new Set(String(text).split(/[^A-Za-z0-9-]+/).map(t => t.replace(/^-+|-+$/g, '')).filter(t => t.length >= 4))];
// Distance entre deux numéros, les confusions de lecture (6/8, 0/O, 1/I, 5/S…) comptent pour moitié
const LOOKALIKE = ['68', '0OQD', '1IL7', '5S', '2Z', '8B', '6G', '9g'];
function dist(a, b){
  a = a.toUpperCase(); b = b.toUpperCase();
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++){
    const x = a[i - 1], y = b[j - 1], sub = x === y ? 0 : LOOKALIKE.some(g => g.includes(x) && g.includes(y)) ? .5 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + sub);
  }
  return d[a.length][b.length];
}
// éléments GS1 : « (01)00382906127990(10)3079093(17)251031 »
// (91) : usage interne du fabricant ; Thermo y met le catalogue (« (91)12-4771-82(10)2101310 »)
const GS1 = { '01': 'gtin', '10': 'lot', '17': 'exp', '11': 'made', '21': 'serial', '240': 'ref', '241': 'ref', '91': 'ref' };
function parseGS1(text){
  const out = {}, re = /\((\d{2,4})\)([^(]*)/g; let m;
  while ((m = re.exec(text))) if (GS1[m[1]]) out[GS1[m[1]]] = m[2].trim();
  if (out.exp && /^\d{6}$/.test(out.exp)){   // AAMMJJ ; JJ = 00 : dernier jour du mois
    const y = 2000 + +out.exp.slice(0, 2), mo = +out.exp.slice(2, 4), d = +out.exp.slice(4, 6) || new Date(y, mo, 0).getDate();
    out.exp = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return out;
}

/* ---------- avant la lecture ---------- */
// Le panorama fait un tour exact : on peut le couper n'importe où. Coupé au hasard, il tranche souvent une ligne
// (« BD Hor… » à droite, « …izon » à gauche) et le catalogue disparaît. On le recoupe là où il y a le moins de texte
// (variations verticales de gris), pour la lecture seulement ; l'image enregistrée ne change pas.
function rollSeam(canvas){
  const w = canvas.width, h = canvas.height; if (w < 60) return canvas;
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, e = new Float64Array(w);
  for (let y = Math.round(h * .1) + 1; y < h * .9; y++) for (let x = 0; x < w; x++){
    const i = (y * w + x) * 4, j = i - w * 4;
    e[x] += Math.abs(d[i] + d[i + 1] + d[i + 2] - d[j] - d[j + 1] - d[j + 2]);
  }
  const r = Math.max(3, Math.round(w * .02)), sm = x => { let a = 0; for (let k = -r; k <= r; k++) a += e[(x + k + w) % w]; return a; };
  let best = 0, bv = Infinity; for (let x = 0; x < w; x++){ const v = sm(x); if (v < bv){ bv = v; best = x; } }
  if (sm(0) <= bv * 1.5 || best < r || best > w - r) return canvas;   // la coupure actuelle est déjà dans un blanc
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.drawImage(canvas, best, 0, w - best, h, 0, 0, w - best, h); x.drawImage(canvas, 0, 0, best, h, w - best, 0, best, h);
  return c;
}
// étiquette imprimée en travers (Invitrogen récent : texte vertical) : on la redresse pour une lecture de secours
function rotate(canvas, dir){
  const c = document.createElement('canvas'); c.width = canvas.height; c.height = canvas.width; const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate(dir * Math.PI / 2); x.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return c;
}

/* ---------- texte ---------- */
let worker = null;
async function ocr(canvas, ks = [2, 3, 4]){
  await loadScript(TESS);
  if (!worker){
    worker = await window.Tesseract.createWorker('eng');
    await worker.setParameters({ preserve_interword_spaces: '1' });
  }
  // Trois lectures, l'image agrandie ×2, ×3 et ×4, puis vote par champ : chaque taille se trompe ailleurs (6 lu 8,
  // chiffre perdu). 6 étiquettes des vidéos, 42 champs : 33 à 35 justes pour une seule taille (×2 à ×5), 35 votés.
  // Chaque lecture garde aussi ses mots et leur confiance (0–100), pour juger chaque champ.
  const passes = [];
  for (const k of ks){
    const { data } = await worker.recognize(prepare(canvas, k), {}, { text: true, blocks: true }), words = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) words.push({ t: norm(w.text), c: w.confidence });
    passes.push({ text: data.text || '', words });
  }
  return passes;
}
const norm = s => String(s).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
/* Confiance de chaque champ : 'code' (lu dans le code 2D), 'sure', 'unsure' ou 'missing' (vide).
   Sûr : les trois lectures donnent la même valeur et, pour les numéros (catalogue, lot, clone), le mot lu a une
   confiance d'au moins 80. Sur 7 étiquettes des vidéos (46 champs), les 34 champs jugés sûrs étaient tous justes ; les
   12 incertains contenaient les 8 erreurs (812798, 30-F1, RB8-8C5…). La confiance des mots ne sert que pour les
   numéros : pour le marqueur, le fabricant ou la date, l'associer aux bons mots est trop hasardeux.
   L'app mesure ensuite la vraie fiabilité sur les corrections de l'utilisateur (index.html, readingStats). */
function confidence(passes, parsed, fields){
  const out = {};
  for (const k in fields){
    const v = fields[k]; if (!v){ out[k] = 'missing'; continue; }
    const agree = parsed.filter(p => p[k] === v).length;
    let sure = agree === parsed.length && parsed.length >= 3;
    if (sure && (k === 'cat' || k === 'lot' || k === 'clone')){
      const t = norm(v); let c = 100;
      parsed.forEach((p, i) => { const w = passes[i].words.filter(w => w.t.includes(t)); c = Math.min(c, w.length ? Math.max(...w.map(x => x.c)) : 0); });
      sure = c >= 80;
    }
    out[k] = sure ? 'sure' : 'unsure';
  }
  return out;
}
// valeur la plus fréquente de chaque champ ; à égalité, celle de la lecture du milieu (×3)
function vote(list){
  const out = {};
  for (const k of new Set(list.flatMap(o => Object.keys(o)))){
    const n = new Map(); list.forEach(o => { if (o[k]) n.set(o[k], (n.get(o[k]) || 0) + 1); });
    if (!n.size) continue;
    const top = Math.max(...n.values()), best = [...n].filter(([, c]) => c === top).map(([v]) => v);
    out[k] = best.length === 1 ? best[0] : (best.includes(list[1][k]) ? list[1][k] : best[0]);
  }
  return out;
}

const MAKERS = [
  [/\bBD\b|Pharmingen|BD\s*Horizon|Becton|bdbiosciences|OptiBuild/i, 'BD Biosciences'],
  [/Bio\s*Leg(end)?/i, 'BioLegend'],   // souvent coupé (« BioLeg ») sur le bord de l'image
  [/eBioscience/i, 'Invitrogen (eBioscience)'],
  [/Invitrogen|Thermo\s*Fisher/i, 'Invitrogen (Thermo Fisher)'],
  [/R\s*&\s*D\s*Systems|\bR&D\b|rndsystems|Minneapolis/i, 'R&D Systems'],   // logo R&D illisible : l'adresse suffit
  [/Miltenyi/i, 'Miltenyi Biotec'], [/Beckman/i, 'Beckman Coulter'], [/Tonbo/i, 'Tonbo'], [/Cell\s*Signaling/i, 'Cell Signaling'],
  [/abcam/i, 'Abcam'], [/Sony/i, 'Sony'], [/Cytek/i, 'Cytek'], [/Biotium/i, 'Biotium'], [/Novus/i, 'Novus'], [/Sino\s*Biological/i, 'Sino Biological']
];
// du plus spécifique au plus général (« APC-Cy7 » avant « APC ») ; tolère « / » ou espace à la place du tiret
const FLUOR = [
  [/Alexa\s*Fluor\W{0,3}\s*(\d{3})/i, m => 'Alexa Fluor ' + m[1]],
  [/\b(BUV|BV|BB|BYG)\s?(\d{3})\b/i, m => m[1].toUpperCase() + m[2]],
  [/Brilliant\s*(Ultra\s*)?Violet\W{0,3}\s*(\d{3})/i, m => (m[1] ? 'BUV' : 'BV') + m[2]],
  [/Super\s*Bright\s*(\d{3})/i, m => 'Super Bright ' + m[1]],
  [/e\s?Fluor\W{0,3}\s*(\d{3})/i, m => 'eFluor ' + m[1]],
  [/Spark\s*(\w+)\s*(\d{3})?/i, m => 'Spark ' + m[1] + (m[2] ? ' ' + m[2] : '')],
  [/PerCP[\s\/-]*Cy\s?5\.?5/i, () => 'PerCP-Cy5.5'], [/PerCP[\s\/-]*e\s?Fluor\s*(\d{3})/i, m => 'PerCP-eFluor ' + m[1]], [/\bPerCP\b/i, () => 'PerCP'],
  [/APC[\s\/-]*Cy\s?7/i, () => 'APC-Cy7'], [/APC[\s\/-]*H7/i, () => 'APC-H7'], [/APC[\s\/-]*Fire\s*(\d{3})/i, m => 'APC-Fire ' + m[1]], [/APC[\s\/-]*R\s?700/i, () => 'APC-R700'],
  [/PE[\s\/-]*Cy\s?7/i, () => 'PE-Cy7'], [/PE[\s\/-]*Cy\s?5\.5/i, () => 'PE-Cy5.5'], [/PE[\s\/-]*Cy\s?5/i, () => 'PE-Cy5'], [/PE[\s\/-]*CF\s?594/i, () => 'PE-CF594'],
  [/PE[\s\/-]*Dazzle\s*(\d{3})/i, m => 'PE-Dazzle ' + m[1]], [/PE[\s\/-]*Fire\s*(\d{3})/i, m => 'PE-Fire ' + m[1]], [/PE[\s\/-]*Texas\s*Red/i, () => 'PE-Texas Red'],
  [/Pacific\s*(Blue|Orange)/i, m => 'Pacific ' + m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()], [/\bFITC\b/i, () => 'FITC'], [/\bAPC\b/i, () => 'APC'], [/\bPE\b/, () => 'PE'],
  [/\b(APC|PE|PerCP)[\s\/-]*e\s?Fluor\W{0,3}\s*(\d{3})/i, m => m[1].replace(/^perCP$/i, 'PerCP').toUpperCase().replace('PERCP', 'PerCP') + '-eFluor ' + m[2]],
  [/\b(APC|PE)[\s\/-]*Alexa\s*Fluor\W{0,3}\s*(\d{3})/i, m => m[1].toUpperCase() + '-Alexa Fluor ' + m[2]],
  [/\b(APC|PE|PerCP)[\s\/-]*Vio\s?(\d{3})/i, m => m[1].toUpperCase().replace('PERCP', 'PerCP') + '-Vio' + m[2]],
  [/\bV\s?(450|500)\b/, m => 'V' + m[1]], [/\b(R718|RB\s?(545|613|670|705|744|780|824)|RY\s?(586|610|703|775))\b/, m => m[1].replace(/\s/g, '')],
  [/\bQdot\s?(\d{3})/i, m => 'Qdot ' + m[1]], [/\bDyLight\s?(\d{3})/i, m => 'DyLight ' + m[1]],
  [/\bStar\s?Bright\s*(UltraViolet|Violet|Blue|Yellow|Red)\s*(\d{3})/i, m => 'StarBright ' + m[1][0].toUpperCase() + m[1].slice(1) + ' ' + m[2]],
  [/\bNova\s?Fluor\s*(Blue|Yellow|Red)\s*(\d{3})/i, m => 'NovaFluor ' + m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + ' ' + m[2]],
  [/\bcFluor\s?(BYG|UV|YG|B|V|R)\s?(\d{3})/i, m => 'cFluor ' + m[1].toUpperCase() + m[2]],
  // v1.83 : « cFluor532 », lettre du laser omise (Cytek, RC-00293) : prise dans le tableau si un seul cFluor a ce numéro
  [/\bcFluor\s?-?\s?(\d{3})(?!\d)/i, m => { const c = TABLE.map(x => x[1]).filter(n => new RegExp('^cFluor [A-Z]+' + m[1] + '$', 'i').test(n)); return c.length === 1 ? c[0] : ''; }],
  [/\bVio\s?(Blue|Green)\b/i, m => 'Vio' + m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()], [/\bKrome\s*Orange/i, () => 'Krome Orange'],
  [/\bBiotin/i, () => 'Biotin'], [/Purified/i, () => 'Purified (unconjugated)'], [/\bDAPI\b/i, () => 'DAPI'], [/7-?AAD/i, () => '7-AAD']
];

// numéros qui existent vraiment : un numéro inconnu est ramené au plus proche en tenant compte des confusions de
// lecture (6/8, 0/9, 3/8…). BUV305 lu au lieu de BUV395 sur la vidéo du socle.
const KNOWN = {
  BUV: [395, 496, 563, 615, 661, 737, 805], BV: [421, 480, 510, 570, 605, 650, 711, 750, 785, 786], BB: [515, 630, 660, 700, 755, 790],
  'Alexa Fluor ': [350, 405, 430, 488, 500, 514, 532, 546, 555, 568, 594, 610, 633, 647, 660, 680, 700, 750, 790],
  'eFluor ': [450, 506, 660, 710, 780], 'Super Bright ': [436, 600, 645, 702, 780]
};
const LOOK = ['0689', '3859', '1774', '5869'];   // groupes de chiffres que la lecture confond
function fixNumber(name){
  for (const [p, list] of Object.entries(KNOWN)){
    if (!name.startsWith(p)) continue;
    const num = name.slice(p.length); if (!/^\d{3}$/.test(num) || list.includes(+num)) return name;
    const cost = (a, b) => [...a].reduce((s, ch, i) => s + (ch === b[i] ? 0 : LOOK.some(g => g.includes(ch) && g.includes(b[i])) ? 1 : 3), 0);
    const best = list.map(n => [n, cost(num, String(n))]).sort((x, y) => x[1] - y[1]);
    return best[0][1] <= 2 && (best.length < 2 || best[1][1] > best[0][1]) ? p + best[0][0] : name;
  }
  return name;
}
function firstMatch(text, list){ for (const [re, f] of list){ const m = text.match(re); if (m) return typeof f === 'function' ? f(m) : f; } return ''; }
// Fluorochrome (v0.89) : la plus LONGUE correspondance, parmi les règles (FLUOR) et les noms de la table Aurora 5L
// (« Antibody conjugate » seulement : pas de protéine fluorescente ni de colorant de viabilité, un « anti-GFP » n'est pas
// un fluorochrome GFP). Avant, la première règle trouvée gagnait : APC-eFluor 780 → eFluor 780, PE-Vio770 → PE, et les
// noms inconnus (V450, V500, Qdot…) ne donnaient rien, donc rien n'était complété depuis le registre. À égalité, la règle
// (nom normalisé, nombre corrigé) l'emporte.
const canonF = s => String(s || '').replace(/[™®©]|\((R|TM)\)/g, ' ').replace(/Cyanine\s?/gi, 'Cy')
  // noms écrits en toutes lettres dans le registre (« Phycoerythrin Conjugated », « R-Phycoerythrin » ; v1.12)
  .replace(/\bR[\s-]?Phycoerythrin\b|\bPhycoerythrin\b/gi, 'PE').replace(/\bAllophycocyanin\b/gi, 'APC')
  .replace(/\bFluorescein(\s+isothiocyanate)?\b/gi, 'FITC').replace(/\bPeridinin[\s-]*chlorophyll(?:[\s-]*a)?(?:[\s-]*protein)?\b/gi, 'PerCP').replace(/\bAF\s?(\d{3})\b/g, 'Alexa Fluor $1')
  .replace(/\bAlexa\s?(\d{3})\b/g, 'Alexa Fluor $1').replace(/\beF\s?(\d{3})\b/g, 'eFluor $1').replace(/\bA\s?(\d{3})\b/g, 'Alexa Fluor $1');
let TABLE = [];
function setFluors(names){
  const seen = new Set(), esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  TABLE = [];
  for (const n0 of names){
    const n = canonF(n0).replace(/\s+/g, ' ').trim();
    // pas les noms de canaux (UV7, UV7V7) ni les sigles de deux lettres (PE et PI sont dans les règles)
    if (n.length < 3 || /^[A-Z]{1,2}\d{1,2}([A-Z]\d{1,2})?$/.test(n) || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    TABLE.push([new RegExp('\\b' + n.split(/[\s\/-]+/).map(esc).join('[\\s\\/-]*') + '(?![A-Za-z0-9])', 'i'), n]);
  }
}
function fluorMatch(text){
  let best = '', len = 0;
  for (const [list, isRule] of [[FLUOR, true], [TABLE, false]]) for (const [re, f] of list){
    const m = text.match(re); if (!m || m[0].length <= len) continue;
    len = m[0].length; best = isRule ? fixNumber(typeof f === 'function' ? f(m) : f) : f;
  }
  return best;
}
const clean = s => s.replace(/[|_{}\[\]]/g, '').replace(/\s+/g, ' ').trim();

// Espèce visée par l'anticorps, d'après « anti-mouse », « Anti-Mouse/Rat », « anti-h/m », « Anti-Hu/Mo » (v0.80)
const SPECIES = [[/^(mouse|ms|mo|m)$/i, 'Mouse'], [/^(human|hu|h)$/i, 'Human'], [/^(rat|r)$/i, 'Rat'], [/^hamster$/i, 'Hamster'], [/^rabbit$/i, 'Rabbit'], [/^goat$/i, 'Goat']];
function reactivityOf(text){
  // BD dans le registre : « Ms CD193 (CCR3) BV510 », « Hu CD4 » (Ms = anti-souris, Hu = anti-humain)
  const bd = String(text || '').match(/(?:^|[\s(])(Ms|Hu|Rt)\s+(?=[A-Z0-9])/);
  if (bd && !/\banti/i.test(text)) return { Ms: 'Mouse', Hu: 'Human', Rt: 'Rat' }[bd[1]];
  const m = String(text || '').match(/\banti[\s\-]*((?:(?:mouse|human|rat|hamster|rabbit|goat|hu|ms|mo|h|m|r)(?![a-z])[\s\/&,-]*)+)/i); if (!m) return '';
  const out = [];
  for (const tok of m[1].split(/[\s\/&,-]+/).filter(Boolean)){ const sp = (SPECIES.find(([re]) => re.test(tok)) || [])[1]; if (sp && !out.includes(sp)) out.push(sp); }
  return out.join('/');
}
// réactifs qui ne sont pas des anticorps : pas de clone sur l'étiquette ni dans le registre (v1.80)
const NOAB = /\bs[tf]rep?t?[ae]?\s?-?\s?av[il1]d[il1]?n\b/i;
const noClone = m => /^streptavidin$/i.test(String(m || '').trim());
function parseText(raw){
  // ™ ® © ° glissés dans les noms (« APC-Cy™7 » lu au lieu de APC-Cy7)
  const text = raw.replace(/\r/g, '').replace(/[™®©°]/g, ''), one = text.replace(/\n/g, ' '), f = {};
  let m;
  if ((m = one.match(/\b(?:Cat(?:alog)?\.?\s*(?:No\.?|Number|#)?|REF|Ref\.?)\s*[:#.]?\s*([A-Z0-9][A-Z0-9.\-]{3,})/i))) f.cat = m[1].replace(/[.\-]$/, '').replace(/^[l|](?=[A-Z])/, '');   // « [REF]RM3030 » lu « lRM3030 »
  if ((m = one.match(/\bL[O0]T\s*[:#.]?\s*([A-Z0-9][A-Z0-9\-]{3,})/i))) f.lot = m[1];
  if ((m = one.match(/\bClone\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9.\-\/]{1,})/i))) f.clone = m[1];
  if ((m = one.match(/\b(?:Exp(?:iry)?|EXP|Use\s*by)\.?\s*[:#.]?\s*(\d{4}[-\/.]\d{2}(?:[-\/.]\d{2})?|\d{2}[-\/.]\d{4}|\d{2}\s\d{4})/i))) f.exp = m[1].replace(/[\/.]/g, '-');
  f.maker = firstMatch(one, MAKERS);
  // « PE/Cyanine5 », « APC/Cyanine7 » (BioLegend) : Cyanine écrit en entier, lu comme « PE » seul avant (v0.78)
  f.fluor = fluorMatch(canonF(one));
  // Marqueur : ce qui suit « Anti-Mouse / Human / Rat… », sur la même ligne ou, si elle s'arrête là (« Alexa Fluor 647
  // anti-mouse » puis « Ly-6G/Ly-6C (Gr-1) »), sur la suivante. Une colonne de droite (lot, date) est séparée par
  // de grands blancs : on coupe là. Un nom de marqueur a une majuscule et un chiffre, ou deux majuscules (« oJ », bruit,
  // n'en est pas un).
  const lines = text.split('\n').map(l => l.split(/\s{3,}/)[0]);
  const marker = str => {
    const mk = clean(str).replace(/\s*(antibody|mAb)\b.*$/i, '').replace(/,\s*e?Bioscience.*$/i, '').match(/^[A-Za-z0-9][A-Za-z0-9 .,+\-\/()αβγδκλ]*/);
    const v = mk ? mk[0].replace(/[\s.,\-\/(]+$/, '') : '';
    return (/[A-Z].*\d|\d.*[A-Z]|[A-Z].*[A-Z]/.test(v) && v.length >= 2) ? v : '';
  };
  // R&D Systems : espèces en minuscules collées au marqueur (« anti-hHB-EGF », « anti-h/mArginase 1 », « anti-m/rCCR10 »)
  for (const l of lines) if (!f.marker && (m = l.match(/\banti-((?:[hmr]\/)*[hmr])(?=[A-Z])(.*)$/))){ f.marker = marker(m[2]); f.reactivity = reactivityOf('anti-' + m[1] + ' '); }
  for (let i = 0; i < lines.length && !f.marker; i++){
    m = lines[i].match(/\banti[\s\-]*((?:(?:mouse|human|rat|hamster|rabbit|goat|(?:hu|ms|mo|h|m)(?=[^a-z]|mouse|rat|human))[\s\/&,-]*)*)\s*(.*)$/i);   // espèce facultative : « Mouse Anti-GATA3 »
    if (!m) continue;
    if (m[1].trim()) f.reactivity = reactivityOf('anti-' + m[1]);   // espèce visée : « Anti-Mouse » → Mouse (v0.80)
    let v = marker(m[2]);
    if (!v && lines[i + 1]) v = marker(lines[i + 1]);
    else if (v && /\b(and|&)$|[\/,]$/.test(clean(m[2])) && lines[i + 1]) v = clean(m[2]).replace(/[\s,]+$/, '') + ' ' + marker(lines[i + 1]);   // « Ly-6G and » + « Ly-6C »
    f.marker = v.trim();
  }
  // v1.80 : streptavidine (« BUV395 Streptavidin » chez BD, « PE Streptavidin » chez BioLegend) : pas d'« anti- », une seule
  // majuscule, donc aucun marqueur trouvé et la fiole partait en relecture. Lecture tolérante (Streptavidln, Strepavidin).
  if (!f.marker && NOAB.test(one)) f.marker = 'Streptavidin';
  // « Isotype: Armenian Hamster IgG » décrit l'isotype de l'anticorps, ce n'est pas un contrôle isotypique
  if (!f.marker && /isotype\s*(control|ctrl)/i.test(one)) f.marker = 'Isotype control';
  if (!f.marker && (m = one.match(/\bCD\s?\d{1,3}[a-z]?\b/i))) f.marker = m[0].replace(/\s/, '').toUpperCase();
  return f;
}

// Lit l'étiquette. onStep(texte) : avancement, pour l'interface. Renvoie { fields, code, text, errors }.
// extra : codes déjà lus sur les images brutes pendant le scan (prioritaires)
async function readLabel(canvas, extra = [], onStep = () => {}){
  const errors = [], fields = { reactivity: '', marker: '', fluor: '', maker: '', cat: '', lot: '', clone: '', exp: '' };
  let code = [...extra], passes = [];
  try { onStep('code'); for (const c of await readCode(canvas)) if (!code.some(o => o.text === c.text)) code.push(c); } catch (e){ errors.push(e.message); }
  try { onStep('text'); passes = await ocr(canvas); } catch (e){ errors.push(e.message); }
  const parsed = passes.map(p => parseText(p.text)), t = parsed.length ? vote(parsed) : {}, text = passes.length ? (passes[1] || passes[0]).text : '';
  for (const k in fields) if (t[k]) fields[k] = t[k];
  const conf = confidence(passes, parsed, fields), fromCode = new Set();
  // Champ manquant : on relit l'image recoupée ailleurs (rollSeam) et on ne prend que ce qui manquait. En secours
  // seulement : sur la boîte de décembre 2026, la relire systématiquement gagnait des champs mais en perdait d'autres.
  if (passes.length && ['marker', 'cat', 'lot'].some(k => !fields[k])){
    const rc = rollSeam(canvas);
    if (rc !== canvas) try {
      const p2 = await ocr(rc), t2 = vote(p2.map(p => parseText(p.text)));
      for (const k in fields) if (!fields[k] && t2[k]){ fields[k] = t2[k]; conf[k] = 'unsure'; }
      if (!code.length) for (const c of await readCode(rc)) code.push(c);
    } catch (e){ errors.push(e.message); }
  }
  // presque rien lu : l'étiquette est peut-être imprimée en travers. Une lecture de chaque côté, la meilleure complète.
  const got = f => ['marker', 'cat', 'lot', 'clone', 'fluor'].filter(k => f[k]).length;
  if (passes.length && got(fields) < 2){
    try {
      let alt = null;
      for (const dir of [-1, 1]){ const p = await ocr(rotate(canvas, dir), [3]), f = parseText(p[0].text); if (!alt || got(f) > got(alt)) alt = f; }
      if (got(alt) > got(fields)) for (const k in fields) if (!fields[k] && alt[k]){ fields[k] = alt[k]; conf[k] = 'unsure'; }
    } catch (e){ errors.push(e.message); }
  }
  // Codes sans étiquettes : chaque morceau est comparé au catalogue et au lot lus dans le texte ; le plus proche
  // remplace la lecture (le code ne se trompe pas), dans la limite d'un tiers de caractères différents.
  const used = new Set();
  for (const k of ['cat', 'lot']){
    const v = fields[k]; if (!v) continue;
    let best = null, bd = Infinity;
    for (const c of code){ if (/\(\d{2,4}\)/.test(c.text)) continue; for (const tk of codeTokens(c.text)){ if (used.has(tk)) continue; const dd = dist(v, tk); if (dd < bd){ bd = dd; best = tk; } } }
    if (best && bd <= Math.max(1, Math.floor(v.length / 3)) && Math.abs(best.length - v.length) <= 1){ fields[k] = best; used.add(best); fromCode.add(k); }
  }
  for (const c of code){
    const g = parseCode(c.text);
    const gs1 = /\(\d{2,4}\)/.test(c.text);
    if (gs1){   // GS1 : chaque élément dit ce qu'il est, il fait foi
      if (g.lot){ fields.lot = g.lot; fromCode.add('lot'); }
      if (g.exp){ fields.exp = g.exp; fromCode.add('exp'); }
      // (240) de BD (« 0303 ») ne ressemble pas à un n° de catalogue : il ne sert qu'à défaut
      const real = /^\d{5,8}$/.test(g.ref) || THERMO_CAT.test(g.ref);
      if (g.ref && (!fields.cat || real)){ fields.cat = g.ref; if (real) fromCode.add('cat'); }
    } else if (g.full){   // « catalogue lot date » (Thermo) : sans ambiguïté, il fait foi
      fields.cat = g.ref; fields.lot = g.lot; for (const k of ['cat', 'lot']) fromCode.add(k);
      if (!fields.exp || fields.exp.slice(0, 7) !== g.exp.slice(0, 7)){ fields.exp = g.exp; fromCode.add('exp'); }
    } else {   // sans étiquettes : seulement pour un champ que le texte n'a pas donné (« catalogue   lot » de BioLegend)
      if (g.lot && !fields.lot && !used.has(g.lot)){ fields.lot = g.lot; fromCode.add('lot'); }
      if (g.ref && !fields.cat && !used.has(g.ref)){ fields.cat = g.ref; fromCode.add('cat'); }
    }
    if (g.gtin) fields.gtin = g.gtin;
  }
  // Certains fabricants (BD) mettent le n° de catalogue dans le GTIN du code : 00382906127990 → 612799. Si le catalogue
  // lu dans le texte n'en diffère que d'un ou deux chiffres (6 lu 8), et d'un seul endroit du code, on prend celui du code.
  if (fields.gtin && /^\d{4,}$/.test(fields.cat) && !fields.gtin.includes(fields.cat)){
    const L = fields.cat.length, near = [];
    for (let i = 0; i + L <= fields.gtin.length; i++){
      const sub = fields.gtin.slice(i, i + L); let d = 0; for (let k = 0; k < L; k++) if (sub[k] !== fields.cat[k]) d++;
      if (d >= 1 && d <= 2) near.push(sub);
    }
    if (near.length === 1){ fields.cat = near[0]; fromCode.add('cat'); }
  } else if (fields.gtin && /^\d{4,}$/.test(fields.cat) && fields.gtin.includes(fields.cat)) fromCode.add('cat');
  for (const k of fromCode) conf[k] = 'code';
  return { fields, conf, code, text, errors };
}

// Nom de fluorochrome normalisé, depuis n'importe quel texte (« Alexa Fluor(R) 647 », « A647 », « APC/Cyanine7 »,
// « Brilliant Violet 510 »…) : sert à comparer avec les fiches d'Antibody Registry (verify.js)
const fluorOf = txt => fluorMatch(canonF(txt));
window.LabelReader = { readLabel, parseText, parseGS1, parseCode, scanCode, prepare, fluorOf, reactivityOf, setFluors, noClone, get tableSize(){ return TABLE.length; } };
})();
