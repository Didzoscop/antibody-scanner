// Captures du tutoriel (v1.55) : Edge sans fenêtre piloté par le protocole DevTools, profil jetable, données de test.
// Lancer le serveur (node serve.js) puis : node tools/tuto-shots.js  → tuto/pc_box.jpg, pc_review.jpg, pc_label.jpg (1280 × 800)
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
    { id: 'TB4', name: 'New box', room: '2.24 GC Lab', layout: { rows: 9, cols: 9, merges: [], preset: '9 × 9' }, created: Date.now() },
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
  const all = await DB.allRaw(), key = m => Inventory.keyOf(all.find(r => r.fields.marker === m));
  store.set('reminders', { [key('CD4')]: { threshold: 0, label: 'CD4 · BV421' }, [key('CD19')]: { threshold: 1, label: 'CD19 · PE' }, [key('Foxp3')]: { threshold: 3, label: 'Foxp3 · PE' } });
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
  await view(1440, 860, 1, false);
  await go('?device=computer');
  console.log(await ev(SEED));
  await go('?device=computer');
  await ev(openInv('scans')); // pc_inventory.jpg : capture de l'utilisateur (vraies fioles), pas refaite ici
  await view(1920, 960, 1, false); await ev(openBox); await ev(`(async () => { dispatchEvent(new Event('resize')); await ${W(800)}; return 1; })()`); await shot('pc_box.jpg'); await view(1440, 860, 1, false);
  await ev(`(async () => { closeSheets(); openSheet('sheetRegister'); await ${W(300)}; await Fill.open('TB4'); await ${W(700)};
    const pick = (side, pos) => document.querySelector('#' + side + ' [data-pos="' + pos + '"]');
    for (const [a, b] of [['A1', 'A1'], ['A2', 'A2'], ['B3', 'A3'], ['B1', 'A4']]){ const x = pick('flSrcGrid', a), y = pick('flNewGrid', b); if (x && y){ x.click(); await ${W(200)}; y.click(); await ${W(250)}; } }
    return 1; })()`); await shot('pc_fill.jpg');
  await ev(`(async () => { $('fillPage').classList.remove('open'); $('btnBell').click(); await ${W(800)}; return 1; })()`); await shot('pc_reminders.jpg', { x: 0, y: 0, width: 1440, height: 290 });
  await ev(`(async () => { $('remPage').classList.remove('open'); closeSheets(); openSheet('sheetRegister'); await ${W(400)}; return 1; })()`);
  // Citations : une liste de 6 anticorps de Box 1, puis la citation générée (format article)
  await ev(`(async () => { const rs = (await DB.all()).filter(r => r.box === 'TB1' && r.verify).slice(0, 6);
    store.set('citations', [{ id: 'TC1', name: 'Lung ILC2 panel (paper 2026)', date: Date.now() - 864e5, by: 'demo', ids: rs.map(r => r.uid) }]);
    document.querySelector('[data-tab=cite]').click(); await ${W(400)};
    const row = document.querySelector('#regList .rrow'); if (row) row.click(); await ${W(700)}; return rs.length; })()`);

  await ev(`(async () => { $('btnCite').click(); await ${W(900)}; return 1; })()`); await shot('pc_citegen.jpg');
  await ev(closeDlg);
  await ev(openSig); await shot('pc_review.jpg');
  await ev(closeDlg); await ev(openLabel); await shot('pc_label.jpg');
  await ev(closeDlg);
  }

  ws.close(); edge.kill(); process.exit(0);
})().catch(e => { console.error('ERR', e.message || e); edge.kill(); process.exit(1); });
