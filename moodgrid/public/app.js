'use strict';
/* Moodgrid — interfaz. Sin dependencias. */

const $ = (s) => document.querySelector(s);

/* ---------------- Formatos ---------------- */
// w,h = píxeles en horizontal a resolución normal · pt = tamaño de página PDF en puntos
const PRESETS = {
  '16:9': { label: '16:9 (pantalla, slides · vertical = 9:16)', w: 1920, h: 1080, pt: [960, 540] },
  '4:3': { label: '4:3', w: 1600, h: 1200, pt: [800, 600] },
  '3:2': { label: '3:2 (foto)', w: 1800, h: 1200, pt: [900, 600] },
  '5:4': { label: 'Instagram 4:5 (vertical)', w: 1350, h: 1080, pt: [675, 540], defaultOrient: 'v' },
  '1:1': { label: '1:1 (cuadrado)', w: 1600, h: 1600, pt: [800, 800], square: true },
  A4: { label: 'A4', w: 1754, h: 1240, pt: [841.89, 595.28] },
  A3: { label: 'A3', w: 2480, h: 1754, pt: [1190.55, 841.89] },
  A5: { label: 'A5', w: 1240, h: 874, pt: [595.28, 419.53] },
  LETTER: { label: 'Carta (Letter)', w: 1650, h: 1275, pt: [792, 612] },
  custom: { label: 'Personalizado…' },
};

const DEFAULTS = {
  preset: '16:9', orient: 'h', cw: 1920, ch: 1080,
  mode: 'rows', fill: true, auto: true, cols: 4, rows: 3, perPage: 0, fit: 'cover',
  gap: 1.5, margin: 3, radius: 1.5, bg: '#ffffff', quality: 1,
};

const state = Object.assign({}, DEFAULTS, loadSettings(), { pins: [], page: 0, title: 'moodgrid' });

function loadSettings() {
  try { return JSON.parse(localStorage.getItem('moodgrid.settings') || '{}'); } catch { return {}; }
}
function saveSettings() {
  try {
    const o = {};
    for (const k of Object.keys(DEFAULTS)) o[k] = state[k];
    localStorage.setItem('moodgrid.settings', JSON.stringify(o));
  } catch { /* sin almacenamiento */ }
}

/* ---------------- Tamaño de página ---------------- */
function pageSize() {
  const p = PRESETS[state.preset] || PRESETS['16:9'];
  if (state.preset === 'custom') {
    const W = Math.max(200, +state.cw || 1920), H = Math.max(200, +state.ch || 1080);
    return { W, H, ptW: W * 0.5, ptH: H * 0.5 };
  }
  let W = p.w, H = p.h, ptW = p.pt[0], ptH = p.pt[1];
  if (state.orient === 'v' && !p.square) { [W, H] = [H, W]; [ptW, ptH] = [ptH, ptW]; }
  return { W, H, ptW, ptH };
}

const active = () => state.pins.filter((p) => !p.off);

/* ================================================================== */
/* MOTOR DE LAYOUT                                                     */
/* Cada función recibe proporciones (ancho/alto) y devuelve rectángulos */
/* en un área Wc × Hc (sin margen).                                    */
/* ================================================================== */
const DEMO_AR = [0.7, 1, 0.75, 1.4, 0.66, 1.2, 0.8, 1.5, 0.7, 0.9];
const arOf = (p) => (p ? Math.min(3.5, Math.max(0.3, p.ar || 0.75)) : 0.8);

/* Reparte n imágenes en k filas consecutivas equilibrando la suma de proporciones */
function partitionRows(ar, k) {
  const n = ar.length, S = [0];
  for (let i = 0; i < n; i++) S.push(S[i] + ar[i]);
  const T = S[n] / k, INF = 1e18;
  const dp = Array.from({ length: k + 1 }, () => new Float64Array(n + 1).fill(INF));
  const cut = Array.from({ length: k + 1 }, () => new Int32Array(n + 1));
  dp[0][0] = 0;
  for (let j = 1; j <= k; j++) {
    for (let i = j; i <= n - (k - j); i++) {
      for (let l = j - 1; l < i; l++) {
        if (dp[j - 1][l] >= INF) continue;
        const d = S[i] - S[l] - T, c = dp[j - 1][l] + d * d;
        if (c < dp[j][i]) { dp[j][i] = c; cut[j][i] = l; }
      }
    }
  }
  const out = [];
  let i = n;
  for (let j = k; j >= 1; j--) { const l = cut[j][i]; out.unshift([l, i]); i = l; }
  return out;
}

/* Filas justificadas: cada fila ocupa todo el ancho; la altura de cada fila se adapta */
function layoutRows(ar, Wc, Hc, g, fill) {
  const n = ar.length;
  if (!n) return [];
  const A = ar.reduce((a, b) => a + b, 0);
  const k0 = Math.max(1, Math.round(Math.sqrt((A * Hc) / Wc)));
  const ks = [];
  if (n <= 12) for (let k = 1; k <= n; k++) ks.push(k);
  else for (let k = Math.max(1, k0 - 2); k <= Math.min(n, k0 + 2); k++) ks.push(k);

  let best = null;
  for (const k of ks) {
    const rows = partitionRows(ar, k).map(([l, r]) => {
      let s = 0;
      for (let i = l; i < r; i++) s += ar[i];
      return { l, r, h: (Wc - g * (r - l - 1)) / s };
    });
    const sumH = rows.reduce((a, b) => a + b.h, 0);
    const Ht = sumH + g * (k - 1);
    const f = (Hc - g * (k - 1)) / sumH;
    const cost = fill ? Math.abs(Math.log(f)) : Math.abs(Math.log(Ht / Hc));
    if (!best || cost < best.cost) best = { cost, rows, Ht, f, k };
  }
  const { rows, Ht, f } = best;
  const rects = [];
  let y = 0;
  for (const row of rows) {
    const rh = fill ? row.h * f : row.h;
    let x = 0;
    for (let i = row.l; i < row.r; i++) {
      const w = ar[i] * row.h;
      rects.push({ i, x, y, w, h: rh });
      x += w + g;
    }
    y += rh + g;
  }
  if (!fill) fitCentered(rects, Wc, Hc, Wc, Ht);
  return rects;
}

/* Columnas tipo masonry; con "fill" cada columna se estira para llegar al borde inferior */
function layoutCols(ar, Wc, Hc, g, fill, C0) {
  const n = ar.length;
  if (!n) return { rects: [], C: 1 };
  const build = (C) => {
    const wc = (Wc - g * (C - 1)) / C;
    const cols = Array.from({ length: C }, () => ({ items: [], h: 0 }));
    ar.forEach((a, i) => {
      let b = 0;
      for (let c = 1; c < C; c++) if (cols[c].h < cols[b].h - 1e-6) b = c;
      cols[b].items.push(i);
      cols[b].h += wc / a + g;
    });
    let cost = 0, maxH = 0;
    for (const col of cols) {
      const nat = col.h - g;
      maxH = Math.max(maxH, nat);
      if (!col.items.length) { cost += 9; continue; }
      const f = (Hc - g * (col.items.length - 1)) / (nat - g * (col.items.length - 1));
      cost += fill ? Math.log(f) ** 2 : 0;
    }
    if (!fill) cost = Math.abs(Math.log(maxH / Hc));
    return { C, wc, cols, cost, maxH };
  };
  let best;
  if (C0) best = build(Math.max(1, Math.min(C0, n)));
  else for (let C = 1; C <= Math.min(n, 12); C++) { const b = build(C); if (!best || b.cost < best.cost) best = b; }

  const rects = [];
  best.cols.forEach((col, ci) => {
    const nat = col.items.reduce((a, i) => a + best.wc / ar[i], 0);
    const f = fill && col.items.length ? (Hc - g * (col.items.length - 1)) / nat : 1;
    let y = 0;
    for (const i of col.items) {
      const h = (best.wc / ar[i]) * f;
      rects.push({ i, x: ci * (best.wc + g), y, w: best.wc, h });
      y += h + g;
    }
  });
  if (!fill) fitCentered(rects, Wc, Hc, Wc, best.maxH);
  return { rects, C: best.C };
}

/* Escala (solo hacia abajo) y centra el conjunto dentro del área */
function fitCentered(rects, Wc, Hc, Wn, Hn) {
  const sc = Math.min(1, Hc / Hn, Wc / Wn);
  const ox = (Wc - Wn * sc) / 2, oy = (Hc - Hn * sc) / 2;
  for (const r of rects) { r.x = r.x * sc + ox; r.y = r.y * sc + oy; r.w *= sc; r.h *= sc; }
}

/* Cuadrícula uniforme */
function bestGrid(n, W, H) {
  if (n <= 0) return { c: 1, r: 1 };
  let best = null;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const score = Math.abs(Math.log((W / c) / (H / r) / 0.8)) + ((c * r - n) / n) * 1.2;
    if (!best || score < best.s) best = { c, r, s: score };
  }
  return best;
}

/* Layout completo de una página (coordenadas en px base de la página) */
function pageLayout(pageIdx) {
  const { W, H } = pageSize();
  const list = active();
  const demo = list.length === 0;
  const short = Math.min(W, H);
  const m = (state.margin / 100) * short, g = (state.gap / 100) * short;
  const Wc = W - 2 * m, Hc = H - 2 * m;
  const mode = state.mode;

  let c = 0, r = 0, per;
  if (mode === 'grid') {
    const n = list.length || 8;
    if (state.auto) ({ c, r } = bestGrid(n, W, H));
    else { c = Math.max(1, +state.cols | 0); r = Math.max(1, +state.rows | 0); }
    per = c * r;
  } else {
    per = state.perPage > 0 ? +state.perPage : list.length || DEMO_AR.length;
  }
  const pages = Math.max(1, Math.ceil(list.length / per));
  const idx = Math.min(Math.max(0, pageIdx), pages - 1);
  const items = demo ? DEMO_AR.slice(0, Math.min(per, DEMO_AR.length)).map(() => null) : list.slice(idx * per, (idx + 1) * per);

  let rects = [];
  if (mode === 'grid') {
    const cw = (Wc - g * (c - 1)) / c, ch = (Hc - g * (r - 1)) / r;
    rects = items.map((_, i) => ({ i, x: (i % c) * (cw + g), y: Math.floor(i / c) * (ch + g), w: cw, h: ch, fit: state.fit }));
  } else {
    const ar = items.map((p, i) => (demo ? DEMO_AR[i] : arOf(p)));
    if (mode === 'rows') {
      rects = layoutRows(ar, Wc, Hc, g, state.fill);
    } else {
      const res = layoutCols(ar, Wc, Hc, g, state.fill, state.auto ? 0 : +state.cols | 0);
      rects = res.rects;
      c = res.C;
    }
    rects.forEach((q) => (q.fit = 'cover'));
  }
  rects.forEach((q) => { q.x += m; q.y += m; q.p = items[q.i]; });
  return { W, H, m, g, pages, page: idx, per, n: list.length, rects, c, r, mode };
}

/* ---------------- Carga de imágenes ---------------- */
const thumbCache = new Map();
const srcOf = (p, url) => (p.local ? url : '/api/img?u=' + encodeURIComponent(url));

function loadImg(src) {
  return new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}
function getThumb(p) {
  if (!thumbCache.has(p.id)) {
    thumbCache.set(p.id, loadImg(srcOf(p, p.img)).then((im) => {
      if (im && im.naturalWidth) p.ar = im.naturalWidth / im.naturalHeight;
      else if (!p.ar) p.ar = 0.75;
      return im;
    }));
  }
  return thumbCache.get(p.id);
}
async function getHQ(p) {
  // Originales: no se guardan en caché para no agotar la memoria
  if (p.orig && p.orig !== p.img) {
    const im = await loadImg(srcOf(p, p.orig));
    if (im) return im;
  }
  return getThumb(p);
}

let lastMsg = ['', ''];
async function preload() {
  const q = state.pins.filter((p) => !thumbCache.has(p.id));
  const total = q.length;
  if (!total) return;
  let done = 0;
  const worker = async () => {
    while (q.length) {
      await getThumb(q.shift());
      done++;
      if (done % 5 === 0 || done === total) { setStatus(`Cargando imágenes ${done}/${total}…`); scheduleRender(); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  setStatus(...lastMsg);
  scheduleRender();
}

/* ---------------- Dibujo ---------------- */
function roundedPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (r > 0 && ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function drawCell(ctx, img, x, y, w, h, fit, rad) {
  ctx.save();
  if (!img) {
    roundedPath(ctx, x, y, w, h, Math.min(rad, w / 2, h / 2));
    ctx.fillStyle = 'rgba(128,128,128,.22)';
    ctx.fill();
    ctx.restore();
    return;
  }
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (fit === 'contain') {
    const sc = Math.min(w / iw, h / ih);
    const dw = iw * sc, dh = ih * sc, dx = x + (w - dw) / 2, dy = y + (h - dh) / 2;
    roundedPath(ctx, dx, dy, dw, dh, Math.min(rad, dw / 2, dh / 2));
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
  } else {
    roundedPath(ctx, x, y, w, h, Math.min(rad, w / 2, h / 2));
    ctx.clip();
    const sc = Math.max(w / iw, h / ih);
    const sw = w / sc, sh = h / sc;
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) * 0.35, sw, sh, x, y, w, h);
  }
  ctx.restore();
}

/**
 * Dibuja una página en `cv` con ancho `tw` px.
 * mode 'export' usa imágenes originales cuando la celda es grande.
 * Devuelve el layout, o null si quedó obsoleta (isStale) antes de pintar.
 */
async function drawPage(cv, pageIdx, tw, mode, isStale) {
  const L = pageLayout(pageIdx);
  const s = tw / L.W;
  const outW = Math.round(L.W * s), outH = Math.round(L.H * s);
  const short = Math.min(L.W, L.H);
  const rad = (state.radius / 100) * short * s;

  const imgs = await Promise.all(L.rects.map((q) => {
    if (!q.p) return null;
    const hq = mode === 'export' && (+state.quality > 1 || q.w * s > 640);
    return hq ? getHQ(q.p) : getThumb(q.p);
  }));
  if (isStale && isStale()) return null;

  cv.width = outW;
  cv.height = outH;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = state.bg;
  ctx.fillRect(0, 0, outW, outH);
  L.rects.forEach((q, i) => drawCell(ctx, imgs[i], q.x * s, q.y * s, q.w * s, q.h * s, q.fit, rad));
  return L;
}

/* ---------------- Vista previa ---------------- */
const cv = $('#cv'), stage = $('#stage');
let token = 0, pending = false, view = null, sel = null;

function scheduleRender() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; renderPreview(); });
}

async function renderPreview() {
  const t = ++token;
  const { W, H } = pageSize();
  const box = stage.getBoundingClientRect();
  const sc = Math.min((box.width - 32) / W, (box.height - 32) / H);
  const cssW = Math.max(60, W * sc), cssH = (H / W) * cssW;
  const dpr = window.devicePixelRatio || 1;
  const L = await drawPage(cv, state.page, Math.round(cssW * dpr), 'preview', () => t !== token);
  if (!L) return;
  state.page = L.page;
  cv.style.width = cssW + 'px';
  cv.style.height = cssH + 'px';
  view = { L, cssW, cssH };
  updateInfo(L);
  updateSel();
}

const MODE_TXT = { rows: 'filas adaptables', cols: 'columnas', grid: 'cuadrícula' };
function updateInfo(L) {
  const q = +state.quality;
  $('#pageLbl').textContent = `Página ${L.page + 1} / ${L.pages}`;
  $('#prev').disabled = L.page <= 0;
  $('#next').disabled = L.page >= L.pages - 1;
  $('#dlZip').hidden = L.pages < 2;
  $('#dlJpg').textContent = L.pages > 1 ? 'Descargar JPG (esta página)' : 'Descargar JPG';
  const dims = L.mode === 'grid' ? ` · ${L.c}×${L.r}` : L.mode === 'cols' ? ` · ${L.c} col.` : '';
  $('#info').textContent = `${L.n} pines · ${MODE_TXT[L.mode]}${dims} · ${L.W * q}×${L.H * q}px`;
  $('#count').textContent = `${L.n}/${state.pins.length}`;
  $('#empty').hidden = state.pins.length > 0;
}

/* ---------------- Selección y arrastre sobre la vista previa ---------------- */
const selBox = $('#selBox');

function updateSel() {
  const q = view && sel && view.L.rects.find((r) => r.p === sel);
  if (!q || sel.off) { selBox.hidden = true; return; }
  const cr = cv.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  const k = view.cssW / view.L.W;
  selBox.hidden = false;
  selBox.style.left = cr.left - sr.left + q.x * k + 'px';
  selBox.style.top = cr.top - sr.top + q.y * k + 'px';
  selBox.style.width = q.w * k + 'px';
  selBox.style.height = q.h * k + 'px';
}

function hitTest(e) {
  if (!view) return null;
  const cr = cv.getBoundingClientRect();
  const x = ((e.clientX - cr.left) / cr.width) * view.L.W, y = ((e.clientY - cr.top) / cr.height) * view.L.H;
  return view.L.rects.find((q) => q.p && x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h) || null;
}

let drag = null, ghost = null;

function movePin(pin, beforePin) {
  const from = state.pins.indexOf(pin), to = state.pins.indexOf(beforePin);
  if (from < 0 || to < 0 || from === to) return false;
  state.pins.splice(from, 1);
  state.pins.splice(to, 0, pin);
  return true;
}

cv.addEventListener('pointerdown', (e) => {
  const hit = hitTest(e);
  if (!hit) { sel = null; updateSel(); return; }
  cv.setPointerCapture(e.pointerId);
  drag = { p: hit.p, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, active: false };
});

cv.addEventListener('pointermove', (e) => {
  if (!drag) { cv.style.cursor = hitTest(e) ? 'grab' : 'default'; return; }
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
    drag.active = true;
    sel = null;
    selBox.hidden = true;
    cv.classList.add('grabbing');
    ghost = document.createElement('div');
    ghost.id = 'ghost';
    const r = view.L.rects.find((q) => q.p === drag.p);
    ghost.style.width = Math.max(50, Math.min(140, (r ? r.w : 100) * (view.cssW / view.L.W))) + 'px';
    ghost.style.aspectRatio = String(arOf(drag.p));
    ghost.style.backgroundImage = `url("${srcOf(drag.p, drag.p.img)}")`;
    document.body.appendChild(ghost);
  }
  ghost.style.left = e.clientX + 'px';
  ghost.style.top = e.clientY + 'px';
  // Reflujo en vivo: al pasar sobre otro pin, el arrastrado ocupa su lugar y la grilla se reacomoda.
  if (Math.hypot(e.clientX - drag.lx, e.clientY - drag.ly) < 10) return;
  const hit = hitTest(e);
  if (hit && hit.p !== drag.p && movePin(drag.p, hit.p)) {
    drag.lx = e.clientX; drag.ly = e.clientY;
    renderTray();
    scheduleRender();
  }
});

function endDrag(e) {
  if (!drag) return;
  const wasActive = drag.active;
  if (!wasActive) { sel = sel === drag.p ? null : drag.p; updateSel(); }
  if (ghost) ghost.remove();
  ghost = null;
  cv.classList.remove('grabbing');
  drag = null;
  if (wasActive) renderTray();
}
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);

function removeSelected() {
  if (!sel) return;
  sel.off = true;
  sel = null;
  refresh();
}
$('#selDel').onclick = removeSelected;
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
    e.preventDefault();
    removeSelected();
  }
});

/* ---------------- Exportación ---------------- */
const fileBase = () =>
  (state.title || 'moodgrid').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'moodgrid';

function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function pageBlob(idx) {
  const { W } = pageSize();
  const c = document.createElement('canvas');
  await drawPage(c, idx, W * +state.quality, 'export');
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.93));
  const out = { blob, w: c.width, h: c.height };
  c.width = c.height = 1; // libera memoria
  return out;
}

let busy = false;
async function withBusy(btn, fn) {
  if (busy) return;
  busy = true;
  const old = btn.textContent;
  document.querySelectorAll('.actions .btn').forEach((b) => (b.disabled = true));
  try { await fn((txt) => (btn.textContent = txt)); }
  catch (e) { console.error(e); setStatus('No se pudo exportar: ' + e.message, 'err'); }
  finally {
    busy = false;
    btn.textContent = old;
    document.querySelectorAll('.actions .btn').forEach((b) => (b.disabled = false));
  }
}

$('#dlJpg').onclick = (e) => withBusy(e.target, async (say) => {
  say('Generando…');
  const L = pageLayout(state.page);
  const { blob } = await pageBlob(L.page);
  save(blob, L.pages > 1 ? `${fileBase()}-${L.page + 1}.jpg` : `${fileBase()}.jpg`);
});

$('#dlZip').onclick = (e) => withBusy(e.target, async (say) => {
  const L = pageLayout(0), files = [];
  for (let i = 0; i < L.pages; i++) {
    say(`Generando ${i + 1}/${L.pages}…`);
    const { blob } = await pageBlob(i);
    files.push({ name: `${fileBase()}-${i + 1}.jpg`, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  save(makeZip(files), `${fileBase()}.zip`);
});

$('#dlPdf').onclick = (e) => withBusy(e.target, async (say) => {
  const L = pageLayout(0), { ptW, ptH } = pageSize(), pages = [];
  for (let i = 0; i < L.pages; i++) {
    say(`Generando ${i + 1}/${L.pages}…`);
    const { blob, w, h } = await pageBlob(i);
    pages.push({ jpg: new Uint8Array(await blob.arrayBuffer()), w, h, ptW, ptH });
  }
  save(makePDF(pages), `${fileBase()}.pdf`);
});

/* --- PDF mínimo: una imagen JPEG por página --- */
function makePDF(pages) {
  const enc = new TextEncoder();
  const chunks = [], offsets = [];
  let len = 0;
  const push = (x) => { const u = typeof x === 'string' ? enc.encode(x) : x; chunks.push(u); len += u.length; };
  const num = (v) => (Math.round(v * 100) / 100).toString();
  const obj = (id, body) => { offsets[id] = len; push(`${id} 0 obj\n${body}\nendobj\n`); };

  push('%PDF-1.4\n%âãÏÓ\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const pid = 3 + 3 * i, cid = pid + 1, iid = pid + 2;
    obj(pid, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.ptW)} ${num(p.ptH)}] /Resources << /XObject << /Im0 ${iid} 0 R >> >> /Contents ${cid} 0 R >>`);
    const content = `q ${num(p.ptW)} 0 0 ${num(p.ptH)} 0 0 cm /Im0 Do Q`;
    obj(cid, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    offsets[iid] = len;
    push(`${iid} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`);
    push(p.jpg);
    push('\nendstream\nendobj\n');
  });
  const size = 3 + 3 * pages.length, xref = len;
  let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let id = 1; id < size; id++) x += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(x + `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks, { type: 'application/pdf' });
}

/* --- ZIP sin compresión --- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true);
    lh.setUint32(22, size, true); lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true);
    ch.setUint32(24, size, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + size;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, csize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

/* ---------------- Carga de tablero / imágenes ---------------- */
function setStatus(msg, cls) {
  const el = $('#status');
  el.textContent = msg || '';
  el.className = 'status' + (cls ? ' ' + cls : '');
}
function setMsg(msg, cls) { lastMsg = [msg, cls]; setStatus(msg, cls); }

function networkHint() {
  return location.protocol === 'file:'
    ? 'Abriste el archivo directamente. Entra por la dirección del servidor (http://localhost:3000 si lo corres en tu computadora).'
    : 'No pude conectar con el servidor. Si lo corres en tu computadora, revisa que la terminal con `node server.js` siga abierta.';
}

async function loadBoard() {
  const url = $('#url').value.trim();
  if (!url) return setMsg('Pega primero el link del tablero.', 'err');
  const btn = $('#load');
  btn.disabled = true;
  setStatus('Leyendo el tablero… (puede tardar unos segundos)');
  try {
    let r;
    try { r = await fetch('/api/board?url=' + encodeURIComponent(url)); }
    catch { throw new Error(networkHint()); }
    const data = await r.json().catch(() => ({ error: 'Respuesta inesperada del servidor (' + r.status + ').' }));
    if (!r.ok) throw new Error(data.error || 'Error ' + r.status);
    const local = state.pins.filter((p) => p.local);
    state.pins = data.pins.map((p) => ({ ...p, off: false, ar: p.w && p.h ? p.w / p.h : 0 })).concat(local);
    state.title = data.title || 'moodgrid';
    state.page = 0;
    sel = null;
    thumbCache.clear();
    const partial = data.source === 'html';
    setMsg(`${data.pins.length} pines de “${state.title}”.` + (partial ? ' Solo pude leer los primeros; sube el resto a mano si hace falta.' : ''), partial ? 'err' : 'ok');
    refresh();
    preload();
  } catch (e) {
    setMsg(e.message, 'err');
  } finally {
    btn.disabled = false;
  }
}

function addFiles(fileList) {
  const imgs = [...fileList].filter((f) => f.type.startsWith('image/'));
  if (!imgs.length) return;
  imgs.forEach((f, i) => {
    const u = URL.createObjectURL(f);
    state.pins.push({ id: 'local-' + Date.now() + '-' + i, img: u, orig: u, local: true, title: f.name, off: false, ar: 0 });
  });
  setMsg(`${imgs.length} imagen(es) añadidas.`, 'ok');
  refresh();
  preload();
}

/* ---------------- Bandeja de pines ---------------- */
let dragFrom = null;

function renderTray() {
  const tray = $('#tray');
  tray.innerHTML = '';
  state.pins.forEach((p, i) => {
    const d = document.createElement('div');
    d.className = 't' + (p.off ? ' off' : '');
    d.draggable = true;
    d.title = p.title || '';
    const im = document.createElement('img');
    im.loading = 'lazy';
    im.src = srcOf(p, p.img);
    d.appendChild(im);
    d.onclick = () => { p.off = !p.off; if (p === sel) sel = null; renderTray(); scheduleRender(); };
    d.ondragstart = (e) => { dragFrom = i; d.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); };
    d.ondragend = () => { d.classList.remove('drag'); dragFrom = null; };
    d.ondragover = (e) => { if (dragFrom !== null) { e.preventDefault(); d.classList.add('over'); } };
    d.ondragleave = () => d.classList.remove('over');
    d.ondrop = (e) => {
      e.preventDefault();
      d.classList.remove('over');
      if (dragFrom === null || dragFrom === i) return;
      const [moved] = state.pins.splice(dragFrom, 1);
      state.pins.splice(i, 0, moved);
      dragFrom = null;
      renderTray();
      scheduleRender();
    };
    tray.appendChild(d);
  });
}

function refresh() { renderTray(); scheduleRender(); }

/* ---------------- Controles ---------------- */
function syncControls() {
  const sel2 = $('#preset');
  if (!sel2.options.length) for (const [k, v] of Object.entries(PRESETS)) sel2.add(new Option(v.label, k));
  sel2.value = state.preset;
  $('#customBox').hidden = state.preset !== 'custom';
  const p = PRESETS[state.preset];
  $('#orient').style.display = state.preset === 'custom' || (p && p.square) ? 'none' : '';
  document.querySelectorAll('#orient button').forEach((b) => b.classList.toggle('on', b.dataset.v === state.orient));
  document.querySelectorAll('[data-k]').forEach((el) => {
    const v = state[el.dataset.k];
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
  });
  const grid = state.mode === 'grid', cols = state.mode === 'cols', rows = state.mode === 'rows';
  $('#fill').disabled = grid;
  $('#auto').disabled = rows;
  $('#cols').disabled = rows || state.auto;
  $('#rows').disabled = !grid || state.auto;
  $('#perPage').disabled = grid;
  $('#fit').disabled = !grid;
  $('#gapV').textContent = state.gap + '%';
  $('#marginV').textContent = state.margin + '%';
  $('#radiusV').textContent = state.radius + '%';
}

document.querySelectorAll('[data-k]').forEach((el) => {
  el.addEventListener('input', () => {
    const k = el.dataset.k;
    if (el.type === 'checkbox') {
      state[k] = el.checked;
      if (k === 'auto' && !el.checked) { // al pasar a manual, parte de lo que calculó el modo automático
        const L = pageLayout(0);
        state.cols = L.c || state.cols;
        if (L.r) state.rows = L.r;
      }
    } else if (el.type === 'color' || (el.tagName === 'SELECT' && isNaN(+el.value))) {
      state[k] = el.value;
    } else {
      state[k] = +el.value;
    }
    state.page = 0;
    saveSettings(); syncControls(); scheduleRender();
  });
});

$('#preset').addEventListener('input', (e) => {
  state.preset = e.target.value;
  const p = PRESETS[state.preset];
  if (p && p.defaultOrient) state.orient = p.defaultOrient;
  state.page = 0;
  saveSettings(); syncControls(); scheduleRender();
});
document.querySelectorAll('#orient button').forEach((b) => (b.onclick = () => {
  state.orient = b.dataset.v; state.page = 0;
  saveSettings(); syncControls(); scheduleRender();
}));
document.querySelectorAll('.sw').forEach((b) => (b.onclick = () => {
  state.bg = b.dataset.c; saveSettings(); syncControls(); scheduleRender();
}));

$('#load').onclick = loadBoard;
$('#url').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadBoard(); });
$('#files').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
const drop = $('#drop');
drop.addEventListener('click', () => $('#files').click());
['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => {
  if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); }
}));
['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, () => drop.classList.remove('over')));
document.addEventListener('drop', (e) => {
  if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); }
});

$('#prev').onclick = () => { state.page--; sel = null; scheduleRender(); };
$('#next').onclick = () => { state.page++; sel = null; scheduleRender(); };
$('#shuffle').onclick = () => {
  for (let i = state.pins.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [state.pins[i], state.pins[j]] = [state.pins[j], state.pins[i]];
  }
  refresh();
};
$('#all').onclick = () => { state.pins.forEach((p) => (p.off = false)); refresh(); };
$('#clear').onclick = () => { state.pins = []; state.page = 0; sel = null; thumbCache.clear(); setMsg('', ''); refresh(); };

new ResizeObserver(scheduleRender).observe(stage);

syncControls();
refresh();
window.__moodgrid = { state, pageLayout }; // útil para depurar en consola
