/* Moteur de scan : assemble l'étiquette en panorama pendant que la fiole tourne, détecte le tour complet,
   puis la met à plat de bord à bord. Il ne connaît que les pixels de la zone d'intérêt (RGBA, W × H) ;
   l'interface s'occupe de la caméra. Les choix sont expliqués dans CLAUDE.md. */
(function(){
'use strict';
// colonnes du panorama, origine au centre. Une fiole filmée en 4K de près fait ~2300 px de tour (vidéo de
// l'utilisateur) : il faut pouvoir dérouler plus d'un tour dans un seul sens.
const CAP = 12000, OFF = 6000, MARGIN = 6;
const MINP = 3;                             // circonférence minimale, en largeurs de bande (π ≈ 3,14 : la bande est posée sur la fiole)
const CLOSURE_OPS = 1.5e6;                  // travail de recherche du tour complet par image (quelques ms sur téléphone)
const REFQ_MIN = 1.5, NET = .45, RY_REF = .35;            // une colonne est nette si Q ≥ NET × la netteté de référence (voir analyse)
const SETTLE = 3;                           // images de suite sans mouvement vertical avant de commencer le panorama
const median = a => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };

class ScanEngine{
  constructor(W, H){
    this.W = W; this.H = H; this.H2 = H >> 1;
    this.mos = new Uint8ClampedArray(CAP * H * 4);      // panorama RGBA, rangée par rangée
    this.gm = new Float32Array(CAP * this.H2);           // panorama en gris (une ligne sur deux), colonne par colonne
    this.best = new Float32Array(CAP).fill(-1e9); this.filled = new Uint8Array(CAP);
    this.qcol = new Float32Array(CAP); this.qfcol = new Float32Array(CAP); this.steady = new Uint8Array(CAP);   // netteté (Q) et stabilité verticale de la capture gardée
    this.qHist = []; this.ryHist = []; this.refQ = REFQ_MIN; this.settled = 0; this.started = false;
    // circonférence minimale (colonnes). Sans rien savoir : π × la bande, posée sur la fiole. Quand le rayon a été
    // mesuré (RadiusProbe), l'interface la relève près de la circonférence attendue, ce qui écarte les faux tours.
    this.minP = MINP * W; this.expectP = 0;
    this.prevFx = null; this.pos = 0; this.ypos = 0; this.lastDx = 0;
    this.frames = 0; this.rejected = 0; this.sharpHist = []; this.umin = 1e9; this.umax = -1e9;
    this.closures = []; this.period = 0; this.verified = false; this.cl = null; this.trace = []; this.hintP = 0; this.hintTries = 0;
    this.regD = 3; this.regX = 14; this.regStep = 2; this.mosStep = 2; this.mosR = 10; this.mosaicOnly = false;
    this.ops = CLOSURE_OPS; this.ystep = 8; this.closR = 16; this.cstep = 4; this.closDy = 2; this.kappa = 4; this.coarseAlways = true; this.minC = .3; this.minGap = .12;
  }

  // gris (toutes les colonnes, une ligne sur deux) et son gradient horizontal
  analyse(px){
    const { W, H2 } = this, g = new Float32Array(W * H2), fx = new Float32Array(W * H2); let sharp = 0;
    for (let y = 0; y < H2; y++) for (let x = 0; x < W; x++){
      const i = ((2 * y) * W + x) * 4, j = i + W * 4;
      g[y * W + x] = (px[i] * .299 + px[i + 1] * .587 + px[i + 2] * .114 + px[j] * .299 + px[j + 1] * .587 + px[j + 2] * .114) / 2;
    }
    for (let y = 0; y < H2; y++) for (let x = 1; x < W - 1; x++){ const v = g[y * W + x + 1] - g[y * W + x - 1]; fx[y * W + x] = v; sharp += Math.abs(v); }
    // gradient à demi-largeur (somme de deux colonnes), pour la recherche grossière du mouvement
    const Wh = W >> 1, fxh = new Float32Array(Wh * H2);
    for (let y = 0; y < H2; y++) for (let i = 0; i < Wh; i++) fxh[y * Wh + i] = fx[y * W + 2 * i] + fx[y * W + 2 * i + 1];
    // Flou de bougé : rapport entre l'énergie du gradient fin (pas de 2 px) et celle du gradient large (8 px), en
    // horizontal (Rx) et en vertical (Ry). Une rotation floute seulement en horizontal : Q = Rx / Ry chute (vidéo de
    // test, fenêtres de 13 colonnes : nette 0,97 à 2,35 ; floutée de 5 px 0,40 à 0,97). Le rapport ne dépend presque
    // pas du contraste ni de la mise au point, contrairement à la somme des gradients qui variait du simple au
    // quadruple selon le texte vu (zones blanches, gros chiffres).
    const a2 = new Float32Array(W), a8 = new Float32Array(W), b2 = new Float32Array(W), b8 = new Float32Array(W);
    for (let y = 2; y < H2 - 2; y++) for (let x = 4; x < W - 4; x++){
      const i = y * W + x; let v = g[i + 1] - g[i - 1]; a2[x] += v * v; v = g[i + 4] - g[i - 4]; a8[x] += v * v;
      v = g[i + W] - g[i]; b2[x] += v * v; v = g[i + 2 * W] - g[i - 2 * W]; b8[x] += v * v;
    }
    const q = new Float32Array(W), Rw = 6, tex = 50 * (H2 - 4) * (2 * Rw + 1); let A2 = 0, A8 = 0, B2 = 0, B8 = 0;
    for (let x = 4; x < W - 4; x++){ A2 += a2[x]; A8 += a8[x]; B2 += b2[x]; B8 += b8[x]; }
    for (let x = 0; x < W; x++){
      let p = 0, r8 = 0, r2 = 0, t = 0;
      for (let k = Math.max(4, x - Rw); k <= Math.min(W - 5, x + Rw); k++){ p += a2[k]; r8 += a8[k]; r2 += b2[k]; t += b8[k]; }
      // fenêtre sans texture (zone blanche) : rien à lire, donc rien de flou
      q[x] = r8 + t < tex ? 9 : (p / (r8 + 1e-6)) / ((r2 + 1e-6) / (t + 1e-6));
    }
    const qf = A8 + B8 < tex * W / (2 * Rw + 1) ? 0 : (A2 / A8) / (B2 / B8);
    return { px, g, fx, fxh, sharp: sharp / (W * H2), q, qf, ry: B8 > 0 ? B2 / B8 : 0 };
  }

  // Recherche grossière du mouvement sur TOUTE la plage possible (±0,45 largeur), à demi-résolution.
  // Ne chercher qu'autour de la vitesse précédente s'emballait : après un à-coup, la vitesse estimée montait,
  // la vraie valeur sortait de la fenêtre et l'erreur s'entretenait (vidéo de l'utilisateur : 40 à 70 px/image
  // estimés pour ~20 réels, lettres répétées « cccccc » dans le panorama).
  // Continuité douce : un écart à la vitesse précédente coûte (1 + kappa × (écart / largeur)²). Sans elle, la
  // recherche large se trompe sur certaines images floues ou tremblées (vidéo de test : circonférence 7 % trop
  // courte) ; avec une fenêtre stricte, elle ne rattrape plus un à-coup.
  coarseShift(a, b){
    const { H2, regD: D } = this, Wh = this.W >> 1, S = Math.round(Wh * .45), v = this.lastDx / 2, K = this.kappa;
    let bestC = Infinity, bx = 0, by = 0;
    for (let dy = -D; dy <= D; dy++) for (let dx = -S; dx <= S; dx++){
      const x0 = Math.max(0, dx), x1 = Math.min(Wh, Wh + dx), y0 = Math.max(0, dy), y1 = Math.min(H2, H2 + dy);
      let s = 0, n = 0;
      for (let y = y0; y < y1; y += 4){ const ra = (y - dy) * Wh - dx, rb = y * Wh; for (let x = x0; x < x1; x++){ const d = b[rb + x] - a[ra + x]; s += d * d; } n += x1 - x0; }
      const c = s / n * (1 + K * ((dx - v) / Wh) ** 2); if (c < bestC){ bestC = c; bx = dx; by = dy; }
    }
    return 2 * bx;
  }

  // Décalage (dx, dy) tel que cur[y][x] ≈ prev[y-dy][x-dx], cherché autour du dernier mouvement.
  // Recherche grossière (un dx sur deux) puis affinage autour du meilleur : deux fois moins de calcul.
  register(a, b, center = this.lastDx, X = this.regX){
    const { W, H2 } = this, S = Math.round(W * .45), D = this.regD, st = this.regStep;
    const c0 = Math.round(center), lo = Math.max(-S, c0 - X), hi = Math.min(S, c0 + X);
    const cost = (dx, dy) => {
      const x0 = Math.max(1, 1 + dx), x1 = Math.min(W - 1, W - 1 + dx), y0 = Math.max(0, dy), y1 = Math.min(H2, H2 + dy);
      if (dx < lo || dx > hi || x1 - x0 < W * .45) return NaN;
      let s = 0, n = 0;
      for (let y = y0; y < y1; y += st){ const ra = (y - dy) * W - dx, rb = y * W; for (let x = x0; x < x1; x++){ const d = b[rb + x] - a[ra + x]; s += d * d; } n += x1 - x0; }
      return s / n;
    };
    let bestC = Infinity, bx = 0, by = 0;
    for (let dy = -D; dy <= D; dy++) for (let dx = lo; dx <= hi; dx += 2){ const c = cost(dx, dy); if (c < bestC){ bestC = c; bx = dx; by = dy; } }
    let l = cost(bx - 1, by), r = cost(bx + 1, by);
    if (l < bestC || r < bestC){ bx += l < r ? -1 : 1; bestC = Math.min(l, r); l = cost(bx - 1, by); r = cost(bx + 1, by); }
    let sub = 0; if (l === l && r === r){ const den = l - 2 * bestC + r; if (den > 0) sub = .5 * (l - r) / den; }
    // edge : le meilleur décalage touche le bord de la fenêtre, le vrai mouvement est sans doute au-delà
    return { dx: bx + sub, dy: 2 * by, cost: bestC, edge: (bx <= lo + 1 && lo > -S) || (bx >= hi - 1 && hi < S) };
  }

  // Position absolue de l'image dans le panorama, autour de la prédiction : l'erreur ne s'accumule pas.
  // Même principe : une position sur deux, puis affinage.
  registerMosaic(fx, pred){
    const { W, H2, gm, filled } = this, p0 = Math.round(pred), yo2 = Math.round(this.ypos / 2), R = 4, rows = [], PR = this.mosR;
    for (let y = R + 2; y < H2 - R - 2; y += this.mosStep) rows.push(y);
    const cost = (dp, dy) => {
      if (dp < -PR || dp > PR) return NaN;
      const p = p0 + dp; let s = 0, n = 0;
      for (let x = MARGIN; x < W - MARGIN; x++){
        const u = x - p + OFF; if (!filled[u - 1] || !filled[u + 1]) continue;
        const a = (u + 1) * H2 - yo2 - dy, b = (u - 1) * H2 - yo2 - dy;
        for (const y of rows){ const d = fx[y * W + x] - (gm[a + y] - gm[b + y]); s += d * d; }
        n++;
      }
      return n < (W - 2 * MARGIN) * .35 ? NaN : s / n;
    };
    let bestC = Infinity, bp = 0, bd = 0;
    for (let dp = -PR; dp <= PR; dp += 2) for (let dy = -3; dy <= 3; dy++){ const c = cost(dp, dy); if (c < bestC){ bestC = c; bp = dp; bd = dy; } }
    if (bestC === Infinity) return null;
    let l = cost(bp - 1, bd), r = cost(bp + 1, bd);
    if (l < bestC || r < bestC){ bp += l < r ? -1 : 1; bestC = Math.min(l, r); l = cost(bp - 1, bd); r = cost(bp + 1, bd); }
    let sub = 0; if (l === l && r === r){ const den = l - 2 * bestC + r; if (den > 0) sub = .5 * (l - r) / den; }
    return { pos: p0 + bp + sub, ypos: 2 * (yo2 + bd), cost: bestC };
  }

  // v1.81 : plancher de la netteté de référence, selon l'étiquette. Q = Rx / Ry : une étiquette au texte vertical
  // (Invitrogen / eBioscience) a beaucoup de détail fin en hauteur (Ry ≈ 0,46–0,61 contre 0,32–0,35 pour le texte
  // horizontal) et paraît floue même nette : Q 0,6–1 sur tout le scan, contre ~2. Avec le plancher fixe de 1,5, presque
  // toutes ses images comptaient floues : le scan ne finissait pas et la mise à plat prenait des blocs dans tous les tours
  // (étiquette hachée). Ry ne dépend pas du flou de rotation (horizontal) : le plancher est ramené à la même exigence sur
  // Rx (1,5 × 0,35 ≈ 0,5). Texte horizontal : plancher inchangé.
  qFloor(){
    if (this.ryHist.length < 8) return REFQ_MIN;
    const s = [...this.ryHist].sort((p, q) => p - q), ry = s[s.length >> 1];
    return ry > RY_REF ? Math.max(.6, REFQ_MIN * RY_REF / ry) : REFQ_MIN;
  }

  // Une image de plus. Renvoie l'état pour l'interface.
  push(px){
    const f = this.analyse(px); this.frames++;
    // On attend que la fiole soit posée : tant qu'elle bouge verticalement (on l'enfonce dans le socle), ses images
    // ne vont pas dans le panorama. Chez l'utilisateur, les deux bords abîmés de l'étiquette venaient de ce moment-là.
    if (!this.started){
      if (this.prevFx) this.settled = Math.abs(this.register(this.prevFx, f.fx, 0, Math.round(this.W * .45)).dy) <= 2 ? this.settled + 1 : 0;
      this.prevFx = f.fx; this.prevFxh = f.fxh;
      if (this.settled < SETTLE) return { frames: this.frames, rejected: 0, extent: 0, period: 0, coverage: 0, blurry: 0, tooFast: false, done: false, settling: true };
      this.started = true;
    }
    const y0 = this.ypos;
    if (this.prevFx && this.umax > this.umin){
      let r = null, m = null;
      if (this.mosaicOnly) m = this.registerMosaic(f.fx, this.pos + this.lastDx);
      if (!m){
        // estimation image par image : autour de la vitesse précédente (précis), et autour du résultat d'une
        // recherche grossière sur toute la plage (rattrape un emballement) ; on garde la meilleure correspondance
        r = this.register(this.prevFx, f.fx);
        // fenêtre dépassée (début d'emballement) : on reprend autour d'une recherche grossière sur toute la plage.
        // Pas systématiquement : sur une étiquette aux motifs répétés, la recherche large se trompe parfois
        // (vidéo de test : circonférence 7 % trop courte si on la prend à chaque image).
        if (this.coarseAlways || r.edge) r = this.register(this.prevFx, f.fx, this.coarseShift(this.prevFxh, f.fxh), 4);
        // …affinée sur le panorama, sauf pour une image floue : son gradient, écrasé, se recale mal sur un panorama
        // net (simulation : circonférence fausse de 25 %) ; la comparer à l'image d'avant, floue aussi, est plus sûr
        if (!(f.qf > 0 && f.qf < .5 * this.refQ)) m = this.registerMosaic(f.fx, this.pos + r.dx);
      }
      if (m){ this.lastDx = m.pos - this.pos; this.pos = m.pos; this.ypos = m.ypos; }
      else { this.pos += r.dx; this.ypos += r.dy; this.lastDx = r.dx; }
    }
    this.prevFx = f.fx; this.prevFxh = f.fxh;
    // netteté de référence : les images les plus nettes de ce scan (3e quartile), au moins REFQ_MIN pour qu'un scan
    // entièrement flou ne se juge pas net
    if (f.qf > 0){ this.qHist.push(f.qf); this.ryHist.push(f.ry); if (this.qHist.length > 900){ this.qHist.shift(); this.ryHist.shift(); } }
    if (this.frames % 5 === 0 && this.qHist.length >= 8){ const s = [...this.qHist].sort((p, q) => p - q); this.refQ = Math.max(this.qFloor(), s[Math.floor(s.length * .75)]); }
    const steady = Math.abs(this.ypos - y0) <= 5;
    if (f.qf > 0 && f.qf < NET * this.refQ) this.rejected++;
    this.write(f, steady);
    if (!this.period){
      if (!this.cl && this.umax - this.umin > Math.max(3.5 * this.W, this.minP + this.W)) this.startClosure(f);
      if (this.cl) this.stepClosure();
    }
    // vérification étalée sur plusieurs images (v1.85) : commencée toutes les 8 images, poursuivie à chaque image
    if (this.period && !this.verified && (this.vg || this.frames % 8 === 0)) this.verify();
    const cov = this.period ? this.coverage() : { coverage: 0, gap: 0, blurry: 0 };
    // fin du scan : tour vérifié, et tout le tour vu NET, à de petits trous près (4 colonnes au plus, comblés par
    // les voisines à la mise à plat). Une zone vue seulement floue fait continuer le scan.
    const done = !!this.period && this.verified && cov.gap <= 4;
    return { frames: this.frames, rejected: this.rejected, extent: Math.max(0, this.umax - this.umin + 1), period: this.period,
      verified: this.verified, coverage: cov.coverage, blurry: cov.blurry, tooFast: Math.abs(this.lastDx) > this.W * .2, done };
  }

  // Vérification du tour (v0.13). Le raccord trouvé en direct n'est qu'un candidat : sur une étiquette blanche aux
  // lignes de texte régulières, il se trompe. Vidéo de l'utilisateur dans le vrai socle (fiole BD Horizon) : tour
  // validé à 462 colonnes alors que la vraie circonférence est 563, avant même que le tour soit fini. Au moment du
  // faux raccord, la ressemblance en gris sur le court recouvrement était de 0,8, presque autant que pour le vrai.
  // Une fois le panorama plus long d'un demi-tour que le candidat, on compare TOUTES les circonférences possibles
  // (periodogram) : la vraie se détache (0,9 contre 0,67 pour 462 sur la vidéo). On garde le candidat s'il est le
  // meilleur, on prend l'autre s'il est nettement meilleur, sinon on attend un peu plus de panorama.
  verify(){
    const ext = this.umax - this.umin + 1;
    // candidat nettement plus court que la circonférence attendue (rayon mesuré) : on attend que le panorama soit
    // assez long pour juger aussi la circonférence attendue. Fiole 3 de la vidéo du socle v2 : faux tour à 319 pour
    // ~455 attendus, validé à 0,85 alors que le vrai n'avait que 27 colonnes de recouvrement.
    // Sans rayon mesuré, rien ne dit qu'un candidat est trop court : on attend 1,8 tour du candidat, assez pour juger
    // aussi une circonférence 1,35 fois plus grande. Fiole BioLegend CD183 scannée sur le téléphone : étiquette coupée,
    // tour validé aux 3/4 du vrai.
    const need = Math.max(this.expectP ? 1.5 * this.period : 1.8 * this.period, this.expectP && this.period < .85 * this.expectP ? 1.4 * this.expectP : 0);
    if (ext < need){ this.vg = null; return; }
    // v1.85 : la comparaison de toutes les circonférences coûtait de plus en plus cher à mesure que le panorama
    // s'allongeait (environ le carré de sa longueur), et tout se faisait sur une seule image, toutes les 8 images. Sur
    // un scan qui traîne (étiquette difficile, pile essayée par l'utilisateur), la cadence tombait de 30 à 4–6 images/s
    // dans les derniers %, et les grands sauts entre deux images faisaient décrocher le suivi (coupures). Maintenant :
    // circonférences jusqu'à 1,6 × le candidat (ou le tour attendu) seulement, au plus 24 blocs par circonférence, et
    // le calcul avance de CLOSURE_OPS opérations par image.
    if (!this.vg) this.vg = this.pgStart(Math.round(1.6 * Math.max(this.period, this.expectP || 0)));
    if (!this.vg){ return; }
    if (!this.pgStep(this.vg, this.ops)) return;
    const pg = this.pgEnd(this.vg); this.vg = null; if (!pg) return;
    this.trace.push({ frame: this.frames, c: +pg.c.toFixed(3), second: -1, P: pg.P, verify: this.period });
    if (this.trace.length > 50) this.trace.shift();
    if (Math.abs(pg.P - this.period) <= Math.max(4, .03 * this.period)){ if (pg.c >= .7){ this.verified = true; } return; }
    // un autre tour est meilleur : on le prend s'il a assez de recouvrement pour être sûr, sinon on attend
    // (très forte ressemblance : un quart de tour de recouvrement suffit ; sinon un demi-tour)
    const over = ext - pg.P;
    if ((pg.c >= .85 && over >= Math.max(72, .25 * pg.P)) || (pg.c >= .75 && over >= .5 * pg.P)){ this.period = pg.P; this.verified = true; }
  }

  // Ressemblance du panorama avec lui-même décalé de P colonnes, pour tous les P possibles. Par blocs de 24 colonnes,
  // chacun avec son propre recalage vertical (la hauteur dérive au fil du tour : 20 à 50 px à la main), en niveaux de
  // gris, puis médiane des blocs : un bloc raté (jonction, reflet) ne fausse pas tout. Renvoie { P, c } ou null.
  periodogram(pmax){
    const vg = this.pgStart(pmax); if (!vg) return null;
    this.pgStep(vg, Infinity); return this.pgEnd(vg);
  }
  pgStart(pmax){
    const { H2, umin, umax } = this, BL = 24, R = 16, ys = [];
    for (let y = R + 2; y < H2 - R - 2; y += 4) ys.push(y);
    const Ps = [], hi = Math.min(umax - umin - 3 * BL, pmax || Infinity);
    for (let P = Math.round(this.minP); P <= hi; P += 3) Ps.push(P);
    if (Ps.length < 3) return null;
    return { BL, R, ys, umin, umax, Ps, i: 0, curve: [] };
  }
  // ressemblance pour une circonférence P : médiane des blocs (au plus 24, répartis sur le panorama)
  pgCorr(vg, P){
    const { H2, gm, filled } = this, { BL, R, ys, umin, umax } = vg, vals = [], starts = [];
    for (let a0 = umin; a0 + BL + P <= umax; a0 += BL) starts.push(a0);
    const nb = Math.min(24, starts.length), pick = [];
    for (let j = 0; j < nb; j++) pick.push(starts[Math.floor((j + .5) * starts.length / nb)]);
    for (const a0 of pick){
      let best = -2;
      for (let dy = -R; dy <= R; dy += 2){
        let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, m = 0;
        for (let k = 0; k < BL; k += 2){
          const a = a0 + k, b = a + P; if (!filled[a] || !filled[b]) continue;
          for (const y of ys){ const va = gm[a * H2 + y], vb = gm[b * H2 + y + dy]; sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb; m++; }
        }
        if (m < ys.length * 4) continue;
        const c = (sab - sa * sb / m) / Math.sqrt((saa - sa * sa / m) * (sbb - sb * sb / m) + 1e-9);
        if (c > best) best = c;
      }
      if (best > -2) vals.push(best);
    }
    vg.cost = (pick.length || 1) * (2 * R / 2 + 1) * (BL / 2) * ys.length;
    if (vals.length < 3) return -1;
    vals.sort((p, q) => p - q); return vals[vals.length >> 1];
  }
  // avance le calcul ; renvoie true quand toutes les circonférences ont été comparées
  pgStep(vg, budget){
    while (vg.i < vg.Ps.length && budget > 0){ const P = vg.Ps[vg.i++]; vg.curve.push({ P, c: this.pgCorr(vg, P) }); budget -= vg.cost; }
    return vg.i >= vg.Ps.length;
  }
  pgEnd(vg){
    const curve = vg.curve;
    if (curve.length < 3) return null;
    const top = curve.reduce((m, v) => v.c > m.c ? v : m);
    // le plus petit pic proche du meilleur : un tour, pas deux (2P ressemble autant que P)
    let pk = top;
    for (let i = 1; i < curve.length - 1; i++){ const v = curve[i]; if (v.c >= top.c - .04 && v.c >= curve[i - 1].c && v.c >= curve[i + 1].c){ pk = v; break; } }
    let P = pk.P, c = pk.c;
    for (const q of [P - 2, P - 1, P + 1, P + 2]){ const cq = this.pgCorr(vg, q); if (cq > c){ c = cq; P = q; } }
    return { P, c };
  }

  // Chaque colonne du panorama garde sa meilleure capture : la plus nette, prise au centre de la fenêtre et sans
  // mouvement vertical. La netteté locale (q) de la capture gardée est notée, pour savoir s'il reste des zones floues.
  // Une capture floue n'occupe une colonne que tant qu'aucune meilleure n'est passée.
  write(f, steady){
    const { W, H, H2, mos, gm, best, filled } = this, yo = Math.round(this.ypos), yo2 = Math.round(this.ypos / 2);
    // Pénalité pour l'image entière, pas pour chaque colonne : avec une note par colonne, deux colonnes voisines
    // venaient souvent d'images différentes et le texte se hachait (petites erreurs de recalage à chaque raccord).
    // Seulement une pénalité, pas de bonus : un bonus de netteté faisait préférer des colonnes vues au bord de la
    // fenêtre, déformées par le cylindre, et créait des sauts verticaux. Q varie avec le texte vu, donc on ne
    // pénalise que nettement en dessous de la référence.
    const frameScore = -(f.qf > 0 ? 4 * Math.max(0, Math.log(.8 * this.refQ / f.qf)) : 0) - (steady ? 0 : 2);
    for (let x = MARGIN; x < W - MARGIN; x++){
      const u = Math.round(x - this.pos) + OFF; if (u < 1 || u >= CAP - 1) continue;
      const s = -Math.abs(x - W / 2) / (W / 2) + frameScore;
      if (s <= best[u]) continue;
      best[u] = s; filled[u] = 1; this.qcol[u] = f.q[x]; this.qfcol[u] = f.qf > 0 ? f.qf : 9; this.steady[u] = steady ? 1 : 0;
      if (u < this.umin) this.umin = u; if (u > this.umax) this.umax = u;
      for (let y = 0; y < H; y++){        // ligne du panorama = ligne de l'image - ypos
        const fy = y + yo, o = (y * CAP + u) * 4;
        if (fy < 0 || fy >= H){ mos[o + 3] = 0; continue; }
        const i = (fy * W + x) * 4; mos[o] = f.px[i]; mos[o + 1] = f.px[i + 1]; mos[o + 2] = f.px[i + 2]; mos[o + 3] = 255;
      }
      for (let y = 0; y < H2; y++){ const fy = Math.min(H2 - 1, Math.max(0, y + yo2)); gm[u * H2 + y] = f.g[fy * W + x]; }
    }
  }
  // Nette : zone nette, ou image entière nette. Le flou de bougé touche toute l'image ; une zone seule à Q bas dans
  // une image nette, c'est le contenu (vidéo de l'utilisateur, fiole BioLegend : un trait horizontal donnait Q 0,1 à
  // 0,7 dans les deux tours, et le scan ne finissait jamais).
  good(u){ return this.filled[u] && this.steady[u] && (this.qcol[u] >= NET * this.refQ || this.qfcol[u] >= .7 * this.refQ); }

  // Fermeture de boucle : l'image en cours ressemble-t-elle à une zone du panorama vue loin d'ici ?
  // La recherche parcourt tout le panorama, ce qui coûte de plus en plus cher : on fige l'image au départ,
  // puis on avance par tranches de CLOSURE_OPS opérations à chaque image, pour ne jamais bloquer l'aperçu.
  startClosure(f){
    // R : décalage vertical cherché entre deux tours (lignes de demi-hauteur). Fiole tenue à la main : la hauteur
    // de l'étiquette varie de 20 à 50 px d'un tour à l'autre (vidéo de l'utilisateur), d'où ±16 lignes (±32 px).
    const { W, H2 } = this, yo2 = Math.round(this.ypos / 2), cols = [], R = this.closR, ys = [];
    for (let x = MARGIN; x < W - MARGIN; x += this.cstep) cols.push(x);
    for (let y = R + 2; y < H2 - R - 2; y += this.ystep) ys.push(y);
    const fa = new Float32Array(cols.length * ys.length); let i = 0, fn = 0;
    for (const x of cols) for (const y of ys){ const v = f.fx[Math.min(H2 - 1, Math.max(0, y + yo2)) * W + x]; fa[i++] = v; fn += v * v; }
    if (fn === 0) return;
    // ucur : colonne du panorama sous la 1re colonne comparée
    this.cl = { cols, ys, fa, fn, R, ucur: Math.round(cols[0] - this.pos) + OFF, u0: this.umin + 2, umax: this.umax, top: { c: -1 }, all: [] };
  }
  stepClosure(){
    const { W, H2, gm, filled } = this, cl = this.cl, { cols, ys, fa, fn, R, ucur, all } = cl, end = cl.umax - this.cstep * cols.length - 2, cs = this.cstep;
    const per = (2 * Math.floor(R / this.closDy) + 1) * cols.length * ys.length;
    for (let budget = this.ops; cl.u0 < end && budget > 0; cl.u0 += 2){
      const u0 = cl.u0;
      if (Math.abs(u0 - ucur) < this.minP) continue;   // un tour fait au moins π × la largeur de la bande (elle est posée sur la fiole)
      if (this.hintP && Math.abs(Math.abs(ucur - u0) - this.hintP) > 12) continue;   // confirmation rapide
      let ok = true; for (let k = 0; k < cols.length; k++) if (!filled[u0 + cs * k - 1] || !filled[u0 + cs * k + 1]){ ok = false; break; }
      if (!ok) continue;
      budget -= per;
      for (let dy = -R; dy <= R; dy += this.closDy){
        let s = 0, n2 = 0, i = 0;
        for (let k = 0; k < cols.length; k++){
          const ua = (u0 + cs * k + 1) * H2 + dy, ub = (u0 + cs * k - 1) * H2 + dy;
          for (const y of ys){ const m = gm[ua + y] - gm[ub + y]; s += fa[i++] * m; n2 += m * m; }
        }
        const c = s / Math.sqrt(fn * n2 + 1e-9);
        if (c > cl.top.c) cl.top = { c, u0 };
        all.push({ c, u0 });
      }
    }
    if (cl.u0 < end) return;   // la recherche continuera à l'image suivante
    this.cl = null;
    const top = cl.top;
    // Pics de ressemblance (meilleur NCC par position, maxima locaux à ±10 colonnes)
    const best = new Map(); for (const v of all) if (!(best.get(v.u0) >= v.c)) best.set(v.u0, v.c);
    const bu = [...best].sort((p, q) => p[0] - q[0]), peaks = [];
    for (let i = 0; i < bu.length; i++){
      const [u0, c] = bu[i]; let ok = true;
      for (let j = i - 1; ok && j >= 0 && u0 - bu[j][0] <= 10; j--) if (bu[j][1] > c) ok = false;
      for (let j = i + 1; ok && j < bu.length && bu[j][0] - u0 <= 10; j++) if (bu[j][1] > c) ok = false;
      if (ok) peaks.push({ u0, c, d: Math.abs(ucur - u0) });
    }
    // Les candidats proches du meilleur ne sont pas forcément des concurrents : quand le panorama couvre plus
    // de deux tours, l'image ressemble autant à la zone vue un tour plus tôt qu'à celle vue deux tours plus tôt.
    // Ces pics-là, espacés d'un multiple du même tour, confirment le tour au lieu de le contredire.
    const close = peaks.filter(p => p.c > top.c - this.minGap);
    const P = close.reduce((m, p) => p.d > this.minP && p.d < m ? p.d : m, Infinity);
    const periodic = p => { const k = Math.max(1, Math.round(p.d / P)); return Math.abs(p.d - k * P) <= Math.max(6, .04 * p.d); };
    const second = peaks.filter(p => !(P < Infinity && periodic(p))).reduce((m, p) => p.c > m ? p.c : m, -1);
    this.trace.push({ frame: this.frames, c: +top.c.toFixed(3), second: +second.toFixed(3), P: P < Infinity ? P : 0 });   // pour le diagnostic
    if (this.trace.length > 50) this.trace.shift();
    // le vrai raccord se détache nettement de tout candidat qui n'est pas un multiple du tour (écart ≥ 0,12)
    // (en confirmation, la recherche est restreinte autour de la période repérée : l'écart au 2e n'a pas de sens)
    if (this.hintP){
      if (P === Infinity || top.c < this.minC){ if (++this.hintTries >= 3) this.hintP = 0; return; }
    } else if (P === Infinity || top.c < this.minC || top.c - second < this.minGap) return;
    // il faut deux détections concordantes parmi les dernières pour valider le tour
    const agree = this.closures.slice(-4).filter(q => Math.abs(q - P) <= Math.max(4, .01 * P));
    this.closures.push(P);
    // tour repéré mais pas encore confirmé : la recherche suivante ne regarde qu'autour de cette période,
    // ce qui confirme en une ou deux images au lieu de reparcourir tout le panorama (plusieurs secondes)
    if (!agree.length){ this.hintP = P; this.hintTries = 0; }
    if (agree.length) this.period = Math.round((agree[agree.length - 1] + P) / 2);
  }

  // Couverture du tour par des captures nettes : chaque colonne est repliée modulo la circonférence.
  // blurry : part du tour vue, mais seulement floue (pour dire à l'utilisateur de tourner plus lentement)
  coverage(){
    const P = this.period, ok = new Uint8Array(P), seen = new Uint8Array(P), qmax = new Float32Array(P);
    for (let u = this.umin; u <= this.umax; u++){
      if (!this.filled[u]) continue; const k = ((u - OFF) % P + P) % P;
      seen[k]++; if (this.good(u)) ok[k] = 1; else if (this.steady[u]) qmax[k] = Math.max(qmax[k], this.qfcol[u]);
    }
    // Vue dans deux tours au moins, par des images correctes, et jamais nette localement : c'est le contenu (jonction de
    // l'étiquette, trait), pas du flou, qui ne se répète pas au même endroit à chaque tour. Vidéo du socle v2 : 8 colonnes
    // à Q local 0,2–0,9 dans trois tours, images à 0,5–0,6 × la référence ; le scan ne finissait jamais.
    // v1.79 : vue dans trois tours, toujours un peu molle : c'est l'étiquette (Invitrogen au texte vertical, rabat transparent
    // et brillant : 51 colonnes à Q 0,6–0,85 pour une référence de 1,5, dans les trois tours ; le scan ne finissait jamais)
    for (let k = 0; k < P; k++) if (!ok[k] && ((seen[k] >= 2 && qmax[k] >= .55 * this.refQ) || (seen[k] >= 3 && qmax[k] >= .4 * this.refQ))) ok[k] = 1;
    let n = 0, ns = 0, gap = 0, run = 0;
    for (let k = 0; k < P; k++){ n += ok[k]; ns += seen[k] ? 1 : 0; }
    if (n < P) for (let i = 0; i < 2 * P; i++){ if (ok[i % P]) run = 0; else if (++run > gap) gap = run; }
    return { coverage: n / P, gap: Math.min(gap, P), blurry: (ns - n) / P };
  }

  // Mise à plat finale, de bord à bord. Renvoie { canvas, junction }.
  result(){
    const { H, H2, mos, gm, filled, umin, umax } = this, P = this.period;
    const has = u => u >= umin && u <= umax && filled[u];
    // jonction début/fin : colonne sombre sur presque toute la hauteur
    const dark = new Float32Array(CAP), y0 = Math.round(H * .05), y1 = Math.round(H * .95), col = [];
    for (let u = umin; u <= umax; u++){
      if (!filled[u]) continue; col.length = 0;
      for (let y = y0; y < y1; y += 2){ const o = (y * CAP + u) * 4; col.push(255 - (mos[o] * .299 + mos[o + 1] * .587 + mos[o + 2] * .114)); }
      dark[u] = median(col);
    }
    const sm = new Float32Array(CAP);
    for (let u = umin + 2; u <= umax - 2; u++) sm[u] = (dark[u - 2] + dark[u - 1] + dark[u] + dark[u + 1] + dark[u + 2]) / 5;
    let pk = umin + 2; for (let u = umin + 2; u <= umax - 2; u++) if (sm[u] > sm[pk]) pk = u;
    const vals = []; for (let u = umin; u <= umax; u++) if (filled[u]) vals.push(sm[u]);
    const base = median(vals); let start = umin, len = P, junction = false;
    if (sm[pk] - base > 25){
      const th = (sm[pk] + base) / 2; let l = pk, r = pk;
      while (l > umin && sm[l - 1] > th) l--; while (r < umax && sm[r + 1] > th) r++;
      junction = true; start = r + 1; len = P - (r - l + 1);
      while (start - P >= umin) start -= P;            // occurrence la plus à gauche
    }
    // Pas d'espace sombre entre les bords : l'étiquette fait un peu plus d'un tour et se chevauche (fiole BioLegend
    // FcεRIα : coupée deux fois au milieu du texte, là où le scan avait commencé). On coupe alors sur le bord du rabat,
    // une ligne verticale nette sur toute la hauteur (la médiane, sur la hauteur, de l'écart entre colonnes voisines est
    // forte ; pour du texte elle reste faible, la plupart des lignes étant blanches). À défaut, dans la bande la plus vide
    // de texte, pour ne jamais couper un mot.
    if (!junction){
      const lo = umin + 3, hi = Math.min(umax - 3, umin + P - 1 + 3), edge = new Float32Array(CAP), tex = new Float32Array(CAP), d = [];
      for (let u = lo; u <= hi; u++){
        if (!filled[u - 2] || !filled[u + 2]) continue; d.length = 0; let t = 0;
        for (let y = Math.round(H2 * .05); y < H2 * .95; y++){ const v = Math.abs(gm[(u + 2) * H2 + y] - gm[(u - 2) * H2 + y]); d.push(v); t += v; }
        edge[u] = median(d); tex[u] = t / d.length;
      }
      let ep = lo; for (let u = lo; u <= hi; u++) if (edge[u] > edge[ep]) ep = u;
      const ev = []; for (let u = lo; u <= hi; u++) if (filled[u]) ev.push(edge[u]);
      if (edge[ep] > Math.max(10, 3 * median(ev))){ start = ep + 2; junction = 'edge'; }
      else {
        let best = Infinity;
        for (let u = lo + 10; u <= hi - 10; u++){
          let s = 0, n = 0; for (let k = -10; k <= 10; k++) if (filled[u + k]){ s += tex[u + k]; n++; }
          if (n > 15 && s / n < best){ best = s / n; start = u; }
        }
      }
      while (start - P >= umin) start -= P;
    }
    // v1.78 : la coupe ne tombe jamais au milieu d'une ligne de texte quand une colonne blanche est toute proche. Étiquettes
    // Invitrogen / eBioscience (texte dans le sens de la hauteur, rabat transparent qui recouvre le début du texte) : le bord
    // du rabat passait pour l'espace sombre et la coupe tranchait une ligne (« Anti-Mo/Rt Ki-67 » coupé, 15 étiquettes sur
    // 371 dans l'inventaire de décembre 2026). On cherche, à ±max(12, 6 % du tour), la bande de 5 colonnes la moins texturée ;
    // on n'y va que si la coupe est sur du texte et que la bande est nettement plus vide (la moitié au plus).
    {
      const texAt = u => { if (!has(u - 2) || !has(u + 2)) return Infinity; let t = 0, n = 0;
        for (let y = Math.round(H2 * .05); y < H2 * .95; y += 2){ t += Math.abs(gm[(u + 2) * H2 + y] - gm[(u - 2) * H2 + y]); n++; } return t / n; };
      const band = u => { let s = 0; for (let k = -2; k <= 2; k++) s += texAt(u + k); return s / 5; };
      const R = Math.max(12, Math.round(P * .06)), all = [];
      for (let u = umin + 5; u <= umax - 5; u++) if (filled[u]) all.push(texAt(u));
      const med = all.filter(Number.isFinite).length ? median(all.filter(Number.isFinite)) : 0;
      // la coupe peut être n'importe quelle occurrence (± un tour) : on regarde celle qui a ses voisines dans le panorama
      let at = start; while (at + P <= umax - R - 5 && !(has(at - R - 5) && has(at + R + 5))) at += P;
      // bord franc sur toute la hauteur (fin de l'étiquette contre l'espace sombre, bord du rabat) : la médiane sur la hauteur
      // de l'écart entre colonnes est forte, alors qu'une ligne de texte la laisse faible (lignes blanches) ; on ne touche pas
      const edgeMed = u => { if (!has(u - 2) || !has(u + 2)) return 0; const d = [];
        for (let y = Math.round(H2 * .05); y < H2 * .95; y += 2) d.push(Math.abs(gm[(u + 2) * H2 + y] - gm[(u - 2) * H2 + y])); return median(d); };
      const em = []; for (let u = umin + 5; u <= umax - 5; u += 3) if (filled[u]) em.push(edgeMed(u));
      const eth = Math.max(10, 3 * (em.length ? median(em) : 0));
      let clean = false; for (let k = -3; k <= 3; k++) if (edgeMed(at + k) > eth) clean = true;
      const here = band(at);
      if (!clean && Number.isFinite(here) && here > med){
        let best = here, bu = at;
        for (let u = at - R; u <= at + R; u++){ const b = band(u) + Math.abs(u - at) * med * .004; if (b < best){ best = b; bu = u; } }
        if (best <= here * .5){ start += bu - at; while (start - P >= umin) start -= P; while (start < umin) start += P; }
      }
    }
    // On suit le panorama tel qu'il a été assemblé, de la jonction jusqu'à un tour plus loin. Mais chaque morceau de
    // l'étiquette a été vu une fois par tour : un bloc de BL colonnes flou ou manquant est pris dans un autre tour,
    // là où il est net. Les tours ne se superposent pas exactement (le suivi recale chaque image sur les colonnes vues
    // juste avant, pas sur le tour précédent : quelques pixels en largeur, 20 à 50 px en hauteur à la main), donc la
    // copie est recalée sur le bloc qu'elle remplace. Choisir colonne par colonne, sans recalage, hachait le texte ;
    // changer de tour sans nécessité ajoutait des raccords.
    const BL = 32, RX = 10, RY = 16, ys = [];
    for (let y = RY + 2; y < H2 - RY - 2; y += 2) ys.push(y);
    const match = (ua, ub) => {   // (dx, dy) tel que la colonne ub + k + dx, ligne y + dy ≈ la colonne ua + k, ligne y
      let bestC = -2, bx = 0, by = 0, ga = 1, gb = 0;
      for (let dx = -RX; dx <= RX; dx++) for (let dy = -RY; dy <= RY; dy += 2){
        let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, m = 0;
        for (let k = 0; k < BL; k += 2){
          const a = ua + k, b = ub + k + dx; if (!has(a) || !has(b)) continue;
          for (const y of ys){ const va = gm[a * H2 + y], vb = gm[b * H2 + y + dy]; sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb; m++; }
        }
        if (m < ys.length * 10) continue;
        const c = (sab - sa * sb / m) / Math.sqrt((saa - sa * sa / m) * (sbb - sb * sb / m) + 1e-9);
        // v1.79 : gain et décalage qui ramènent la copie à la luminosité du bloc remplacé (va ≈ ga × vb + gb)
        if (c > bestC){ bestC = c; bx = dx; by = dy; const vb2 = sbb - sb * sb / m; ga = vb2 > 1 ? (sab - sa * sb / m) / vb2 : 1; gb = (sa - ga * sb) / m; }
      }
      // gain borné : un bloc presque blanc donne une pente instable ; sans recalage fiable, pas de correction
      if (!(ga >= .7 && ga <= 1.4)){ ga = 1; gb = 0; }
      return bestC > .3 ? { dx: bx, dy: 2 * by, ga, gb } : null;
    };
    const stat = u0 => { let g = 0, f = 0; for (let k = 0; k < BL; k++){ const u = u0 + k; if (!has(u)) continue; f++; if (this.good(u)) g++; } return { g, f }; };
    const blocks = [], carry = {};   // carry[j] : dernier recalage connu du tour j par rapport au panorama suivi
    for (let x0 = start; x0 < start + len; x0 += BL){
      const w = Math.min(BL, start + len - x0), cand = [];
      for (let j = -3; j <= 3; j++){
        const u = x0 + j * P; if (!has(u) && !has(u + w - 1)) continue;
        let off = j === 0 ? { dx: 0, dy: 0 } : null;
        // recalage mesuré seulement sur un bloc vu en entier des deux côtés : sur quelques colonnes, il se trompait
        if (j && has(x0) && has(x0 + w - 1) && has(u) && has(u + w - 1)){ const m = match(x0, u); if (m){ off = m; carry[j] = m; } }
        if (!off && carry[j]) off = carry[j];
        // pas de recalage possible : seulement en dernier recours
        cand.push({ j, u, off: off || { dx: 0, dy: 0 }, rough: !off, ...stat(u + (off ? off.dx : 0)) });
      }
      // le panorama suivi s'il est net, sinon la copie la plus nette (à égalité, la plus proche)
      let pick = cand.find(c => c.j === 0);
      if (!pick || pick.g < w - 2 || pick.f < w - 2){
        let bs = -Infinity;
        for (const c of cand){ const v = (c.rough ? -1e6 : 0) + c.g * 1000 + c.f * 10 - Math.abs(c.j); if (v > bs){ bs = v; pick = c; } }
      }
      blocks.push(pick);
    }
    const canvas = document.createElement('canvas'); canvas.width = len; canvas.height = H;
    const img = new ImageData(len, H);
    for (let k = 0; k < len; k++){
      const bk = blocks[Math.floor(k / BL)]; if (!bk) continue;
      const u0 = bk.u + bk.off.dx + k % BL; let u = u0;
      for (let d = 1; !has(u) && d <= 8; d++) u = has(u0 - d) ? u0 - d : u0 + d;   // petit trou : colonne voisine
      if (!has(u)) continue;
      // v1.79 : un bloc pris dans un autre tour est ramené à la luminosité du panorama suivi (l'ombre des doigts, la
      // lumière qui change d'un tour à l'autre faisaient des bandes plus sombres ou plus claires dans l'étiquette)
      const ga = bk.off.ga || 1, gb = bk.off.gb || 0;
      for (let y = 0; y < H; y++){
        const sy = Math.min(H - 1, Math.max(0, y + bk.off.dy)), o = (sy * CAP + u) * 4, d = (y * len + k) * 4;
        img.data[d] = ga * mos[o] + gb; img.data[d + 1] = ga * mos[o + 1] + gb; img.data[d + 2] = ga * mos[o + 2] + gb; img.data[d + 3] = 255;
      }
    }
    canvas.getContext('2d').putImageData(img, 0, 0);
    return { canvas, junction };
  }

  // Secours quand le tour n'a pas été reconnu en direct : on cherche la circonférence dans le panorama lui-même,
  // en le comparant à lui-même décalé de P colonnes. Ici on corrèle les niveaux de gris (corrélation de Pearson),
  // pas le gradient : le pic est plus large (quelques colonnes) et ne se perd pas entre deux essais.
  // Recherche un P sur deux puis affinage. Environ 0,3 s sur PC pour 3 tours. Renvoie la période, ou 0.
  periodFromPanorama(){
    const { W, H2, gm, filled, umin, umax } = this, R = 16, ys = [];   // même tolérance verticale que ci-dessus
    for (let y = R + 2; y < H2 - R - 2; y += 4) ys.push(y);
    const minN = 1.5 * W / 3 * ys.length;   // recouvrement d'au moins 1,5 largeur de zone
    const corr = P => {
      let best = -1;
      for (let dy = -R; dy <= R; dy += 2){
        let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
        for (let u = umin; u + P <= umax; u += 3){
          if (!filled[u] || !filled[u + P]) continue;
          const a0 = u * H2, b0 = (u + P) * H2 + dy;
          for (const y of ys){ const a = gm[a0 + y], b = gm[b0 + y]; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; n++; }
        }
        if (n < Math.max(minN, .3 * P / 3 * ys.length)) continue;   // recouvrement court : corrélation gonflée, on l'écarte
        const c = (sab - sa * sb / n) / Math.sqrt((saa - sa * sa / n) * (sbb - sb * sb / n) + 1e-9);
        if (c > best) best = c;
      }
      return best;
    };
    const curve = [];
    for (let P = Math.round(this.minP); P <= umax - umin - 1.5 * W; P += 2) curve.push({ P, c: corr(P) });
    if (curve.length < 3) return 0;
    const top = curve.reduce((m, v) => v.c > m.c ? v : m);
    const sorted = curve.map(v => v.c).sort((p, q) => p - q), med = sorted[sorted.length >> 1];
    // plus petit écart nettement au-dessus du niveau de base et à 60 % du meilleur : un tour (le meilleur peut
    // tomber sur deux tours : 0,67 à 2 tours contre ~0,45 à 1 tour sur la vidéo de l'utilisateur)
    // pics cherchés sur la courbe lissée (±6 colonnes), pour ne pas s'arrêter sur une bosse du flanc montant
    const sm = curve.map((v, i) => { let s = 0, n = 0; for (let j = i - 3; j <= i + 3; j++) if (curve[j] && curve[j].c > -1){ s += curve[j].c; n++; } return n ? s / n : -1; });
    const smTop = Math.max(...sm);
    const ipk = sm.findIndex((v, i) => v >= .6 * smTop && v - med >= .12 && (i === 0 || sm[i - 1] <= v) && (i === sm.length - 1 || sm[i + 1] <= v));
    let k0 = ipk >= 0 ? ipk : curve.indexOf(top);
    for (let j = Math.max(0, k0 - 3); j <= Math.min(curve.length - 1, k0 + 3); j++) if (curve[j].c > curve[k0].c) k0 = j;   // sommet brut à côté
    const pk = curve[k0];
    let P = pk.P, c = pk.c;
    for (const q of [pk.P - 1, pk.P + 1]){ const cq = corr(q); if (cq > c){ c = cq; P = q; } }
    this.trace.push({ frame: this.frames, c: +c.toFixed(3), second: +med.toFixed(3), P, fallback: true });
    // seuil relatif : le niveau de base dépend de l'étiquette (~0,44 sur la vidéo de test, ~0 sur celle de
    // l'utilisateur, dont le vrai pic ne monte qu'à 0,29)
    return c >= .2 && c - med >= .15 ? P : 0;
  }

  // Panorama brut, tel qu'assemblé (scan arrêté avant la fin) : utile pour comprendre ce qui a coincé
  panorama(){
    const { H, mos, umin, umax } = this, w = umax - umin + 1, img = new ImageData(w, H);
    for (let y = 0; y < H; y++) for (let k = 0; k < w; k++){
      const o = (y * CAP + umin + k) * 4, d = (y * w + k) * 4;
      img.data[d] = mos[o]; img.data[d + 1] = mos[o + 1]; img.data[d + 2] = mos[o + 2]; img.data[d + 3] = mos[o + 3] ? 255 : 0;
    }
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = H;
    canvas.getContext('2d').putImageData(img, 0, 0);
    return canvas;
  }
}

/* Rayon de la fiole, mesuré pendant qu'elle tourne. Sur un cylindre, l'étiquette défile moins vite près des bords :
   à la distance d de l'axe, la vitesse apparente vaut v0 √(1 − (d/R)²). On mesure le défilement dans des sous-bandes
   de 16 px réparties sur tout le cadre, et on ajuste R et la position de l'axe. Ça marche à travers la fenêtre d'un
   socle (les montants immobiles sont écartés) comme sur une fiole cadrée bord à bord.
   Pourquoi : traiter toute la largeur de la fiole écrase les bords et fausse le raccord (circonférence fausse de
   quelques %, texte doublé ou coupé là où l'étiquette fait le tour). Vidéo de test, cadre élargi à 244 px montrant
   les montants du socle : R mesuré 62 (~72 d'après la circonférence, la perspective le sous-estime) ; tout le cadre :
   aucun tour trouvé ; bande de 1,2 R ou 1,0 R centrée sur l'axe : étiquette complète et propre ; 1,4 R : faux tour. */
class RadiusProbe{
  constructor(W, H){
    this.W = W; this.H2 = H >> 1; this.SB = 16; this.c = [];
    for (let x = this.SB / 2 + 4; x <= W - this.SB / 2 - 4; x += 8) this.c.push(x);
    this.tot = new Float64Array(this.c.length); this.moved = 0; this.frames = 0; this.prev = null;
  }
  grad(px){
    const { W, H2 } = this, g = new Float32Array(W), fx = new Float32Array(W * H2);
    for (let y = 0; y < H2; y++){
      for (let x = 0; x < W; x++){ const i = (2 * y * W + x) * 4; g[x] = px[i] * .299 + px[i + 1] * .587 + px[i + 2] * .114; }
      for (let x = 1; x < W - 1; x++) fx[y * W + x] = g[x + 1] - g[x - 1];
    }
    return fx;
  }
  // décalage horizontal de la sous-bande centrée en c (au demi-pixel près, par parabole)
  shift(a, b, c, D = 1){
    const { W, H2, SB } = this, S = 24, cost = new Float64Array(2 * S + 1);
    let best = Infinity, bx = 0, bdy = 0;
    for (let dx = -S; dx <= S; dx++){
      let m = Infinity;
      for (let dy = -D; dy <= D; dy++){
        // colonnes dont le correspondant (x − dx) reste dans le cadre ; coût moyen, pour comparer des dx différents
        let s = 0, n = 0; const x0 = Math.max(c - SB / 2, dx + 1), x1 = Math.min(c + SB / 2, W - 1 + dx);
        if (x1 - x0 < SB / 2) continue;
        for (let y = 6; y < H2 - 6; y += 4){ const rb = y * W, ra = (y - dy) * W - dx; for (let x = x0; x < x1; x++){ const d = b[rb + x] - a[ra + x]; s += d * d; } n += x1 - x0; }
        s /= n;
        if (s < m){ m = s; if (m < best) bdy = dy; }
      }
      cost[dx + S] = m; if (m < best){ best = m; bx = dx; }
    }
    const i = bx + S; let sub = 0;
    if (i > 0 && i < 2 * S){ const l = cost[i - 1], r = cost[i + 1], den = l - 2 * best + r; if (den > 0) sub = .5 * (l - r) / den; }
    this.dy = bdy;
    return bx + sub;
  }
  // nouvelle mesure (la précédente n'a pas permis d'ajuster le rayon : fiole encore en train d'être posée, doigts…)
  // assez de sous-bandes pour ajuster un rayon ? (cadre étroit : non, inutile de remesurer)
  get canFit(){ return this.c.length >= 7; }
  again(){ this.tot.fill(0); this.moved = 0; this.frames = 0; this.tries = (this.tries || 0) + 1; }
  // renvoie true quand la mesure est faite (assez de rotation, ou trop longtemps sans)
  push(px){
    const fx = this.grad(px); this.frames++;
    if (this.prev){
      const mid = this.c.reduce((m, x, j) => Math.abs(x - this.W / 2) < Math.abs(this.c[m] - this.W / 2) ? j : m, 0);
      const vm = this.shift(this.prev, fx, this.c[mid], 4);
      // la fiole bouge encore verticalement (on l'enfonce dans le socle) : la mesure repart de zéro
      if (Math.abs(this.dy) > 1){ this.tot.fill(0); this.moved = 0; }
      else if (Math.abs(vm) >= 1){   // on ne compte que les images où le centre défile, dans le sens du centre
        const sg = Math.sign(vm);
        this.c.forEach((x, j) => { this.tot[j] += sg * (j === mid ? vm : this.shift(this.prev, fx, x)); });
        this.moved += Math.abs(vm);
      }
    }
    this.prev = fx;
    return this.moved >= 50 || this.frames >= 150;
  }
  // { R, xc, xl, xr } en pixels du cadre ; R = 0 si le rayon n'a pas pu être ajusté (on connaît alors seulement la
  // zone qui défile, [xl, xr]) ; null s'il n'y a pas eu assez de rotation.
  result(){
    // référence robuste : 2e plus grande vitesse, pas la plus grande. Vidéo du socle v2 : une seule sous-bande au bord
    // du montant donnait une valeur aberrante, tout le profil était divisé par elle et la mesure échouait.
    const sorted = [...this.tot].sort((p, q) => q - p), ref = sorted[Math.min(1, sorted.length - 1)];
    if (!(ref > 0) || this.moved < 25) return null;
    const all = this.c.map((x, j) => [x, this.tot[j] / ref]);
    const pts = all.filter(p => p[1] > .5 && p[1] < 1.25);
    if (pts.length < 3) return null;
    const xl = pts[0][0] - this.SB / 2, xr = pts[pts.length - 1][0] + this.SB / 2, zone = { R: 0, xc: (xl + xr) / 2, xl, xr };
    if (pts.length < 5) return zone;
    const W = this.W; let best = [Infinity];
    for (let xc = pts[0][0]; xc <= pts[pts.length - 1][0]; xc += 1) for (let R = 8; R <= 2 * W; R += 1){
      let e = 0, sv = 0, sp = 0;
      for (const [x, v] of pts){ const u = 1 - ((x - xc) / R) ** 2; const p = u > 0 ? Math.sqrt(u) : 0; sv += v * p; sp += p * p; }
      const v0 = sp ? sv / sp : 1;
      for (const [x, v] of pts){ const u = 1 - ((x - xc) / R) ** 2; const p = u > 0 ? v0 * Math.sqrt(u) : 0; e += (p - v) ** 2; }
      if (e < best[0]) best = [e, xc, R];
    }
    const [e, xc, R] = best;
    // profil plat (cadre plus étroit que la moitié de la fiole) ou bruité : on ne peut rien dire du rayon, mais la
    // bande restera dans la zone qui défile (fenêtre du socle, sans ses montants immobiles)
    if (e / pts.length > .004 || R >= 1.5 * W) return zone;
    return { R, xc, xl, xr };
  }
}
window.ScanEngine = ScanEngine; window.RadiusProbe = RadiusProbe;
})();
