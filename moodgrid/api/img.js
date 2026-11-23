'use strict';
const { fetchImage, mockSvg } = require('../lib/pinterest');

// Vercel limita la respuesta de una función a ~4.5 MB: si el original pesa más, se sirve un tamaño menor.
const MAX_BYTES = 4_200_000;

module.exports = async (req, res) => {
  try {
    const u = (req.query && req.query.u) || new URL(req.url, 'http://x').searchParams.get('u');
    if (process.env.MOCK === '1' && u && u.startsWith('mock:')) {
      res.setHeader('Content-Type', 'image/svg+xml');
      return res.status(200).send(mockSvg(Number(u.slice(5)) || 0));
    }
    const { buf, type } = await fetchImage(u, { maxBytes: MAX_BYTES });
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    res.status(200).send(buf);
  } catch (e) {
    res.status(e.status || 500).send(e.message);
  }
};
