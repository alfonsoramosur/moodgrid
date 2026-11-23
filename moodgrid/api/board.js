'use strict';
const { loadBoard, mockBoard } = require('../lib/pinterest');

module.exports = async (req, res) => {
  try {
    const url = (req.query && req.query.url) || new URL(req.url, 'http://x').searchParams.get('url');
    const data = process.env.MOCK === '1' ? mockBoard() : await loadBoard(url);
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json(data);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
};
