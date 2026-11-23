'use strict';
// Lógica compartida de Pinterest (la usan server.js local y las funciones /api de Vercel).
const MAX_PINS = 800;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* Utilidades de Pinterest                                             */
/* ------------------------------------------------------------------ */

async function resolveBoard(input) {
  input = String(input || '').trim();
  if (!input) throw new HttpError(400, 'Pega el link de un tablero de Pinterest.');
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input);
  } catch {
    throw new HttpError(400, 'Ese link no parece válido.');
  }
  if (u.hostname === 'pin.it') {
    const r = await fetch(u, { redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    u = new URL(r.url);
  }
  if (!/(^|\.)pinterest\.[a-z.]+$/i.test(u.hostname)) {
    throw new HttpError(400, 'El link debe ser de pinterest.com.');
  }
  const seg = u.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  const reserved = ['pin', 'search', 'ideas', 'today', 'business', 'settings', '_'];
  if (seg.length < 2 || reserved.includes(seg[0])) {
    throw new HttpError(400, 'Usa el link del tablero: pinterest.com/usuario/nombre-del-tablero');
  }
  return { user: seg[0], board: seg[1] };
}

// i.pinimg.com/<tamaño>/ab/cd/ef/<hash>.jpg  ->  { key, thumb, orig }
function pinimgVariants(url) {
  const m = /^https?:\/\/i\.pinimg\.com\/[^/]+\/(.+)$/i.exec(url);
  if (!m) return null;
  return {
    key: m[1].replace(/\.[a-z0-9]+$/i, ''),
    thumb: `https://i.pinimg.com/736x/${m[1]}`,
    orig: `https://i.pinimg.com/originals/${m[1]}`,
  };
}

function extractPinimg(text) {
  const clean = text.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&');
  const re = /https:\/\/i\.pinimg\.com\/(?:\d+x|originals)\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]+\.(?:jpg|jpeg|png|webp|gif)/gi;
  return clean.match(re) || [];
}

async function getText(url, extraHeaders = {}) {
  const r = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8', ...extraHeaders },
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new HttpError(r.status, `Pinterest respondió ${r.status}.`);
  return r.text();
}

function findBoardId(html) {
  const patterns = [
    /"board_id"\s*:\s*"(\d+)"/,
    /"type"\s*:\s*"board"\s*,\s*"id"\s*:\s*"(\d+)"/,
    /"id"\s*:\s*"(\d+)"\s*,\s*"type"\s*:\s*"board"/,
    /"board"\s*:\s*\{[^{}]*?"id"\s*:\s*"(\d+)"/,
  ];
  for (const p of patterns) {
    const m = p.exec(html);
    if (m) return m[1];
  }
  return null;
}

function findTitle(html, fallback) {
  const m = /<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i.exec(html) || /<title>([^<]+)<\/title>/i.exec(html);
  if (!m) return fallback;
  return m[1]
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s*[|·-]\s*Pinterest.*$/i, '')
    .trim() || fallback;
}

// Método 1: el endpoint interno que usa la propia web de Pinterest (paginado).
async function pinsFromResourceApi(user, board, boardId) {
  const sourceUrl = `/${encodeURIComponent(user)}/${encodeURIComponent(board)}/`;
  const pins = [];
  let bookmark = null;
  for (let page = 0; page < 40 && pins.length < MAX_PINS; page++) {
    const data = {
      options: {
        board_id: boardId,
        board_url: sourceUrl,
        field_set_key: 'react_grid_pin',
        page_size: 100,
        ...(bookmark ? { bookmarks: [bookmark] } : {}),
      },
      context: {},
    };
    const url =
      'https://www.pinterest.com/resource/BoardFeedResource/get/?source_url=' +
      encodeURIComponent(sourceUrl) +
      '&data=' +
      encodeURIComponent(JSON.stringify(data));
    const r = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'application/json, text/javascript, */*, q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Pinterest-AppState': 'active',
        'X-Pinterest-Source-Url': sourceUrl,
        Referer: 'https://www.pinterest.com' + sourceUrl,
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new HttpError(r.status, `La API interna respondió ${r.status}.`);
    const json = await r.json();
    const rr = json.resource_response || {};
    const items = Array.isArray(rr.data) ? rr.data : [];
    for (const p of items) {
      const im = p && p.images;
      if (!im) continue;
      const orig = im.orig || im['1200x'] || im['736x'];
      const thumb = im['736x'] || im['474x'] || im.orig;
      if (!thumb || !thumb.url) continue;
      pins.push({
        id: String(p.id || thumb.url),
        img: thumb.url,
        orig: (orig && orig.url) || thumb.url,
        w: (orig && orig.width) || thumb.width || 0,
        h: (orig && orig.height) || thumb.height || 0,
        title: p.grid_title || p.title || '',
      });
    }
    bookmark = rr.bookmark;
    if (!bookmark || bookmark === '-end-' || items.length === 0) break;
  }
  return pins;
}

function pinsFromUrls(urls) {
  const seen = new Set();
  const pins = [];
  for (const u of urls) {
    const v = pinimgVariants(u);
    if (!v || seen.has(v.key)) continue;
    seen.add(v.key);
    pins.push({ id: v.key, img: v.thumb, orig: v.orig, w: 0, h: 0, title: '' });
  }
  return pins;
}

async function loadBoard(input) {
  const { user, board } = await resolveBoard(input);
  const pageUrl = `https://www.pinterest.com/${encodeURIComponent(user)}/${encodeURIComponent(board)}/`;
  let html = '';
  let title = board.replace(/-/g, ' ');
  const notes = [];

  try {
    html = await getText(pageUrl);
    title = findTitle(html, title);
  } catch (e) {
    notes.push(`No pude abrir la página del tablero (${e.message}).`);
  }

  // 1) API interna (trae todos los pines)
  const boardId = html && findBoardId(html);
  if (boardId) {
    try {
      const pins = await pinsFromResourceApi(user, board, boardId);
      if (pins.length) return { title, pins: dedupe(pins).slice(0, MAX_PINS), source: 'api', notes };
      notes.push('La API interna no devolvió pines.');
    } catch (e) {
      notes.push(`La API interna falló (${e.message}).`);
    }
  } else if (html) {
    notes.push('No encontré el ID del tablero en la página.');
  }

  // 2) Fallback: RSS + imágenes incrustadas en el HTML (solo unas ~25 primeras)
  let urls = extractPinimg(html || '');
  try {
    const rss = await getText(`https://www.pinterest.com/${encodeURIComponent(user)}/${encodeURIComponent(board)}.rss`);
    urls = extractPinimg(rss).concat(urls);
  } catch (e) {
    notes.push(`El RSS no estuvo disponible (${e.message}).`);
  }
  const pins = pinsFromUrls(urls);
  if (!pins.length) {
    throw new HttpError(
      502,
      'No pude leer pines de ese tablero. Verifica que sea público (no secreto) y que el link sea correcto. ' +
        'Mientras tanto puedes subir las imágenes manualmente. ' +
        notes.join(' ')
    );
  }
  notes.push('Solo pude leer los primeros pines del tablero (Pinterest limitó la lectura completa).');
  return { title, pins: pins.slice(0, MAX_PINS), source: 'html', notes };
}

function dedupe(pins) {
  const seen = new Set();
  return pins.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
}


/* ------------------------------------------------------------------ */
/* Descarga de imágenes (para el proxy)                                */
/* ------------------------------------------------------------------ */

// Devuelve { buf, type }. Con maxBytes (p. ej. Vercel limita respuestas a ~4.5 MB)
// prueba tamaños menores si el original pesa demasiado.
async function fetchImage(u, { maxBytes = Infinity } = {}) {
  let target;
  try {
    target = new URL(u);
  } catch {
    throw new HttpError(400, 'URL inválida.');
  }
  if (target.protocol !== 'https:' || target.hostname !== 'i.pinimg.com') {
    throw new HttpError(400, 'Solo se permiten imágenes de i.pinimg.com.');
  }
  const candidates = [target.href];
  if (target.pathname.startsWith('/originals/')) {
    candidates.push(target.href.replace('/originals/', '/1200x/'), target.href.replace('/originals/', '/736x/'));
  }
  for (const href of candidates) {
    try {
      const r = await fetch(href, {
        headers: { 'User-Agent': UA, Referer: 'https://www.pinterest.com/' },
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > maxBytes) continue;
      return { buf, type: r.headers.get('content-type') || 'image/jpeg' };
    } catch {
      /* siguiente candidato */
    }
  }
  throw new HttpError(404, 'No se pudo descargar la imagen.');
}

/* ------------------------------------------------------------------ */
/* Modo de prueba (MOCK=1): imágenes SVG generadas localmente          */
/* ------------------------------------------------------------------ */

function mockBoard() {
  const pins = Array.from({ length: 23 }, (_, i) => ({
    id: 'mock' + i,
    img: 'mock:' + i,
    orig: 'mock:' + i,
    w: 736,
    h: 0,
    title: 'Pin ' + (i + 1),
  }));
  return { title: 'Tablero de prueba', pins, source: 'mock', notes: ['Modo de prueba (MOCK=1).'] };
}

function mockSvg(n) {
  const ratios = [0.66, 0.75, 1, 1.33, 0.56, 1.5, 0.8];
  const ratio = ratios[n % ratios.length];
  const w = 736;
  const h = Math.round(w / ratio);
  const hue = (n * 47) % 360;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue},70%,62%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},70%,38%)"/>` +
    `</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>` +
    `<rect x="12" y="12" width="${w - 24}" height="${h - 24}" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="6"/>` +
    `<text x="50%" y="50%" font-family="sans-serif" font-size="${Math.round(w / 4)}" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="middle">${n + 1}</text></svg>`;
  return svg;
}


module.exports = { HttpError, loadBoard, fetchImage, mockBoard, mockSvg };
