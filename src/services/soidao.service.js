/**
 * Server-to-Server Bridge Client for Soi Dao Credit Lucky Draw (`soi-dao-credit-app`).
 * Authenticates via shared secret (`SOIDAO_BRIDGE_SECRET`) and forwards the real
 * DmCare admin name & RBAC role so Soidao records exact actor attribution in
 * locked_by, paid_by, voided_by, and audit_logs.
 */
export function createSoidaoService({ baseUrl = '', bridgeSecret = '', fetchImpl = fetch } = {}) {
  const cleanBaseUrl = String(baseUrl || '').trim().replace(/\/+$/, '');
  const cleanSecret = String(bridgeSecret || '').trim();
  const isConfigured = Boolean(cleanBaseUrl && cleanSecret.length >= 16);

  async function request({ method = 'GET', apiPath, query = null, body = null, actor = 'dmcare-admin', role = 'STAFF' }) {
    if (!isConfigured) {
      const err = new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อระบบสอยดาว (SOIDAO_BASE_URL และ SOIDAO_BRIDGE_SECRET)');
      err.statusCode = 503;
      throw err;
    }

    const url = new URL(`${cleanBaseUrl}${apiPath}`);
    if (query && typeof query === 'object') {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && String(v) !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers = {
      'X-DmCare-Bridge-Key': cleanSecret,
      'X-DmCare-Actor': encodeURIComponent(String(actor || 'dmcare-admin').slice(0, 64)),
      'X-DmCare-Role': role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'STAFF',
      Accept: 'application/json',
    };

    const opts = {
      method,
      headers,
      signal: AbortSignal.timeout(12_000),
    };

    if (body !== null && method !== 'GET' && method !== 'HEAD') {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }

    let res;
    try {
      res = await fetchImpl(url.toString(), opts);
    } catch (networkErr) {
      const err = new Error(`ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์สอยดาวได้ (${networkErr.message || 'timeout'})`);
      err.statusCode = 502;
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        const err = new Error('รหัสลับเชื่อมต่อสอยดาว (SOIDAO_BRIDGE_SECRET) ไม่ตรงกัน หรือยังไม่ได้ตั้งค่าฝั่งสอยดาว');
        err.statusCode = 502;
        err.payload = data;
        throw err;
      }
      const err = new Error(data?.error || `Soidao API error (${res.status})`);
      err.statusCode = res.status;
      err.payload = data;
      throw err;
    }
    return data;
  }

  return {
    isConfigured,
    baseUrl: cleanBaseUrl,

    getSummary({ actor, role }) {
      return request({ method: 'GET', apiPath: '/api/admin/dashboard', actor, role });
    },

    lookupClaim({ code, actor, role }) {
      return request({ method: 'GET', apiPath: '/api/admin/claims/lookup', query: { code }, actor, role });
    },

    listClaims({ status = 'ALL', q = '', page = 1, pageSize = 25, actor, role }) {
      return request({
        method: 'GET',
        apiPath: '/api/admin/claims',
        query: { status, q, page, pageSize },
        actor,
        role,
      });
    },

    lockClaims({ claimCode, claimCodes, actor, role }) {
      return request({
        method: 'POST',
        apiPath: '/api/admin/claims/lock',
        body: claimCodes ? { claimCodes } : { claimCode },
        actor,
        role,
      });
    },

    unlockClaim({ claimCode, actor, role }) {
      return request({
        method: 'POST',
        apiPath: '/api/admin/claims/unlock',
        body: { claimCode },
        actor,
        role,
      });
    },

    payClaims({ claimCode, claimCodes, confirmUsername, payoutRef = '', actor, role }) {
      return request({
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

    voidClaim({ claimCode, reason, restoreStars = false, restoreSalt = true, actor, role }) {
      return request({
        method: 'POST',
        apiPath: '/api/admin/claims/void',
        body: { claimCode, reason, restoreStars, restoreSalt },
        actor,
        role,
      });
    },

    getReconciliation({ actor, role }) {
      return request({ method: 'GET', apiPath: '/api/admin/reconciliation', actor, role });
    },
  };
}
