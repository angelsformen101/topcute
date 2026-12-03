const fs = require('fs');

const TMP_CLICKS_PATH = '/tmp/tcg_clicks_data.json';

function getStorageBackend() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

async function kvCommand(backend, command, ...args) {
  const res = await fetch(backend.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${backend.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify([command, ...args])
  });
  const data = await res.json();
  return data.result;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  if (!body || typeof body !== 'object') body = {};

  const entry = {
    id: String(body.id || `clk_${Date.now()}`).slice(0, 64),
    site: 'TopCuteGirls',
    type: body.type === 'whatsapp' ? 'whatsapp' : 'call',
    page: String(body.page || 'index.html').slice(0, 80),
    pageId: String(body.pageId || 'index').slice(0, 60),
    label: String(body.label || 'Button Click').slice(0, 120),
    phone: String(body.phone || '').slice(0, 32),
    durationSeconds: Math.max(0, Number(body.durationSeconds || 0)),
    durationFormatted: String(body.durationFormatted || '0s').slice(0, 20),
    timestamp: String(body.timestamp || new Date().toISOString()).slice(0, 40),
    localTime: String(body.localTime || '').slice(0, 40),
    device: String(body.device || 'Desktop').slice(0, 20)
  };

  try {
    const kv = getStorageBackend();
    if (kv) {
      await kvCommand(kv, 'LPUSH', 'tcg:clicks', JSON.stringify(entry));
      await kvCommand(kv, 'LTRIM', 'tcg:clicks', 0, 4999);
      return res.status(200).json({ status: 'success', storage: 'kv' });
    }

    let clicks = [];
    if (fs.existsSync(TMP_CLICKS_PATH)) {
      try { clicks = JSON.parse(fs.readFileSync(TMP_CLICKS_PATH, 'utf8')); } catch (e) { clicks = []; }
    }
    if (!Array.isArray(clicks)) clicks = [];
    clicks.unshift(entry);
    if (clicks.length > 5000) clicks.length = 5000;
    fs.writeFileSync(TMP_CLICKS_PATH, JSON.stringify(clicks));
    return res.status(200).json({ status: 'success', storage: 'tmp' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
