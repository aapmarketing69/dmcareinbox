import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

// Minimal .env loader (zero external dependencies)
function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    const val = line.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

function parseCsvTokens(val) {
  if (Array.isArray(val)) {
    return val.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  }
  return String(val || '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
}

function inferSoidaoSiteDefaults(baseUrl, idx, explicitPrefix = '', explicitLabel = '') {
  const lowerUrl = String(baseUrl || '').toLowerCase();
  let prefix = String(explicitPrefix || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  let label = String(explicitLabel || '').trim();
  const matchShops = new Set();

  if (!prefix) {
    if (lowerUrl.includes('4king') || lowerUrl.includes('4kg')) prefix = '4KG';
    else if (lowerUrl.includes('apollo') || lowerUrl.includes('appg')) prefix = 'APPG';
  }
  if (!label) {
    if (prefix === '4KG') label = '4KING (4KG)';
    else if (prefix === 'APPG') label = 'APOLLO (APPG)';
    else {
      try {
        const host = new URL(baseUrl).hostname.split('.')[0];
        label = prefix ? `${host.toUpperCase()} (${prefix})` : host.toUpperCase();
      } catch {
        label = prefix ? `เว็บ ${prefix}` : `สอยดาว #${idx}`;
      }
    }
  }
  if (prefix) matchShops.add(prefix.toLowerCase());
  if (lowerUrl.includes('apollo')) matchShops.add('apollo');
  if (lowerUrl.includes('4king')) matchShops.add('4king');
  const labelWord = label.split(/[\s(]/)[0]?.trim().toLowerCase();
  if (labelWord && labelWord.length >= 2) matchShops.add(labelWord);

  const id = (prefix || `site${idx}`).toLowerCase().replace(/[^a-z0-9_-]/g, '') || `site${idx}`;
  return { id, prefix, label, matchShops: Array.from(matchShops) };
}

export function parseSoidaoSitesFromEnv(env = process.env) {
  const defaultSecret = String(env.SOIDAO_BRIDGE_SECRET || '').trim();
  const sites = [];
  const seenUrls = new Set();

  const pushSite = (raw, idx) => {
    const baseUrl = String(raw?.baseUrl || raw?.url || '').trim().replace(/\/+$/, '');
    const secret = String(raw?.secret || raw?.bridgeSecret || defaultSecret).trim();
    if (!baseUrl || secret.length < 16) return;
    if (seenUrls.has(baseUrl.toLowerCase())) return;
    seenUrls.add(baseUrl.toLowerCase());

    const defaults = inferSoidaoSiteDefaults(baseUrl, idx, raw?.prefix, raw?.label);
    const id = String(raw?.id || defaults.id).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || defaults.id;
    const prefix = defaults.prefix;
    const label = defaults.label;
    const extraMatch = parseCsvTokens(raw?.matchShops || raw?.match);
    const matchShops = Array.from(new Set([...defaults.matchShops, ...extraMatch]));
    const legacyPrefixes = Array.isArray(raw?.legacyPrefixes)
      ? raw.legacyPrefixes.map((p) => String(p || '').trim().toUpperCase()).filter(Boolean)
      : parseCsvTokens(raw?.legacyPrefixes).map((p) => p.toUpperCase());

    sites.push({
      id,
      label,
      prefix,
      legacyPrefixes,
      baseUrl,
      secret,
      matchShops,
    });
  };

  // 1. Optional JSON array: SOIDAO_SITES='[{"id":"appg","label":"APOLLO (APPG)","prefix":"APPG","baseUrl":"...","secret":"..."}]'
  const rawJson = String(env.SOIDAO_SITES || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        parsed.forEach((entry, i) => pushSite(entry, i + 1));
      }
    } catch {
      // Ignore malformed JSON and fall back to flat env vars
    }
  }

  // 2. Legacy Site #1: SOIDAO_BASE_URL (or SOIDAO_SITE_1_URL)
  const site1Url = String(env.SOIDAO_SITE_1_URL || env.SOIDAO_BASE_URL || '').trim();
  if (site1Url) {
    pushSite(
      {
        id: env.SOIDAO_SITE_1_ID,
        label: env.SOIDAO_SITE_1_LABEL,
        prefix: env.SOIDAO_SITE_1_PREFIX,
        legacyPrefixes: env.SOIDAO_SITE_1_LEGACY_PREFIXES || 'SD',
        baseUrl: site1Url,
        secret: env.SOIDAO_SITE_1_SECRET || defaultSecret,
        matchShops: env.SOIDAO_SITE_1_MATCH,
      },
      1
    );
  }

  // 3. Additional numbered sites: SOIDAO_SITE_2_URL .. SOIDAO_SITE_10_URL
  for (let i = 2; i <= 10; i += 1) {
    const urlVal = String(env[`SOIDAO_SITE_${i}_URL`] || '').trim();
    if (!urlVal) continue;
    pushSite(
      {
        id: env[`SOIDAO_SITE_${i}_ID`],
        label: env[`SOIDAO_SITE_${i}_LABEL`],
        prefix: env[`SOIDAO_SITE_${i}_PREFIX`],
        legacyPrefixes: env[`SOIDAO_SITE_${i}_LEGACY_PREFIXES`],
        baseUrl: urlVal,
        secret: env[`SOIDAO_SITE_${i}_SECRET`] || defaultSecret,
        matchShops: env[`SOIDAO_SITE_${i}_MATCH`],
      },
      i
    );
  }

  // Ensure legacy SD- codes always resolve to Site #1 if no site explicitly claimed SD
  if (sites.length > 0 && !sites.some((s) => s.legacyPrefixes.includes('SD'))) {
    sites[0].legacyPrefixes.push('SD');
  }

  return sites;
}

export function getConfig() {
  const isProduction = process.env.NODE_ENV === 'production';
  const soidaoSites = parseSoidaoSitesFromEnv(process.env);
  return {
    brandName: process.env.BRAND_NAME || 'DmCare',
    isProduction,
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST || (isProduction ? '0.0.0.0' : '127.0.0.1'),
    // Database: PostgreSQL if DATABASE_URL is set (Railway/Production), otherwise local SQLite
    databaseUrl: process.env.DATABASE_URL || '',
    dbPath: process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'omnichannel.db'),
    // Security
    encryptionKey: process.env.ENCRYPTION_KEY || 'dev-omnichannel-secret-key-please-change',
    sessionSecret: process.env.SESSION_SECRET || '',
    publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
    // Initial Admin Seed (for fresh production PostgreSQL DB)
    adminEmail: process.env.ADMIN_EMAIL || 'may@shop.local',
    adminPassword: process.env.ADMIN_PASSWORD || 'admin1234',
    adminName: process.env.ADMIN_NAME || 'แอดมินเมย์',
    // Facebook App Settings
    fbVerifyToken: process.env.FB_VERIFY_TOKEN || 'omnichannel_fb_verify_token_dev',
    fbAppSecret: process.env.FB_APP_SECRET || 'dev_fb_app_secret_change_in_prod',
    // Live Delivery & Gemini AI
    liveDeliveryEnabled: process.env.LIVE_DELIVERY_ENABLED === 'true',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    // Cloudflare R2 Object Storage (optional; uses local disk when unset)
    r2AccountId: process.env.R2_ACCOUNT_ID || '',
    r2AccessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    r2SecretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    r2Bucket: process.env.R2_BUCKET || '',
    r2PublicUrl: (process.env.R2_PUBLIC_URL || '').replace(/\/+$/, ''),
    // Soi Dao Credit Bridge (supports single legacy URL or multiple sites via SOIDAO_SITE_2_URL / SOIDAO_SITES)
    soidaoBaseUrl: (process.env.SOIDAO_BASE_URL || soidaoSites[0]?.baseUrl || '').trim().replace(/\/+$/, ''),
    soidaoBridgeSecret: (process.env.SOIDAO_BRIDGE_SECRET || '').trim(),
    soidaoSites,
    // Origin server identifier for Cloudflare Load Balancer / Failover visibility (e.g. "vps-sgp1", "railway-backup")
    serverLabel: (process.env.SERVER_LABEL || process.env.RAILWAY_SERVICE_NAME || 'primary').trim(),
    primaryHealthUrl: (process.env.PRIMARY_HEALTH_URL || '').trim(),
    backupHealthUrl: (process.env.BACKUP_HEALTH_URL || '').trim(),
    watchdogIntervalMs: Math.max(5_000, Number(process.env.WATCHDOG_INTERVAL_MS || 30_000) || 30_000),
  };
}
