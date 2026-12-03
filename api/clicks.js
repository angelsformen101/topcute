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
  res.setHeader('Access-Control-Allow-Methods', 'GET, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const kv = getStorageBackend();

  if (req.method === 'GET') {
    try {
      if (kv) {
        const items = await kvCommand(kv, 'LRANGE', 'tcg:clicks', 0, 4999);
        const parsed = (items || []).map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean);
        return res.status(200).json(parsed);
      }
      if (fs.existsSync(TMP_CLICKS_PATH)) {
        return res.status(200).json(JSON.parse(fs.readFileSync(TMP_CLICKS_PATH, 'utf8')));
      }
      return res.status(200).json([]);
    } catch (e) {
      return res.status(200).json([]);
    }
  }

  if (req.method === 'DELETE') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) { body = {}; }
      }
      const mode = (body && body.mode) || 'all';
      if (kv) {
        if (mode === 'all') {
          await kvCommand(kv, 'DEL', 'tcg:clicks');
        } else {
          const items = await kvCommand(kv, 'LRANGE', 'tcg:clicks', 0, 4999);
          let parsed = (items || []).map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean);
          if (body && body.id) {
            parsed = parsed.filter(c => String(c.id) !== String(body.id));
          } else if (body && Array.isArray(body.ids)) {
            const idSet = new Set(body.ids.map(String));
            parsed = parsed.filter(c => !idSet.has(String(c.id)));
          }
          await kvCommand(kv, 'DEL', 'tcg:clicks');
          if (parsed.length > 0) {
            for (let i = parsed.length - 1; i >= 0; i--) {
              await kvCommand(kv, 'LPUSH', 'tcg:clicks', JSON.stringify(parsed[i]));
            }
          }
        }
        return res.status(200).json({ status: 'success' });
      }

      if (fs.existsSync(TMP_CLICKS_PATH)) {
        if (mode === 'all') {
          fs.writeFileSync(TMP_CLICKS_PATH, '[]');
        } else {
          let parsed = JSON.parse(fs.readFileSync(TMP_CLICKS_PATH, 'utf8'));
          if (body && body.id) parsed = parsed.filter(c => String(c.id) !== String(body.id));
          else if (body && Array.isArray(body.ids)) {
            const idSet = new Set(body.ids.map(String));
            parsed = parsed.filter(c => !idSet.has(String(c.id)));
          }
          fs.writeFileSync(TMP_CLICKS_PATH, JSON.stringify(parsed));
        }
      }
      return res.status(200).json({ status: 'success' });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
