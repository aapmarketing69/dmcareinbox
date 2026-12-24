/**
 * Multi-Site Server-to-Server Bridge Client for Soi Dao / Lucky Wheel Credit Campaigns (`soi-dao-credit-app`).
 * Supports connecting multiple brand instances (e.g. APOLLO / APPG + 4KING / 4KG) in one DmCare inbox.
 * Authenticates via shared secret (`SOIDAO_BRIDGE_SECRET` or per-site secret) and forwards the real
 * DmCare admin name & RBAC role so each campaign server records exact actor attribution.
 */

function normalizeSiteList({ baseUrl = '', bridgeSecret = '', sites = [] }) {
  const defaultSecret = String(bridgeSecret || '').trim();
  const normalized = [];
  const seenUrls = new Set();

  const addEntry = (raw, idx) => {
    const cleanUrl = String(raw?.baseUrl || raw?.url || '').trim().replace(/\/+$/, '');
    const cleanSecret = String(raw?.secret || raw?.bridgeSecret || defaultSecret).trim();
    if (!cleanUrl || cleanSecret.length < 16) return;
    if (seenUrls.has(cleanUrl.toLowerCase())) return;
    seenUrls.add(cleanUrl.toLowerCase());

    const lowerUrl = cleanUrl.toLowerCase();
    let prefix = String(raw?.prefix || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!prefix) {
      if (lowerUrl.includes('4king') || lowerUrl.includes('4kg')) prefix = '4KG';
      else if (lowerUrl.includes('apollo') || lowerUrl.includes('appg')) prefix = 'APPG';
    }

    let label = String(raw?.label || '').trim();
    if (!label) {
      if (prefix === '4KG') label = '4KING (4KG)';
      else if (prefix === 'APPG') label = 'APOLLO (APPG)';
      else {
        try {
          const host = new URL(cleanUrl).hostname.split('.')[0];
          label = prefix ? `${host.toUpperCase()} (${prefix})` : host.toUpperCase();
        } catch {
          label = prefix ? `เว็บ ${prefix}` : `สอยดาว #${idx}`;
        }
      }
    }

    const id = String(raw?.id || prefix || `site${idx}`)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '') || `site${idx}`;

    const matchSet = new Set(
      (Array.isArray(raw?.matchShops) ? raw.matchShops : [])
        .map((m) => String(m || '').trim().toLowerCase())
        .filter(Boolean)
    );
    if (prefix) matchSet.add(prefix.toLowerCase());
    if (lowerUrl.includes('apollo')) matchSet.add('apollo');
    if (lowerUrl.includes('4king')) matchSet.add('4king');

    const legacyPrefixes = Array.isArray(raw?.legacyPrefixes)
      ? raw.legacyPrefixes.map((p) => String(p || '').trim().toUpperCase()).filter(Boolean)
      : [];

    normalized.push({
      id,
      label,
      prefix,
      legacyPrefixes,
      baseUrl: cleanUrl,
      secret: cleanSecret,
      matchShops: Array.from(matchSet),
    });
  };

  if (Array.isArray(sites) && sites.length > 0) {
    sites.forEach((entry, i) => addEntry(entry, i + 1));
  }
  if (baseUrl) {
    addEntry({ baseUrl, secret: defaultSecret }, normalized.length + 1);
  }
  if (normalized.length > 0 && !normalized.some((s) => s.legacyPrefixes.includes('SD'))) {
    normalized[0].legacyPrefixes.push('SD');
  }

  return normalized;
}

function toPublicSite(site) {
  if (!site) return null;
  return {
    id: site.id,
    label: site.label,
    prefix: site.prefix,
    legacyPrefixes: site.legacyPrefixes,
    baseUrl: site.baseUrl,
    matchShops: site.matchShops,
  };
}

export function createSoidaoService({ baseUrl = '', bridgeSecret = '', sites = [], fetchImpl = fetch } = {}) {
  const siteList = normalizeSiteList({ baseUrl, bridgeSecret, sites });
  const isConfigured = siteList.length > 0;

  function detectSiteByCodeOrUser(rawInput) {
    const raw = String(rawInput || '').trim().toUpperCase();
    if (!raw || siteList.length === 0) return null;

    // 1. Claim code format: e.g. 4KG-D01-ABC123, 4KG-D01-M-ABC123, APPG-D06-XYZ999, SD-D09-ABC123
    const codeMatch = raw.match(/^([A-Z0-9]{2,8})-[A-Z0-9]{2,8}-(?:M-)?[A-Z0-9]{4,12}$/);
    if (codeMatch) {
      const codePrefix = codeMatch[1];
      const byExactPrefix = siteList.find((s) => s.prefix && s.prefix === codePrefix);
      if (byExactPrefix) return byExactPrefix;
      const byLegacy = siteList.find((s) => s.legacyPrefixes.includes(codePrefix));
      if (byLegacy) return byLegacy;
    }

    // 2. Prefixed username format: e.g. 4KG0812345678, APPG0899991111
    for (const s of siteList) {
      if (!s.prefix) continue;
      if (raw.startsWith(s.prefix) && /\d{4,}/.test(raw.slice(s.prefix.length))) {
        return s;
      }
    }

    return null;
  }

  function resolveSite({ siteId = '', code = '', codes = null } = {}) {
    if (siteList.length === 0) return null;

    // Priority 1: Auto-route by claim code / prefixed username (prevents cross-brand mistakes!)
    const candidates = [];
    if (code) candidates.push(code);
    if (Array.isArray(codes)) candidates.push(...codes);
    for (const c of candidates) {
      const matched = detectSiteByCodeOrUser(c);
      if (matched) return matched;
    }

    // Priority 2: Explicit siteId (from popup switcher or channel context)
    const wanted = String(siteId || '').trim().toLowerCase();
    if (wanted) {
      const exact = siteList.find(
        (s) => s.id === wanted || (s.prefix && s.prefix.toLowerCase() === wanted)
      );
      if (exact) return exact;
    }

    // Priority 3: Primary default site
    return siteList[0];
  }

  async function request({
    siteId = '',
    routeCode = '',
    routeCodes = null,
    method = 'GET',
    apiPath,
    query = null,
    body = null,
    timeoutMs = 12_000,
    actor = 'dmcare-admin',
    role = 'STAFF',
  }) {
    if (!isConfigured) {
      const err = new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อระบบสอยดาว (SOIDAO_BASE_URL และ SOIDAO_BRIDGE_SECRET)');
      err.statusCode = 503;
      throw err;
    }

    const site = resolveSite({ siteId, code: routeCode, codes: routeCodes });
    const url = new URL(`${site.baseUrl}${apiPath}`);
    if (query && typeof query === 'object') {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && String(v) !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers = {
      'X-DmCare-Bridge-Key': site.secret,
      'X-DmCare-Actor': encodeURIComponent(String(actor || 'dmcare-admin').slice(0, 64)),
      'X-DmCare-Role': role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'STAFF',
      Accept: 'application/json',
    };

    const opts = {
      method,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    };

    if (body !== null && method !== 'GET' && method !== 'HEAD') {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }

    let res;
    try {
      res = await fetchImpl(url.toString(), opts);
    } catch (networkErr) {
      const err = new Error(`ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ ${site.label} ได้ (${networkErr.message || 'timeout'})`);
      err.statusCode = 502;
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        const err = new Error(`รหัสลับเชื่อมต่อ ${site.label} (SOIDAO_BRIDGE_SECRET) ไม่ตรงกัน หรือยังไม่ได้ตั้งค่าฝั่งเว็บกิจกรรม`);
        err.statusCode = 502;
        err.payload = data;
        throw err;
      }
      const err = new Error(data?.error || `${site.label} API error (${res.status})`);
      err.statusCode = res.status;
      err.payload = data;
      throw err;
    }
    return { ...data, site: toPublicSite(site) };
  }

  return {
    isConfigured,
    baseUrl: siteList[0]?.baseUrl || '',
    getPublicSites() {
      return siteList.map(toPublicSite);
    },
    resolveSite,

    getSummary({ siteId = '', actor, role }) {
      return request({ siteId, method: 'GET', apiPath: '/api/admin/dashboard', actor, role });
    },

    lookupClaim({ siteId = '', code, actor, role }) {
      return request({
        siteId,
        routeCode: code,
        method: 'GET',
        apiPath: '/api/admin/claims/lookup',
        query: { code },
        actor,
        role,
      });
    },

    listClaims({ siteId = '', status = 'ALL', q = '', page = 1, pageSize = 25, actor, role }) {
      return request({
        siteId,
        routeCode: q,
        method: 'GET',
        apiPath: '/api/admin/claims',
        query: { status, q, page, pageSize },
        actor,
        role,
      });
    },

    lockClaims({ siteId = '', claimCode, claimCodes, actor, role }) {
      return request({
        siteId,
        routeCode: claimCode,
        routeCodes: claimCodes,
        method: 'POST',
        apiPath: '/api/admin/claims/lock',
        body: claimCodes ? { claimCodes } : { claimCode },
        actor,
        role,
      });
    },

    unlockClaim({ siteId = '', claimCode, actor, role }) {
      return request({
        siteId,
        routeCode: claimCode,
        method: 'POST',
        apiPath: '/api/admin/claims/unlock',
        body: { claimCode },
        actor,
        role,
      });
    },

    payClaims({ siteId = '', claimCode, claimCodes, confirmUsername, payoutRef = '', actor, role }) {
      return request({
        siteId,
        routeCode: claimCode || confirmUsername,
        routeCodes: claimCodes,
        method: 'POST',
        apiPath: '/api/admin/claims/pay',
        body: {
          ...(claimCodes ? { claimCodes } : { claimCode }),
          confirmUsername,
          payoutRef,
        },
        actor,
        role,
      });
    },

    voidClaim({ siteId = '', claimCode, reason, restoreStars = false, restoreSalt = true, actor, role }) {
      return request({
        siteId,
        routeCode: claimCode,
        method: 'POST',
        apiPath: '/api/admin/claims/void',
        body: { claimCode, reason, restoreStars, restoreSalt },
        actor,
        role,
      });
    },

    getReconciliation({ siteId = '', actor, role }) {
      return request({ siteId, method: 'GET', apiPath: '/api/admin/reconciliation', actor, role });
    },

    listImports({ siteId = '', actor, role }) {
      return request({ siteId, method: 'GET', apiPath: '/api/admin/imports', actor, role });
    },

    previewImport({ siteId = '', cutoffDate = '', rawText = '', fileBase64 = '', fileName = '', files = null, autoDetectDate = false, actor, role }) {
      return request({
        siteId,
        method: 'POST',
        apiPath: '/api/admin/imports/preview',
        body: {
          cutoffDate,
          rawText,
          autoDetectDate: Boolean(autoDetectDate),
          ...(Array.isArray(files) && files.length > 0 ? { files } : {}),
          ...(fileBase64 ? { fileBase64, fileName } : {}),
        },
        timeoutMs: 30_000,
        actor,
        role,
      });
    },

    commitImport({ siteId = '', cutoffDate = '', rawText = '', fileBase64 = '', fileName = '', files = null, note = '', mode = 'NORMAL', actor, role }) {
      return request({
        siteId,
        method: 'POST',
        apiPath: '/api/admin/imports/commit',
        body: {
          cutoffDate,
          rawText,
          ...(Array.isArray(files) && files.length > 0 ? { files } : {}),
          ...(fileBase64 ? { fileBase64, fileName } : {}),
          note,
          mode,
        },
        timeoutMs: 45_000,
        actor,
        role,
      });
    },
  };
}
