/**
 * Dynamic Contact Dispatcher & Click Analytics Engine (TopCuteGirls)
 * Applies page-level master contact updates (Admin Panel / Cloud API / LocalStorage / Config)
 * and tracks Call & WhatsApp button clicks with session duration.
 */
(function () {
  const PAGE_LOAD_TIME = Date.now();
  const CONTACTS_STORAGE_KEY = 'tcg_admin_contacts_v1';
  const CONTACTS_META_KEY = 'tcg_admin_contacts_meta_v1';
  const CLICKS_STORAGE_KEY = 'tcg_clicks_data';
  let activePhone = '';
  let activeWhatsapp = '';
  let activeDisplay = '';
  let activePageId = '';

  function resolveRootPrefix() {
    return window.location.protocol === 'file:' ? './' : '/';
  }

  function resolvePageId() {
    if (window.PAGE_CONTACT && window.PAGE_CONTACT.id) {
      return String(window.PAGE_CONTACT.id).toLowerCase();
    }
    const cleanPath = window.location.pathname.replace(/\/+$/, '');
    const seg = cleanPath.split('/').pop() || '';
    const cleaned = seg.replace(/\.html?$/i, '').toLowerCase();
    return cleaned || 'index';
  }

  function resolvePageFilename() {
    const id = resolvePageId();
    return id === 'index' ? 'index.html' : id + '.html';
  }

  function normalizePhoneDigits(val) {
    return String(val || '').replace(/\D+/g, '');
  }

  function formatDisplay(phoneDigits, explicitDisplay) {
    if (explicitDisplay && String(explicitDisplay).trim()) {
      return String(explicitDisplay).trim();
    }
    return phoneDigits ? '+91-' + phoneDigits : '+91-000000000';
  }

  function formatWaDigits(waRaw, phoneDigits) {
    const cleaned = String(waRaw || '').replace(/\D+/g, '');
    if (cleaned) return cleaned;
    if (!phoneDigits) return '91000000000';
    return phoneDigits.length === 10 || phoneDigits === '000000000'
      ? '91' + phoneDigits
      : phoneDigits;
  }

  function getLocalUpdatedAt() {
    try {
      const meta = JSON.parse(localStorage.getItem(CONTACTS_META_KEY) || '{}');
      return Number(meta && meta.updatedAt ? meta.updatedAt : 0);
    } catch (e) {
      return 0;
    }
  }

  function getResolvedContact() {
    const pageId = resolvePageId();
    let cfg = null;

    // 1. Check Admin LocalStorage Override (instant cross-tab update)
    try {
      const stored = localStorage.getItem(CONTACTS_STORAGE_KEY);
      if (stored) {
        const allContacts = JSON.parse(stored);
        if (allContacts) {
          cfg = allContacts[pageId] || (pageId === 'oldmanali' ? allContacts['manali'] : null) || null;
        }
      }
    } catch (e) { }

    // 2. Fall back to inline PAGE_CONTACT or SITE_CONTACTS master registry
    if (!cfg && window.PAGE_CONTACT) {
      cfg = window.PAGE_CONTACT;
    } else if (!cfg && window.SITE_CONTACTS) {
      cfg = window.SITE_CONTACTS[pageId] || (pageId === 'oldmanali' ? window.SITE_CONTACTS['manali'] : null) || null;
    }

    if (!cfg && window.PAGE_CONTACT) {
      cfg = window.PAGE_CONTACT;
    }

    const rawPhone = (cfg && cfg.phone) ? String(cfg.phone).trim() : (window.PAGE_CONTACT && window.PAGE_CONTACT.phone) || '000000000';
    const cleanPhone = normalizePhoneDigits(rawPhone) || '000000000';
    const waPhone = formatWaDigits(cfg && cfg.whatsapp, cleanPhone);
    const displayPhone = formatDisplay(cleanPhone, cfg && (cfg.display || cfg.display_format));

    return {
      pageId: pageId,
      phone: cleanPhone,
      whatsapp: waPhone,
      display: displayPhone
    };
  }

  function updateContacts() {
    const resolved = getResolvedContact();
    activePageId = resolved.pageId;
    activePhone = resolved.phone;
    activeWhatsapp = resolved.whatsapp;
    activeDisplay = resolved.display;

    if (window.PAGE_CONTACT) {
      window.PAGE_CONTACT.phone = activePhone;
      window.PAGE_CONTACT.whatsapp = activeWhatsapp;
      window.PAGE_CONTACT.display = activeDisplay;
    }

    const phoneTextPattern = /(\+91[-\s]*)?\d[\d\s\-]{4,}/;

    // 1. Update all tel: links on the page (preserving optional "Call " prefix)
    document.querySelectorAll('a[href^="tel:"], a[href^="TEL:"]').forEach(function (el) {
      el.setAttribute('href', 'tel:' + activePhone);
      const innerSpan = el.querySelector('span');
      if (innerSpan && phoneTextPattern.test(innerSpan.textContent)) {
        const orig = innerSpan.textContent.trim();
        innerSpan.textContent = /^Call\s+/i.test(orig) ? ('Call ' + activeDisplay) : activeDisplay;
      } else if (el.children.length === 0 && phoneTextPattern.test(el.textContent)) {
        const orig = el.textContent.trim();
        el.textContent = /^Call\s+/i.test(orig) ? ('Call ' + activeDisplay) : activeDisplay;
      }
    });

    // 2. Update all WhatsApp wa.me links while preserving pre-filled ?text= messages
    document.querySelectorAll('a[href*="wa.me/"]').forEach(function (el) {
      const currentHref = el.getAttribute('href') || '';
      const qIndex = currentHref.indexOf('?');
      const queryPart = qIndex !== -1 ? currentHref.slice(qIndex) : '';
      el.setAttribute('href', 'https://wa.me/' + activeWhatsapp + queryPart);
    });

    // 3. Update floating action buttons explicitly
    const floatCall = document.getElementById('floating-call-btn');
    if (floatCall) {
      floatCall.setAttribute('href', 'tel:' + activePhone);
    }
    const floatWa = document.getElementById('floating-whatsapp-btn');
    if (floatWa) {
      const curWa = floatWa.getAttribute('href') || '';
      const qIndex = curWa.indexOf('?');
      const queryPart = qIndex !== -1 ? curWa.slice(qIndex) : '';
      floatWa.setAttribute('href', 'https://wa.me/' + activeWhatsapp + queryPart);
    }

    // 4. Update explicit data-contact elements
    document.querySelectorAll('[data-contact="phone"]').forEach(function (el) {
      el.textContent = activePhone;
      if (el.tagName === 'A') el.setAttribute('href', 'tel:' + activePhone);
    });
    document.querySelectorAll('[data-contact="phone-display"], [data-contact="display"]').forEach(function (el) {
      el.textContent = activeDisplay;
    });
    document.querySelectorAll('[data-contact="whatsapp"]').forEach(function (el) {
      el.textContent = '+' + activeWhatsapp;
      if (el.tagName === 'A') el.setAttribute('href', 'https://wa.me/' + activeWhatsapp);
    });

    // 5. Update JSON-LD Schema dynamically if present
    document.querySelectorAll('script[type="application/ld+json"]').forEach(function (s) {
      if (s.textContent.indexOf('"telephone"') !== -1) {
        s.textContent = s.textContent.replace(/"telephone":\s*"[^"]+"/g, '"telephone": "' + activeDisplay + '"');
      }
    });
  }

  function applyServerContactsSnapshot(contactsMap, remoteUpdatedAt) {
    if (!contactsMap || typeof contactsMap !== 'object') return;
    const localUpdatedAt = getLocalUpdatedAt();
    const hasLocal = !!localStorage.getItem(CONTACTS_STORAGE_KEY);
    // Remote wins if remote snapshot is newer than local OR this browser has no local override yet
    if (!hasLocal || remoteUpdatedAt > localUpdatedAt) {
      try {
        localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(contactsMap));
        if (remoteUpdatedAt > 0) {
          localStorage.setItem(CONTACTS_META_KEY, JSON.stringify({ updatedAt: remoteUpdatedAt }));
        }
      } catch (e) { }
      const pageId = resolvePageId();
      const entry = contactsMap[pageId] || (pageId === 'oldmanali' ? contactsMap['manali'] : null);
      if (entry) {
        window.SITE_CONTACTS = window.SITE_CONTACTS || {};
        window.SITE_CONTACTS[pageId] = {
          phone: entry.phone,
          whatsapp: entry.whatsapp,
          display: entry.display_format || ('+91-' + entry.phone)
        };
      }
      updateContacts();
    }
  }

  // Fetch live contacts from Vercel /api/config first, then fall back to /admin/data/contacts.json
  function syncFromServerContacts() {
    if (window.location.protocol === 'file:') return;
    const rootPrefix = resolveRootPrefix();

    fetch(rootPrefix + 'api/config?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) {
        const ct = (r.headers.get('content-type') || '').toLowerCase();
        if (r.ok && ct.indexOf('application/json') !== -1) return r.json();
        throw new Error('api/config unavailable');
      })
      .then(function (payload) {
        if (payload && payload.contacts) {
          applyServerContactsSnapshot(payload.contacts, Number(payload.updatedAt || 0));
        }
      })
      .catch(function () {
        fetch(rootPrefix + 'admin/data/contacts.json?t=' + Date.now(), { cache: 'no-store' })
          .then(function (r2) { return r2.ok ? r2.json() : null; })
          .then(function (data) {
            if (data && typeof data === 'object') {
              const pageId = resolvePageId();
              const serverEntry = data[pageId] || (pageId === 'oldmanali' ? data['manali'] : null);
              if (serverEntry && !localStorage.getItem(CONTACTS_STORAGE_KEY)) {
                window.SITE_CONTACTS = window.SITE_CONTACTS || {};
                window.SITE_CONTACTS[pageId] = {
                  phone: serverEntry.phone,
                  whatsapp: serverEntry.whatsapp,
                  display: serverEntry.display_format || ('+91-' + serverEntry.phone)
                };
                updateContacts();
              }
            }
          })
          .catch(function () { });
      });
  }

  function formatDuration(seconds) {
    if (seconds < 60) return seconds + 's';
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return mins + 'm ' + secs + 's';
  }

  function getDeviceType() {
    const ua = navigator.userAgent || '';
    if (/tablet|ipad/i.test(ua)) return 'Tablet';
    if (/mobile|android|iphone|ipod/i.test(ua)) return 'Mobile';
    return 'Desktop';
  }

  function sendClickToBackend(clickData) {
    if (window.location.protocol === 'file:') return;
    const bodyStr = JSON.stringify(clickData);
    const rootPrefix = resolveRootPrefix();
    let cachedEp = '';
    try { cachedEp = sessionStorage.getItem('tcg_track_ep') || ''; } catch (e) { }

    if (cachedEp) {
      try {
        if (navigator.sendBeacon) {
          navigator.sendBeacon(cachedEp, new Blob([bodyStr], { type: 'application/json' }));
          return;
        }
      } catch (e) { }
      fetch(cachedEp, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyStr,
        keepalive: true
      }).catch(function () { });
      return;
    }

    fetch(rootPrefix + 'admin/api.php?action=record_click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bodyStr,
      keepalive: true
    })
      .then(function (res) {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.indexOf('application/json') !== -1) {
          try { sessionStorage.setItem('tcg_track_ep', rootPrefix + 'admin/api.php?action=record_click'); } catch (e) { }
          return;
        }
        throw new Error('PHP API inactive');
      })
      .catch(function () {
        fetch('/api/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
          keepalive: true
        })
          .then(function (r2) {
            if (r2.ok) {
              try { sessionStorage.setItem('tcg_track_ep', '/api/track'); } catch (e) { }
            }
          })
          .catch(function () { });
      });
  }

  function recordClick(type, label) {
    const durationSeconds = Math.max(0, Math.round((Date.now() - PAGE_LOAD_TIME) / 1000));
    const now = new Date();
    const clickData = {
      id: 'clk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      site: 'TopCuteGirls',
      type: type,
      page: resolvePageFilename(),
      pageId: resolvePageId(),
      label: (label || (type === 'whatsapp' ? 'WhatsApp Chat' : 'Call Now')).slice(0, 120),
      phone: type === 'whatsapp' ? ('+' + (activeWhatsapp || '91000000000')) : (activeDisplay || '+91-000000000'),
      durationSeconds: durationSeconds,
      durationFormatted: formatDuration(durationSeconds),
      timestamp: now.toISOString(),
      localTime: now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      device: getDeviceType()
    };

    try {
      const existing = JSON.parse(localStorage.getItem(CLICKS_STORAGE_KEY) || '[]');
      existing.unshift(clickData);
      if (existing.length > 5000) existing.length = 5000;
      localStorage.setItem(CLICKS_STORAGE_KEY, JSON.stringify(existing));
    } catch (e) { }

    try {
      window.dispatchEvent(new CustomEvent('tcg_click_recorded', { detail: clickData }));
    } catch (e) { }

    sendClickToBackend(clickData);
  }

  document.addEventListener('click', function (e) {
    const target = e.target;
    const anchor = target && target.closest ? target.closest('a') : null;
    if (!anchor) return;

    const href = (anchor.getAttribute('href') || '').trim();
    const hrefLower = href.toLowerCase();
    const id = anchor.id || '';

    let type = null;
    if (id === 'floating-call-btn' || hrefLower.startsWith('tel:')) {
      type = 'call';
    } else if (id === 'floating-whatsapp-btn' || hrefLower.indexOf('wa.me/') !== -1) {
      type = 'whatsapp';
    }
    if (!type) return;

    let label = '';
    if (id === 'floating-call-btn') {
      label = 'Floating Call Button';
    } else if (id === 'floating-whatsapp-btn') {
      label = 'Floating WhatsApp Button';
    } else {
      label = (anchor.textContent || anchor.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    }

    recordClick(type, label);
  }, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      updateContacts();
      syncFromServerContacts();
    });
  } else {
    updateContacts();
    syncFromServerContacts();
  }

  window.addEventListener('storage', function (e) {
    if (e.key === CONTACTS_STORAGE_KEY || e.key === CONTACTS_META_KEY) {
      updateContacts();
    }
  });

  window.TopCuteTracker = {
    updateContacts: updateContacts,
    refreshContactNumbers: updateContacts,
    recordClick: recordClick,
    getPageId: resolvePageId
  };
  window.refreshContactNumbers = updateContacts;
})();
