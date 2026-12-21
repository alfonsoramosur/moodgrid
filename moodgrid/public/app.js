'use strict';
/* Moodgrid — interfaz. Sin dependencias. */

const $ = (s) => document.querySelector(s);

/* ---------------- Formatos ---------------- */
// w,h = píxeles en horizontal a resolución normal · pt = tamaño de página PDF en puntos
const PRESETS = {
  '16:9': { label: '16:9 · pantalla (vertical 9:16)', w: 1920, h: 1080, pt: [960, 540] },
  '4:3': { label: '4:3', w: 1600, h: 1200, pt: [800, 600] },
  '3:2': { label: '3:2 · foto', w: 1800, h: 1200, pt: [900, 600] },
  '5:4': { label: 'Instagram 4:5 (vertical)', w: 1350, h: 1080, pt: [675, 540], defaultOrient: 'v' },
  '1:1': { label: '1:1 · cuadrado', w: 1600, h: 1600, pt: [800, 800], square: true },
  A4: { label: 'A4', w: 1754, h: 1240, pt: [841.89, 595.28] },
  A3: { label: 'A3', w: 2480, h: 1754, pt: [1190.55, 841.89] },
  A5: { label: 'A5', w: 1240, h: 874, pt: [595.28, 419.53] },
  LETTER: { label: 'Carta (Letter)', w: 1650, h: 1275, pt: [792, 612] },
  custom: { label: 'Personalizado…' },
};

const DEFAULTS = {
  preset: '16:9', orient: 'h', cw: 1920, ch: 1080,
  mode: 'mod', fill: true, auto: true, cols: 4, rows: 3, perPage: 0, fit: 'cover',
  gap: 12, margin: 32, radius: 16, bg: '#f4f1ec', quality: 1,
};

const state = Object.assign({}, DEFAULTS, loadSettings(), { pins: [], page: 0, title: 'moodgrid' });
if (!['mod', 'rows', 'cols', 'grid'].includes(state.mode)) state.mode = 'mod';

function loadSettings() {
  try { return JSON.parse(localStorage.getItem('moodgrid.settings.v3') || '{}'); } catch { return {}; }
}
function saveSettings() {
  try {
    const o = {};
    for (const k of Object.keys(DEFAULTS)) o[k] = state[k];
    localStorage.setItem('moodgrid.settings.v3', JSON.stringify(o));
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
const sizeOf = (p) => (p && p.size) || 1; // factor de tamaño: 0.5 · 1 · 1.5 · 2 · 3

/* ================================================================== */
/* MOTOR DE LAYOUT                                                     */
/* ================================================================== */
const DEMO_AR = [0.7, 1, 0.75, 1.4, 0.66, 1.2, 0.8, 1.5, 0.7, 0.9];
const DEMO_SIZE = [1, 2, 1, 1, 1.5, 1, 1, 1, 1, 1];
const arEff = (p) => Math.min(4, Math.max(0.25, arOf(p) * (p.rw || 1) / (p.rh || 1)));
const arOf = (p) => (p ? Math.min(3.5, Math.max(0.3, p.ar || 0.75)) : 0.8);

/* ---------- Empaquetado en una rejilla de unidades (dense first-fit) ---------- */
function packInto(spans, Cu, maxRows) {
  const occ = [];
  const placed = [];
  const row = (y) => { while (occ.length <= y) occ.push(new Int16Array(Cu).fill(-1)); return occ[y]; };
  const fits = (x, y, sx, sy) => {
    for (let yy = y; yy < y + sy; yy++) {
      if (yy >= occ.length) continue;
      for (let xx = x; xx < x + sx; xx++) if (occ[yy][xx] >= 0) return false;
    }
    return true;
  };
  for (let i = 0; i < spans.length; i++) {
    const sx = Math.max(1, Math.min(spans[i].sx, Cu)), sy = Math.max(1, Math.min(spans[i].sy, maxRows));
    let done = false;
    for (let y = 0; y + sy <= maxRows && !done; y++) {
      for (let x = 0; x <= Cu - sx; x++) {
        if (fits(x, y, sx, sy)) {
          for (let yy = y; yy < y + sy; yy++) { const rw = row(yy); for (let xx = x; xx < x + sx; xx++) rw[xx] = i; }
          placed.push({ i, x, y, sx, sy });
          done = true;
          break;
        }
      }
      if (y > occ.length + 1) break;
    }
    if (!done) return { placed, count: i, occ };
  }
  return { placed, count: spans.length, occ };
}

/* Rellena huecos: cada imagen crece (abajo, derecha, arriba, izquierda) hacia celdas vacías */
function growIntoHoles(placed, occ, Cu, R) {
  while (occ.length < R) occ.push(new Int16Array(Cu).fill(-1));
  const rowFree = (y, x, sx) => { for (let xx = x; xx < x + sx; xx++) if (occ[y][xx] >= 0) return false; return true; };
  const colFree = (x, y, sy) => { for (let yy = y; yy < y + sy; yy++) if (occ[yy][x] >= 0) return false; return true; };
  let changed = true, guard = 0;
  while (changed && guard++ < 80) {
    changed = false;
    for (const q of placed) {
      if (q.y + q.sy < R && rowFree(q.y + q.sy, q.x, q.sx)) { for (let xx = q.x; xx < q.x + q.sx; xx++) occ[q.y + q.sy][xx] = q.i; q.sy++; changed = true; }
      if (q.x + q.sx < Cu && colFree(q.x + q.sx, q.y, q.sy)) { for (let yy = q.y; yy < q.y + q.sy; yy++) occ[yy][q.x + q.sx] = q.i; q.sx++; changed = true; }
      if (q.y > 0 && rowFree(q.y - 1, q.x, q.sx)) { for (let xx = q.x; xx < q.x + q.sx; xx++) occ[q.y - 1][xx] = q.i; q.y--; q.sy++; changed = true; }
      if (q.x > 0 && colFree(q.x - 1, q.y, q.sy)) { for (let yy = q.y; yy < q.y + q.sy; yy++) occ[yy][q.x - 1] = q.i; q.x--; q.sx++; changed = true; }
    }
  }
}

/* Escala (solo hacia abajo) y centra el conjunto dentro del área */
function fitCentered(rects, Wc, Hc, Wn, Hn) {
  const sc = Math.min(1, Hc / Hn, Wc / Wn);
  const ox = (Wc - Wn * sc) / 2, oy = (Hc - Hn * sc) / 2;
  for (const r of rects) { r.x = r.x * sc + ox; r.y = r.y * sc + oy; r.w *= sc; r.h *= sc; }
}

/* ---------- Modular: cada imagen ocupa un nº de unidades según su tamaño y proporción ---------- */
function layoutMod(items, Wc, Hc, g, fill, colsFixed) {
  const n = items.length;
  if (!n) return { rects: [], c: 1 };
  const ar = items.map((p, i) => (p ? arOf(p) : DEMO_AR[i % DEMO_AR.length]));
  const sz = items.map((p, i) => (p ? sizeOf(p) : DEMO_SIZE[i % DEMO_SIZE.length]));

  const build = (Cu) => {
    const spans = items.map((_, i) => {
      const p = items[i];
      const sx = Math.max(1, Math.min(Cu, (p && p.mx) || Math.round(2 * sz[i])));
      return { sx, sy: Math.max(1, (p && p.my) || Math.round((2 * sx) / ar[i])) };
    });
    const res = packInto(spans, Cu, Infinity);
    const R = res.occ.length;
    growIntoHoles(res.placed, res.occ, Cu, R);
    const uw = (Wc - g * (Cu - 1)) / Cu, uh = uw / 2;
    const f = (Hc - g * (R - 1)) / (R * uh);
    const nat = R * uh + g * (R - 1);
    let crop = 0;
    for (const q of res.placed) {
      const cw = q.sx * uw + (q.sx - 1) * g, chh = (q.sy * uh + (q.sy - 1) * g) * (fill ? f : 1);
      crop += Math.abs(Math.log(cw / chh / ar[q.i]));
    }
    crop /= res.placed.length;
    const cost = (fill ? Math.abs(Math.log(f)) : Math.abs(Math.log(nat / Hc))) + 0.6 * crop;
    return { Cu, placed: res.placed, R, uw, uh, f, nat, cost };
  };

  let best;
  if (colsFixed) best = build(Math.max(2, 2 * colsFixed));
  else for (let Cu = 4; Cu <= Math.min(36, Math.max(4, 2 * n + 4)); Cu += 2) { const b = build(Cu); if (!best || b.cost < best.cost) best = b; }

  const { placed, R, uw, uh, nat, Cu } = best;
  const rh = fill ? (Hc - g * (R - 1)) / R : uh;
  const rects = placed.map((q) => ({
    i: q.i,
    x: q.x * (uw + g), y: q.y * (rh + g),
    w: q.sx * uw + (q.sx - 1) * g, h: q.sy * rh + (q.sy - 1) * g,
    sx: q.sx, sy: q.sy, ux: uw + g, uy: rh + g,
  }));
  if (!fill) fitCentered(rects, Wc, Hc, Wc, nat);
  return { rects, c: Cu / 2 };
}

/* ---------- Filas justificadas ---------- */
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
    if (!best || cost < best.cost) best = { cost, rows, Ht, f };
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

/* ---------- Columnas (masonry) ---------- */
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

/* ---------- Cuadrícula uniforme (con tamaños en celdas) ---------- */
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

const gridSpan = (p, c, r) => {
  const k = Math.max(1, Math.round(sizeOf(p)));
  return { sx: Math.min((p && p.gx) || k, c), sy: Math.min((p && p.gy) || k, r) };
};

function gridPages(list, c, r) {
  const pages = [];
  let start = 0;
  while (start < list.length) {
    const rest = list.slice(start);
    const res = packInto(rest.map((p) => gridSpan(p, c, r)), c, r);
    const count = Math.max(1, res.count);
    pages.push(rest.slice(0, count));
    start += count;
  }
  return pages;
}

/* ---------- Layout completo de una página (coordenadas en px base) ---------- */
function pageLayout(pageIdx) {
  const { W, H } = pageSize();
  const list = active();
  const demo = list.length === 0;
  const short = Math.min(W, H);
  const m = +state.margin || 0, g = +state.gap || 0;
  const Wc = W - 2 * m, Hc = H - 2 * m;
  const mode = state.mode;

  let c = 0, r = 0, pages;
  if (mode === 'grid') {
    const n = list.length || 8;
    if (state.auto) ({ c, r } = bestGrid(n, W, H));
    else { c = Math.max(1, +state.cols | 0); r = Math.max(1, +state.rows | 0); }
    pages = demo ? [Array(Math.min(8, c * r)).fill(null)] : gridPages(list, c, r);
  } else {
    const per = state.perPage > 0 ? +state.perPage : list.length || DEMO_AR.length;
    pages = [];
    if (demo) pages.push(DEMO_AR.slice(0, Math.min(per, DEMO_AR.length)).map(() => null));
    else for (let i = 0; i < list.length; i += per) pages.push(list.slice(i, i + per));
  }
  const idx = Math.min(Math.max(0, pageIdx), pages.length - 1);
  const items = pages[idx];

  let rects = [];
  if (mode === 'grid') {
    const cw = (Wc - g * (c - 1)) / c, ch = (Hc - g * (r - 1)) / r;
    const res = packInto(items.map((p) => gridSpan(p, c, r)), c, r);
    rects = res.placed.map((q) => ({
      i: q.i, x: q.x * (cw + g), y: q.y * (ch + g),
      w: q.sx * cw + (q.sx - 1) * g, h: q.sy * ch + (q.sy - 1) * g, fit: state.fit,
      sx: q.sx, sy: q.sy, ux: cw + g, uy: ch + g,
    }));
  } else if (mode === 'mod') {
    const res = layoutMod(items, Wc, Hc, g, state.fill, state.auto ? 0 : +state.cols | 0);
    rects = res.rects;
    c = res.c;
  } else if (mode === 'rows') {
    rects = layoutRows(items.map((p, i) => (p ? arEff(p) : DEMO_AR[i])), Wc, Hc, g, state.fill);
  } else {
    const res = layoutCols(items.map((p, i) => (p ? arEff(p) : DEMO_AR[i])), Wc, Hc, g, state.fill, state.auto ? 0 : +state.cols | 0);
    rects = res.rects;
    c = res.C;
  }
  rects.forEach((q) => { q.x += m; q.y += m; q.p = items[q.i]; if (!q.fit) q.fit = 'cover'; });
  return { W, H, m, g, pages: pages.length, page: idx, n: list.length, rects, c, r, mode };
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

/* Tamaño de la imagen dentro de su celda: base (cover/contain) × zoom del pin */
function fitDims(ar, w, h, fit, zoom) {
  const base = fit === 'contain' ? Math.min(w, h * ar) : Math.max(w, h * ar);
  const dw = base * (zoom || 1);
  return { dw, dh: dw / ar };
}

function drawCell(ctx, img, p, x, y, w, h, fit, rad) {
  ctx.save();
  if (!img) {
    roundedPath(ctx, x, y, w, h, Math.min(rad, w / 2, h / 2));
    ctx.fillStyle = 'rgba(128,128,128,.2)';
    ctx.fill();
    ctx.restore();
    return;
  }
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const { dw, dh } = fitDims(iw / ih, w, h, fit, p && p.zoom);
  const fx = p && p.fx != null ? p.fx : 0.5;
  const fy = p && p.fy != null ? p.fy : dh > h ? 0.35 : 0.5;
  const x0 = x + (w - dw) * fx, y0 = y + (h - dh) * fy;
  // parte visible = imagen ∩ celda
  const vx = Math.max(x, x0), vy = Math.max(y, y0);
  const vw = Math.min(x + w, x0 + dw) - vx, vh = Math.min(y + h, y0 + dh) - vy;
  if (vw > 0 && vh > 0) {
    roundedPath(ctx, vx, vy, vw, vh, Math.min(rad, vw / 2, vh / 2));
    ctx.clip();
    ctx.drawImage(img, x0, y0, dw, dh);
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
  const rad = (+state.radius || 0) * s;

  const imgs = await Promise.all(L.rects.map((q) => {
    if (!q.p) return null;
    const hq = mode === 'export' && (+state.quality > 1 || q.w * s * (q.p.zoom || 1) > 640);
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
  L.rects.forEach((q, i) => drawCell(ctx, imgs[i], q.p, q.x * s, q.y * s, q.w * s, q.h * s, q.fit, rad));
  return L;
}

/* ---------------- Vista previa ---------------- */
const cv = $('#cv'), stage = $('#stage');
let token = 0, pending = false, view = null, sel = null, panMode = false;

function scheduleRender() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; renderPreview(); });
}

async function renderPreview() {
  const t = ++token;
  const { W, H } = pageSize();
  const box = stage.getBoundingClientRect();
  const sc = Math.min((box.width - 40) / W, (box.height - 40 - 64) / H);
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

const MODE_TXT = { mod: 'modular', rows: 'filas', cols: 'columnas', grid: 'cuadrícula' };
function updateInfo(L) {
  const q = +state.quality;
  $('#pageLbl').textContent = `Página ${L.page + 1} / ${L.pages}`;
  $('#prev').disabled = L.page <= 0;
  $('#next').disabled = L.page >= L.pages - 1;
  $('#dlZip').hidden = L.pages < 2;
  $('#dlJpg').textContent = L.pages > 1 ? 'JPG (esta página)' : 'Descargar JPG';
  const dims = L.mode === 'grid' ? ` · ${L.c}×${L.r}` : L.mode === 'cols' || L.mode === 'mod' ? ` · ${L.c} col.` : '';
  $('#info').textContent = `${L.n} pines · ${MODE_TXT[L.mode]}${dims} · ${L.W * q}×${L.H * q}px`;
  $('#count').textContent = `${L.n}/${state.pins.length}`;
  const em = $('#empty'); if (em) em.hidden = state.pins.length > 0;
}

/* ---------------- Selección, tamaño, zoom y encuadre ---------------- */
const selBox = $('#selBox'), insp = $('#insp');

function selRect() {
  return view && sel ? view.L.rects.find((r) => r.p === sel) : null;
}

function updateSel() {
  const q = selRect();
  if (!q || sel.off) { selBox.hidden = true; insp.hidden = true; return; }
  const cr = cv.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  const k = view.cssW / view.L.W;
  selBox.hidden = false;
  selBox.style.left = cr.left - sr.left + q.x * k + 'px';
  selBox.style.top = cr.top - sr.top + q.y * k + 'px';
  selBox.style.width = q.w * k + 'px';
  selBox.style.height = q.h * k + 'px';

  insp.hidden = false;
  $('#inspName').textContent = 'Pin ' + (state.pins.indexOf(sel) + 1);
  const units = isUnits();
  $('#wVal').textContent = units ? q.sx : (sel.rw || 1).toFixed(2).replace(/0$/, '') + '×';
  $('#hVal').textContent = units ? q.sy : (sel.rh || 1).toFixed(2).replace(/0$/, '') + '×';
  $('#zoom').value = sel.zoom || 1;
  $('#panBtn').classList.toggle('on', panMode);
  cv.style.cursor = panMode ? 'move' : 'default';
}

function selectPin(p) {
  sel = p;
  if (!p) panMode = false;
  scheduleRender();
}

const dimKeys = () => (state.mode === 'grid' ? ['gx', 'gy'] : ['mx', 'my']);
function setSpan(sx, sy) {
  const q = selRect();
  if (!q || !sel) return;
  const [kx, ky] = dimKeys();
  const maxX = state.mode === 'grid' ? view.L.c : 40, maxY = state.mode === 'grid' ? view.L.r : 60;
  sel[kx] = Math.max(1, Math.min(maxX, sx));
  sel[ky] = Math.max(1, Math.min(maxY, sy));
  scheduleRender();
}
const isUnits = () => state.mode === 'mod' || state.mode === 'grid';
const clampF = (v) => Math.round(Math.min(3, Math.max(0.5, v)) * 20) / 20;
function setFactor(fw, fh) {
  if (!sel) return;
  sel.rw = clampF(fw); sel.rh = clampF(fh);
  scheduleRender();
}
function step(dw, dh) {
  const q = selRect();
  if (!q || !sel) return;
  if (isUnits()) setSpan(q.sx + dw, q.sy + dh);
  else setFactor((sel.rw || 1) + 0.25 * dw, (sel.rh || 1) + 0.25 * dh);
}
$('#wMinus').onclick = () => step(-1, 0);
$('#wPlus').onclick = () => step(1, 0);
$('#hMinus').onclick = () => step(0, -1);
$('#hPlus').onclick = () => step(0, 1);

// Tiradores: arrastrar el borde derecho (ancho), el inferior (alto) o la esquina (ambos)
let rz = null;
[['#hR', 1, 0], ['#hB', 0, 1], ['#hC', 1, 1]].forEach(([id, ax, ay]) => {
  const el = $(id);
  el.addEventListener('pointerdown', (e) => {
    const q = selRect();
    if (!q) return;
    e.preventDefault(); e.stopPropagation();
    el.setPointerCapture(e.pointerId);
    rz = { ax, ay, x0: e.clientX, y0: e.clientY, sx: q.sx, sy: q.sy, ux: q.ux, uy: q.uy, w: q.w, h: q.h, rw: sel.rw || 1, rh: sel.rh || 1 };
  });
  el.addEventListener('pointermove', (e) => {
    if (!rz || rz.ax !== ax || rz.ay !== ay) return;
    const k = view.cssW / view.L.W;
    if (!isUnits()) {
      const fw = rz.ax ? rz.rw * (rz.w + (e.clientX - rz.x0) / k) / rz.w : rz.rw;
      const fh = rz.ay ? rz.rh * (rz.h + (e.clientY - rz.y0) / k) / rz.h : rz.rh;
      setFactor(fw, fh);
      return;
    }
    const nx = rz.ax ? rz.sx + Math.round((e.clientX - rz.x0) / k / rz.ux) : rz.sx;
    const ny = rz.ay ? rz.sy + Math.round((e.clientY - rz.y0) / k / rz.uy) : rz.sy;
    const q = selRect();
    if (q && (nx !== q.sx || ny !== q.sy)) setSpan(nx, ny);
  });
  const end = () => { rz = null; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
});
$('#zoom').addEventListener('input', (e) => { if (sel) { sel.zoom = +e.target.value; scheduleRender(); } });
$('#panBtn').onclick = () => { panMode = !panMode; updateSel(); };
$('#resetBtn').onclick = () => { if (sel) { delete sel.zoom; delete sel.fx; delete sel.fy; delete sel.size; delete sel.rw; delete sel.rh; delete sel.mx; delete sel.my; delete sel.gx; delete sel.gy; scheduleRender(); } };
$('#selDel').onclick = () => removeSelected();
$('#selClose').onclick = () => selectPin(null);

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
  if (!hit) { if (!panMode) selectPin(null); return; }
  cv.setPointerCapture(e.pointerId);
  if (panMode && hit.p === sel) {
    drag = { kind: 'pan', p: sel, lx: e.clientX, ly: e.clientY };
    return;
  }
  drag = { kind: 'move', p: hit.p, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, active: false };
});

cv.addEventListener('pointermove', (e) => {
  if (!drag) { if (!panMode) cv.style.cursor = hitTest(e) ? 'grab' : 'default'; return; }

  if (drag.kind === 'pan') {
    const q = selRect();
    if (!q) return;
    const k = view.cssW / view.L.W;
    const dx = (e.clientX - drag.lx) / k, dy = (e.clientY - drag.ly) / k;
    drag.lx = e.clientX; drag.ly = e.clientY;
    const { dw, dh } = fitDims(sel.ar || 0.75, q.w, q.h, q.fit, sel.zoom);
    const fx = sel.fx != null ? sel.fx : 0.5, fy = sel.fy != null ? sel.fy : dh > q.h ? 0.35 : 0.5;
    if (Math.abs(q.w - dw) > 1) sel.fx = Math.min(1, Math.max(0, fx + dx / (q.w - dw)));
    if (Math.abs(q.h - dh) > 1) sel.fy = Math.min(1, Math.max(0, fy + dy / (q.h - dh)));
    scheduleRender();
    return;
  }

  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
    drag.active = true;
    selBox.hidden = true;
    insp.hidden = true;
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

function endDrag() {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (ghost) ghost.remove();
  ghost = null;
  cv.classList.remove('grabbing');
  if (d.kind === 'move') {
    if (d.active) renderTray();
    else selectPin(sel === d.p ? null : d.p);
  }
}
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);

// Rueda sobre la celda seleccionada = zoom
cv.addEventListener('wheel', (e) => {
  const q = selRect();
  if (!q || !hitTest(e) || hitTest(e).p !== sel) return;
  e.preventDefault();
  sel.zoom = Math.min(4, Math.max(0.5, (sel.zoom || 1) * Math.exp(-e.deltaY * 0.0015)));
  scheduleRender();
}, { passive: false });

function removeSelected() {
  if (!sel) return;
  sel.off = true;
  sel = null;
  panMode = false;
  refresh();
}
document.addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range') return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); removeSelected(); }
  if (e.key === 'Escape') selectPin(null);
});

/* ---------------- Exportación ---------------- */
const fileBase = () =>
  (state.title || 'moodgrid').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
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

  push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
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
    : 'No pude conectar con el servidor. Si lo corres en tu computadora, revisa que la ventana de Terminal siga abierta.';
}

async function loadBoard() {
  const url = $('#url').value.trim();
  if (!url) return setMsg('Pega primero el link del tablero.', 'err');
  const btn = $('#load');
  btn.disabled = true;
  setStatus('Leyendo el tablero…');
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
    d.className = 't' + (p.off ? ' off' : '') + (p === sel ? ' sel' : '');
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
  document.querySelectorAll('#orient .chip').forEach((b) => b.classList.toggle('on', b.dataset.v === state.orient));
  document.querySelectorAll('[data-k]').forEach((el) => {
    const v = state[el.dataset.k];
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
  });
  const m = state.mode;
  $('#fill').disabled = m === 'grid';
  $('#auto').disabled = m === 'rows';
  $('#cols').disabled = m === 'rows' || state.auto;
  $('#rows').disabled = m !== 'grid' || state.auto;
  $('#perPage').disabled = m === 'grid';
  $('#fit').disabled = m !== 'grid';
  $('#gapV').textContent = state.gap + ' px';
  $('#marginV').textContent = state.margin + ' px';
  $('#radiusV').textContent = state.radius + ' px';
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
document.querySelectorAll('#orient .chip').forEach((b) => (b.onclick = () => {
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

$('#prev').onclick = () => { state.page--; selectPin(null); };
$('#next').onclick = () => { state.page++; selectPin(null); };
$('#shuffle').onclick = () => {
  for (let i = state.pins.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [state.pins[i], state.pins[j]] = [state.pins[j], state.pins[i]];
  }
  refresh();
};
$('#all').onclick = () => { state.pins.forEach((p) => (p.off = false)); refresh(); };
$('#clear').onclick = () => { state.pins = []; state.page = 0; sel = null; panMode = false; thumbCache.clear(); setMsg('', ''); refresh(); };

new ResizeObserver(scheduleRender).observe(stage);

syncControls();
refresh();
window.__moodgrid = { state, pageLayout, select: (i) => selectPin(state.pins[i]) }; // útil para depurar
