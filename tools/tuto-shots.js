// Captures du tutoriel (v1.55) : Edge sans fenêtre piloté par le protocole DevTools, profil jetable, données de test.
// Lancer le serveur (node serve.js) puis : node tools/tuto-shots.js [all|pc|phone|scan]  → images dans tuto/
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = path.join(__dirname, '..', 'tuto') + '/';
const PROF = path.join(require('os').tmpdir(), 'abscanner-tuto-edge'), PORT = 9333, BASE = 'http://localhost:8080/';
const ONLY = process.argv[2] || "all"; if (ONLY === "all") fs.rmSync(PROF, { recursive: true, force: true });
const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROF, '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, seq = 0; const pend = {};
const send = (method, params = {}) => new Promise((ok, ko) => { const id = ++seq; pend[id] = { ok, ko }; ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
async function view(w, h, dsf, mobile){ await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dsf, mobile }); }
async function go(url){ await send('Page.navigate', { url: BASE + url }); await sleep(2500); }
async function shot(name, clip){ const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86, ...(clip ? { clip: { ...clip, scale: 1 } } : {}), captureBeyondViewport: false }); fs.writeFileSync(OUT + name, Buffer.from(r.data, 'base64')); console.log('saved', name); }

const SEED = String.raw`(async () => {
  if ($('lgUser') && $('lgOffline') && $('lgOffline').offsetParent){ $('lgUser').value = 'demo'; $('lgOffline').click(); await new Promise(r => setTimeout(r, 600)); }
  if ((await DB.allRaw()).length) return 'already';
  const N = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), sig = f => [f.cat, f.marker, f.fluor, f.clone, f.maker].map(N).join('|');
  store.set('rooms', [{ name: '2.21 Lung Lab' }, { name: '2.24 GC Lab' }]);
  store.set('boxes', [{ id: 'TB1', name: 'Box 1', room: '2.21 Lung Lab', layout: { rows: 9, cols: 9, merges: [], preset: '9 × 9' }, created: Date.now() },
    { id: 'TB2', name: 'Box 2', room: '2.21 Lung Lab', layout: { rows: 9, cols: 9, merges: [], preset: '9 × 9' }, created: Date.now() },
    { id: 'TB3', name: 'Cold box', room: '2.24 GC Lab', layout: { rows: 9, cols: 9, merges: [], preset: '9 × 9' }, created: Date.now() }]);
  const sure = { reactivity: 'sure', marker: 'sure', fluor: 'sure', clone: 'sure', cat: 'sure', lot: 'sure', maker: 'sure', exp: 'sure' };
  const V = [['CD4','BV421','GK1.5','100443','BioLegend'],['CD8a','BV510','53-6.7','100752','BioLegend'],['CD3e','FITC','145-2C11','553061','BD'],['CD19','PE','6D5','115508','BioLegend'],
   ['B220','PE-Cy7','RA3-6B2','103222','BioLegend'],['CD11b','APC','M1/70','101212','BioLegend'],['Ly-6G','Alexa Fluor 700','1A8','127622','BioLegend'],['F4/80','PE-Dazzle 594','BM8','123146','BioLegend'],
   ['CD45','BUV395','30-F11','564279','BD'],['MHC II','eFluor 450','M5/114.15.2','48-5321-82','Thermo Fisher'],['CD44','APC-Cy7','IM7','103028','BioLegend'],['CD62L','BV605','MEL-14','104438','BioLegend'],
   ['Foxp3','PE','FJK-16s','12-5773-82','Thermo Fisher'],['NK1.1','BV711','PK136','108745','BioLegend'],['TCRβ','PerCP-Cy5.5','H57-597','109228','BioLegend'],['CD25','BV650','PC61','102038','BioLegend'],
   ['CD69','PE-Cy5','H1.2F3','104510','BioLegend'],['Ki-67','BV786','SolA15','417-5698-82','Thermo Fisher'],['CD11c','BV785','N418','117336','BioLegend'],['Ly-6C','FITC','HK1.4','128006','BioLegend']];
  const pos = ['A1','A2','A3','A4','A5','A6','A7','A8','A9','B1','B2','B3','B4','B5','B6','B7','B8','B9','C1','C2'];
  const blob = await (await fetch('docs/etiquette_bord_a_bord.png')).blob();
  let k = 0;
  for (const [marker, fluor, clone, cat, maker] of V){
    const f = { reactivity: 'Mouse', marker, fluor, clone, cat, lot: String(1000000 + k * 7919), maker, exp: '2027-0' + (1 + k % 9) + '-30' };
    const ok = k % 4 !== 3;
    await DB.add({ date: Date.now() - (30 - k) * 3600e3, read: true, blob, fields: f, auto: { ...f }, conf: { ...sure }, box: 'TB1', boxName: 'Box 1', pos: pos[k], checked: k % 5 === 0,
      verify: { state: 'confirmed', exact: ok, sig: sig(f), at: Date.now(), ver: 6, ref: { rrid: 'AB_' + (2560000 + k * 37), name: maker + ' anti-mouse ' + marker + ' ' + fluor, vendor: maker, cat, target: marker, conj: fluor, clone }, m: { marker: true, fluor: ok, cat: true, clone: true } } });
    k++;
  }
  const f = { reactivity: 'Mouse', marker: 'Siglec-F', fluor: 'Alexa Fluor 647', clone: 'E50-2440', cat: '562680', lot: '6089689', maker: 'BD', exp: '2020-04-30' };
  await DB.add({ date: Date.now(), read: true, blob, fields: f, auto: { ...f }, conf: { ...sure, lot: 'unsure' }, box: 'TB1', boxName: 'Box 1', pos: 'C3', sig1: 1,
    verify: { state: 'confirmed', exact: true, sig: sig(f), at: Date.now(), ver: 6, ref: { rrid: 'AB_2737836', name: 'BD Alexa Fluor 647 Rat Anti-Mouse Siglec-F', vendor: 'BD Biosciences', cat: '562680', target: 'Siglec-F', conj: 'Alexa Fluor 647', clone: 'E50-2440' }, m: { marker: true, fluor: true, cat: true, clone: true } } });
  return 'seeded';
})()`;
const W = ms => 'new Promise(r => setTimeout(r, ' + ms + '))';
const openInv = tab => `(async () => { closeSheets(); openSheet('sheetRegister'); await ${W(400)}; Inventory.home && Inventory.home(); document.querySelector('[data-tab=${tab}]').click(); await ${W(900)}; return 1; })()`;
const openBox = `(async () => { document.querySelector('[data-tab=boxes]').click(); await ${W(500)}; const b = [...document.querySelectorAll('#regList *')].filter(x => x.children.length < 6 && /Box 1/.test(x.textContent)).pop(); b.click(); await ${W(1000)}; return 1; })()`;
const openSig = `(async () => { const r = (await DB.allRaw()).find(x => x.fields && x.fields.marker === 'Siglec-F'); openScan(r, thumbUrl(r)); await ${W(1500)}; $('viewDlg').scrollTop = 0; return 1; })()`;
const openLabel = `(async () => { BoxLabel.open(store.get('boxes', []).find(b => b.id === 'TB1')); await ${W(1200)}; return 1; })()`;
const closeDlg = `(async () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); await ${W(300)}; return 1; })()`;
const rect = sel => `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`;

(async () => {
  let info; for (let i = 0; i < 40; i++){ try { info = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); if (info.length) break; } catch (e){} await sleep(250); }
  const page = info.find(t => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]){ (d.error ? pend[d.id].ko : pend[d.id].ok)(d.error || d.result); delete pend[d.id]; } };
  await send('Page.enable'); await send('Runtime.enable');

  if (ONLY === "all" || ONLY === "pc"){
  await view(1280, 800, 1, false);
  await go('?device=computer');
  console.log(await ev(SEED));
  await go('?device=computer');
  await ev(openInv('scans')); await shot('pc_inventory.jpg');
  await ev(openBox); await shot('pc_box.jpg');
  await ev(openSig); await shot('pc_review.jpg');
  await ev(closeDlg); await ev(openLabel); await shot('pc_label.jpg');
  await ev(closeDlg);

  }
  if (ONLY === "all" || ONLY === "phone"){
  await view(390, 844, 2, true);
  await go('?device=phone');
  await ev(openInv('scans')); await shot('ph_inventory.jpg', { x: 0, y: 0, width: 390, height: 700 });
  await ev(openBox);
  await ev(`(async () => { document.querySelector('.boxview').scrollIntoView(); await ${W(300)}; return 1; })()`);
  const bv = await ev(rect('.boxview')); await shot('ph_box.jpg', { x: 0, y: Math.max(0, bv.y), width: 390, height: Math.min(560, 844 - Math.max(0, bv.y)) });
  await ev(openSig); const dl = await ev(rect('#viewDlg')); await shot('ph_review.jpg', { x: dl.x, y: dl.y, width: dl.width, height: Math.min(640, dl.height) });
  await ev(closeDlg); await ev(openLabel); const ld = await ev(rect('dialog[open]')); await shot('ph_label.jpg', { x: ld.x, y: ld.y, width: ld.width, height: Math.min(520, ld.height) });
  await ev(closeDlg);

  }
  if (ONLY === "all" || ONLY === "scan"){
  await view(844, 390, 2, true);
  console.log('scan: nav'); await go('?device=phone&video=test/fiole_siglec-f.mp4&roi=0.4792,0.2778,0.0307,0.2917');
  await ev(`(async () => { closeSheets(); $('btnStart').click(); await ${W(3000)}; return document.body.className; })()`);
  console.log('scan: started'); await shot('ph_frame.jpg');
  await ev(`(async () => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && /^batch scan$/i.test(x.textContent.trim())); b.click(); await ${W(12000)}; return 1; })()`);
  await shot('ph_scan.jpg');
  }

  ws.close(); edge.kill(); process.exit(0);
})().catch(e => { console.error('ERR', e.message || e); edge.kill(); process.exit(1); });
