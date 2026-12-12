/* Box label (v1.36, « Box map » renommé en v1.37) : feuille à coller sur le couvercle d'une boîte, pour voir les anticorps sans l'ouvrir.
   - Bouton « Box label » d'une boîte ouverte → fenêtre de réglages (#bmDlg) avec aperçu : taille en mm (128 × 128 par
     défaut), design (classique, couleurs des lasers, minimal, détaillé, encre), titre, repères A–I / 1–9, noms des cases
     vides, page du PDF (A4 avec traits de coupe, ou page à la taille exacte). Réglages gardés sur l'appareil (« boxLabel »).
   - v1.37 : couleurs pastel (moins d'encre) : bandes et légende des lasers, bandeau du titre, design « cases pastel »
     (case entière à la couleur pastel du laser) à la place du blanc sur noir.
   - Un seul dessin pour l'aperçu (canvas) et le PDF (jsPDF, chargé à la demande comme le PDF du journal) : `paint(P, …)`
     reçoit un « peintre » (rect, line, text, width) en millimètres.
   - Polices de base du PDF (Helvetica) : lettres grecques écrites en toutes lettres (`latin`, sync.js).
   Utilise index.html ($, t, store, DB, toast, giveFile, fluoInfo, prefs), boxes.js (slotsOf) et sync.js (loadPdf, latin). */
(function(){
'use strict';
const DEF = { w: 128, h: 128, design: 'laser', header: true, coords: true, empty: true, page: 'a4' };
const DESIGNS = ['laser', 'classic', 'minimal', 'detail', 'cells'];
// couleurs des lasers en pastel (v1.37) : peu d'encre à l'impression, texte noir lisible dessus
const LCOL = { UV: '#E2D8F6', V: '#D3DDFA', B: '#CDEBF6', YG: '#E4EDC0', R: '#F8D3D3', '': '#E7EAED' };
const HEAD = '#E6EEF4';
const LORDER = ['UV', 'V', 'B', 'YG', 'R'];
const PT = 0.3528;   // 1 pt en mm
const cfg = () => ({ ...DEF, ...store.get('boxMap', {}), ...store.get('boxLabel', {}) });
// lettres grecques en une lettre (TCRβ → TCRb, FcεRIα → FceRIa), l'usage des labos, plus court que « epsilon » sur une étiquette
const G1 = { α: 'a', β: 'b', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'h', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'u', ν: 'n', ξ: 'x', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'u', φ: 'ph', χ: 'ch', ψ: 'ps', ω: 'w' };
const lat = s => { s = String(s || '').replace(/[\u0370-\u03FF]/g, g => { const l = G1[g.toLowerCase()]; return l ? (g === g.toLowerCase() ? l : l.toUpperCase()) : g; }); return (typeof latin === 'function' ? latin(s) : s).trim(); };
const laserOf = fl => { const p = fl && typeof fluoInfo === 'function' ? fluoInfo(fl) : null; return p && p.peak && !p.nd ? (String(p.peak).match(/^[A-Z]+/) || [''])[0] : ''; };
const rowName = i => { let s = ''; i++; while (i > 0){ const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
let box = null, vials = [];

// Texte coupé en lignes (mots, puis caractères si un mot est trop long), taille réduite jusqu'à ce qu'il tienne
function fit(P, text, maxW, maxH, big, small, bold, maxLines){
  text = lat(text); if (!text) return { lines: [], size: small };
  for (let s = big; s >= small - 1e-6; s -= .5){
    const lh = s * PT * 1.12, n = Math.max(1, Math.min(maxLines, Math.floor(maxH / lh + 1e-6)));
    const lines = wrap(P, text, maxW, s, bold);
    if (lines.length <= n && !lines.broke) return { lines, size: s, lh };   // un mot coupé au milieu : on rapetisse d'abord
  }
  const lh = small * PT * 1.12, n = Math.max(1, Math.min(maxLines, Math.floor(maxH / lh + 1e-6)));
  const lines = wrap(P, text, maxW, small, bold).slice(0, n);
  let last = lines[n - 1] || ''; while (last.length > 1 && P.width(last + '...', small, bold) > maxW) last = last.slice(0, -1);
  if (wrap(P, text, maxW, small, bold).length > n) lines[n - 1] = last.replace(/[\s·-]+$/, '') + '...';
  return { lines, size: small, lh };
}
function wrap(P, text, maxW, size, bold){
  const out = []; let cur = '';
  const push = w => { // mot trop long : coupé au caractère
    while (P.width(w, size, bold) > maxW && w.length > 1){ out.broke = true; let k = w.length - 1; while (k > 1 && P.width(w.slice(0, k), size, bold) > maxW) k--; out.push(w.slice(0, k)); w = w.slice(k); }
    return w;
  };
  for (const word of text.split(/\s+/)){
    const tryS = cur ? cur + ' ' + word : word;
    if (P.width(tryS, size, bold) <= maxW){ cur = tryS; continue; }
    if (cur) out.push(cur);
    cur = push(word);
  }
  if (cur) out.push(cur);
  return out;
}
function block(P, f, cx, y, color, bold){ f.lines.forEach((l, i) => P.text(l, cx, y + f.lh * (i + .5), { size: f.size, bold, color, align: 'center' })); return y + f.lh * f.lines.length; }

// Dessin de la carte : (x0, y0) coin haut gauche, en mm
function paint(P, o, x0, y0){
  const W = o.w, H = o.h, L = box.layout, d = o.design, ink = '#1A1A1A', grey = '#6B7680';
  const thin = d === 'minimal' ? .15 : .25, pad = Math.max(1.5, Math.min(W, H) * .02);
  P.rect(x0, y0, W, H, { fill: '#FFFFFF' });
  let y = y0 + pad;
  if (o.header){
    const hh = Math.max(5, Math.min(10, H * .075));
    const dark = d === 'laser' || d === 'detail';
    if (dark) P.rect(x0 + pad, y, W - 2 * pad, hh, { fill: HEAD });
    const col = ink, side = [box.room, new Date().toLocaleDateString(prefs.lang === 'fr' ? 'fr-FR' : 'en-GB')].filter(Boolean).map(lat).join(' · ');
    const ts = Math.min(hh / PT * .62, 14), ss = Math.max(4, ts * .62);
    const sw = side ? P.width(side, ss, false) : 0;
    const nf = fit(P, box.name, W - 2 * pad - sw - 4, hh, ts, 4, true, 1);
    P.text(nf.lines[0] || '', x0 + pad + 1.2, y + hh / 2, { size: nf.size, bold: true, color: col, align: 'left' });
    if (side) P.text(side, x0 + W - pad - 1.2, y + hh / 2, { size: ss, color: grey, align: 'right' });
    if (!dark) P.line(x0 + pad, y + hh, x0 + W - pad, y + hh, { stroke: ink, lw: .35 });
    y += hh + Math.max(1, pad * .6);
  }
  const present = d === 'laser' || d === 'cells' ? LORDER.filter(k => vials.some(r => laserOf((r.fields || {}).fluor) === k)) : [];
  const legH = present.length ? Math.max(3.2, H * .03) : 0;
  const cw = o.coords ? Math.max(2.6, Math.min(5, W / (L.cols + 1) * .4)) : 0, ch = o.coords ? cw : 0;
  const gx = x0 + pad + cw, gy = y + ch, gw = x0 + W - pad - gx, gh = y0 + H - pad - legH - (legH ? 1 : 0) - gy;
  const cwid = gw / L.cols, chei = gh / L.rows;
  if (o.coords){
    const cs = Math.min(cw / PT * .75, chei / PT * .5, cwid / PT * .5, 9);
    for (let c = 0; c < L.cols; c++) P.text(String(c + 1), gx + cwid * (c + .5), y + ch / 2, { size: cs, bold: true, color: grey, align: 'center' });
    for (let r = 0; r < L.rows; r++) P.text(rowName(r), x0 + pad + cw / 2, gy + chei * (r + .5), { size: cs, bold: true, color: grey, align: 'center' });
  }
  const byPos = new Map(); for (const r of vials) byPos.set(String(r.pos).split('-')[0], r);
  for (const s of Boxes.slotsOf(L)){
    const x = gx + s.c0 * cwid, yy = gy + s.r0 * chei, w = (s.c1 - s.c0 + 1) * cwid, h = (s.r1 - s.r0 + 1) * chei;
    const r = byPos.get(s.label.split('-')[0]), f = (r && r.fields) || {}, lk = r ? laserOf(f.fluor) : '';
    const ip = Math.min(w, h) * .07;
    if (r){
      if (d === 'cells') P.rect(x, yy, w, h, { fill: LCOL[lk] });
      const fg = ink, sub = d === 'cells' ? '#3E4A54' : grey;
      let band = 0;
      if (d === 'laser'){ band = Math.max(1.2, h * (f.fluor && w > 9 ? .3 : .14)); P.rect(x, yy + h - band, w, band, { fill: LCOL[lk] }); }
      const mw = w - 2 * ip, top = yy + ip, avail = h - 2 * ip - band;
      const big = Math.min(chei / PT * .42, cwid / PT * .38, 16);   // même taille max pour toutes les cases (fusionnées comprises)
      if (d === 'minimal'){
        const m = fit(P, f.marker || '?', mw, avail, big * 1.15, 3.5, true, 3);
        block(P, m, x + w / 2, top + (avail - m.lh * m.lines.length) / 2, fg, true);
      } else if (d === 'detail'){
        const extra = [f.clone, f.cat && 'Cat ' + f.cat].filter(Boolean).join(' · ');
        const m = fit(P, f.marker || '?', mw, avail * .5, big, 3.5, true, 2);
        const fl = fit(P, f.fluor || '', mw, avail * .25, Math.max(3.5, m.size * .7), 3, false, 1);
        const ex = fit(P, extra, mw, avail * .25, Math.max(3, m.size * .55), 2.8, false, 2);
        const tot = m.lh * m.lines.length + (fl.lh || 0) * fl.lines.length + (ex.lh || 0) * ex.lines.length;
        let yy2 = top + Math.max(0, (avail - tot) / 2);
        yy2 = block(P, m, x + w / 2, yy2, fg, true); yy2 = block(P, fl, x + w / 2, yy2, ink, false); block(P, ex, x + w / 2, yy2, grey, false);
      } else {
        const showF = d !== 'laser' || band < h * .2;   // laser : le fluorochrome va dans la bande si elle est assez haute
        const m = fit(P, f.marker || '?', mw, showF && f.fluor ? avail * .62 : avail, big, 3.5, true, 3);
        const fl = showF ? fit(P, f.fluor || '', mw, avail * .38, Math.max(3.2, m.size * .68), 3, false, 2) : { lines: [] };
        const tot = m.lh * m.lines.length + (fl.lh || 0) * fl.lines.length;
        const yy2 = block(P, m, x + w / 2, top + Math.max(0, (avail - tot) / 2), fg, true);
        block(P, fl, x + w / 2, yy2, sub, false);
        if (!showF && f.fluor){ const bf = fit(P, f.fluor, w - 2 * ip, band, Math.min(band / PT * .62, 9), 3, true, 1); block(P, bf, x + w / 2, yy + h - band + (band - bf.lh) / 2, ink, true); }
      }
    } else if (o.empty){
      const es = Math.min(h / PT * .26, w / PT * .22, 8);
      P.text(s.label.split('-')[0], x + w / 2, yy + h / 2, { size: es, color: '#B9C2CA', align: 'center' });
    }
    P.rect(x, yy, w, h, { stroke: ink, lw: thin });
  }
  P.rect(gx, gy, gw, gh, { stroke: ink, lw: d === 'minimal' ? .3 : .5 });
  if (legH){
    const ly = gy + gh + 1, s = Math.min(legH / PT * .7, 8); let lx = gx;
    for (const k of present){
      P.rect(lx, ly + legH * .15, legH * .7, legH * .7, { fill: LCOL[k], stroke: ink, lw: .15 });
      P.text(k, lx + legH * .85, ly + legH / 2, { size: s, bold: true, color: ink, align: 'left' });
      lx += legH * .85 + P.width(k, s, true) + 2.5;
    }
  }
}

// Peintres : canvas (aperçu) et jsPDF
const FONT = (s, b) => `${b ? 'bold ' : ''}${s}px Helvetica, Arial, sans-serif`;
function canvasPainter(ctx, k){
  const width = (s, size, bold) => { ctx.font = FONT(size * PT * k, bold); return ctx.measureText(s).width / k; };
  return {
    width,
    rect(x, y, w, h, o){ if (o.fill){ ctx.fillStyle = o.fill; ctx.fillRect(x * k, y * k, w * k, h * k); } if (o.stroke){ ctx.strokeStyle = o.stroke; ctx.lineWidth = Math.max(.6, o.lw * k); ctx.setLineDash(o.dash ? o.dash.map(v => v * k) : []); ctx.strokeRect(x * k, y * k, w * k, h * k); } },
    line(x1, y1, x2, y2, o){ ctx.strokeStyle = o.stroke; ctx.lineWidth = Math.max(.6, o.lw * k); ctx.setLineDash(o.dash ? o.dash.map(v => v * k) : []); ctx.beginPath(); ctx.moveTo(x1 * k, y1 * k); ctx.lineTo(x2 * k, y2 * k); ctx.stroke(); },
    text(s, x, y, o){ ctx.font = FONT(o.size * PT * k, o.bold); ctx.fillStyle = o.color || '#000'; ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'middle'; ctx.fillText(s, x * k, y * k); },
  };
}
function pdfPainter(doc){
  const font = (size, bold) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); };
  return {
    width(s, size, bold){ font(size, bold); return doc.getTextWidth(s); },
    rect(x, y, w, h, o){
      if (o.fill){ doc.setFillColor(o.fill); }
      if (o.stroke){ doc.setDrawColor(o.stroke); doc.setLineWidth(o.lw); doc.setLineDashPattern(o.dash || [], 0); }
      doc.rect(x, y, w, h, o.fill && o.stroke ? 'FD' : o.fill ? 'F' : 'S');
    },
    line(x1, y1, x2, y2, o){ doc.setDrawColor(o.stroke); doc.setLineWidth(o.lw); doc.setLineDashPattern(o.dash || [], 0); doc.line(x1, y1, x2, y2); },
    text(s, x, y, o){ font(o.size, o.bold); doc.setTextColor(o.color || '#000000'); doc.text(s, x, y, { align: o.align || 'left', baseline: 'middle' }); },
  };
}

function read(){
  const n = (id, def) => { const v = parseFloat(String($(id).value).replace(',', '.')); return isFinite(v) ? Math.min(400, Math.max(30, v)) : def; };
  return { w: n('bmW', DEF.w), h: n('bmH', DEF.h), design: $('bmDesign').value, header: $('bmHeader').checked, coords: $('bmCoords').checked,
    empty: $('bmEmpty').checked, page: $('bmPage').value };
}
function preview(){
  const o = read(), c = $('bmCanvas'), box0 = (c.parentNode.clientWidth - 24) || 260, maxPx = Math.max(150, Math.min(box0, 320));
  const k = maxPx / Math.max(o.w, o.h), dpr = window.devicePixelRatio || 1;
  c.style.width = Math.round(o.w * k) + 'px'; c.style.height = Math.round(o.h * k) + 'px';
  c.width = Math.round(o.w * k * dpr); c.height = Math.round(o.h * k * dpr);
  const ctx = c.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height);
  paint(canvasPainter(ctx, k * dpr), o, 0, 0);
  store.set('boxLabel', o);
}

async function makePdf(){
  const o = read(); store.set('boxLabel', o);
  const go = $('bmGo'); go.disabled = true;
  try { await loadPdf(); } catch (e){ go.disabled = false; toast(t('bmFail')); return; }
  const { jsPDF } = window.jspdf;
  let doc, x0, y0;
  if (o.page === 'exact'){
    doc = new jsPDF({ orientation: o.w > o.h ? 'landscape' : 'portrait', unit: 'mm', format: [o.w, o.h] }); x0 = 0; y0 = 0;
  } else {
    const land = o.w > 190 && o.h <= 190, PW = land ? 297 : 210, PH = land ? 210 : 297;
    doc = new jsPDF({ orientation: land ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
    x0 = Math.max(5, (PW - o.w) / 2); y0 = 22;
    // traits de coupe aux quatre coins, à 2 mm du bord de la carte
    doc.setDrawColor('#000000'); doc.setLineWidth(.2); doc.setLineDashPattern([], 0);
    for (const [cx, cy, sx, sy] of [[x0, y0, -1, -1], [x0 + o.w, y0, 1, -1], [x0, y0 + o.h, -1, 1], [x0 + o.w, y0 + o.h, 1, 1]]){
      doc.line(cx + sx * 2, cy, cx + sx * 8, cy); doc.line(cx, cy + sy * 2, cx, cy + sy * 8);
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor('#1A1A1A');
    doc.text(lat(t('bmBtn') + ' · ' + box.name), x0, 12);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor('#5B6B78');
    doc.text(lat(t('bmPdfNote', { w: o.w, h: o.h })), x0, 17);
  }
  paint(pdfPainter(doc), o, x0, y0);
  if (o.page !== 'exact'){ doc.setDrawColor('#9AA4AE'); doc.setLineWidth(.1); doc.setLineDashPattern([1, 1], 0); doc.rect(x0, y0, o.w, o.h, 'S'); }
  const name = 'boxlabel_' + String(box.name || 'box').replace(/[^\w.-]+/g, '_') + '_' + o.w + 'x' + o.h + 'mm.pdf';
  await giveFile(doc.output('blob'), name);
  go.disabled = false; $('bmDlg').close();
  if (window.Sync && Sync.log) Sync.log('boxlabel', box.name, { size: o.w + 'x' + o.h, design: o.design });
}

async function open(b){
  box = b; vials = (await DB.all()).filter(r => r.box === b.id && r.pos && r.status !== 'consumed');
  if (typeof loadFluoros === 'function') await loadFluoros().catch(() => {});
  const o = cfg(), sel = $('bmDesign');
  if (!sel.options.length) for (const k of DESIGNS){ const x = document.createElement('option'); x.value = k; x.dataset.i18n = 'bmD_' + k; x.textContent = t('bmD_' + k); sel.appendChild(x); }
  else for (const x of sel.options) x.textContent = t('bmD_' + x.value);
  $('bmW').value = o.w; $('bmH').value = o.h; sel.value = DESIGNS.includes(o.design) ? o.design : DEF.design;
  $('bmHeader').checked = o.header; $('bmCoords').checked = o.coords; $('bmEmpty').checked = o.empty; $('bmPage').value = o.page;
  $('bmName').textContent = b.name + ' · ' + vials.length + ' / ' + Boxes.slotsOf(b.layout).length;
  $('bmDlg').showModal(); requestAnimationFrame(preview);
}
for (const id of ['bmW', 'bmH', 'bmDesign', 'bmHeader', 'bmCoords', 'bmEmpty', 'bmPage']) $(id).addEventListener(id === 'bmW' || id === 'bmH' ? 'input' : 'change', () => { if (box) preview(); });
$('bmReset').onclick = () => { $('bmW').value = DEF.w; $('bmH').value = DEF.h; preview(); };
$('bmGo').onclick = makePdf;
$('bmCancel').onclick = () => $('bmDlg').close();
window.BoxLabel = { open };
})();
