'use strict';
// Servidor local (alternativa a desplegar en Vercel): node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const { HttpError, loadBoard, fetchImage, mockBoard, mockSvg } = require('./lib/pinterest');

const PORT = Number(process.env.PORT) || 3000;
const MOCK = process.env.MOCK === '1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(403, 'Prohibido');
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/board') {
      return sendJson(res, 200, MOCK ? mockBoard() : await loadBoard(url.searchParams.get('url')));
    }
    if (url.pathname === '/api/img') {
      const u = url.searchParams.get('u');
      if (MOCK && u && u.startsWith('mock:')) {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        return res.end(mockSvg(Number(u.slice(5)) || 0));
      }
      const { buf, type } = await fetchImage(u);
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' });
      return res.end(buf);
    }
    if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    return serveStatic(res, url.pathname);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const message = e instanceof HttpError ? e.message : 'Error interno: ' + e.message;
    if (res.headersSent) return res.end();
    if (req.url.startsWith('/api/img')) { res.writeHead(status); return res.end(message); }
    sendJson(res, status, { error: message });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Moodgrid listo → http://localhost:${PORT}${MOCK ? '  (modo de prueba)' : ''}\n`);
});
