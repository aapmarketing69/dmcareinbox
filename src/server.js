import http from 'node:http';
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';

// Prefer IPv4 DNS first — prevents intermittent IPv6 ConnectTimeoutError / EAI_AGAIN to api.line.me on Railway
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // ignore if unsupported
}
import { Readable, Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { getConfig, ROOT_DIR } from './config.js';
import { createDatabase } from './db/index.js';
import { isWorkspaceAccessible } from './db/dashboard-utils.js';
import { createSseHub } from './realtime/sse.hub.js';
import { createChatService } from './services/chat.service.js';
import { downloadLineMessageContent } from './channels/line.adapter.js';
import { createPresenceService } from './services/presence.service.js';
import { createUploadService } from './services/upload.service.js';
import { createSoidaoService } from './services/soidao.service.js';
import { parseThaiSlipQr } from './services/slip-qr.service.js';
import { parseVoucherUpload, buildSpreadsheetXls, buildSampleVouchersXls } from './services/xls.service.js';
import { verifyEvidenceBundle, createManualEvidenceSubmission } from './services/fraud-ai.service.js';
import {
  PERMISSION_KEYS,
  SESSION_COOKIE_NAME,
  LEGACY_SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  createSignedActionToken,
  deriveLegacyRoleFromPermissions,
  getAgentRank,
  getSessionTtlMs,
  parseCookies,
  verifyPassword,
  verifySessionToken,
  verifySignedActionToken,
} from './services/auth.service.js';
import { decryptSecret, encryptSecret } from './services/crypto.service.js';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  formatSecretForDisplay,
  generateQrSvg,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from './services/totp.service.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const PERMISSION_LABELS_TH = {
  can_see_all_channels: 'เห็นแชททุกร้าน',
  can_manage_channels: 'ตั้งค่า/พัก/ปรับสีร้านค้า',
  can_use_soidao: 'เช็ค & เติมเครดิตสอยดาว',
  can_soidao_import: 'นำเข้าไฟล์สอยดาว (Import)',
  can_soidao_void: 'ยกเลิกรหัสสอยดาว (Void)',
  can_manage_campaigns: 'จัดการกิจกรรม & โค้ด (.xls)',
  can_view_dashboard: 'ดูหน้า Dashboard สถิติ',
  can_view_audit_logs: 'ดู Audit Log',
  can_manage_team_board: 'แจกจ่ายงาน & โพสต์ประกาศ',
  can_manage_agents: 'จัดการทีม / Role / ฝ่าย',
};

function readRawBody(req, maxBytes = 1_048_576) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    ...BASE_SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

function isDisallowedSsrfUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  if (/^\/uploads\/[a-zA-Z0-9._-]+$/.test(clean)) return false;
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    return true;
  }
  if (parsed.protocol !== 'https:') return true;
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return true;
  }
  return false;
}

const DEFAULT_INSECURE_ENCRYPTION_KEYS = new Set([
  '',
  'dev-omnichannel-secret-key-please-change',
  'change-this-to-a-strong-32-byte-secret-in-production',
]);

export async function createApp({ dbPath, uploadsDir, pgPool = null, fetchImpl = fetch, configOverride = {} } = {}) {
  const config = { ...getConfig(), ...configOverride };

  // Production ENCRYPTION_KEY check: warn loudly without breaking existing production DBs whose tokens/2FA are already encrypted with the current key.
  // Opt-in strict fail-closed mode via STRICT_ENCRYPTION_KEY_GUARD=true (or configOverride.strictEncryptionKeyGuard).
  const encKey = String(config.encryptionKey || '').trim();
  const hasWeakEncryptionKey = DEFAULT_INSECURE_ENCRYPTION_KEYS.has(encKey) || encKey.length < 16;
  if (config.isProduction && hasWeakEncryptionKey) {
    const msg =
      'Production ENCRYPTION_KEY is using a default placeholder or is shorter than 16 characters. Rotate it carefully using a re-encryption migration.';
    if (config.strictEncryptionKeyGuard || process.env.STRICT_ENCRYPTION_KEY_GUARD === 'true') {
      throw new Error(`FATAL: ${msg}`);
    }
    console.warn(`[Security Warning] ${msg}`);
  }

  // Sliding-window brute-force rate limiters for Login & 2FA (per app instance)
  const loginFailBuckets = new Map(); // key -> timestamps[]
  const totpChallengeFails = new Map(); // tokenHash -> { count, lockedAt }
  const burnedTotpChallenges = new Map(); // tokenHash -> burnedAt
  const LOGIN_WINDOW_MS = 15 * 60 * 1000;
  const LOGIN_MAX_PER_EMAIL = 10;
  const LOGIN_MAX_PER_IP = 30;
  const TOTP_MAX_ATTEMPTS = 5;

  function getClientIp(req) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
    return req.socket?.remoteAddress || 'local';
  }

  function pruneAndCount(map, key, windowMs) {
    const now = Date.now();
    const arr = (map.get(key) || []).filter((ts) => now - ts < windowMs);
    if (arr.length === 0) map.delete(key);
    else map.set(key, arr);
    return arr;
  }

  function recordFailedLogin(ip, email) {
    const now = Date.now();
    for (const k of [`ip:${ip}`, `pair:${ip}::${email}`]) {
      const arr = pruneAndCount(loginFailBuckets, k, LOGIN_WINDOW_MS);
      arr.push(now);
      loginFailBuckets.set(k, arr);
    }
    if (loginFailBuckets.size > 5000) {
      for (const [k] of loginFailBuckets) {
        pruneAndCount(loginFailBuckets, k, LOGIN_WINDOW_MS);
      }
    }
  }

  function isLoginRateLimited(ip, email) {
    const ipFails = pruneAndCount(loginFailBuckets, `ip:${ip}`, LOGIN_WINDOW_MS);
    const pairFails = pruneAndCount(loginFailBuckets, `pair:${ip}::${email}`, LOGIN_WINDOW_MS);
    return pairFails.length >= LOGIN_MAX_PER_EMAIL || ipFails.length >= LOGIN_MAX_PER_IP;
  }

  function clearFailedLogin(ip, email) {
    loginFailBuckets.delete(`pair:${ip}::${email}`);
  }

  function hashChallengeToken(tok) {
    return crypto.createHash('sha256').update(String(tok || '')).digest('hex');
  }
  const database = await createDatabase({ config, dbPath, pgPool });
  const { repo, db, engine: dbEngine } = database;
  const sseHub = createSseHub();
  const presenceService = createPresenceService();

  const r2Config = config.r2AccountId
    ? {
        accountId: config.r2AccountId,
        accessKeyId: config.r2AccessKeyId,
        secretAccessKey: config.r2SecretAccessKey,
        bucket: config.r2Bucket,
        publicUrl: config.r2PublicUrl,
      }
    : null;
  const uploadService = createUploadService(uploadsDir || path.join(ROOT_DIR, 'data', 'uploads'), {
    r2Config,
    fetchImpl,
  });
  const chatService = createChatService({ repo, sseHub, config, uploadService, fetchImpl });
  const soidaoService = createSoidaoService({
    baseUrl: config.soidaoBaseUrl,
    bridgeSecret: config.soidaoBridgeSecret,
    sites: config.soidaoSites,
    fetchImpl,
  });
  const publicDir = path.join(ROOT_DIR, 'public');

  // Auto-compute content hashes for app.js & styles.css so Cloudflare / browsers ALWAYS fetch fresh UI after deploy
  function computePublicFileHash(relFile) {
    try {
      const buf = fs.readFileSync(path.join(publicDir, relFile));
      return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
    } catch {
      return String(Date.now());
    }
  }
  const assetVersionCss = computePublicFileHash('styles.css');
  const assetVersionJs = computePublicFileHash('app.js');

  const allowedMediaOrigins = new Set();
  for (const candidate of [config.r2PublicUrl, config.publicBaseUrl]) {
    if (!candidate) continue;
    try {
      allowedMediaOrigins.add(new URL(candidate).origin);
    } catch {
      // ignore invalid URL
    }
  }

  async function readAllowedMediaBuffer(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (!clean) {
      const err = new Error('ไม่พบ URL รูปภาพ');
      err.statusCode = 400;
      throw err;
    }

    // 1. Local upload path (/uploads/...)
    const localMatch = clean.match(/^\/uploads\/([a-zA-Z0-9._-]+)$/);
    if (localMatch) {
      const file = uploadService.resolveUpload(localMatch[1]);
      if (!file) {
        const err = new Error('ไม่พบไฟล์รูปภาพในระบบ');
        err.statusCode = 404;
        throw err;
      }
      return {
        buffer: fs.readFileSync(file.fullPath),
        mimeType: file.mimeType,
        filename: localMatch[1],
      };
    }

    // 2. Trusted Cloudflare R2 / Public origin only (strict SSRF protection)
    let parsed;
    try {
      parsed = new URL(clean);
    } catch {
      const err = new Error('รูปแบบ URL รูปภาพไม่ถูกต้อง');
      err.statusCode = 400;
      throw err;
    }
    if (!['https:', 'http:'].includes(parsed.protocol) || !allowedMediaOrigins.has(parsed.origin)) {
      const err = new Error('ไม่อนุญาตให้ดาวน์โหลดไฟล์จากโดเมนภายนอกนี้');
      err.statusCode = 400;
      throw err;
    }

    const upstream = await fetchImpl(parsed.toString(), { signal: AbortSignal.timeout(10_000) });
    if (!upstream.ok) {
      const err = new Error(`โหลดรูปภาพไม่สำเร็จ (${upstream.status})`);
      err.statusCode = 502;
      throw err;
    }
    const arr = await upstream.arrayBuffer();
    const buf = Buffer.from(arr);
    if (buf.length > 12 * 1024 * 1024) {
      const err = new Error('ไฟล์มีขนาดใหญ่เกิน 12 MB');
      err.statusCode = 413;
      throw err;
    }
    const mimeType = String(upstream.headers.get('content-type') || 'image/png').split(';')[0].trim();
    const baseName = path.basename(parsed.pathname || 'image.png').replace(/[^a-zA-Z0-9._-]/g, '_') || 'image.png';
    return { buffer: buf, mimeType, filename: baseName };
  }

  async function computeMediaSha256Safe(imageUrl) {
    try {
      const { buffer } = await readAllowedMediaBuffer(imageUrl);
      return crypto.createHash('sha256').update(buffer).digest('hex');
    } catch {
      return '';
    }
  }

  const runWebhookCleanup = () => {
    Promise.resolve(repo.cleanupOldWebhookEvents?.(14)).catch(() => {});
  };
  runWebhookCleanup();
  const cleanupTimer = setInterval(runWebhookCleanup, 12 * 60 * 60 * 1000);
  cleanupTimer.unref?.();

  // Cached outbound LINE API reachability probe for Cloudflare Load Balancer (/health/failover)
  let lineProbeCache = { checkedAt: 0, ok: true, statusCode: null, latencyMs: 0, error: null };

  async function probeLineApi({ bypassCache = false } = {}) {
    const now = Date.now();
    const ttlMs = lineProbeCache.ok ? 15_000 : 5_000;
    if (!bypassCache && lineProbeCache.checkedAt > 0 && now - lineProbeCache.checkedAt < ttlMs) {
      return { ...lineProbeCache, cached: true };
    }
    const started = Date.now();
    try {
      const resp = await fetchImpl('https://api.line.me/v2/bot/info', {
        method: 'GET',
        signal: AbortSignal.timeout(3_000),
      });
      const latencyMs = Date.now() - started;
      // LINE returns 401 without Authorization header — any HTTP < 500 proves DNS + TLS + LINE reachability
      const ok = Number(resp.status) > 0 && Number(resp.status) < 500;
      lineProbeCache = {
        checkedAt: Date.now(),
        ok,
        statusCode: resp.status,
        latencyMs,
        error: ok ? null : `HTTP ${resp.status}`,
      };
      return { ...lineProbeCache, cached: false };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const code = err?.cause?.code || err?.code || '';
      const msg = code ? `${err.message} (${code})` : String(err?.message || 'LINE probe failed');
      lineProbeCache = {
        checkedAt: Date.now(),
        ok: false,
        statusCode: null,
        latencyMs,
        error: msg,
      };
      return { ...lineProbeCache, cached: false };
    }
  }

  async function pingDatabaseWithTimeout(timeoutMs = 3_000) {
    const started = Date.now();
    let timer = null;
    try {
      await Promise.race([
        Promise.resolve().then(() => repo.ping()),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`DB ping timeout (${timeoutMs}ms)`)), timeoutMs);
        }),
      ]);
      return { ok: true, latencyMs: Date.now() - started, error: null };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - started, error: String(err?.message || 'DB ping failed') };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // --- Server Health Watchdog & Auto-Pause Webhooks (default: 3 min continuous outage) ---
  const serverStartedAtMs = Date.now();
  let degradedSinceMs = null;
  let primaryDownSinceMs = null;
  let lastWatchdogCheckAt = null;
  let watchdogBootGapChecked = false;
  const recentServerIncidents = [];

  function recordServerIncident(entry) {
    recentServerIncidents.unshift({
      at: new Date().toISOString(),
      serverLabel: config.serverLabel,
      ...entry,
    });
    if (recentServerIncidents.length > 20) recentServerIncidents.length = 20;
  }

  async function probePeerHealthUrl(targetUrl, timeoutMs = 4_000) {
    if (!targetUrl || !/^https:\/\//i.test(targetUrl)) {
      return { configured: false, ok: true, skipped: true };
    }
    const started = Date.now();
    try {
      const resp = await fetchImpl(targetUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Date.now() - started;
      let body = null;
      try {
        body = await resp.json();
      } catch {
        // non-JSON response
      }
      const ok = resp.status >= 200 && resp.status < 300;
      return {
        configured: true,
        url: targetUrl,
        ok,
        statusCode: resp.status,
        latencyMs,
        serverLabel: body?.serverLabel || null,
        error: ok ? null : `HTTP ${resp.status}`,
      };
    } catch (err) {
      return {
        configured: true,
        url: targetUrl,
        ok: false,
        statusCode: null,
        latencyMs: Date.now() - started,
        serverLabel: null,
        error: String(err?.cause?.code || err?.message || 'Peer unreachable'),
      };
    }
  }

  async function triggerAutoPauseForWorkspace(ws, reason, nowMs) {
    const chs = await repo.listChannelsWithStats(null, ws.id);
    const activeCount = chs.filter((c) => c.is_active).length;
    if (activeCount === 0) return { triggered: false, workspaceId: ws.id, reason: 'no_active_channels' };
    const paused = await repo.pauseWorkspaceChannels(ws.id, { reason });
    recordServerIncident({
      type: 'auto_pause',
      workspaceId: ws.id,
      workspaceName: ws.name,
      pausedCount: paused.pausedCount,
      reason,
      at: new Date(nowMs).toISOString(),
    });
    try {
      await repo.createAuditLog({
        workspaceId: ws.id,
        actor: { id: null, display_name: 'System Watchdog', role: 'system' },
        category: 'system',
        action: 'webhooks_auto_paused',
        targetType: 'workspace',
        targetId: ws.id,
        summary: `พักรับ Webhook อัตโนมัติ ${paused.pausedCount} ร้านค้า: ${reason}`,
        details: { pausedCount: paused.pausedCount, pausedChannelIds: paused.pausedChannelIds, reason },
      });
    } catch {
      // non-fatal
    }
    sseHub.broadcast('channels:updated', { workspaceId: ws.id, reason: 'auto_paused' }, { workspaceId: ws.id });
    sseHub.broadcast(
      'server:status_updated',
      {
        workspaceId: ws.id,
        autoPaused: true,
        pausedCount: paused.pausedCount,
        pausedAt: paused.pausedAt,
        reason,
      },
      { workspaceId: ws.id }
    );
    return { triggered: true, workspaceId: ws.id, pausedCount: paused.pausedCount, reason };
  }

  async function runWatchdogTick({
    nowMs = Date.now(),
    bypassCache = false,
    forceCheckLine = false,
    simulatedDbOk = null,
    simulatedLineOk = null,
    simulatedPrimaryOk = null,
  } = {}) {
    const dbCheck =
      simulatedDbOk !== null
        ? { ok: Boolean(simulatedDbOk), latencyMs: 1, error: simulatedDbOk ? null : 'Simulated DB failure' }
        : await pingDatabaseWithTimeout(3_000);

    const shouldCheckLine = simulatedLineOk !== null || forceCheckLine || config.liveDeliveryEnabled;
    const lineCheck =
      simulatedLineOk !== null
        ? { ok: Boolean(simulatedLineOk), latencyMs: 1, error: simulatedLineOk ? null : 'Simulated LINE API failure' }
        : shouldCheckLine
          ? await probeLineApi({ bypassCache })
          : { ok: true, skipped: true };

    let previousHeartbeats = [];
    if (dbCheck.ok && typeof repo.listServerHeartbeats === 'function') {
      try {
        previousHeartbeats = await repo.listServerHeartbeats();
      } catch {
        previousHeartbeats = [];
      }
    }

    let primaryCheck = { configured: false, ok: true, skipped: true };
    if (simulatedPrimaryOk !== null) {
      primaryCheck = {
        configured: true,
        ok: Boolean(simulatedPrimaryOk),
        error: simulatedPrimaryOk ? null : 'Simulated Primary VPS failure',
      };
    } else if (config.primaryHealthUrl) {
      primaryCheck = await probePeerHealthUrl(config.primaryHealthUrl);
    } else if (/backup|railway/i.test(config.serverLabel)) {
      const primaryHb = previousHeartbeats.find(
        (h) => h.server_label !== config.serverLabel && /primary|vps|sgp/i.test(h.server_label)
      );
      if (primaryHb) {
        const ageMs = nowMs - Date.parse(primaryHb.last_seen_at || '');
        primaryCheck = {
          configured: true,
          ok: Number.isFinite(ageMs) && ageMs < 90_000 && primaryHb.status === 'ok',
          ageSec: Number.isFinite(ageMs) ? Math.max(0, Math.round(ageMs / 1000)) : null,
          serverLabel: primaryHb.server_label,
          error: ageMs >= 90_000 ? `Primary heartbeat stale (${Math.round(ageMs / 1000)}s)` : null,
        };
      }
    }

    const healthy = Boolean(dbCheck.ok && lineCheck.ok);
    if (!healthy) {
      if (degradedSinceMs === null) degradedSinceMs = nowMs;
    } else {
      degradedSinceMs = null;
    }

    if (primaryCheck.configured && !primaryCheck.ok) {
      if (primaryDownSinceMs === null) primaryDownSinceMs = nowMs;
    } else {
      primaryDownSinceMs = null;
    }

    const actions = [];
    if (dbCheck.ok) {
      // Check boot-recovery downtime gap before overwriting heartbeat
      let maxHeartbeatGapMs = 0;
      if (!watchdogBootGapChecked && previousHeartbeats.length > 0) {
        const latestMs = Math.max(
          ...previousHeartbeats.map((h) => Date.parse(h.last_seen_at || '')).filter((t) => Number.isFinite(t))
        );
        if (Number.isFinite(latestMs) && nowMs > latestMs) {
          maxHeartbeatGapMs = nowMs - latestMs;
        }
      }
      watchdogBootGapChecked = true;

      if (typeof repo.upsertServerHeartbeat === 'function') {
        try {
          await repo.upsertServerHeartbeat({
            serverLabel: config.serverLabel,
            status: healthy ? 'ok' : 'degraded',
            lastSeenAt: new Date(nowMs).toISOString(),
            details: {
              dbEngine,
              dbOk: dbCheck.ok,
              lineOk: lineCheck.ok,
              lineLatencyMs: lineCheck.latencyMs ?? null,
              uptimeSec: Math.max(0, Math.round((nowMs - serverStartedAtMs) / 1000)),
              sseClients: sseHub.getClientCount(),
            },
          });
        } catch {
          // non-fatal
        }
      }

      const workspaces = await repo.listWorkspacesWithStats();
      for (const ws of workspaces) {
        if (!ws.is_active || !ws.auto_pause_webhooks_enabled) continue;
        const thresholdMin = Math.max(1, Math.min(30, Number(ws.auto_pause_threshold_min || 3)));
        const thresholdMs = thresholdMin * 60_000;

        if (maxHeartbeatGapMs >= thresholdMs) {
          const downMin = Math.max(thresholdMin, Math.round(maxHeartbeatGapMs / 60_000));
          const act = await triggerAutoPauseForWorkspace(
            ws,
            `เซิร์ฟเวอร์ขาดการเชื่อมต่อนาน ~${downMin} นาที (ครบเกณฑ์ ${thresholdMin} นาที) — พักรับ Webhook ทุกร้านอัตโนมัติ`,
            nowMs
          );
          if (act.triggered) actions.push(act);
          continue;
        }

        if (degradedSinceMs !== null && nowMs - degradedSinceMs >= thresholdMs) {
          const detail = !lineCheck.ok ? 'LINE API / การเชื่อมต่อภายนอกขัดข้อง' : 'ระบบฐานข้อมูลขัดข้อง';
          const act = await triggerAutoPauseForWorkspace(
            ws,
            `${detail}ต่อเนื่องครบ ${thresholdMin} นาที — พักรับ Webhook ทุกร้านอัตโนมัติ`,
            nowMs
          );
          if (act.triggered) actions.push(act);
          continue;
        }

        if (ws.auto_pause_on_primary_down && primaryDownSinceMs !== null && nowMs - primaryDownSinceMs >= thresholdMs) {
          const act = await triggerAutoPauseForWorkspace(
            ws,
            `เซิร์ฟเวอร์หลัก (Primary) ล่มต่อเนื่องครบ ${thresholdMin} นาที — พักรับ Webhook ทุกร้านอัตโนมัติ`,
            nowMs
          );
          if (act.triggered) actions.push(act);
        }
      }
    }

    lastWatchdogCheckAt = new Date(nowMs).toISOString();
    return {
      ok: healthy,
      checkedAt: lastWatchdogCheckAt,
      dbCheck,
      lineCheck,
      primaryCheck,
      degradedSince: degradedSinceMs ? new Date(degradedSinceMs).toISOString() : null,
      primaryDownSince: primaryDownSinceMs ? new Date(primaryDownSinceMs).toISOString() : null,
      actions,
    };
  }

  let watchdogTimer = null;
  if (dbPath !== ':memory:') {
    // Run initial heartbeat/recovery check shortly after startup, then every watchdogIntervalMs (default 30s)
    const bootTimer = setTimeout(() => {
      runWatchdogTick().catch(() => {});
    }, 5_000);
    bootTimer.unref?.();
    watchdogTimer = setInterval(() => {
      runWatchdogTick().catch(() => {});
    }, config.watchdogIntervalMs);
    watchdogTimer.unref?.();
  }

  const handleRequest = async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';

      // --- Health Check (Public, fast liveness for Docker / Railway) ---
      if (method === 'GET' && pathname === '/health') {
        return sendJson(
          res,
          200,
          {
            status: 'ok',
            version: '1.4.0',
            brandName: config.brandName,
            serverLabel: config.serverLabel,
            environment: config.isProduction ? 'production' : 'development',
            dbEngine,
            storageProvider: uploadService.storageProvider,
            sseClients: sseHub.getClientCount(),
          },
          { 'Cache-Control': 'no-store' }
        );
      }

      // --- Deep Failover Health Check (for Cloudflare Load Balancer Active-Passive Monitor) ---
      // Returns 200 only when Database AND outbound LINE API connectivity are both healthy; otherwise 503.
      if (method === 'GET' && pathname === '/health/failover') {
        const checkLine = config.liveDeliveryEnabled || url.searchParams.get('checkLine') === '1';
        const bypassCache = url.searchParams.get('nocache') === '1';
        const [dbCheck, lineCheck] = await Promise.all([
          pingDatabaseWithTimeout(3_000),
          checkLine ? probeLineApi({ bypassCache }) : Promise.resolve({ ok: true, skipped: true }),
        ]);
        const healthy = Boolean(dbCheck.ok && lineCheck.ok);
        return sendJson(
          res,
          healthy ? 200 : 503,
          {
            status: healthy ? 'ok' : 'degraded',
            serverLabel: config.serverLabel,
            dbEngine,
            checks: {
              db: dbCheck,
              lineApi: lineCheck,
            },
            checkedAt: new Date().toISOString(),
          },
          { 'Cache-Control': 'no-store' }
        );
      }

      // --- Public Image Serving (Local Disk fallback when Cloudflare R2 is not configured) ---
      const uploadMatch = pathname.match(/^\/uploads\/([a-zA-Z0-9._-]+)$/);
      if (method === 'GET' && uploadMatch) {
        const file = uploadService.resolveUpload(uploadMatch[1]);
        if (!file) return sendJson(res, 404, { error: 'Media not found' });
        const stat = fs.statSync(file.fullPath);
        const totalSize = stat.size;
        const rangeHeader = String(req.headers.range || '');
        if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
          const [startStr, endStr] = rangeHeader.replace(/^bytes=/i, '').split('-');
          const start = startStr ? Math.max(0, Number(startStr)) : 0;
          const end = endStr ? Math.min(totalSize - 1, Number(endStr)) : totalSize - 1;
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
            res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
            return res.end();
          }
          res.writeHead(206, {
            'Content-Type': file.mimeType,
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'public, max-age=31536000, immutable',
          });
          return fs.createReadStream(file.fullPath, { start, end }).pipe(res);
        }
        res.writeHead(200, {
          'Content-Type': file.mimeType,
          'Content-Length': totalSize,
          'Accept-Ranges': 'bytes',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=31536000, immutable',
        });
        return fs.createReadStream(file.fullPath).pipe(res);
      }

      // --- Public Webhooks (Protected by HMAC Signature / Verify Token) ---
      const lineMatch = pathname.match(/^\/webhooks\/line\/([a-zA-Z0-9_-]+)$/);
      if (method === 'POST' && lineMatch) {
        const rawBody = await readRawBody(req);
        const parsedBody = JSON.parse(rawBody.toString('utf8') || '{}');
        const result = await chatService.handleLineWebhook({
          channelKey: lineMatch[1],
          rawBody,
          signature: req.headers['x-line-signature'],
          parsedBody,
        });
        return sendJson(res, 200, { status: 'ok', ...result });
      }

      if (method === 'GET' && pathname === '/webhooks/facebook') {
        const mode = url.searchParams.get('hub.mode');
        const token = url.searchParams.get('hub.verify_token');
        const challenge = url.searchParams.get('hub.challenge');
        if (mode === 'subscribe' && token === config.fbVerifyToken && challenge) {
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end(challenge);
        }
        return sendJson(res, 403, { error: 'Facebook webhook verification failed' });
      }

      if (method === 'POST' && pathname === '/webhooks/facebook') {
        const rawBody = await readRawBody(req);
        const parsedBody = JSON.parse(rawBody.toString('utf8') || '{}');
        const result = await chatService.handleFacebookWebhook({
          rawBody,
          signature: req.headers['x-hub-signature-256'],
          parsedBody,
        });
        return sendJson(res, 200, { status: 'ok', ...result });
      }

      // --- Static Files for Admin Inbox & Login UI (Public) ---
      if (method === 'GET' && !pathname.startsWith('/api/') && !pathname.startsWith('/webhooks/')) {
        const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const resolved = path.resolve(publicDir, relPath);
        if (!resolved.startsWith(publicDir) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
          return sendJson(res, 404, { error: 'Not found' });
        }
        const ext = path.extname(resolved);
        if (relPath === 'index.html') {
          const html = fs
            .readFileSync(resolved, 'utf8')
            .replace('href="/styles.css"', `href="/styles.css?v=${assetVersionCss}"`)
            .replace('src="/app.js"', `src="/app.js?v=${assetVersionJs}"`);
          const htmlHeaders = {
            ...BASE_SECURITY_HEADERS,
            'Content-Type': MIME_TYPES['.html'],
            'Content-Length': Buffer.byteLength(html),
            'Cache-Control': 'no-store, no-cache, must-revalidate',
            'CDN-Cache-Control': 'no-store',
          };
          if (req.headers['x-forwarded-proto'] === 'https' || String(config.publicBaseUrl || '').startsWith('https://')) {
            htmlHeaders['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
          }
          res.writeHead(200, htmlHeaders);
          return res.end(html);
        }
        res.writeHead(200, {
          ...BASE_SECURITY_HEADERS,
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'CDN-Cache-Control': 'no-store',
        });
        return fs.createReadStream(resolved).pipe(res);
      }

      // --- Session Resolution Helper ---
      const isHttps =
        req.headers['x-forwarded-proto'] === 'https' ||
        String(config.publicBaseUrl || '').startsWith('https://');
      const cookies = parseCookies(req.headers.cookie);
      const rawSessionToken = cookies[SESSION_COOKIE_NAME] || cookies[LEGACY_SESSION_COOKIE_NAME];
      const sessionPayload = verifySessionToken(rawSessionToken, config);
      let authUser = sessionPayload ? await repo.getAgentById(sessionPayload.sub) : null;
      if (authUser && !authUser.is_active) {
        authUser = null;
      }
      if (authUser && sessionPayload?.sv && Number(authUser.session_version || 1) !== Number(sessionPayload.sv)) {
        authUser = null;
      }

      // Active workspace: Super Admin can switch into any client workspace via signed token; others stay locked to their own workspace
      let activeWorkspaceId = authUser ? authUser.workspace_id || 'ws_default' : null;
      if (authUser?.is_super_admin && sessionPayload?.ws) {
        const targetWs = await repo.getWorkspaceById(sessionPayload.ws);
        if (targetWs) activeWorkspaceId = targetWs.id;
      }
      const activeWorkspace = activeWorkspaceId ? await repo.getWorkspaceById(activeWorkspaceId) : null;

      // --- Public Auth Endpoints ---
      if (method === 'GET' && pathname === '/api/auth/me') {
        const usable = authUser && (authUser.is_super_admin || isWorkspaceAccessible(activeWorkspace));
        return sendJson(res, 200, {
          authenticated: Boolean(usable),
          user: usable ? authUser : null,
          workspace: usable ? activeWorkspace : null,
          sessionExpiresAt: usable && sessionPayload?.exp ? new Date(sessionPayload.exp).toISOString() : null,
          isProduction: config.isProduction,
          brandName: config.brandName,
        });
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!email || !password) {
          return sendJson(res, 400, { error: 'กรุณากรอกอีเมลและรหัสผ่าน' });
        }
        const clientIp = getClientIp(req);
        if (isLoginRateLimited(clientIp, email)) {
          return sendJson(
            res,
            429,
            { error: 'กรอกรหัสผ่านผิดเกินกำหนด กรุณารอ 15 นาทีแล้วลองใหม่อีกครั้ง' },
            { 'Retry-After': '900' }
          );
        }
        const rawAgent = await repo.getAgentByEmailWithHash(email);
        if (!rawAgent || !verifyPassword(password, rawAgent.password_hash)) {
          recordFailedLogin(clientIp, email);
          return sendJson(res, 401, { error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' });
        }
        clearFailedLogin(clientIp, email);
        if (!rawAgent.is_active) {
          return sendJson(res, 403, { error: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ' });
        }
        const safeUser = await repo.getAgentById(rawAgent.id);
        const ws = await repo.getWorkspaceById(safeUser.workspace_id || 'ws_default');
        if (!safeUser.is_super_admin && !isWorkspaceAccessible(ws)) {
          return sendJson(res, 403, {
            error: ws?.is_expired
              ? 'แพ็กเกจขององค์กรนี้หมดอายุแล้ว กรุณาติดต่อผู้ดูแลระบบ DmCare เพื่อต่ออายุ'
              : 'องค์กรนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ DmCare',
          });
        }

        if (rawAgent.totp_enabled) {
          const challengeToken = createSignedActionToken(
            { kind: 'totp_login', sub: rawAgent.id },
            config,
            { ttlMs: 5 * 60 * 1000 }
          );
          return sendJson(res, 200, {
            authenticated: false,
            requiresTotp: true,
            challengeToken,
            email: safeUser.email,
            displayName: safeUser.display_name,
          });
        }

        await repo.recordAgentLogin(rawAgent.id);
        const updatedUser = await repo.getAgentById(rawAgent.id);
        try {
          await repo.createAuditLog({
            workspaceId: updatedUser.workspace_id || 'ws_default',
            actor: updatedUser,
            category: 'security',
            action: 'login',
            targetType: 'agent',
            targetId: updatedUser.id,
            summary: `เข้าสู่ระบบ (${updatedUser.email})`,
          });
        } catch {
          // non-fatal
        }
        const ttlMs = getSessionTtlMs(updatedUser, config, ws);
        const token = createSessionToken(updatedUser, config, { activeWorkspaceId: updatedUser.workspace_id, ttlMs });
        return sendJson(
          res,
          200,
          {
            authenticated: true,
            user: updatedUser,
            workspace: ws,
            sessionExpiresAt: new Date(Date.now() + ttlMs).toISOString(),
          },
          { 'Set-Cookie': buildSessionCookieHeader(token, { secure: isHttps, maxAgeSec: Math.floor(ttlMs / 1000) }) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/verify-2fa') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const tokenHash = hashChallengeToken(body.challengeToken);
        if (burnedTotpChallenges.has(tokenHash)) {
          return sendJson(res, 401, { error: 'รหัสยืนยันนี้ถูกใช้งานไปแล้ว กรุณากรอกอีเมลและรหัสผ่านใหม่อีกครั้ง' });
        }
        const failInfo = totpChallengeFails.get(tokenHash);
        if (failInfo && failInfo.count >= TOTP_MAX_ATTEMPTS) {
          return sendJson(res, 429, { error: 'กรอกรหัส 2FA ผิดเกิน 5 ครั้ง กรุณากรอกอีเมลและรหัสผ่านใหม่อีกครั้ง' });
        }
        const challenge = verifySignedActionToken(body.challengeToken, 'totp_login', config);
        if (!challenge) {
          return sendJson(res, 401, { error: 'รหัสยืนยันหมดเวลาแล้ว กรุณากรอกอีเมลและรหัสผ่านใหม่อีกครั้ง' });
        }
        const secrets = await repo.getAgentAuthSecretsById(challenge.sub);
        if (!secrets || !secrets.is_active || !secrets.totp_enabled || !secrets.totp_secret_encrypted) {
          return sendJson(res, 401, { error: 'ไม่สามารถตรวจสอบ 2FA ของบัญชีนี้ได้' });
        }
        const rawCode = String(body.code || '').trim();
        if (!rawCode) {
          return sendJson(res, 400, { error: 'กรุณากรอกรหัส 6 หลักจากแอป Authenticator หรือรหัสสำรอง' });
        }

        const plainSecret = decryptSecret(secrets.totp_secret_encrypted, config.encryptionKey);
        let verified = verifyTotpCode(plainSecret, rawCode);
        let usedRecoveryCode = false;
        let remainingRecoveryCodes = secrets.totp_recovery_hashes.length;

        if (!verified) {
          const rec = consumeRecoveryCode(rawCode, secrets.totp_recovery_hashes, config.encryptionKey);
          if (rec.matched) {
            verified = true;
            usedRecoveryCode = true;
            remainingRecoveryCodes = rec.remainingHashes.length;
            await repo.updateAgentRecoveryHashes(secrets.id, rec.remainingHashes);
          }
        }

        if (!verified) {
          const nextCount = (failInfo?.count || 0) + 1;
          totpChallengeFails.set(tokenHash, { count: nextCount, lockedAt: Date.now() });
          if (nextCount >= TOTP_MAX_ATTEMPTS) {
            return sendJson(res, 429, { error: 'กรอกรหัส 2FA ผิดเกิน 5 ครั้ง กรุณากรอกอีเมลและรหัสผ่านใหม่อีกครั้ง' });
          }
          return sendJson(res, 401, { error: 'รหัส 2FA ไม่ถูกต้อง กรุณาตรวจสอบตัวเลข 6 หลักในแอป Authenticator' });
        }
        // Single-use burn: prevent replaying a valid 2FA challenge token
        totpChallengeFails.delete(tokenHash);
        burnedTotpChallenges.set(tokenHash, Date.now());
        if (burnedTotpChallenges.size > 2000) {
          const cutoff = Date.now() - 10 * 60 * 1000;
          for (const [k, ts] of burnedTotpChallenges) {
            if (ts < cutoff) burnedTotpChallenges.delete(k);
          }
        }

        const safeUser = await repo.getAgentById(secrets.id);
        const ws = await repo.getWorkspaceById(safeUser.workspace_id || 'ws_default');
        if (!safeUser.is_super_admin && !isWorkspaceAccessible(ws)) {
          return sendJson(res, 403, { error: 'แพ็กเกจขององค์กรนี้หมดอายุหรือถูกระงับ' });
        }

        await repo.recordAgentLogin(secrets.id);
        const updatedUser = await repo.getAgentById(secrets.id);
        try {
          await repo.createAuditLog({
            workspaceId: updatedUser.workspace_id || 'ws_default',
            actor: updatedUser,
            category: 'security',
            action: 'login_2fa',
            targetType: 'agent',
            targetId: updatedUser.id,
            summary: `เข้าสู่ระบบด้วย 2FA (${updatedUser.email})${usedRecoveryCode ? ' [ใช้รหัสสำรอง]' : ''}`,
          });
        } catch {
          // non-fatal
        }
        const ttlMs = getSessionTtlMs(updatedUser, config, ws);
        const token = createSessionToken(updatedUser, config, { activeWorkspaceId: updatedUser.workspace_id, ttlMs });
        return sendJson(
          res,
          200,
          {
            authenticated: true,
            user: updatedUser,
            workspace: ws,
            sessionExpiresAt: new Date(Date.now() + ttlMs).toISOString(),
            usedRecoveryCode,
            remainingRecoveryCodes,
          },
          { 'Set-Cookie': buildSessionCookieHeader(token, { secure: isHttps, maxAgeSec: Math.floor(ttlMs / 1000) }) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': buildClearSessionCookieHeader({ secure: isHttps }) }
        );
      }

      // =========================================================================
      // AUTHENTICATION & WORKSPACE ACCESS GUARD
      // =========================================================================
      if (!authUser) {
        return sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' });
      }
      if (!authUser.is_super_admin && !isWorkspaceAccessible(activeWorkspace)) {
        return sendJson(res, 403, { error: 'แพ็กเกจองค์กรหมดอายุหรือถูกระงับ กรุณาติดต่อผู้ดูแลระบบ DmCare' });
      }

      // Allow password change even when must_change_password is required!
      if (method === 'POST' && pathname === '/api/auth/change-password') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const rawAgent = await repo.getAgentByEmailWithHash(authUser.email);
        if (!verifyPassword(body.currentPassword || '', rawAgent.password_hash)) {
          return sendJson(res, 400, { error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
        }
        if (String(body.newPassword || '') === String(body.currentPassword || '')) {
          return sendJson(res, 400, { error: 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านชั่วคราวเดิม' });
        }
        const shouldRotateSession = !authUser.must_change_password;
        await repo.updateAgentPassword(authUser.id, body.newPassword, { rotateSession: shouldRotateSession });
        const refreshedUser = await repo.getAgentById(authUser.id);
        if (shouldRotateSession) {
          // Issue fresh session cookie with incremented session_version so all other devices are invalidated immediately
          const ttlMs = getSessionTtlMs(refreshedUser, config, activeWorkspace);
          const newToken = createSessionToken(refreshedUser, config, {
            activeWorkspaceId: activeWorkspaceId || refreshedUser.workspace_id,
            ttlMs,
          });
          return sendJson(
            res,
            200,
            { ok: true, user: refreshedUser },
            { 'Set-Cookie': buildSessionCookieHeader(newToken, { secure: isHttps, maxAgeSec: Math.floor(ttlMs / 1000) }) }
          );
        }
        return sendJson(res, 200, { ok: true, user: refreshedUser });
      }

      // Enforce 1-time initial/reset password change before accessing any workspace APIs
      if (authUser.must_change_password) {
        return sendJson(res, 403, {
          code: 'MUST_CHANGE_PASSWORD',
          error: 'กรุณาตั้งรหัสผ่านส่วนตัวใหม่ก่อนเข้าใช้งานระบบ',
        });
      }

      // --- 2FA (TOTP Authenticator) Setup / Enable / Disable ---
      if (method === 'POST' && pathname === '/api/auth/2fa/setup') {
        const secret = generateTotpSecret();
        const issuer = config.brandName || 'DmCare';
        const otpauthUri = buildOtpAuthUri({ secret, accountName: authUser.email, issuer });
        const qrSvg = generateQrSvg(otpauthUri);
        const setupToken = createSignedActionToken(
          {
            kind: 'totp_setup',
            sub: authUser.id,
            sec: encryptSecret(secret, config.encryptionKey),
          },
          config,
          { ttlMs: 10 * 60 * 1000 }
        );
        return sendJson(res, 200, {
          setupToken,
          secret,
          formattedSecret: formatSecretForDisplay(secret),
          otpauthUri,
          qrSvg,
        });
      }

      if (method === 'POST' && pathname === '/api/auth/2fa/enable') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const setupPayload = verifySignedActionToken(body.setupToken, 'totp_setup', config);
        if (!setupPayload || setupPayload.sub !== authUser.id || !setupPayload.sec) {
          return sendJson(res, 400, { error: 'QR Code ตั้งค่า 2FA หมดเวลาแล้ว กรุณากดสร้าง QR ใหม่' });
        }
        const isMandatoryOnboarding = Boolean(authUser.must_setup_2fa && !authUser.totp_enabled);
        if (!isMandatoryOnboarding || (typeof body.currentPassword === 'string' && body.currentPassword.length > 0)) {
          const rawAgent = await repo.getAgentByEmailWithHash(authUser.email);
          if (!verifyPassword(body.currentPassword || '', rawAgent.password_hash)) {
            return sendJson(res, 400, { error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
          }
        }
        const plainSecret = decryptSecret(setupPayload.sec, config.encryptionKey);
        if (!verifyTotpCode(plainSecret, body.code)) {
          return sendJson(res, 400, { error: 'รหัส 6 หลักจากแอป Authenticator ไม่ถูกต้อง กรุณาลองใหม่' });
        }
        const { plainCodes, hashedCodes } = generateRecoveryCodes(config.encryptionKey, 8);
        const updatedUser = await repo.enableAgentTotp(authUser.id, {
          secretEncrypted: encryptSecret(plainSecret, config.encryptionKey),
          recoveryHashes: hashedCodes,
        });
        try {
          await repo.createAuditLog({
            workspaceId: authUser.workspace_id || 'ws_default',
            actor: authUser,
            category: 'security',
            action: 'totp_enabled',
            targetType: 'agent',
            targetId: authUser.id,
            summary: `เปิดใช้งาน 2FA สำหรับบัญชี ${authUser.email}`,
          });
        } catch {
          // non-fatal
        }
        return sendJson(res, 200, {
          ok: true,
          user: updatedUser,
          recoveryCodes: plainCodes,
        });
      }

      if (method === 'POST' && pathname === '/api/auth/2fa/disable') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const secrets = await repo.getAgentAuthSecretsById(authUser.id);
        if (!secrets || !secrets.totp_enabled) {
          return sendJson(res, 400, { error: 'บัญชีนี้ยังไม่ได้เปิดใช้งาน 2FA' });
        }
        if (!verifyPassword(body.currentPassword || '', secrets.password_hash)) {
          return sendJson(res, 400, { error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
        }
        const plainSecret = decryptSecret(secrets.totp_secret_encrypted, config.encryptionKey);
        const rawCode = String(body.code || '').trim();
        const validTotp = verifyTotpCode(plainSecret, rawCode);
        const validRec = !validTotp
          ? consumeRecoveryCode(rawCode, secrets.totp_recovery_hashes, config.encryptionKey).matched
          : false;
        if (!validTotp && !validRec) {
          return sendJson(res, 400, { error: 'รหัส 2FA ไม่ถูกต้อง กรุณากรอกรหัส 6 หลักหรือรหัสสำรอง' });
        }
        const updatedUser = await repo.disableAgentTotp(authUser.id);
        return sendJson(res, 200, { ok: true, user: updatedUser });
      }

      // Enforce mandatory 2FA enrollment on first login (and after manager 2FA unlock)
      if (authUser.must_setup_2fa && !authUser.totp_enabled && activeWorkspace?.require_2fa_onboarding !== false) {
        return sendJson(res, 403, {
          code: 'MUST_SETUP_2FA',
          error: 'กรุณาตั้งค่า 2FA (Google Authenticator) ก่อนเข้าใช้งานระบบ',
        });
      }

      // Self-only profile update (display name, full name, birth date)
      if (method === 'PATCH' && pathname === '/api/auth/profile') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const updatedUser = await repo.updateAgentProfile(authUser.id, {
          displayName: body.displayName,
          fullName: body.fullName,
          birthDate: body.birthDate,
        });
        return sendJson(res, 200, { ok: true, user: updatedUser });
      }

      const redactPersonalInfoForViewer = (agent) => {
        if (!agent) return agent;
        if (authUser.is_super_admin || agent.id === authUser.id) return agent;
        const copy = { ...agent };
        delete copy.full_name;
        delete copy.birth_date;
        return copy;
      };

      const workspaceId = activeWorkspaceId || 'ws_default';
      const recordAudit = async ({ category = 'system', action = 'event', targetType = '', targetId = '', summary = '', details = {}, targetWorkspaceId = null } = {}) => {
        try {
          await repo.createAuditLog({
            workspaceId: targetWorkspaceId || workspaceId,
            actor: authUser,
            category,
            action,
            targetType,
            targetId,
            summary,
            details,
          });
        } catch {
          // non-fatal
        }
      };
      const hasPerm = (permKey) => Boolean(authUser.is_super_admin || authUser.permissions?.[permKey]);
      const assertPerm = (permKey, msg = 'คุณไม่มีสิทธิ์ใช้งานฟังก์ชันนี้ กรุณาติดต่อหัวหน้าทีม') => {
        if (!hasPerm(permKey)) {
          const err = new Error(msg);
          err.statusCode = 403;
          throw err;
        }
      };

      // --- Audit Log & CRM Directory Routes ---
      if (method === 'GET' && pathname === '/api/audit-logs') {
        assertPerm('can_view_audit_logs', 'ต้องมีสิทธิ์ดูประวัติการทำงาน (Tier 0 / เจ้าของ / หัวหน้าทีม)');
        const logs = await repo.listAuditLogs({
          workspaceId,
          category: url.searchParams.get('category') || 'all',
          q: url.searchParams.get('q') || '',
          limit: Number(url.searchParams.get('limit') || 150),
        });
        return sendJson(res, 200, { logs });
      }

      if (method === 'GET' && pathname === '/api/crm/customers') {
        const allowedForCrm = hasPerm('can_see_all_channels') ? null : (authUser.channel_ids || []);
        const reqChId = url.searchParams.get('channelId') || 'all';
        if (reqChId !== 'all' && Array.isArray(allowedForCrm) && !allowedForCrm.includes(reqChId)) {
          return sendJson(res, 403, { error: 'คุณไม่มีสิทธิ์เข้าถึงร้านค้านี้' });
        }
        const customers = await repo.listCrmCustomers({
          workspaceId,
          allowedChannelIds: allowedForCrm,
          q: url.searchParams.get('q') || '',
          tier: url.searchParams.get('tier') || 'all',
          channelId: reqChId,
          limit: Number(url.searchParams.get('limit') || 150),
        });
        return sendJson(res, 200, { customers });
      }
      const allowedChannelIds = hasPerm('can_see_all_channels') ? null : authUser.channel_ids;

      const assertSuperAdmin = () => {
        if (!authUser.is_super_admin) {
          const err = new Error('ต้องใช้สิทธิ์ Super Admin ของระบบ DmCare เท่านั้น');
          err.statusCode = 403;
          throw err;
        }
      };
      const assertManager = () => {
        if (!authUser.is_manager) {
          const err = new Error('ต้องใช้สิทธิ์ Owner / Supervisor เท่านั้น');
          err.statusCode = 403;
          throw err;
        }
      };
      const assertWorkspaceMatch = (entityWorkspaceId) => {
        if (entityWorkspaceId && entityWorkspaceId !== workspaceId) {
          const err = new Error('คุณไม่มีสิทธิ์เข้าถึงข้อมูลข้ามองค์กร');
          err.statusCode = 403;
          throw err;
        }
      };
      const assertCanAccessChannel = (channelId) => {
        if (allowedChannelIds !== null && !allowedChannelIds.includes(channelId)) {
          const err = new Error('คุณไม่มีสิทธิ์เข้าถึงร้านค้านี้');
          err.statusCode = 403;
          throw err;
        }
      };

      // =========================================================================
      // TIER 1: SUPER ADMIN SAAS WORKSPACES & OVERVIEW
      // =========================================================================
      if (method === 'GET' && pathname === '/api/admin/overview') {
        assertSuperAdmin();
        const data = await repo.getSuperAdminDashboard();
        return sendJson(res, 200, data);
      }

      if (method === 'POST' && pathname === '/api/admin/workspaces') {
        assertSuperAdmin();
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const created = await repo.createWorkspaceWithOwner({
          name: body.name,
          slug: body.slug,
          planCode: body.planCode || 'starter',
          maxChannels: body.maxChannels,
          maxAgents: body.maxAgents,
          aiEnabled: Boolean(body.aiEnabled),
          expiresAt: body.expiresAt || null,
          contactNotes: body.contactNotes || '',
          ownerName: body.ownerName,
          ownerEmail: body.ownerEmail,
          ownerPassword: body.ownerPassword,
          mustChangePassword: body.mustChangePassword !== false,
        });
        return sendJson(res, 201, { ...created, tempPassword: body.ownerPassword });
      }

      const adminWsResetMatch = pathname.match(/^\/api\/admin\/workspaces\/([a-zA-Z0-9_-]+)\/reset-owner-password$/);
      if (method === 'POST' && adminWsResetMatch) {
        assertSuperAdmin();
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const result = await repo.resetWorkspaceOwnerPassword(adminWsResetMatch[1], body.tempPassword || '');
        if (!result) return sendJson(res, 404, { error: 'ไม่พบองค์กรลูกค้านี้' });
        return sendJson(res, 200, result);
      }

      const adminWsMatch = pathname.match(/^\/api\/admin\/workspaces\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && adminWsMatch) {
        assertSuperAdmin();
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const updated = await repo.updateWorkspace(adminWsMatch[1], {
          name: body.name,
          planCode: body.planCode,
          maxChannels: body.maxChannels,
          maxAgents: body.maxAgents,
          aiEnabled: body.aiEnabled,
          sessionTtlHours: body.sessionTtlHours,
          require2faOnboarding: body.require2faOnboarding,
          bundleEnterEnabled: body.bundleEnterEnabled,
          bundleDelaySec: body.bundleDelaySec,
          ownerName: body.ownerName,
          ownerEmail: body.ownerEmail,
          isActive: body.isActive,
          expiresAt: body.expiresAt,
          extendDays: body.extendDays,
          contactNotes: body.contactNotes,
        });
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบองค์กรลูกค้านี้' });
        await recordAudit({
          targetWorkspaceId: updated.id,
          category: 'workspace',
          action: 'workspace_updated',
          targetType: 'workspace',
          targetId: updated.id,
          summary: `อัปเดตตั้งค่าองค์กร "${updated.name}" (${updated.plan_code?.toUpperCase() || ''}${body.isActive === false ? ' · ระงับใช้งาน' : ''})`,
        });
        sseHub.broadcast('workspace:updated', { workspace: updated }, { workspaceId: updated.id });
        return sendJson(res, 200, { workspace: updated });
      }

      if (method === 'DELETE' && adminWsMatch) {
        assertSuperAdmin();
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const target = await repo.getWorkspaceById(adminWsMatch[1]);
        if (!target) return sendJson(res, 404, { error: 'ไม่พบองค์กรลูกค้านี้' });
        if (String(body.confirmName || '').trim() !== target.name) {
          return sendJson(res, 400, { error: `กรุณาพิมพ์ชื่อองค์กร "${target.name}" ให้ตรงกันเพื่อยืนยันการลบ` });
        }
        const deleted = await repo.deleteWorkspace(adminWsMatch[1]);
        return sendJson(res, 200, deleted);
      }

      if (method === 'POST' && pathname === '/api/admin/switch-workspace') {
        assertSuperAdmin();
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const target = await repo.getWorkspaceById(body.workspaceId);
        if (!target) return sendJson(res, 404, { error: 'ไม่พบองค์กรที่เลือก' });
        const token = createSessionToken(authUser, config, { activeWorkspaceId: target.id });
        return sendJson(
          res,
          200,
          { ok: true, workspace: target },
          { 'Set-Cookie': buildSessionCookieHeader(token, { secure: isHttps }) }
        );
      }

      // =========================================================================
      // TIER 1 & TIER 2 (or granted permission): WORKSPACE DASHBOARD
      // =========================================================================
      if (method === 'GET' && pathname === '/api/dashboard') {
        assertPerm('can_view_dashboard', 'คุณไม่มีสิทธิ์เข้าดู Dashboard');
        const range = url.searchParams.get('range') || '30d';
        const startDate = url.searchParams.get('startDate') || '';
        const endDate = url.searchParams.get('endDate') || '';
        const slaTargetMin = Number(url.searchParams.get('slaTargetMin') || 3);
        const dashboard = await repo.getWorkspaceDashboard(workspaceId, {
          range,
          startDate,
          endDate,
          slaTargetMin,
        });
        return sendJson(res, 200, dashboard);
      }

      // --- Custom Workspace Roles (Tier 1 & Tier 2 — Create, Rename, Configure Perms) ---
      if (method === 'GET' && pathname === '/api/roles') {
        return sendJson(res, 200, { roles: await repo.listRoles(workspaceId) });
      }

      if (method === 'POST' && pathname === '/api/roles') {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและ Role');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const actorRank = getAgentRank(authUser);
        if (actorRank < 3) {
          const reqPerms = body.permissions && typeof body.permissions === 'object' ? body.permissions : {};
          if (deriveLegacyRoleFromPermissions(reqPerms) === 'owner') {
            return sendJson(res, 403, { error: 'ไม่สามารถสร้าง Role ระดับเจ้าขององค์กร (Tier 1) ที่สูงกว่าสิทธิ์ของคุณได้' });
          }
          for (const [k, v] of Object.entries(reqPerms)) {
            if (v === true && !hasPerm(k)) {
              return sendJson(res, 403, { error: `ไม่สามารถมอบสิทธิ์ "${k}" ที่คุณไม่ได้ถืออยู่ได้` });
            }
          }
        }
        const created = await repo.createRole({
          workspaceId,
          name: body.name,
          color: body.color,
          permissions: body.permissions || {},
        });
        await recordAudit({
          category: 'team',
          action: 'role_created',
          targetType: 'role',
          targetId: created.id,
          summary: `สร้าง Role "${created.name}"`,
        });
        sseHub.broadcast('roles:updated', { roles: await repo.listRoles(workspaceId) }, { workspaceId });
        return sendJson(res, 201, { role: created });
      }

      // Batch Permission Matrix Save (compare & update multiple roles in one save)
      if (method === 'PUT' && pathname === '/api/roles/matrix') {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและ Role');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const updates = Array.isArray(body.updates) ? body.updates : [];
        if (updates.length === 0) {
          return sendJson(res, 400, { error: 'ไม่มีรายการสิทธิ์ที่ต้องการบันทึก' });
        }
        const actorRank = getAgentRank(authUser);
        const wsRoles = await repo.listRoles(workspaceId);
        const roleById = new Map(wsRoles.map((r) => [r.id, r]));

        // Validate every row BEFORE applying any update (all-or-nothing guard)
        const validated = [];
        for (const item of updates) {
          const roleId = String(item?.id || '').trim();
          const targetRole = roleById.get(roleId);
          if (!targetRole) {
            return sendJson(res, 404, { error: `ไม่พบ Role (${roleId})` });
          }
          const nextPerms = item?.permissions && typeof item.permissions === 'object' ? item.permissions : null;
          if (!nextPerms) continue;
          const prevPerms = targetRole.permissions || {};
          if (actorRank < 3) {
            if (deriveLegacyRoleFromPermissions(prevPerms) === 'owner') {
              return sendJson(res, 403, { error: `ไม่สามารถแก้ไข Role "${targetRole.name}" ระดับเจ้าขององค์กร (Tier 1) ได้` });
            }
            if (deriveLegacyRoleFromPermissions(nextPerms) === 'owner') {
              return sendJson(res, 403, { error: `ไม่สามารถยกระดับ Role "${targetRole.name}" เป็นเจ้าขององค์กร (Tier 1) ได้` });
            }
            for (const key of PERMISSION_KEYS) {
              if (nextPerms[key] === true && prevPerms[key] !== true && !hasPerm(key)) {
                return sendJson(res, 403, {
                  error: `ไม่สามารถเปิดสิทธิ์ "${PERMISSION_LABELS_TH[key] || key}" ที่คุณไม่ได้ถืออยู่ให้ Role "${targetRole.name}" ได้`,
                });
              }
            }
          }
          const diffLabels = [];
          for (const key of PERMISSION_KEYS) {
            if (typeof nextPerms[key] === 'boolean' && Boolean(prevPerms[key]) !== nextPerms[key]) {
              diffLabels.push(`${PERMISSION_LABELS_TH[key] || key}: ${nextPerms[key] ? 'เปิด' : 'ปิด'}`);
            }
          }
          if (diffLabels.length > 0) {
            validated.push({ targetRole, nextPerms, diffLabels });
          }
        }

        const updatedRoleIds = [];
        const summaryParts = [];
        for (const { targetRole, nextPerms, diffLabels } of validated) {
          await repo.updateRole(targetRole.id, { permissions: nextPerms }, { workspaceId });
          updatedRoleIds.push(targetRole.id);
          summaryParts.push(`${targetRole.name} (${diffLabels.join(', ')})`);
        }

        const freshRoles = await repo.listRoles(workspaceId);
        if (updatedRoleIds.length > 0) {
          await recordAudit({
            category: 'team',
            action: 'roles_matrix_updated',
            targetType: 'role_matrix',
            targetId: updatedRoleIds.join(','),
            summary: `อัปเดต Permission Matrix: ${summaryParts.join(' · ')}`,
            details: { updatedRoleIds, changes: summaryParts },
          });
          sseHub.broadcast('roles:updated', { roles: freshRoles }, { workspaceId });
          sseHub.broadcast(
            'agent:permissions_updated',
            { roleIds: updatedRoleIds, actorName: authUser.display_name },
            { workspaceId }
          );
        }
        return sendJson(res, 200, { roles: freshRoles, updatedCount: updatedRoleIds.length });
      }

      const roleItemMatch = pathname.match(/^\/api\/roles\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && roleItemMatch) {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและ Role');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const actorRank = getAgentRank(authUser);
        if (actorRank < 3) {
          const wsRoles = await repo.listRoles(workspaceId);
          const targetRole = wsRoles.find((r) => r.id === roleItemMatch[1]);
          if (targetRole && deriveLegacyRoleFromPermissions(targetRole.permissions || {}) === 'owner') {
            return sendJson(res, 403, { error: 'ไม่สามารถแก้ไข Role ระดับเจ้าขององค์กร (Tier 1) ได้' });
          }
          if (body.permissions && typeof body.permissions === 'object') {
            if (deriveLegacyRoleFromPermissions(body.permissions) === 'owner') {
              return sendJson(res, 403, { error: 'ไม่สามารถยกระดับ Role เป็นเจ้าขององค์กร (Tier 1) ได้' });
            }
            for (const [k, v] of Object.entries(body.permissions)) {
              if (v === true && targetRole?.permissions?.[k] !== true && !hasPerm(k)) {
                return sendJson(res, 403, { error: `ไม่สามารถเพิ่มสิทธิ์ "${PERMISSION_LABELS_TH[k] || k}" ที่คุณไม่ได้ถืออยู่ได้` });
              }
            }
          }
        }
        const updated = await repo.updateRole(
          roleItemMatch[1],
          { name: body.name, color: body.color, permissions: body.permissions },
          { workspaceId }
        );
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบ Role นี้' });
        await recordAudit({
          category: 'team',
          action: 'role_updated',
          targetType: 'role',
          targetId: updated.id,
          summary: `แก้ไข Role "${updated.name}"`,
        });
        sseHub.broadcast('roles:updated', { roles: await repo.listRoles(workspaceId) }, { workspaceId });
        if (body.permissions && typeof body.permissions === 'object') {
          sseHub.broadcast(
            'agent:permissions_updated',
            { roleIds: [updated.id], actorName: authUser.display_name },
            { workspaceId }
          );
        }
        return sendJson(res, 200, { role: updated });
      }

      if (method === 'DELETE' && roleItemMatch) {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและ Role');
        const actorRank = getAgentRank(authUser);
        if (actorRank < 3) {
          const wsRoles = await repo.listRoles(workspaceId);
          const targetRole = wsRoles.find((r) => r.id === roleItemMatch[1]);
          if (targetRole && deriveLegacyRoleFromPermissions(targetRole.permissions || {}) === 'owner') {
            return sendJson(res, 403, { error: 'ไม่สามารถลบ Role ระดับเจ้าขององค์กร (Tier 1) ได้' });
          }
        }
        const deleted = await repo.deleteRole(roleItemMatch[1], { workspaceId });
        if (!deleted) return sendJson(res, 404, { error: 'ไม่พบ Role นี้' });
        sseHub.broadcast('roles:updated', { roles: await repo.listRoles(workspaceId) }, { workspaceId });
        return sendJson(res, 200, deleted);
      }

      // --- Custom Workspace Departments (Tier 2+ or can_manage_agents) ---
      if (method === 'GET' && pathname === '/api/departments') {
        return sendJson(res, 200, { departments: await repo.listDepartments(workspaceId) });
      }

      if (method === 'POST' && pathname === '/api/departments') {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและฝ่าย');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const created = await repo.createDepartment({
          workspaceId,
          name: body.name,
          color: body.color,
          permissions: body.permissions || {},
          memberIds: Array.isArray(body.memberIds) ? body.memberIds : null,
        });
        sseHub.broadcast(
          'departments:updated',
          { departments: await repo.listDepartments(workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 201, { department: created });
      }

      const deptItemMatch = pathname.match(/^\/api\/departments\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && deptItemMatch) {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและฝ่าย');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const updated = await repo.updateDepartment(
          deptItemMatch[1],
          {
            name: body.name,
            color: body.color,
            permissions: body.permissions,
            memberIds: body.memberIds,
          },
          { workspaceId }
        );
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบฝ่ายนี้' });
        sseHub.broadcast(
          'departments:updated',
          { departments: await repo.listDepartments(workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 200, { department: updated });
      }

      if (method === 'DELETE' && deptItemMatch) {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและฝ่าย');
        const deleted = await repo.deleteDepartment(deptItemMatch[1], { workspaceId });
        if (!deleted) return sendJson(res, 404, { error: 'ไม่พบฝ่ายนี้' });
        sseHub.broadcast(
          'departments:updated',
          { departments: await repo.listDepartments(workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 200, deleted);
      }

      // --- Authenticated Team Management Routes ---
      if (method === 'GET' && pathname === '/api/agents') {
        if (!hasPerm('can_manage_agents') && getAgentRank(authUser) < 2) {
          return sendJson(res, 403, { error: 'ต้องมีสิทธิ์จัดการทีมและฝ่าย (Tier 0–2)' });
        }
        const [list, allWsChannels] = await Promise.all([
          repo.listAgents(workspaceId),
          repo.listChannelsWithStats(null, workspaceId),
        ]);
        const workspaceChannels = allWsChannels.map((c) => ({
          id: c.id,
          shop_code: c.shop_code,
          name: c.name,
          platform: c.platform,
          theme_color: c.theme_color || null,
          is_active: c.is_active,
        }));
        return sendJson(res, 200, {
          agents: list.map(redactPersonalInfoForViewer),
          workspaceChannels,
          onlineAgentIds: sseHub.getOnlineAgentIds(workspaceId),
        });
      }

      if (method === 'POST' && pathname === '/api/agents') {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและฝ่าย');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const actorRank = getAgentRank(authUser);
        if (body.role === 'super_admin' && !authUser.is_super_admin) {
          return sendJson(res, 403, { error: 'ไม่สามารถสร้างบัญชีผู้ดูแลสูงสุด (Tier 0 Super Admin) ได้' });
        }
        if (actorRank < 3) {
          let targetLegacyRole = body.role || 'agent';
          if (body.roleId) {
            const wsRoles = await repo.listRoles(workspaceId);
            const matchedRole = wsRoles.find((r) => r.id === body.roleId);
            if (matchedRole) {
              targetLegacyRole = deriveLegacyRoleFromPermissions(matchedRole.permissions || {});
            }
          }
          if (targetLegacyRole === 'owner') {
            return sendJson(res, 403, { error: 'ไม่สามารถสร้างบัญชีที่มีระดับสิทธิ์สูงกว่าคุณ (เจ้าขององค์กร) ได้' });
          }
        }
        const createPerms = { ...(body.permissions && typeof body.permissions === 'object' ? body.permissions : {}) };
        if (body.permissionPatch && typeof body.permissionPatch === 'object') {
          for (const key of PERMISSION_KEYS) {
            if (typeof body.permissionPatch[key] === 'boolean') {
              createPerms[key] = body.permissionPatch[key];
            }
          }
        }
        for (const key of PERMISSION_KEYS) {
          if (createPerms[key] === true && (actorRank < 2 || !hasPerm(key))) {
            return sendJson(res, 403, {
              error: `คุณไม่มีสิทธิ์มอบสิทธิ์ "${PERMISSION_LABELS_TH[key] || key}" ให้ผู้อื่น`,
            });
          }
        }
        if (body.shopScope === 'selected') createPerms.can_see_all_channels = false;
        else if (body.shopScope === 'all') createPerms.can_see_all_channels = true;
        const created = await repo.createAgent({
          workspaceId,
          displayName: body.displayName,
          email: body.email,
          password: body.password,
          role: body.role || 'agent',
          roleId: body.roleId || null,
          department: body.department || '',
          jobTitle: body.jobTitle || '',
          fullName: authUser.is_super_admin ? (body.fullName || '') : '',
          birthDate: authUser.is_super_admin ? (body.birthDate || '') : '',
          permissions: createPerms,
          avatarColor: body.avatarColor || '#2563eb',
          channelIds: Array.isArray(body.channelIds) ? body.channelIds : [],
        });
        await recordAudit({
          category: 'team',
          action: 'agent_created',
          targetType: 'agent',
          targetId: created.id,
          summary: `เพิ่มบัญชีทีม "${created.display_name}" (${created.email}) บทบาท ${created.role_name || created.role}`,
        });
        return sendJson(res, 201, { agent: redactPersonalInfoForViewer(created) });
      }

      const agentItemMatch = pathname.match(/^\/api\/agents\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && agentItemMatch) {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและฝ่าย');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const targetAgent = await repo.getAgentById(agentItemMatch[1]);
        if (!targetAgent) return sendJson(res, 404, { error: 'ไม่พบบัญชีแอดมินนี้' });
        if (targetAgent.workspace_id !== workspaceId) {
          return sendJson(res, 403, { error: 'คุณไม่มีสิทธิ์แก้ไขบัญชีแอดมินนอกองค์กร' });
        }
        const actorRank = getAgentRank(authUser);
        const targetRank = getAgentRank(targetAgent);
        if (targetAgent.is_super_admin && !authUser.is_super_admin) {
          return sendJson(res, 403, {
            error: 'ไม่สามารถแก้ไข ระงับ หรือเตะออกบัญชีผู้ดูแลสูงสุด (Tier 0 Super Admin) ได้',
          });
        }
        if (targetRank > actorRank) {
          return sendJson(res, 403, {
            error: 'ไม่สามารถแก้ไข ระงับ หรือเตะออกบัญชีที่มีระดับสิทธิ์สูงกว่าคุณได้',
          });
        }
        if (agentItemMatch[1] === authUser.id && (body.isActive === false || body.forceLogout === true)) {
          return sendJson(res, 400, { error: 'ไม่สามารถระงับหรือเตะออกบัญชีของตัวเองได้' });
        }
        if (body.role === 'super_admin' && !authUser.is_super_admin) {
          return sendJson(res, 403, { error: 'ไม่สามารถเลื่อนสิทธิ์เป็น Tier 0 Super Admin ได้' });
        }
        if (actorRank < 3) {
          let nextLegacyRole = body.role || null;
          if (body.roleId) {
            const wsRoles = await repo.listRoles(workspaceId);
            const matchedRole = wsRoles.find((r) => r.id === body.roleId);
            if (matchedRole) {
              nextLegacyRole = deriveLegacyRoleFromPermissions(matchedRole.permissions || {});
            }
          }
          if (nextLegacyRole === 'owner') {
            return sendJson(res, 403, { error: 'ไม่สามารถมอบ Role ระดับเจ้าขององค์กรที่สูงกว่าสิทธิ์ของคุณได้' });
          }
        }
        const shopScope = body.shopScope === 'all' || body.shopScope === 'selected' ? body.shopScope : undefined;
        const prevEffectivePerms = { ...(targetAgent.permissions || {}) };
        const prevCustomPerms = { ...(targetAgent.custom_permissions || {}) };

        let sanitizedPermPatch;
        if (body.permissionPatch && typeof body.permissionPatch === 'object' && !targetAgent.is_super_admin) {
          const patch = {};
          for (const key of PERMISSION_KEYS) {
            if (typeof body.permissionPatch[key] === 'boolean' || body.permissionPatch[key] === null) {
              patch[key] = body.permissionPatch[key];
            }
          }
          if (Object.keys(patch).length > 0) {
            if (actorRank < 2) {
              return sendJson(res, 403, { error: 'ต้องมีสิทธิ์ระดับ Tier 0–2 เพื่อปรับสิทธิ์รายบุคคล' });
            }
            for (const [key, val] of Object.entries(patch)) {
              if (val === true && !prevEffectivePerms[key] && !hasPerm(key)) {
                return sendJson(res, 403, {
                  error: `คุณไม่มีสิทธิ์มอบสิทธิ์ "${PERMISSION_LABELS_TH[key] || key}" ให้ผู้อื่น`,
                });
              }
            }
            if (actorRank < 3) {
              const projected = { ...prevEffectivePerms };
              for (const [key, val] of Object.entries(patch)) {
                if (typeof val === 'boolean') projected[key] = val;
              }
              if (deriveLegacyRoleFromPermissions(projected) === 'owner' && deriveLegacyRoleFromPermissions(prevEffectivePerms) !== 'owner') {
                return sendJson(res, 403, { error: 'ไม่สามารถรวมสิทธิ์เฉพาะคนให้เทียบเท่าเจ้าขององค์กร (Tier 1) ได้' });
              }
            }
            sanitizedPermPatch = patch;
          }
        }
        if (body.permissions && typeof body.permissions === 'object' && !targetAgent.is_super_admin) {
          for (const key of PERMISSION_KEYS) {
            if (body.permissions[key] === true && !prevEffectivePerms[key] && (actorRank < 2 || !hasPerm(key))) {
              return sendJson(res, 403, {
                error: `คุณไม่มีสิทธิ์มอบสิทธิ์ "${PERMISSION_LABELS_TH[key] || key}" ให้ผู้อื่น`,
              });
            }
          }
        }

        const updated = await repo.updateAgent(
          agentItemMatch[1],
          {
            displayName: body.displayName,
            role: body.role,
            roleId: body.roleId,
            department: body.department,
            jobTitle: body.jobTitle,
            fullName: authUser.is_super_admin ? body.fullName : undefined,
            birthDate: authUser.is_super_admin ? body.birthDate : undefined,
            permissions: body.permissions,
            permissionPatch: sanitizedPermPatch,
            shopScope,
            isActive: body.isActive,
            password: body.password,
            channelIds: body.channelIds,
            resetTotp: body.resetTotp === true,
            forceLogout: body.forceLogout === true,
          },
          { workspaceId }
        );
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบบัญชีแอดมินนี้' });
        if (body.forceLogout === true || body.isActive === false || (typeof body.password === 'string' && body.password.length > 0)) {
          sseHub.broadcast(
            'session:revoked',
            { agentId: updated.id, reason: body.isActive === false ? 'suspended' : 'force_logout' },
            { workspaceId }
          );
        }
        if (shopScope || Array.isArray(body.channelIds)) {
          sseHub.broadcast(
            'agent:shops_updated',
            { agentId: updated.id, actorName: authUser.display_name },
            { workspaceId }
          );
        }
        const changedPermSummary = [];
        for (const key of PERMISSION_KEYS) {
          if (key === 'can_see_all_channels' && shopScope) continue;
          const prevEff = Boolean(prevEffectivePerms[key]);
          const nextEff = Boolean(updated.permissions?.[key]);
          const prevOwn = prevCustomPerms[key];
          const nextOwn = updated.custom_permissions?.[key];
          if (prevEff !== nextEff) {
            const label = PERMISSION_LABELS_TH[key] || key;
            changedPermSummary.push(`สิทธิ์${label}: ${nextEff ? 'เปิด' : 'ปิด'}`);
          } else if (prevOwn !== nextOwn && nextOwn === undefined && prevOwn !== undefined) {
            const label = PERMISSION_LABELS_TH[key] || key;
            changedPermSummary.push(`รีเซ็ตสิทธิ์${label}กลับตาม Role`);
          }
        }
        if (changedPermSummary.length > 0 || body.roleId || body.role || body.permissions) {
          sseHub.broadcast(
            'agent:permissions_updated',
            { agentId: updated.id, actorName: authUser.display_name },
            { workspaceId }
          );
        }
        const agChanges = [];
        if (body.isActive === false) agChanges.push('ระงับบัญชี');
        else if (body.isActive === true) agChanges.push('เปิดใช้งานบัญชี');
        if (body.forceLogout === true) agChanges.push('บังคับออกจากระบบ');
        if (body.resetTotp === true) agChanges.push('ปลดล็อก 2FA');
        if (typeof body.password === 'string' && body.password.length > 0) agChanges.push('รีเซ็ตรหัสผ่าน');
        if (body.roleId || body.role) agChanges.push(`เปลี่ยน Role เป็น ${updated.role_name || updated.role}`);
        if (typeof body.department === 'string' && body.department.trim() !== String(targetAgent.department || '').trim()) {
          const nextDept = body.department.trim();
          const prevDept = String(targetAgent.department || '').trim();
          if (!nextDept && prevDept) agChanges.push(`นำออกจากทีม "${prevDept}"`);
          else if (nextDept.toUpperCase() === 'ALL_AREA') agChanges.push('ย้ายเข้ากลุ่ม 🌐 All Area');
          else if (nextDept) agChanges.push(`ย้ายเข้าทีม "${nextDept}"`);
        }
        if (shopScope === 'all') agChanges.push('กำหนดร้าน: เห็นทุกร้าน');
        else if (shopScope === 'selected') agChanges.push(`กำหนดร้านเฉพาะ (${(updated.channel_ids || []).length} ร้าน)`);
        for (const s of changedPermSummary) agChanges.push(s);
        if (agChanges.length === 0) agChanges.push('แก้ไขข้อมูล/สิทธิ์');
        await recordAudit({
          category: 'team',
          action: 'agent_updated',
          targetType: 'agent',
          targetId: updated.id,
          summary: `${agChanges.join(', ')} ของ "${updated.display_name}"`,
        });
        return sendJson(res, 200, { agent: redactPersonalInfoForViewer(updated) });
      }

      // Dedicated quick shop-roster assignment (Tier 0, Tier 1 & Tier 2 — "วันนี้ใครทำร้านไหน")
      const agentShopsMatch = pathname.match(/^\/api\/agents\/([a-zA-Z0-9_-]+)\/shops$/);
      if (method === 'PATCH' && agentShopsMatch) {
        const actorRank = getAgentRank(authUser);
        if (actorRank < 2 && !hasPerm('can_manage_agents')) {
          return sendJson(res, 403, { error: 'ต้องมีสิทธิ์ระดับ Tier 0–2 เพื่อกำหนดร้านค้าให้ทีม' });
        }
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const targetAgent = await repo.getAgentById(agentShopsMatch[1]);
        if (!targetAgent) return sendJson(res, 404, { error: 'ไม่พบบัญชีแอดมินนี้' });
        if (targetAgent.workspace_id !== workspaceId) {
          return sendJson(res, 403, { error: 'คุณไม่มีสิทธิ์กำหนดร้านค้าให้บัญชีนอกองค์กร' });
        }
        const targetRank = getAgentRank(targetAgent);
        if (targetAgent.is_super_admin) {
          return sendJson(res, 403, { error: 'ไม่สามารถจำกัดร้านค้าของบัญชี Tier 0 เจ้าของระบบได้' });
        }
        if (targetRank > actorRank) {
          return sendJson(res, 403, { error: 'ไม่สามารถปรับร้านค้าให้บัญชีที่มีระดับสิทธิ์สูงกว่าคุณได้' });
        }
        const shopScope = body.shopScope === 'all' ? 'all' : 'selected';
        const channelIds = shopScope === 'selected' && Array.isArray(body.channelIds) ? body.channelIds : [];
        const updated = await repo.updateAgent(
          agentShopsMatch[1],
          { shopScope, channelIds },
          { workspaceId }
        );
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบบัญชีแอดมินนี้' });
        sseHub.broadcast(
          'agent:shops_updated',
          { agentId: updated.id, actorName: authUser.display_name },
          { workspaceId }
        );
        const wsChannels = await repo.listChannelsWithStats(null, workspaceId);
        const chCodeMap = new Map(wsChannels.map((c) => [c.id, `${c.platform === 'line' ? 'LINE' : 'FB'} ${c.shop_code}`]));
        const shopSummary =
          shopScope === 'all'
            ? 'เห็นทุกร้าน'
            : (updated.channel_ids || []).length === 0
              ? 'ไม่เปิดร้านใดเลย (0 ร้าน)'
              : (updated.channel_ids || []).map((cid) => chCodeMap.get(cid) || cid).join(', ');
        await recordAudit({
          category: 'team',
          action: 'agent_shops_updated',
          targetType: 'agent',
          targetId: updated.id,
          summary: `กำหนดร้านค้าให้ "${updated.display_name}": ${shopSummary}`,
        });
        return sendJson(res, 200, { agent: redactPersonalInfoForViewer(updated) });
      }

      if (method === 'DELETE' && agentItemMatch) {
        assertPerm('can_manage_agents', 'ต้องมีสิทธิ์จัดการทีมและฝ่าย');
        const targetAgent = await repo.getAgentById(agentItemMatch[1]);
        if (!targetAgent) return sendJson(res, 404, { error: 'ไม่พบบัญชีแอดมินนี้' });
        if (targetAgent.workspace_id !== workspaceId) {
          return sendJson(res, 403, { error: 'คุณไม่มีสิทธิ์ลบบัญชีแอดมินนอกองค์กร' });
        }
        if (targetAgent.id === authUser.id) {
          return sendJson(res, 400, { error: 'ไม่สามารถลบบัญชีของตัวเองได้' });
        }
        if (targetAgent.is_super_admin) {
          return sendJson(res, 403, { error: 'ไม่สามารถลบบัญชีผู้ดูแลสูงสุด (Tier 0 Super Admin) ได้' });
        }
        const actorRank = getAgentRank(authUser);
        const targetRank = getAgentRank(targetAgent);
        if (targetRank > actorRank) {
          return sendJson(res, 403, { error: 'ไม่สามารถลบบัญชีที่มีระดับสิทธิ์สูงกว่าคุณได้' });
        }
        const deleted = await repo.deleteAgent(targetAgent.id, { workspaceId });
        if (!deleted) return sendJson(res, 404, { error: 'ไม่พบบัญชีแอดมินนี้' });
        sseHub.broadcast(
          'session:revoked',
          { agentId: targetAgent.id, reason: 'deleted' },
          { workspaceId }
        );
        await recordAudit({
          category: 'team',
          action: 'agent_deleted',
          targetType: 'agent',
          targetId: targetAgent.id,
          summary: `ลบบัญชีทีม "${targetAgent.display_name}" (${targetAgent.email}) ออกจากระบบถาวร`,
        });
        return sendJson(res, 200, deleted);
      }

      // --- Real-time SSE Stream (Workspace Isolated) ---
      if (method === 'GET' && pathname === '/api/events') {
        const clientId = url.searchParams.get('clientId');
        let expiryTimer = null;
        const remainingMs = sessionPayload?.exp ? Math.max(0, Number(sessionPayload.exp) - Date.now()) : 0;
        if (remainingMs > 0 && remainingMs <= 2_147_483_647) {
          expiryTimer = setTimeout(() => {
            try {
              res.write(`event: session:expired\ndata: ${JSON.stringify({ reason: 'session_timeout' })}\n\n`);
              res.end();
            } catch {
              // Ignore closed socket
            }
          }, remainingMs);
          expiryTimer.unref?.();
        }
        return sseHub.addClient(req, res, {
          workspaceId,
          agentId: authUser.id,
          onDisconnect: () => {
            if (expiryTimer) clearTimeout(expiryTimer);
            if (clientId && presenceService.removeClient(clientId)) {
              sseHub.broadcast(
                'presence:updated',
                { presence: presenceService.getSnapshot(workspaceId) },
                { workspaceId }
              );
            }
          },
        });
      }

      // --- Collision Detection / Presence (Workspace Isolated) ---
      if (method === 'POST' && pathname === '/api/presence') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const snapshot = presenceService.setPresence({
          clientId: body.clientId,
          workspaceId,
          agentId: authUser.id,
          agentName: authUser.display_name,
          avatarColor: authUser.avatar_color,
          conversationId: body.conversationId || null,
          isTyping: Boolean(body.isTyping),
        });
        sseHub.broadcast('presence:updated', { presence: snapshot }, { workspaceId });
        return sendJson(res, 200, { presence: snapshot });
      }

      // --- Image & File Upload (Authenticated — Cloudflare R2 or Local Disk) ---
      if (method === 'POST' && pathname === '/api/uploads') {
        const body = JSON.parse((await readRawBody(req, 8 * 1024 * 1024)).toString('utf8') || '{}');
        const saved = await uploadService.saveBase64Image(body);
        return sendJson(res, 201, saved);
      }

      if (method === 'POST' && pathname === '/api/uploads/file') {
        const body = JSON.parse((await readRawBody(req, 15 * 1024 * 1024)).toString('utf8') || '{}');
        const saved = await uploadService.saveBase64Attachment(body);
        return sendJson(res, 201, saved);
      }

      // --- Authenticated Same-Origin Media Proxy (Download / Clipboard Copy / QR Canvas Scan) ---
      if (method === 'GET' && pathname === '/api/media/download') {
        const targetUrl = url.searchParams.get('url') || '';
        const isInline = url.searchParams.get('inline') === '1';
        const customName = String(url.searchParams.get('name') || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
        const media = await readAllowedMediaBuffer(targetUrl);
        const dlName = customName || media.filename || 'slip.png';
        const headers = {
          'Content-Type': media.mimeType || 'application/octet-stream',
          'Content-Length': media.buffer.length,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, max-age=3600',
        };
        if (!isInline) {
          headers['Content-Disposition'] = `attachment; filename="${dlName}"`;
        }
        res.writeHead(200, headers);
        res.end(media.buffer);
        return;
      }

      // --- REST API: Bootstrap metadata (Workspace Scoped) ---
      if (method === 'GET' && pathname === '/api/bootstrap') {
        const workspaces = authUser.is_super_admin ? await repo.listWorkspacesWithStats() : undefined;
        return sendJson(res, 200, {
          user: authUser,
          workspace: activeWorkspace,
          workspaces,
          sessionExpiresAt: sessionPayload?.exp ? new Date(sessionPayload.exp).toISOString() : null,
          brandName: config.brandName,
          serverLabel: config.serverLabel,
          isProduction: config.isProduction,
          dbEngine,
          storageProvider: uploadService.storageProvider,
          channels: await repo.listChannelsWithStats(allowedChannelIds, workspaceId),
          agents: (await repo.listAgents(workspaceId)).map(redactPersonalInfoForViewer),
          roles: await repo.listRoles(workspaceId),
          departments: await repo.listDepartments(workspaceId),
          quickReplies: await repo.listQuickReplies(null, workspaceId),
          customStickers: await repo.listCustomStickers(workspaceId),
          campaigns: await repo.listCampaignsWithStats(workspaceId),
          teamAnnouncements: await repo.listTeamAnnouncements(workspaceId, {
            viewerAgentId: authUser.id,
            viewerDepartment: authUser.department || '',
            isManager: hasPerm('can_manage_team_board'),
          }),
          teamTasks: await repo.listTeamTasks(workspaceId, {
            viewerAgentId: authUser.id,
            viewerDepartment: authUser.department || '',
            isManager: hasPerm('can_manage_team_board'),
          }),
          presence: presenceService.getSnapshot(workspaceId),
          liveDeliveryEnabled: config.liveDeliveryEnabled,
          publicBaseUrl: config.publicBaseUrl || '',
          geminiEnabled: Boolean(config.geminiApiKey),
          soidaoEnabled: soidaoService.isConfigured,
          soidaoBaseUrl: soidaoService.baseUrl,
          soidaoSites: soidaoService.getPublicSites(),
          soidaoCanImport: hasPerm('can_use_soidao') && hasPerm('can_soidao_import'),
          soidaoCanVoid: hasPerm('can_use_soidao') && hasPerm('can_soidao_void'),
          pendingSlipChecks: await repo.countPendingSlipChecks(workspaceId),
        });
      }

      // --- REST API: Server Status Monitor & Auto-Pause Webhook Controls ---
      if (method === 'GET' && pathname === '/api/server/status') {
        const actorRank = getAgentRank(authUser);
        if (
          actorRank < 2 &&
          !hasPerm('can_manage_channels') &&
          !hasPerm('can_manage_agents') &&
          !hasPerm('can_view_dashboard')
        ) {
          return sendJson(res, 403, { error: 'สิทธิ์เฉพาะหัวหน้าทีมขึ้นไป (Tier 0–2) ที่ดูสถานะเซิร์ฟเวอร์ได้' });
        }
        const bypassCache = url.searchParams.get('nocache') === '1';
        const [dbCheck, lineCheck, primaryNode, backupNode, heartbeats, wsChannels] = await Promise.all([
          pingDatabaseWithTimeout(3_000),
          probeLineApi({ bypassCache }),
          config.primaryHealthUrl ? probePeerHealthUrl(config.primaryHealthUrl) : Promise.resolve({ configured: false, skipped: true }),
          config.backupHealthUrl ? probePeerHealthUrl(config.backupHealthUrl) : Promise.resolve({ configured: false, skipped: true }),
          typeof repo.listServerHeartbeats === 'function' ? repo.listServerHeartbeats() : Promise.resolve([]),
          repo.listChannelsWithStats(null, workspaceId),
        ]);
        const wsFresh = await repo.getWorkspaceById(workspaceId);
        const activeCount = wsChannels.filter((c) => c.is_active).length;
        const pausedCount = wsChannels.length - activeCount;
        const nowMs = Date.now();
        const canControl = actorRank >= 3 || hasPerm('can_manage_channels');
        return sendJson(res, 200, {
          checkedAt: new Date(nowMs).toISOString(),
          canControl,
          activeServer: {
            label: config.serverLabel,
            isBackup: /backup|railway/i.test(config.serverLabel),
            environment: config.isProduction ? 'production' : 'development',
            dbEngine,
            storageProvider: uploadService.storageProvider,
            uptimeSec: Math.max(0, Math.round((nowMs - serverStartedAtMs) / 1000)),
            startedAt: new Date(serverStartedAtMs).toISOString(),
            sseClients: sseHub.getClientCount(),
            onlineAgents: sseHub.getOnlineAgentIds(workspaceId).length,
            lastWatchdogCheckAt,
            weakEncryptionKey: actorRank >= 3 ? hasWeakEncryptionKey : undefined,
          },
          checks: {
            db: dbCheck,
            lineApi: lineCheck,
            primaryNode,
            backupNode,
          },
          heartbeats: heartbeats.map((hb) => {
            const ageSec = Math.max(0, Math.round((nowMs - Date.parse(hb.last_seen_at || '')) / 1000));
            return {
              ...hb,
              ageSec: Number.isFinite(ageSec) ? ageSec : null,
              online: Number.isFinite(ageSec) && ageSec < 120 && hb.status === 'ok',
            };
          }),
          channelsSummary: {
            total: wsChannels.length,
            active: activeCount,
            paused: pausedCount,
          },
          autoPause: {
            enabled: Boolean(wsFresh?.auto_pause_webhooks_enabled),
            thresholdMin: Number(wsFresh?.auto_pause_threshold_min || 3),
            onPrimaryDown: Boolean(wsFresh?.auto_pause_on_primary_down),
            pausedAt: wsFresh?.auto_paused_at || null,
            pausedReason: wsFresh?.auto_paused_reason || '',
            pausedChannelIds: wsFresh?.auto_paused_channel_ids || [],
            degradedSince: degradedSinceMs ? new Date(degradedSinceMs).toISOString() : null,
            degradedSeconds: degradedSinceMs ? Math.max(0, Math.round((nowMs - degradedSinceMs) / 1000)) : 0,
            primaryDownSince: primaryDownSinceMs ? new Date(primaryDownSinceMs).toISOString() : null,
            primaryDownSeconds: primaryDownSinceMs ? Math.max(0, Math.round((nowMs - primaryDownSinceMs) / 1000)) : 0,
          },
          recentIncidents: recentServerIncidents.filter((inc) => !inc.workspaceId || inc.workspaceId === workspaceId).slice(0, 10),
        });
      }

      if (method === 'PATCH' && pathname === '/api/server/auto-pause') {
        const actorRank = getAgentRank(authUser);
        if (actorRank < 3 && !hasPerm('can_manage_channels')) {
          return sendJson(res, 403, { error: 'ต้องมีสิทธิ์ระดับเจ้าขององค์กร (Tier 0–1) หรือสิทธิ์ตั้งค่าร้านค้า' });
        }
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const updatedWs = await repo.updateWorkspace({
          id: workspaceId,
          autoPauseWebhooksEnabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          autoPauseThresholdMin: body.thresholdMin !== undefined ? Number(body.thresholdMin) : undefined,
          autoPauseOnPrimaryDown: typeof body.onPrimaryDown === 'boolean' ? body.onPrimaryDown : undefined,
        });
        await recordAudit({
          category: 'system',
          action: 'auto_pause_config_updated',
          targetType: 'workspace',
          targetId: workspaceId,
          summary: `ตั้งค่า Auto-Pause Webhook: ${updatedWs.auto_pause_webhooks_enabled ? `เปิด (พักอัตโนมัติเมื่อล่ม ${updatedWs.auto_pause_threshold_min} นาที)` : 'ปิด'}${updatedWs.auto_pause_on_primary_down ? ' + รวมกรณี VPS หลักล่ม' : ''}`,
        });
        sseHub.broadcast('server:status_updated', { workspaceId, reason: 'config_updated' }, { workspaceId });
        return sendJson(res, 200, {
          ok: true,
          autoPause: {
            enabled: updatedWs.auto_pause_webhooks_enabled,
            thresholdMin: updatedWs.auto_pause_threshold_min,
            onPrimaryDown: updatedWs.auto_pause_on_primary_down,
          },
        });
      }

      if (method === 'POST' && pathname === '/api/server/webhooks/pause-all') {
        const actorRank = getAgentRank(authUser);
        if (actorRank < 3 && !hasPerm('can_manage_channels')) {
          return sendJson(res, 403, { error: 'ต้องมีสิทธิ์ระดับเจ้าขององค์กร (Tier 0–1) หรือสิทธิ์ตั้งค่าร้านค้า' });
        }
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const reason = String(body.reason || '').trim() || `สั่งพัก Webhook ทุกร้านชั่วคราวโดย ${authUser.display_name}`;
        const result = await repo.pauseWorkspaceChannels(workspaceId, { reason });
        recordServerIncident({
          type: 'manual_pause',
          workspaceId,
          pausedCount: result.pausedCount,
          reason,
        });
        await recordAudit({
          category: 'system',
          action: 'webhooks_paused_all',
          targetType: 'workspace',
          targetId: workspaceId,
          summary: `สั่งพักรับ Webhook ทุกร้านค้า (${result.pausedCount} ร้าน): ${reason}`,
        });
        sseHub.broadcast('channels:updated', { workspaceId, reason: 'paused_all' }, { workspaceId });
        sseHub.broadcast('server:status_updated', { workspaceId, autoPaused: true, ...result }, { workspaceId });
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (method === 'POST' && pathname === '/api/server/webhooks/resume-all') {
        const actorRank = getAgentRank(authUser);
        if (actorRank < 3 && !hasPerm('can_manage_channels')) {
          return sendJson(res, 403, { error: 'ต้องมีสิทธิ์ระดับเจ้าขององค์กร (Tier 0–1) หรือสิทธิ์ตั้งค่าร้านค้า' });
        }
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const result = await repo.resumeWorkspaceChannels(workspaceId, { restoreAll: Boolean(body.restoreAll) });
        recordServerIncident({
          type: 'resumed',
          workspaceId,
          resumedCount: result.resumedCount,
          reason: `เปิดรับ Webhook กลับโดย ${authUser.display_name}`,
        });
        await recordAudit({
          category: 'system',
          action: 'webhooks_resumed_all',
          targetType: 'workspace',
          targetId: workspaceId,
          summary: `เปิดรับ Webhook กลับมาทำงานปกติ (${result.resumedCount} ร้านค้า)`,
        });
        sseHub.broadcast('channels:updated', { workspaceId, reason: 'resumed_all' }, { workspaceId });
        sseHub.broadcast('server:status_updated', { workspaceId, autoPaused: false, ...result }, { workspaceId });
        return sendJson(res, 200, { ok: true, ...result });
      }

      // --- REST API: Slip Verification Queue & BOT MiniQR Duplicate Detection ---
      if (method === 'POST' && pathname === '/api/slip-checks/precheck') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const imageUrl = String(body.imageUrl || '').trim();
        const qrInfo = parseThaiSlipQr(body.qrRaw || '');
        const imageSha256 = imageUrl ? await computeMediaSha256Safe(imageUrl) : '';
        const dup = await repo.findDuplicateSlipCheck({
          workspaceId,
          bankCode: qrInfo.valid ? qrInfo.bankCode : '',
          transRef: qrInfo.valid ? qrInfo.transRef : '',
          imageSha256,
        });
        return sendJson(res, 200, {
          qrInfo,
          imageSha256,
          duplicate: dup
            ? {
                matchType: dup.matchType,
                existingId: dup.existing.id,
                existingStatus: dup.existing.status,
                existingCustomerName: dup.existing.customer_name,
                existingShopCode: dup.existing.channel_shop_code || '',
                existingCreatedAt: dup.existing.created_at,
                existingAmount: dup.existing.claimed_amount,
                message: dup.matchType === 'qr_trans_ref'
                  ? `⛔ สลิปซ้ำ (เลขอ้างอิง QR ตรงกัน)! เคยส่งตรวจแล้วเมื่อ ${dup.existing.created_at.slice(0, 16).replace('T', ' ')} (${dup.existing.customer_name || 'ลูกค้าเดิม'}${dup.existing.channel_shop_code ? ` · ร้าน ${dup.existing.channel_shop_code}` : ''})`
                  : `⛔ รูปสลิปซ้ำ (ไฟล์ภาพเดียวกันเป๊ะ)! เคยส่งตรวจแล้วเมื่อ ${dup.existing.created_at.slice(0, 16).replace('T', ' ')} (${dup.existing.customer_name || 'ลูกค้าเดิม'}${dup.existing.channel_shop_code ? ` · ร้าน ${dup.existing.channel_shop_code}` : ''})`,
              }
            : null,
        });
      }

      if (method === 'GET' && pathname === '/api/slip-checks') {
        const status = url.searchParams.get('status') || 'all';
        const q = url.searchParams.get('q') || '';
        const rawSlips = await repo.listSlipChecks({ workspaceId, status, q });
        const slips = allowedChannelIds === null
          ? rawSlips
          : rawSlips.filter((s) => !s.channel_id || allowedChannelIds.includes(s.channel_id) || s.submitted_by_agent_id === authUser.id);
        const pendingCount = allowedChannelIds === null
          ? await repo.countPendingSlipChecks(workspaceId)
          : slips.filter((s) => s.status === 'pending').length;
        return sendJson(res, 200, {
          slips,
          pendingCount,
          canReview: getAgentRank(authUser) >= 2,
        });
      }

      if (method === 'POST' && pathname === '/api/slip-checks') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const imageUrl = String(body.imageUrl || '').trim();
        if (!imageUrl) {
          return sendJson(res, 400, { error: 'กรุณาระบุรูปสลิปที่ต้องการส่งตรวจ' });
        }
        const qrInfo = parseThaiSlipQr(body.qrRaw || '');
        const imageSha256 = await computeMediaSha256Safe(imageUrl);
        const dup = await repo.findDuplicateSlipCheck({
          workspaceId,
          bankCode: qrInfo.valid ? qrInfo.bankCode : '',
          transRef: qrInfo.valid ? qrInfo.transRef : '',
          imageSha256,
        });
        const duplicateReason = dup
          ? (dup.matchType === 'qr_trans_ref'
              ? `สลิปซ้ำ (QR Ref ${qrInfo.transRef} เคยใช้แล้วกับ ${dup.existing.customer_name || 'ลูกค้าเดิม'})`
              : `รูปสลิปซ้ำ (ไฟล์เดียวกับที่ส่งตรวจให้ ${dup.existing.customer_name || 'ลูกค้าเดิม'})`)
          : '';

        const slip = await repo.createSlipCheck({
          workspaceId,
          conversationId: body.conversationId || null,
          channelId: body.channelId || null,
          customerId: body.customerId || null,
          customerName: body.customerName || '',
          customerUsername: body.customerUsername || '',
          imageUrl,
          imageSha256,
          qrRaw: qrInfo.valid ? qrInfo.raw : String(body.qrRaw || '').trim(),
          bankCode: qrInfo.valid ? qrInfo.bankCode : '',
          bankName: qrInfo.valid ? qrInfo.bankName : '',
          transRef: qrInfo.valid ? qrInfo.transRef : '',
          claimedAmount: body.claimedAmount,
          adminNote: body.adminNote || '',
          duplicateOfId: dup ? dup.existing.id : null,
          duplicateReason,
          submittedByAgentId: authUser.id,
          submittedByName: authUser.display_name || authUser.email,
        });
        const pendingCount = await repo.countPendingSlipChecks(workspaceId);
        await recordAudit({
          category: 'chat_crm',
          action: 'slip_check_submitted',
          targetType: 'slip_check',
          targetId: slip.id,
          summary: `ส่งสลิปให้หัวหน้าตรวจ (${slip.customer_name || 'ลูกค้า'}${slip.claimed_amount ? ` · ${slip.claimed_amount}฿` : ''}${dup ? ' · ⚠️ สลิปซ้ำ' : ''})`,
          details: { bankName: slip.bank_name, transRef: slip.trans_ref, claimedAmount: slip.claimed_amount, duplicate: Boolean(dup) },
        });
        sseHub.broadcast('slip_check_updated', { workspaceId, action: 'created', slip, pendingCount }, { workspaceId });
        return sendJson(res, 201, { slip, pendingCount });
      }

      const slipIdMatch = pathname.match(/^\/api\/slip-checks\/([a-zA-Z0-9_-]+)$/);
      if (slipIdMatch && method === 'PATCH') {
        if (getAgentRank(authUser) < 2) {
          return sendJson(res, 403, { error: 'สิทธิ์เฉพาะหัวหน้าทีมขึ้นไป (Tier 0–2) เท่านั้นที่ยืนยันผลตรวจสลิปได้' });
        }
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const updated = await repo.reviewSlipCheck({
          id: slipIdMatch[1],
          workspaceId,
          status: body.status,
          reviewNote: body.reviewNote || '',
          reviewerId: authUser.id,
          reviewerName: authUser.display_name || authUser.email,
        });
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบรายการตรวจสลิปนี้' });
        const pendingCount = await repo.countPendingSlipChecks(workspaceId);
        await recordAudit({
          category: 'chat_crm',
          action: 'slip_check_reviewed',
          targetType: 'slip_check',
          targetId: updated.id,
          summary: `ตรวจสลิป ${updated.customer_name || ''} → ${updated.status === 'approved' ? '✅ ยอดเข้าจริง' : updated.status === 'rejected' ? '❌ ไม่ผ่าน/ไม่พบยอด' : 'รอตรวจใหม่'}`,
          details: { status: updated.status, reviewNote: updated.review_note, transRef: updated.trans_ref },
        });
        sseHub.broadcast('slip_check_updated', { workspaceId, action: 'reviewed', slip: updated, pendingCount }, { workspaceId });
        return sendJson(res, 200, { slip: updated, pendingCount });
      }

      if (slipIdMatch && method === 'DELETE') {
        if (getAgentRank(authUser) < 2) {
          return sendJson(res, 403, { error: 'สิทธิ์เฉพาะหัวหน้าทีมขึ้นไป (Tier 0–2) เท่านั้นที่ลบรายการตรวจสลิปได้' });
        }
        const deleted = await repo.deleteSlipCheck(slipIdMatch[1], workspaceId);
        if (!deleted) return sendJson(res, 404, { error: 'ไม่พบรายการตรวจสลิปนี้' });
        const pendingCount = await repo.countPendingSlipChecks(workspaceId);
        sseHub.broadcast('slip_check_updated', { workspaceId, action: 'deleted', id: slipIdMatch[1], pendingCount }, { workspaceId });
        return sendJson(res, 200, { ...deleted, pendingCount });
      }

      // --- REST API: Soi Dao / Lucky Wheel Credit Bridge (Multi-Site Lookup / Lock / Pay / Reconciliation) ---
      if (pathname.startsWith('/api/soidao/')) {
        assertPerm('can_use_soidao', 'คุณไม่มีสิทธิ์ใช้งานระบบเช็คสอยดาว');
        const actorName = authUser.display_name || authUser.email || 'dmcare-admin';
        const isSupervisorOrAbove = getAgentRank(authUser) >= 2;
        const canVoidSoidao = hasPerm('can_soidao_void');
        const canImportSoidao = hasPerm('can_soidao_import');
        const bridgeRole = isSupervisorOrAbove ? 'SUPER_ADMIN' : 'STAFF';
        const querySiteId = (url.searchParams.get('site') || '').trim();

        if (method === 'GET' && pathname === '/api/soidao/summary') {
          const data = await soidaoService.getSummary({ siteId: querySiteId, actor: actorName, role: bridgeRole });
          return sendJson(res, 200, {
            activeWeek: data.activeWeek,
            stats: data.stats,
            todayBangkok: data.todayBangkok,
            site: data.site,
            canVoid: canVoidSoidao,
          });
        }

        if (method === 'GET' && pathname === '/api/soidao/lookup') {
          const code = (url.searchParams.get('code') || '').trim();
          if (!code) return sendJson(res, 400, { error: 'กรุณากรอกรหัสเคลม เบอร์โทร หรือยูสเซอร์ลูกค้า' });
          const data = await soidaoService.lookupClaim({ siteId: querySiteId, code, actor: actorName, role: bridgeRole });
          return sendJson(res, 200, { ...data, canVoid: canVoidSoidao, currentActor: actorName });
        }

        if (method === 'GET' && pathname === '/api/soidao/claims') {
          const status = url.searchParams.get('status') || 'PENDING';
          const q = url.searchParams.get('q') || '';
          const page = Number(url.searchParams.get('page') || 1) || 1;
          const pageSize = Math.min(50, Math.max(10, Number(url.searchParams.get('pageSize') || 20) || 20));
          const data = await soidaoService.listClaims({ siteId: querySiteId, status, q, page, pageSize, actor: actorName, role: bridgeRole });
          return sendJson(res, 200, { ...data, canVoid: canVoidSoidao, currentActor: actorName });
        }

        if (method === 'POST' && pathname === '/api/soidao/lock') {
          const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
          const data = await soidaoService.lockClaims({
            siteId: body.siteId || querySiteId,
            claimCode: body.claimCode,
            claimCodes: body.claimCodes,
            actor: actorName,
            role: bridgeRole,
          });
          const codeLabel = body.claimCode || (body.claimCodes || []).join(',');
          const siteTag = data.site?.label ? `[${data.site.label}] ` : '';
          await recordAudit({
            category: 'chat_crm',
            action: 'soidao_claim_locked',
            targetType: 'soidao_claim',
            targetId: codeLabel,
            summary: `${siteTag}ล็อกเคสสอยดาว ${codeLabel} (${Number(data.totalCredit || 0)} เครดิต)`,
            details: { siteId: data.site?.id, siteLabel: data.site?.label, totalCredit: data.totalCredit, count: (data.lockedClaims || []).length },
          });
          return sendJson(res, 200, data);
        }

        if (method === 'POST' && pathname === '/api/soidao/unlock') {
          const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
          const data = await soidaoService.unlockClaim({
            siteId: body.siteId || querySiteId,
            claimCode: body.claimCode,
            actor: actorName,
            role: bridgeRole,
          });
          const siteTag = data.site?.label ? `[${data.site.label}] ` : '';
          await recordAudit({
            category: 'chat_crm',
            action: 'soidao_claim_unlocked',
            targetType: 'soidao_claim',
            targetId: body.claimCode || '',
            summary: `${siteTag}ปลดล็อกเคสสอยดาว ${body.claimCode || ''}`,
            details: { siteId: data.site?.id, siteLabel: data.site?.label },
          });
          return sendJson(res, 200, data);
        }

        if (method === 'POST' && pathname === '/api/soidao/pay') {
          const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
          const data = await soidaoService.payClaims({
            siteId: body.siteId || querySiteId,
            claimCode: body.claimCode,
            claimCodes: body.claimCodes,
            confirmUsername: body.confirmUsername,
            payoutRef: body.payoutRef || '',
            actor: actorName,
            role: bridgeRole,
          });
          const codeLabel = body.claimCode || (body.claimCodes || []).join(',');
          const siteTag = data.site?.label ? `[${data.site.label}] ` : '';
          await recordAudit({
            category: 'chat_crm',
            action: 'soidao_claim_paid',
            targetType: 'soidao_claim',
            targetId: codeLabel,
            summary: `${siteTag}ยืนยันเติมเครดิต ${codeLabel} (${Number(data.totalCredit || 0)} เครดิต) ให้ยูส ${body.confirmUsername || '-'}`,
            details: {
              siteId: data.site?.id,
              siteLabel: data.site?.label,
              confirmUsername: body.confirmUsername,
              payoutRef: body.payoutRef || '',
              totalCredit: data.totalCredit,
              count: (data.paidClaims || []).length,
            },
          });
          return sendJson(res, 200, data);
        }

        if (method === 'POST' && pathname === '/api/soidao/void') {
          if (!canVoidSoidao) {
            return sendJson(res, 403, { error: 'คุณไม่มีสิทธิ์ยกเลิกรหัสสอยดาว (ต้องได้รับสิทธิ์ Void จากหัวหน้าทีมขึ้นไป)' });
          }
          const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
          const data = await soidaoService.voidClaim({
            siteId: body.siteId || querySiteId,
            claimCode: body.claimCode,
            reason: body.reason,
            restoreStars: Boolean(body.restoreStars),
            restoreSalt: body.restoreSalt !== false,
            actor: actorName,
            role: 'SUPER_ADMIN',
          });
          const siteTag = data.site?.label ? `[${data.site.label}] ` : '';
          await recordAudit({
            category: 'chat_crm',
            action: 'soidao_claim_voided',
            targetType: 'soidao_claim',
            targetId: body.claimCode || '',
            summary: `${siteTag}ยกเลิกรหัส ${body.claimCode || ''} (เหตุผล: ${body.reason || '-'})`,
            details: { siteId: data.site?.id, siteLabel: data.site?.label, reason: body.reason, restoreStars: Boolean(body.restoreStars) },
          });
          return sendJson(res, 200, data);
        }

        if (method === 'GET' && pathname === '/api/soidao/reconciliation') {
          const data = await soidaoService.getReconciliation({ siteId: querySiteId, actor: actorName, role: bridgeRole });
          return sendJson(res, 200, data);
        }

        if (method === 'GET' && pathname === '/api/soidao/imports') {
          if (!canImportSoidao) {
            return sendJson(res, 403, { error: 'คุณไม่มีสิทธิ์ดูประวัติและนำเข้าไฟล์ยอดกิจกรรมสอยดาว (ต้องได้รับสิทธิ์ Import จากหัวหน้าทีมขึ้นไป)' });
          }
          const data = await soidaoService.listImports({ siteId: querySiteId, actor: actorName, role: 'SUPER_ADMIN' });
          return sendJson(res, 200, data);
        }

        if (method === 'POST' && pathname === '/api/soidao/imports/preview') {
          if (!canImportSoidao) {
            return sendJson(res, 403, { error: 'คุณไม่มีสิทธิ์นำเข้าไฟล์ยอดกิจกรรมสอยดาว (ต้องได้รับสิทธิ์ Import จากหัวหน้าทีมขึ้นไป)' });
          }
          const body = JSON.parse((await readRawBody(req, 10 * 1024 * 1024)).toString('utf8') || '{}');
          const data = await soidaoService.previewImport({
            siteId: body.siteId || querySiteId,
            cutoffDate: body.cutoffDate || '',
            rawText: body.rawText || '',
            fileBase64: body.fileBase64 || '',
            fileName: body.fileName || '',
            files: Array.isArray(body.files) ? body.files : null,
            autoDetectDate: Boolean(body.autoDetectDate),
            actor: actorName,
            role: 'SUPER_ADMIN',
          });
          return sendJson(res, 200, data);
        }

        if (method === 'POST' && pathname === '/api/soidao/imports/commit') {
          if (!canImportSoidao) {
            return sendJson(res, 403, { error: 'คุณไม่มีสิทธิ์นำเข้าไฟล์ยอดกิจกรรมสอยดาว (ต้องได้รับสิทธิ์ Import จากหัวหน้าทีมขึ้นไป)' });
          }
          const body = JSON.parse((await readRawBody(req, 10 * 1024 * 1024)).toString('utf8') || '{}');
          const importMode = String(body.mode || 'NORMAL').toUpperCase() === 'TOPUP' ? 'TOPUP' : 'NORMAL';
          const data = await soidaoService.commitImport({
            siteId: body.siteId || querySiteId,
            cutoffDate: body.cutoffDate || '',
            rawText: body.rawText || '',
            fileBase64: body.fileBase64 || '',
            fileName: body.fileName || '',
            files: Array.isArray(body.files) ? body.files : null,
            note: body.note || `นำเข้าผ่าน DmCare โดย ${actorName}`,
            mode: importMode,
            actor: actorName,
            role: 'SUPER_ADMIN',
          });
          const siteTag = data.site?.label ? `[${data.site.label}] ` : '';
          const starsIssued = Number(data.summary?.totalStarsIssued ?? data.summary?.totalDeltaStars ?? data.batch?.total_stars_issued ?? 0);
          const modeLabel = importMode === 'TOPUP' ? 'เติมส่วนต่าง (Top-up)' : 'นำเข้ารายวัน';
          await recordAudit({
            category: 'chat_crm',
            action: 'soidao_import_committed',
            targetType: 'soidao_import',
            targetId: String(data.batch?.id || body.cutoffDate || ''),
            summary: `${siteTag}${modeLabel}รอบวันที่ ${body.cutoffDate || '-'} (แจก ${starsIssued} ดาว)`,
            details: {
              siteId: data.site?.id,
              siteLabel: data.site?.label,
              cutoffDate: body.cutoffDate || '',
              mode: importMode,
              starsIssued,
              fileName: body.fileName || '',
            },
          });
          return sendJson(res, 200, data);
        }

        return sendJson(res, 404, { error: 'Soidao API route not found' });
      }

      // --- REST API: Team Board (Shift To-Do List & Team Announcements) ---
      if (method === 'GET' && pathname === '/api/team-board') {
        const canManageBoard = hasPerm('can_manage_team_board');
        const [announcements, tasks] = await Promise.all([
          repo.listTeamAnnouncements(workspaceId, {
            viewerAgentId: authUser.id,
            viewerDepartment: authUser.department || '',
            isManager: canManageBoard,
          }),
          repo.listTeamTasks(workspaceId, {
            viewerAgentId: authUser.id,
            viewerDepartment: authUser.department || '',
            isManager: canManageBoard,
          }),
        ]);
        return sendJson(res, 200, { announcements, tasks });
      }

      if (method === 'POST' && pathname === '/api/team-board/announcements') {
        assertPerm('can_manage_team_board', 'ต้องมีสิทธิ์โพสต์ประกาศทีม');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const created = await repo.createTeamAnnouncement({
          workspaceId,
          title: body.title,
          body: body.body,
          priority: body.priority,
          targetDepartment: body.targetDepartment || null,
          isPinned: Boolean(body.isPinned),
          attachments: Array.isArray(body.attachments) ? body.attachments : [],
          createdByAgentId: authUser.id,
        });
        sseHub.broadcast(
          'team:updated',
          {
            kind: 'announcement_created',
            announcementId: created.id,
            title: created.title,
            priority: created.priority,
            targetDepartment: created.target_department || null,
            actorId: authUser.id,
          },
          { workspaceId }
        );
        return sendJson(res, 201, { announcement: created });
      }

      const annAckMatch = pathname.match(/^\/api\/team-board\/announcements\/([a-zA-Z0-9_-]+)\/ack$/);
      if (method === 'POST' && annAckMatch) {
        const updated = await repo.acknowledgeTeamAnnouncement(annAckMatch[1], authUser.id, { workspaceId });
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบประกาศนี้' });
        sseHub.broadcast(
          'team:updated',
          { kind: 'announcement_acked', announcementId: updated.id, actorId: authUser.id },
          { workspaceId }
        );
        return sendJson(res, 200, { announcement: updated });
      }

      const annItemMatch = pathname.match(/^\/api\/team-board\/announcements\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && annItemMatch) {
        assertPerm('can_manage_team_board', 'ต้องมีสิทธิ์แก้ไขประกาศทีม');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const patch = {
          title: body.title,
          body: body.body,
          priority: body.priority,
          isPinned: body.isPinned,
        };
        if (Object.prototype.hasOwnProperty.call(body, 'targetDepartment')) {
          patch.targetDepartment = body.targetDepartment || null;
        }
        if (Array.isArray(body.attachments)) {
          patch.attachments = body.attachments;
        }
        const updated = await repo.updateTeamAnnouncement(
          annItemMatch[1],
          patch,
          { workspaceId }
        );
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบประกาศนี้' });
        sseHub.broadcast('team:updated', { kind: 'announcement_updated', announcementId: updated.id, actorId: authUser.id }, { workspaceId });
        return sendJson(res, 200, { announcement: updated });
      }

      if (method === 'DELETE' && annItemMatch) {
        assertPerm('can_manage_team_board', 'ต้องมีสิทธิ์ลบประกาศทีม');
        const deleted = await repo.deleteTeamAnnouncement(annItemMatch[1], { workspaceId });
        if (!deleted) return sendJson(res, 404, { error: 'ไม่พบประกาศนี้' });
        sseHub.broadcast('team:updated', { kind: 'announcement_deleted', actorId: authUser.id }, { workspaceId });
        return sendJson(res, 200, deleted);
      }

      if (method === 'POST' && pathname === '/api/team-board/tasks') {
        assertPerm('can_manage_team_board', 'ต้องมีสิทธิ์แจกจ่ายงาน');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const created = await repo.createTeamTask({
          workspaceId,
          title: body.title,
          description: body.description,
          channelId: body.channelId || null,
          assignedAgentId: body.assignedAgentId || null,
          assignedAgentIds: Array.isArray(body.assignedAgentIds) ? body.assignedAgentIds : null,
          assignedDepartment: body.assignedDepartment || null,
          priority: body.priority,
          dueAt: body.dueAt || null,
          attachments: Array.isArray(body.attachments) ? body.attachments : [],
          createdByAgentId: authUser.id,
        });
        sseHub.broadcast(
          'team:updated',
          {
            kind: 'task_created',
            taskId: created.id,
            title: created.title,
            assignedAgentId: created.assigned_agent_id,
            assignedAgentIds: created.assigned_agent_ids || [],
            assignedDepartment: created.assigned_department || null,
            actorId: authUser.id,
          },
          { workspaceId }
        );
        return sendJson(res, 201, { task: created });
      }

      const taskItemMatch = pathname.match(/^\/api\/team-board\/tasks\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && taskItemMatch) {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const updated = await repo.updateTeamTask(
          taskItemMatch[1],
          {
            title: body.title,
            description: body.description,
            channelId: body.channelId,
            assignedAgentId: body.assignedAgentId,
            assignedAgentIds: body.assignedAgentIds,
            assignedDepartment: body.assignedDepartment,
            priority: body.priority,
            status: body.status,
            dueAt: body.dueAt,
            actorAgentId: authUser.id,
            actorDepartment: authUser.department || '',
            isManager: hasPerm('can_manage_team_board'),
          },
          { workspaceId }
        );
        if (!updated) return sendJson(res, 404, { error: 'ไม่พบรายการงานนี้' });
        sseHub.broadcast('team:updated', { kind: 'task_updated', taskId: updated.id, actorId: authUser.id }, { workspaceId });
        return sendJson(res, 200, { task: updated });
      }

      if (method === 'DELETE' && taskItemMatch) {
        assertPerm('can_manage_team_board', 'ต้องมีสิทธิ์ลบรายการงาน');
        const deleted = await repo.deleteTeamTask(taskItemMatch[1], { workspaceId });
        if (!deleted) return sendJson(res, 404, { error: 'ไม่พบรายการงานนี้' });
        sseHub.broadcast('team:updated', { kind: 'task_deleted', actorId: authUser.id }, { workspaceId });
        return sendJson(res, 200, deleted);
      }

      // --- REST API: Campaigns & Gift Voucher (.xls Import/Export & AI Verification) ---
      if (method === 'GET' && pathname === '/api/campaigns') {
        return sendJson(res, 200, { campaigns: await repo.listCampaignsWithStats(workspaceId) });
      }

      if (method === 'GET' && pathname === '/api/campaigns/sample-vouchers.xls') {
        const xml = buildSampleVouchersXls();
        res.writeHead(200, {
          'Content-Type': 'application/vnd.ms-excel; charset=utf-8',
          'Content-Disposition': 'attachment; filename="sample-gift-vouchers.xls"',
          'Cache-Control': 'no-cache',
        });
        return res.end(xml);
      }

      if (method === 'POST' && pathname === '/api/campaigns') {
        assertManager();
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        if (!body.name || !body.requiredRules || !body.replyTemplate) {
          return sendJson(res, 400, { error: 'Missing required fields: name, requiredRules, replyTemplate' });
        }
        const created = await repo.createCampaign({ ...body, workspaceId });
        sseHub.broadcast(
          'campaigns:updated',
          { campaigns: await repo.listCampaignsWithStats(workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 201, { campaign: created });
      }

      const campVouchersMatch = pathname.match(/^\/api\/campaigns\/([a-zA-Z0-9_-]+)\/vouchers$/);
      if (method === 'GET' && campVouchersMatch) {
        const campaign = await repo.getCampaignById(campVouchersMatch[1]);
        if (!campaign) return sendJson(res, 404, { error: 'Campaign not found' });
        assertWorkspaceMatch(campaign.workspace_id);
        const allCampaigns = await repo.listCampaignsWithStats(workspaceId);
        return sendJson(res, 200, {
          campaign: allCampaigns.find((c) => c.id === campaign.id),
          vouchers: await repo.listVouchers(campaign.id),
        });
      }

      const campImportMatch = pathname.match(/^\/api\/campaigns\/([a-zA-Z0-9_-]+)\/vouchers\/import$/);
      if (method === 'POST' && campImportMatch) {
        assertManager();
        const campaign = await repo.getCampaignById(campImportMatch[1]);
        if (!campaign) return sendJson(res, 404, { error: 'Campaign not found' });
        assertWorkspaceMatch(campaign.workspace_id);
        const body = JSON.parse((await readRawBody(req, 8 * 1024 * 1024)).toString('utf8') || '{}');
        const buffer = body.fileBase64 ? Buffer.from(body.fileBase64, 'base64') : null;
        const parsed = parseVoucherUpload({
          filename: body.filename || 'vouchers.xls',
          buffer,
          rawText: body.rawText || '',
        });
        if (parsed.rows.length === 0) {
          return sendJson(res, 400, { error: 'ไม่พบรหัสโค้ดในไฟล์ที่อัปโหลด กรุณาตรวจสอบไฟล์ .xls / .xlsx / .csv' });
        }
        const stats = await repo.importVouchers(campaign.id, parsed.rows);
        const campaigns = await repo.listCampaignsWithStats(workspaceId);
        sseHub.broadcast('campaigns:updated', { campaigns }, { workspaceId });
        return sendJson(res, 201, {
          format: parsed.format,
          parsedCount: parsed.rows.length,
          ...stats,
          campaign: campaigns.find((c) => c.id === campaign.id),
        });
      }

      const campExportMatch = pathname.match(/^\/api\/campaigns\/([a-zA-Z0-9_-]+)\/vouchers\/export\.xls$/);
      if (method === 'GET' && campExportMatch) {
        const campaign = await repo.getCampaignById(campExportMatch[1]);
        if (!campaign) return sendJson(res, 404, { error: 'Campaign not found' });
        assertWorkspaceMatch(campaign.workspace_id);
        const vouchers = await repo.listVouchers(campaign.id);
        const xml = buildSpreadsheetXls({
          sheetName: 'VoucherReport',
          headers: [
            'Code',
            'มูลค่า',
            'วันหมดอายุ',
            'สถานะ',
            'ลูกค้าที่รับ',
            'แพลตฟอร์ม',
            'ร้าน',
            'ชื่อ FB ในหลักฐาน',
            'คะแนน AI (%)',
            'ผู้อนุมัติ',
            'เวลาที่แจก',
          ],
          rows: vouchers.map((v) => [
            v.code,
            v.reward_value || '',
            v.expires_at || '',
            v.status === 'claimed' ? 'แจกแล้ว (1/1)' : 'พร้อมแจก',
            v.customer_name || '',
            v.platform ? v.platform.toUpperCase() : '',
            v.shop_code || '',
            v.extracted_fb_name || '',
            v.ai_confidence != null ? String(v.ai_confidence) : '',
            v.agent_name || '',
            v.claimed_at || '',
          ]),
        });
        res.writeHead(200, {
          'Content-Type': 'application/vnd.ms-excel; charset=utf-8',
          'Content-Disposition': `attachment; filename="vouchers-${campaign.id}.xls"`,
          'Cache-Control': 'no-cache',
        });
        return res.end(xml);
      }

      const convSubMatch = pathname.match(/^\/api\/conversations\/([a-zA-Z0-9_-]+)\/submissions$/);
      if (method === 'GET' && convSubMatch) {
        const conv = await repo.getConversationSummaryById(convSubMatch[1]);
        if (!conv) return sendJson(res, 404, { error: 'Conversation not found' });
        assertWorkspaceMatch(conv.workspace_id);
        assertCanAccessChannel(conv.channel_id);
        return sendJson(res, 200, { submissions: await repo.listConversationSubmissions(conv.id) });
      }

      const convVerifyMatch = pathname.match(/^\/api\/conversations\/([a-zA-Z0-9_-]+)\/verify-evidence$/);
      if (method === 'POST' && convVerifyMatch) {
        const conv = await repo.getConversationSummaryById(convVerifyMatch[1]);
        if (!conv) return sendJson(res, 404, { error: 'Conversation not found' });
        assertWorkspaceMatch(conv.workspace_id);
        assertCanAccessChannel(conv.channel_id);
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const campaign = await repo.getCampaignById(body.campaignId);
        if (!campaign) return sendJson(res, 404, { error: 'Campaign not found' });
        assertWorkspaceMatch(campaign.workspace_id);

        let imageUrls = Array.isArray(body.imageUrls) ? body.imageUrls.filter(Boolean) : [];
        if (imageUrls.some((u) => isDisallowedSsrfUrl(u))) {
          return sendJson(res, 400, { error: 'ไม่อนุญาตให้ใช้ URL ภายในหรือ URL ที่ไม่ปลอดภัยในการตรวจหลักฐาน' });
        }
        if (imageUrls.length === 0) {
          const msgs = await repo.getConversationMessages(conv.id);
          imageUrls = msgs
            .filter((m) => m.sender_type === 'customer' && m.media_url)
            .map((m) => m.media_url);
        }

        let submission;
        if (body.manualFallback) {
          assertManager();
          submission = await createManualEvidenceSubmission({
            campaign,
            conversation: conv,
            imageUrls,
            repo,
            uploadService,
            fetchImpl,
            allowedOrigins: allowedMediaOrigins,
          });
        } else {
          // Enforce Workspace AI Pro Subscription Gate
          if (activeWorkspace && !activeWorkspace.ai_enabled) {
            return sendJson(res, 403, {
              error: 'ฟีเจอร์ AI ตรวจหลักฐานเปิดใช้งานเฉพาะแพ็กเกจ Pro ขึ้นไป กรุณาติดต่อผู้ดูแลระบบ DmCare เพื่ออัปเกรด',
            });
          }
          submission = await verifyEvidenceBundle({
            campaign,
            conversation: conv,
            imageUrls,
            repo,
            uploadService,
            config,
            fetchImpl,
            allowedOrigins: allowedMediaOrigins,
            mockScenario: body.mockScenario || 'auto',
          });
        }

        sseHub.broadcast('submission:updated', { conversationId: conv.id, submission }, { workspaceId });
        return sendJson(res, 201, { submission });
      }

      const subApproveMatch = pathname.match(/^\/api\/submissions\/([a-zA-Z0-9_-]+)\/approve$/);
      if (method === 'POST' && subApproveMatch) {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const subCheck = await repo.getSubmissionById(subApproveMatch[1]);
        if (subCheck) {
          const ch = await repo.getChannelById(subCheck.channel_id);
          assertWorkspaceMatch(ch?.workspace_id);
          assertCanAccessChannel(subCheck.channel_id);
        }
        const agentId = authUser.id;
        const claimed = await repo.claimVoucherAtomic({
          submissionId: subApproveMatch[1],
          agentId,
          allowOverride: Boolean(body.allowOverride && authUser.is_manager),
        });

        const messageText = String(claimed.replyTemplate || 'รหัส Gift Voucher ของคุณคือ: {{code}}')
          .replace(/\{\{\s*code\s*\}\}/gi, claimed.voucher.code)
          .replace(/\{\{\s*value\s*\}\}/gi, claimed.voucher.reward_value || '');

        const replyResult = await chatService.sendAgentReply({
          conversationId: claimed.submission.conversation_id,
          text: messageText,
          agentId,
        });

        sseHub.broadcast(
          'campaigns:updated',
          { campaigns: await repo.listCampaignsWithStats(workspaceId) },
          { workspaceId }
        );
        sseHub.broadcast(
          'submission:updated',
          {
            conversationId: claimed.submission.conversation_id,
            submission: claimed.submission,
          },
          { workspaceId }
        );

        return sendJson(res, 200, {
          voucher: claimed.voucher,
          submission: claimed.submission,
          reply: replyResult,
        });
      }

      const subRejectMatch = pathname.match(/^\/api\/submissions\/([a-zA-Z0-9_-]+)\/reject$/);
      if (method === 'POST' && subRejectMatch) {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const subCheck = await repo.getSubmissionById(subRejectMatch[1]);
        if (subCheck) {
          const ch = await repo.getChannelById(subCheck.channel_id);
          assertWorkspaceMatch(ch?.workspace_id);
          assertCanAccessChannel(subCheck.channel_id);
        }
        const agentId = authUser.id;
        const rejected = await repo.rejectSubmission({
          submissionId: subRejectMatch[1],
          agentId,
        });
        if (!rejected) return sendJson(res, 404, { error: 'Submission not found or already reviewed' });

        if (body.escalate) {
          const updatedConv = await repo.updateConversationMeta(rejected.conversation_id, { status: 'pending' });
          sseHub.broadcast(
            'conversation:updated',
            {
              conversation: updatedConv,
              channels: await repo.listChannelsWithStats(null, workspaceId),
            },
            { workspaceId }
          );
        } else if (body.notifyText) {
          await chatService.sendAgentReply({
            conversationId: rejected.conversation_id,
            text: body.notifyText,
            agentId,
          });
        }

        sseHub.broadcast(
          'submission:updated',
          {
            conversationId: rejected.conversation_id,
            submission: rejected,
          },
          { workspaceId }
        );
        return sendJson(res, 200, { submission: rejected });
      }

      // --- REST API: Quick Replies (Global & Per-Shop, Workspace Scoped) ---
      if (method === 'GET' && pathname === '/api/quick-replies') {
        const channelId = url.searchParams.get('channelId') || null;
        return sendJson(res, 200, { quickReplies: await repo.listQuickReplies(channelId, workspaceId) });
      }

      if (method === 'POST' && pathname === '/api/quick-replies') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const hasExtra = Array.isArray(body.extraBubbles) && body.extraBubbles.length > 0;
        if (!body.shortcut || !body.title || (!body.contentText && !body.mediaUrl && !hasExtra)) {
          return sendJson(res, 400, { error: 'Missing required fields: shortcut, title, contentText' });
        }
        const created = await repo.createQuickReply({
          workspaceId,
          channelId: body.channelId || null,
          shortcut: body.shortcut,
          title: body.title,
          contentText: body.contentText || '',
          mediaUrl: body.mediaUrl || null,
          extraBubbles: body.extraBubbles || [],
          lineQuickReplies: body.lineQuickReplies || [],
        });
        sseHub.broadcast(
          'quickReplies:updated',
          { quickReplies: await repo.listQuickReplies(null, workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 201, { quickReply: created });
      }

      const qrItemMatch = pathname.match(/^\/api\/quick-replies\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && qrItemMatch) {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const hasExtra = Array.isArray(body.extraBubbles) && body.extraBubbles.length > 0;
        if (!body.shortcut || !body.title || (!body.contentText && !body.mediaUrl && !hasExtra)) {
          return sendJson(res, 400, { error: 'Missing required fields: shortcut, title, contentText' });
        }
        const updated = await repo.updateQuickReply(
          qrItemMatch[1],
          {
            channelId: body.channelId || null,
            shortcut: body.shortcut,
            title: body.title,
            contentText: body.contentText || '',
            mediaUrl: body.mediaUrl || null,
            extraBubbles: body.extraBubbles || [],
            lineQuickReplies: body.lineQuickReplies || [],
          },
          { workspaceId }
        );
        if (!updated) return sendJson(res, 404, { error: 'Quick reply not found' });
        sseHub.broadcast(
          'quickReplies:updated',
          { quickReplies: await repo.listQuickReplies(null, workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 200, { quickReply: updated });
      }

      if (method === 'DELETE' && qrItemMatch) {
        const deleted = await repo.deleteQuickReply(qrItemMatch[1], { workspaceId });
        if (!deleted) return sendJson(res, 404, { error: 'Quick reply not found' });
        sseHub.broadcast(
          'quickReplies:updated',
          { quickReplies: await repo.listQuickReplies(null, workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 200, { deleted: true });
      }

      // --- REST API: Workspace Custom Stickers (works on BOTH Facebook & LINE) ---
      if (method === 'GET' && pathname === '/api/stickers') {
        return sendJson(res, 200, { stickers: await repo.listCustomStickers(workspaceId) });
      }

      if (method === 'POST' && pathname === '/api/stickers') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        if (!body.mediaUrl) {
          return sendJson(res, 400, { error: 'Missing mediaUrl' });
        }
        const created = await repo.createCustomSticker({
          workspaceId,
          label: body.label || '',
          mediaUrl: body.mediaUrl,
        });
        return sendJson(res, 201, { sticker: created });
      }

      const stickerItemMatch = pathname.match(/^\/api\/stickers\/([a-zA-Z0-9_-]+)$/);
      if (method === 'DELETE' && stickerItemMatch) {
        const deleted = await repo.deleteCustomSticker(stickerItemMatch[1], { workspaceId });
        if (!deleted) return sendJson(res, 404, { error: 'Sticker not found' });
        return sendJson(res, 200, { deleted: true });
      }

      // --- REST API: Channels (Add, Update, Pause/Resume, Delete — Workspace Scoped) ---
      if (method === 'GET' && pathname === '/api/channels') {
        return sendJson(res, 200, { channels: await repo.listChannelsWithStats(allowedChannelIds, workspaceId) });
      }

      if (method === 'POST' && pathname === '/api/channels') {
        assertPerm('can_manage_channels', 'ต้องมีสิทธิ์จัดการร้านค้า');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        if (!body.shopCode || !body.name || !['line', 'facebook'].includes(body.platform) || !body.externalChannelId) {
          return sendJson(res, 400, { error: 'Missing required fields: shopCode, name, platform, externalChannelId' });
        }
        const created = await repo.createChannel({ ...body, workspaceId });
        await recordAudit({
          category: 'channel',
          action: 'channel_created',
          targetType: 'channel',
          targetId: created.id,
          summary: `เพิ่มร้านค้าใหม่ "${created.name}" (${created.platform.toUpperCase()} ${created.shop_code})`,
        });
        sseHub.broadcast(
          'channels:updated',
          { channels: await repo.listChannelsWithStats(null, workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 201, { channel: created });
      }

      const channelItemMatch = pathname.match(/^\/api\/channels\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && channelItemMatch) {
        assertPerm('can_manage_channels', 'ต้องมีสิทธิ์จัดการร้านค้า');
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const updated = await repo.updateChannel(channelItemMatch[1], body, { workspaceId });
        if (!updated) return sendJson(res, 404, { error: 'Channel not found' });
        const chActionDesc = body.isActive === false
          ? `พักการใช้งานร้าน "${updated.name}"`
          : body.isActive === true
            ? `เปิดใช้งานร้าน "${updated.name}"`
            : `แก้ไขตั้งค่าร้าน "${updated.name}"`;
        await recordAudit({
          category: 'channel',
          action: 'channel_updated',
          targetType: 'channel',
          targetId: updated.id,
          summary: chActionDesc,
        });
        sseHub.broadcast(
          'channels:updated',
          { channels: await repo.listChannelsWithStats(null, workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 200, { channel: updated });
      }

      if (method === 'DELETE' && channelItemMatch) {
        assertPerm('can_manage_channels', 'ต้องมีสิทธิ์จัดการร้านค้า');
        const deleted = await repo.deleteChannel(channelItemMatch[1], { workspaceId });
        if (!deleted) return sendJson(res, 404, { error: 'ไม่พบร้านค้านี้' });
        await recordAudit({
          category: 'channel',
          action: 'channel_deleted',
          targetType: 'channel',
          targetId: deleted.id,
          summary: `ลบร้านค้า "${deleted.name}" ออกจากระบบ`,
        });
        sseHub.broadcast(
          'channels:updated',
          { channels: await repo.listChannelsWithStats(null, workspaceId) },
          { workspaceId }
        );
        return sendJson(res, 200, deleted);
      }

      // --- REST API: Conversations (Workspace Scoped) ---
      if (method === 'GET' && pathname === '/api/conversations') {
        const reqChannelId = url.searchParams.get('channelId');
        if (reqChannelId && reqChannelId !== 'all') {
          const ch = await repo.getChannelById(reqChannelId);
          if (ch) assertWorkspaceMatch(ch.workspace_id);
          assertCanAccessChannel(reqChannelId);
        }
        const filters = {
          workspaceId,
          platform: url.searchParams.get('platform'),
          channelId: reqChannelId,
          status: url.searchParams.get('status'),
          box: url.searchParams.get('box'),
          q: url.searchParams.get('q'),
          searchScope: url.searchParams.get('searchScope') || 'all',
          allowedChannelIds,
        };
        const conversations = await repo.listConversations(filters);
        const counts = await repo.getConversationCounts(filters);
        return sendJson(res, 200, { conversations, counts });
      }

      const convMsgMatch = pathname.match(/^\/api\/conversations\/([a-zA-Z0-9_-]+)\/messages$/);
      if (method === 'GET' && convMsgMatch) {
        const conv = await repo.getConversationSummaryById(convMsgMatch[1]);
        if (!conv) return sendJson(res, 404, { error: 'Conversation not found' });
        assertWorkspaceMatch(conv.workspace_id);
        assertCanAccessChannel(conv.channel_id);
        const messages = await repo.getConversationMessages(conv.id);
        return sendJson(res, 200, { conversation: conv, messages });
      }

      if (method === 'POST' && convMsgMatch) {
        const conv = await repo.getConversationSummaryById(convMsgMatch[1]);
        if (!conv) return sendJson(res, 404, { error: 'Conversation not found' });
        assertWorkspaceMatch(conv.workspace_id);
        assertCanAccessChannel(conv.channel_id);
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        try {
          const result = await chatService.sendAgentReply({
            conversationId: convMsgMatch[1],
            text: body.text,
            agentId: authUser.id,
            messageType: body.messageType || (body.mediaUrl ? 'image' : 'text'),
            mediaUrl: body.mediaUrl || null,
            stickerPackageId: body.stickerPackageId || null,
            stickerId: body.stickerId || null,
            bubbles: Array.isArray(body.bubbles) ? body.bubbles : null,
            quickReplyButtons: Array.isArray(body.quickReplyButtons) ? body.quickReplyButtons : null,
          });
          return sendJson(res, 201, result);
        } catch (sendErr) {
          await recordAudit({
            category: 'channel',
            action: 'message_delivery_failed',
            targetType: 'conversation',
            targetId: convMsgMatch[1],
            summary: `ส่งข้อความไม่สำเร็จ (${conv?.channel_name || conv?.shop_code || ''} → ${conv?.customer_name || 'ลูกค้า'}): ${String(sendErr?.message || 'error').slice(0, 180)}`,
            details: {
              channelId: conv?.channel_id,
              platform: conv?.platform,
              error: sendErr?.message || String(sendErr),
              causeCode: sendErr?.cause?.cause?.code || sendErr?.cause?.code || sendErr?.cause?.name || '',
            },
          });
          throw sendErr;
        }
      }

      const msgFetchMediaMatch = pathname.match(/^\/api\/messages\/([a-zA-Z0-9_-]+)\/fetch-media$/);
      if (method === 'POST' && msgFetchMediaMatch) {
        const msg = await repo.getMessageById(msgFetchMediaMatch[1]);
        if (!msg) return sendJson(res, 404, { error: 'ไม่พบข้อความนี้' });
        const ch = await repo.getChannelById(msg.channel_id);
        if (!ch) return sendJson(res, 404, { error: 'ไม่พบร้านค้าของข้อความนี้' });
        assertWorkspaceMatch(ch.workspace_id);
        assertCanAccessChannel(ch.id);

        if (msg.media_url) {
          return sendJson(res, 200, { message: msg, mediaUrl: msg.media_url });
        }
        if (ch.platform !== 'line' || !msg.platform_message_id) {
          return sendJson(res, 400, { error: 'ไม่สามารถดึงไฟล์วิดีโอย้อนหลังจากช่องทางนี้ได้' });
        }
        const accessToken = decryptSecret(ch.access_token_enc, config.encryptionKey);
        if (!accessToken || accessToken.startsWith('mock_')) {
          return sendJson(res, 400, { error: 'ช่องทางนี้ยังไม่ได้ตั้งค่า LINE Access Token จริง' });
        }
        const fileMatch = String(msg.content_text || '').match(/([\w .-]+\.(?:mp4|mov|m4v|webm))/i);
        const storedUrl = await downloadLineMessageContent({
          accessToken,
          messageId: msg.platform_message_id,
          messageType: 'video',
          fileName: fileMatch ? fileMatch[1] : 'video.mp4',
          uploadService,
          fetchImpl,
        });
        if (!storedUrl) {
          return sendJson(res, 404, { error: 'ไฟล์วิดีโอนี้หมดอายุบนเซิร์ฟเวอร์ LINE แล้ว (ไม่สามารถดึงย้อนหลังได้)' });
        }
        const updatedMsg = await repo.updateMessageMedia(msg.id, { mediaUrl: storedUrl, messageType: 'video' });
        return sendJson(res, 200, { message: updatedMsg, mediaUrl: storedUrl });
      }

      const convReadMatch = pathname.match(/^\/api\/conversations\/([a-zA-Z0-9_-]+)\/read$/);
      if (method === 'POST' && convReadMatch) {
        const existing = await repo.getConversationSummaryById(convReadMatch[1]);
        if (!existing) return sendJson(res, 404, { error: 'Conversation not found' });
        assertWorkspaceMatch(existing.workspace_id);
        assertCanAccessChannel(existing.channel_id);
        const updated = await repo.markConversationRead(convReadMatch[1], authUser.id);
        sseHub.broadcast(
          'conversation:updated',
          {
            conversation: updated,
            channels: await repo.listChannelsWithStats(null, workspaceId),
          },
          { workspaceId }
        );
        return sendJson(res, 200, { conversation: updated });
      }

      const convMetaMatch = pathname.match(/^\/api\/conversations\/([a-zA-Z0-9_-]+)$/);
      if (method === 'PATCH' && convMetaMatch) {
        const existing = await repo.getConversationSummaryById(convMetaMatch[1]);
        if (!existing) return sendJson(res, 404, { error: 'Conversation not found' });
        assertWorkspaceMatch(existing.workspace_id);
        assertCanAccessChannel(existing.channel_id);
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        if (body.customerName !== undefined) {
          if (typeof body.customerName !== 'string' || !body.customerName.trim()) {
            return sendJson(res, 400, { error: 'กรุณาระบุชื่อลูกค้า' });
          }
        }
        const updated = await repo.updateConversationMeta(convMetaMatch[1], {
          status: body.status,
          assignedAgentId: body.assignedAgentId,
          tags: body.tags,
          notes: body.notes,
          isReplied: body.isReplied,
          customerName: body.customerName,
          customerUsername: body.customerUsername,
          customerPhone: body.customerPhone,
          customerBank: body.customerBank,
          customerTier: body.customerTier,
          agentId: authUser.id,
        });
        const crmParts = [];
        if (body.customerName !== undefined) crmParts.push(`เปลี่ยนชื่อเป็น "${updated.customer_name}"`);
        if (body.customerUsername !== undefined || body.customerPhone !== undefined || body.customerBank !== undefined) {
          crmParts.push('อัปเดตข้อมูล CRM (ยูสเซอร์/เบอร์/บัญชี)');
        }
        if (body.customerTier !== undefined) crmParts.push(`เปลี่ยนระดับเป็น ${body.customerTier.toUpperCase()}`);
        if (body.status !== undefined) crmParts.push(`เปลี่ยนสถานะแชทเป็น ${body.status}`);
        if (body.isReplied === true) crmParts.push('กดไม่ต้องตอบ/อ่านแล้ว');
        if (crmParts.length > 0) {
          await recordAudit({
            category: 'chat_crm',
            action: 'conversation_updated',
            targetType: 'conversation',
            targetId: updated.id,
            summary: `${crmParts.join(', ')} — ลูกค้า "${updated.customer_name}" (${updated.shop_code})`,
          });
        }
        sseHub.broadcast(
          'conversation:updated',
          {
            conversation: updated,
            channels: await repo.listChannelsWithStats(null, workspaceId),
          },
          { workspaceId }
        );
        return sendJson(res, 200, { conversation: updated });
      }

      // --- REST API: Bulk Mark Conversations Replied / Unreplied (Multi-Select) ---
      if (method === 'POST' && pathname === '/api/conversations/bulk-replied') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        const rawIds = Array.isArray(body.conversationIds) ? body.conversationIds : [];
        const uniqueIds = Array.from(new Set(rawIds.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 200);
        const targetReplied = body.isReplied !== false;
        if (uniqueIds.length === 0) {
          return sendJson(res, 400, { error: 'กรุณาเลือกอย่างน้อย 1 แชท' });
        }

        const updatedIds = [];
        for (const cid of uniqueIds) {
          const existing = await repo.getConversationSummaryById(cid);
          if (!existing) continue;
          if (existing.workspace_id !== workspaceId) continue;
          if (allowedChannelIds && !allowedChannelIds.includes(existing.channel_id)) continue;
          await repo.updateConversationMeta(cid, {
            isReplied: targetReplied,
            agentId: authUser.id,
          });
          updatedIds.push(cid);
        }

        if (updatedIds.length > 0) {
          await recordAudit({
            category: 'chat_crm',
            action: 'bulk_mark_replied',
            targetType: 'conversation',
            targetId: `${updatedIds.length}_chats`,
            summary: targetReplied
              ? `เลือกหลายแชทกดไม่ต้องตอบ / อ่านแล้วพร้อมกัน ${updatedIds.length} แชท`
              : `ย้ายกลับกล่องรอตอบพร้อมกัน ${updatedIds.length} แชท`,
            details: { count: updatedIds.length, isReplied: targetReplied, conversationIds: updatedIds.slice(0, 50) },
          });
          sseHub.broadcast(
            'conversation:updated',
            {
              bulk: true,
              conversationIds: updatedIds,
              channels: await repo.listChannelsWithStats(null, workspaceId),
            },
            { workspaceId }
          );
        }

        return sendJson(res, 200, {
          updatedCount: updatedIds.length,
          updatedIds,
          isReplied: targetReplied,
        });
      }

      // --- REST API: Simulator (Development / Pilot only — disabled in Production) ---
      if (method === 'POST' && pathname === '/api/simulator/inbound') {
        if (config.isProduction) {
          return sendJson(res, 403, { error: 'โหมดจำลองลูกค้า (Simulator) ถูกปิดใช้งานใน Production' });
        }
        const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
        if (body.channelId) {
          const ch = await repo.getChannelById(body.channelId);
          if (ch) assertWorkspaceMatch(ch.workspace_id);
          assertCanAccessChannel(body.channelId);
        }
        const result = await chatService.simulateInbound(body);
        return sendJson(res, 201, { status: 'simulated', ...result });
      }

      return sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
    } catch (err) {
      const status = err.statusCode || (err instanceof SyntaxError ? 400 : 500);
      if (status >= 500) {
        console.error('[Server Error]', err);
      }
      return sendJson(res, status, { error: err.message || 'Internal Server Error' });
    }
  };

  const server = http.createServer(handleRequest);

  function inject({ method = 'GET', url = '/', headers = {}, body = null }) {
    return new Promise((resolve, reject) => {
      const normalizedHeaders = {};
      for (const [k, v] of Object.entries(headers)) {
        normalizedHeaders[k.toLowerCase()] = v;
      }

      const bodyBuf = body === null || body === undefined
        ? Buffer.alloc(0)
        : Buffer.isBuffer(body)
          ? body
          : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');

      const req = Readable.from(bodyBuf.length ? [bodyBuf] : []);
      req.method = method;
      req.url = url;
      req.headers = { host: 'localhost', ...normalizedHeaders };

      const chunks = [];
      let statusCode = 200;
      let responseHeaders = {};

      const res = new Writable({
        write(chunk, _encoding, callback) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          callback();
        },
      });

      res.writeHead = (code, hdrs = {}) => {
        statusCode = code;
        responseHeaders = { ...responseHeaders, ...hdrs };
        return res;
      };

      res.on('finish', () => {
        const raw = Buffer.concat(chunks);
        const text = raw.toString('utf8');
        resolve({
          status: statusCode,
          headers: responseHeaders,
          body: raw,
          text: () => text,
          json: () => JSON.parse(text),
        });
      });

      Promise.resolve(handleRequest(req, res)).catch(reject);
    });
  }

  return {
    server,
    handleRequest,
    inject,
    db,
    dbEngine,
    repo,
    sseHub,
    uploadService,
    config,
    runWatchdogTick,
    async close() {
      clearInterval(cleanupTimer);
      if (watchdogTimer) clearInterval(watchdogTimer);
      sseHub.closeAll();
      await database.close();
      if (!server.listening) return;
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp()
    .then((app) => {
      app.server.listen(app.config.port, app.config.host, () => {
        console.log(`${app.config.brandName} Inbox v1.1 running at http://${app.config.host}:${app.config.port}`);
        console.log(`  - Environment   : ${app.config.isProduction ? 'PRODUCTION' : 'development'}`);
        console.log(`  - Database      : ${app.dbEngine.toUpperCase()}`);
        console.log(`  - Media Storage : ${app.uploadService.storageProvider}`);
        console.log(`  - Multi-Tenant  : ON (Super Admin -> Owner/Supervisor -> Agent)`);
        console.log(`  - Live Delivery : ${app.config.liveDeliveryEnabled ? 'ON' : 'OFF (Mock Mode)'}`);
      });

      const shutdown = async () => {
        app.server.closeAllConnections?.();
        await app.close();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[Fatal Startup Error]', err);
      process.exit(1);
    });
}
