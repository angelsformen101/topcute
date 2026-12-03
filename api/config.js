const fs = require('fs');
const path = require('path');

const CLOUD_CONTACTS_URL = 'https://api.restful-api.dev/objects/ff808181a2289a8e01a23d2e379273d1';
const TMP_CONTACTS_PATH = '/tmp/tcg_contacts_config.json';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36';

// Deterministic sorted order of all 30 directory page IDs for compact bitmask cloud storage
const PAGE_IDS = [
  'ahmedabad', 'bangalore', 'bhimtal', 'bulandshahr', 'chandigarh',
  'dehradun-isbt', 'dehradun', 'delhi', 'ghaziabad', 'gurgaon',
  'haldwani', 'harrawala-doiwala', 'herbertpur-premnagar', 'himachal', 'hyderabad',
  'index', 'indore', 'jaipur', 'lucknow', 'mumbai',
  'mussoorie', 'nainital', 'noida', 'oldmanali', 'pune',
  'rajpur-road-mussoorie-road', 'ramnagar', 'rishikesh', 'rudrapur', 'selaqui-ghanta-ghar'
];

let memCache = { ts: 0, payload: null };

function getKvBackend() {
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

function readStaticDefaults() {
  const defaultsPath = path.join(process.cwd(), 'admin', 'data', 'contacts.json');
  try {
    if (fs.existsSync(defaultsPath)) {
      const parsed = JSON.parse(fs.readFileSync(defaultsPath, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (e) { }
  const fallback = {};
  PAGE_IDS.forEach(id => {
    fallback[id] = {
      id,
      filename: id === 'index' ? 'index.html' : `${id}.html`,
      phone: '000000000',
      whatsapp: '91000000000',
      display_format: '+91-000000000'
    };
  });
  return fallback;
}

function encodeCompactContacts(contacts, updatedAt) {
  const groups = {};
  PAGE_IDS.forEach((id, idx) => {
    const c = contacts[id] || {};
    const phone = String(c.phone || '000000000').replace(/\D+/g, '') || '000000000';
    const wa = String(c.whatsapp || ('91' + phone)).replace(/\D+/g, '') || ('91' + phone);
    if (phone === '000000000' && wa === '91000000000') return;
    const defaultWa = phone.length === 10 ? '91' + phone : ('91' + phone);
    const key = wa === defaultWa ? phone : `${phone}|${wa}`;
    groups[key] = (groups[key] || 0) | (1 << idx);
  });
  const hexGroups = {};
  Object.keys(groups).forEach(k => {
    hexGroups[k] = (groups[k] >>> 0).toString(16);
  });
  return { u: Number(updatedAt || Date.now()), m: hexGroups };
}

function decodeCompactToContacts(compact, baseDefaults) {
  const out = {};
  Object.keys(baseDefaults).forEach(id => {
    out[id] = Object.assign({}, baseDefaults[id]);
  });
  if (!compact || typeof compact !== 'object' || !compact.m) {
    return out;
  }
  const updatedAt = Number(compact.u || 0);
  // Start all 30 pages at 000000000 if remote snapshot explicitly came from admin edit (u > 0)
  if (updatedAt > 0) {
    PAGE_IDS.forEach(id => {
      if (!out[id]) out[id] = { id, filename: id === 'index' ? 'index.html' : `${id}.html` };
      out[id].phone = '000000000';
      out[id].whatsapp = '91000000000';
      out[id].display_format = '+91-000000000';
    });
  }
  Object.entries(compact.m).forEach(([key, hexMask]) => {
    const mask = parseInt(String(hexMask), 16) >>> 0;
    const parts = String(key).split('|');
    const phone = parts[0] || '000000000';
    const wa = parts[1] || (phone === '000000000' ? '91000000000' : ('91' + phone));
    const display = '+91-' + phone;
    PAGE_IDS.forEach((id, idx) => {
      if ((mask & (1 << idx)) !== 0) {
        if (!out[id]) out[id] = { id, filename: id === 'index' ? 'index.html' : `${id}.html` };
        out[id].phone = phone;
        out[id].whatsapp = wa;
        out[id].display_format = display;
        out[id].is_custom = phone !== '000000000';
      }
    });
  });
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const kv = getKvBackend();
  const baseDefaults = readStaticDefaults();

  if (req.method === 'GET') {
    const forceFresh = req.query && (req.query.fresh === '1' || req.query.fresh === 'true');
    if (!forceFresh && memCache.payload && (Date.now() - memCache.ts) < 8000) {
      return res.status(200).json(memCache.payload);
    }

    // 1. Check Vercel KV / Upstash Redis if available
    if (kv) {
      try {
        const raw = await kvCommand(kv, 'GET', 'tcg:contacts_config');
        if (raw) {
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (parsed && parsed.contacts) {
            memCache = { ts: Date.now(), payload: parsed };
            return res.status(200).json(parsed);
          }
        }
      } catch (e) { }
    }

    // 2. Fetch persistent cloud JSON store (compact bitmask)
    try {
      const r = await fetch(CLOUD_CONTACTS_URL + '?_=' + Date.now(), {
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
        cache: 'no-store'
      });
      if (r.ok) {
        const obj = await r.json();
        if (obj && obj.data) {
          const updatedAt = Number(obj.data.u || obj.data.updatedAt || 0);
          const mergedContacts = obj.data.m
            ? decodeCompactToContacts(obj.data, baseDefaults)
            : baseDefaults;
          const payload = { updatedAt, contacts: mergedContacts, source: 'cloud' };
          memCache = { ts: Date.now(), payload };
          try { fs.writeFileSync(TMP_CONTACTS_PATH, JSON.stringify(payload)); } catch (e) { }
          return res.status(200).json(payload);
        }
      }
    } catch (e) { }

    // 3. Fallback /tmp or static contacts.json
    try {
      if (fs.existsSync(TMP_CONTACTS_PATH)) {
        const tmp = JSON.parse(fs.readFileSync(TMP_CONTACTS_PATH, 'utf8'));
        if (tmp && tmp.contacts) return res.status(200).json(tmp);
      }
    } catch (e) { }

    return res.status(200).json({ updatedAt: 0, contacts: baseDefaults, source: 'static' });
  }

  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = {}; }
    }
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ status: 'error', message: 'Invalid JSON payload' });
    }

    const incomingContacts = body.contacts || body.data || {};
    const updatedAt = Number(body.updatedAt || Date.now());
    const merged = {};
    Object.keys(baseDefaults).forEach(id => {
      merged[id] = Object.assign({}, baseDefaults[id], incomingContacts[id] || {});
    });

    const fullPayload = { updatedAt, contacts: merged, source: 'api' };
    memCache = { ts: Date.now(), payload: fullPayload };
    try { fs.writeFileSync(TMP_CONTACTS_PATH, JSON.stringify(fullPayload)); } catch (e) { }

    let cloudSaved = false;
    if (kv) {
      try {
        await kvCommand(kv, 'SET', 'tcg:contacts_config', JSON.stringify(fullPayload));
        cloudSaved = true;
      } catch (e) { }
    }

    // Persist compact bitmask to cloud object so all serverless instances & browsers receive updates
    try {
      const compact = encodeCompactContacts(merged, updatedAt);
      const putRes = await fetch(CLOUD_CONTACTS_URL, {
        method: 'PUT',
        headers: {
          'User-Agent': BROWSER_UA,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          name: 'tcg_topcute_contacts_v1',
          data: compact
        })
      });
      if (putRes.ok) cloudSaved = true;
    } catch (e) { }

    return res.status(200).json({
      status: 'success',
      updatedAt,
      cloudSaved
    });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
