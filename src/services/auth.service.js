import crypto from 'node:crypto';
import { timingSafeEqualStr } from './crypto.service.js';

export const SESSION_COOKIE_NAME = 'dmcare_session';
export const LEGACY_SESSION_COOKIE_NAME = 'omnichat_session';
export const MANDATORY_SESSION_TTL_MS = 15 * 60 * 60 * 1000; // Mandatory 15-hour auto-logout for all accounts

export function getSessionTtlMs(_roleOrAgent, config = {}, workspace = null) {
  const wsHours = Number(workspace?.session_ttl_hours || 0);
  if (Number.isFinite(wsHours) && wsHours >= 1 && wsHours <= 72) {
    return Math.round(wsHours * 60 * 60 * 1000);
  }
  const customHours = Number(
    config.sessionHours ||
      config.agentSessionHours ||
      process.env.SESSION_HOURS ||
      process.env.AGENT_SESSION_HOURS ||
      0
  );
  if (Number.isFinite(customHours) && customHours > 0) {
    return Math.round(customHours * 60 * 60 * 1000);
  }
  return MANDATORY_SESSION_TTL_MS;
}

/**
 * Hashes a password with Node's built-in scrypt KDF + random 16-byte salt.
 */
export function hashPassword(password) {
  const clean = String(password || '');
  if (clean.length < 6) {
    const err = new Error('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
    err.statusCode = 400;
    throw err;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derivedHex = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return timingSafeEqualStr(derivedHex, keyHex);
}

function getSigningSecret(config) {
  return config.sessionSecret || `${config.encryptionKey}:session_signing_v1`;
}

export function createSessionToken(agent, config, { activeWorkspaceId = null, ttlMs = null } = {}) {
  const effectiveTtlMs = Number(ttlMs) > 0 ? Number(ttlMs) : getSessionTtlMs(agent.role, config);
  const payload = {
    sub: agent.id,
    role: agent.role,
    sv: Number(agent.session_version || 1),
    ws: activeWorkspaceId || agent.workspace_id || 'ws_default',
    exp: Date.now() + effectiveTtlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret(config))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function createSignedActionToken(payloadObj, config, { ttlMs = 5 * 60 * 1000 } = {}) {
  const payload = { ...payloadObj, exp: Date.now() + ttlMs };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret(config))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySignedActionToken(token, expectedKind, config) {
  const payload = verifySessionToken(token, config);
  if (!payload || payload.kind !== expectedKind) return null;
  return payload;
}

export function verifySessionToken(token, config) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expected = crypto
    .createHmac('sha256', getSigningSecret(config))
    .update(encoded)
    .digest('base64url');

  if (!timingSafeEqualStr(sig, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload?.sub || !payload?.exp || Date.now() > Number(payload.exp)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  }
  return map;
}

export function buildSessionCookieHeader(token, { secure = false, maxAgeSec = 15 * 3600 } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookieHeader({ secure = false } = {}) {
  const clearCurrent = buildSessionCookieHeader('', { secure, maxAgeSec: 0 });
  const clearLegacy = clearCurrent.replace(`${SESSION_COOKIE_NAME}=`, `${LEGACY_SESSION_COOKIE_NAME}=`);
  return [clearCurrent, clearLegacy];
}

export function isSuperAdminRole(role) {
  return String(role || '').toLowerCase() === 'super_admin';
}

export function isManagerRole(role) {
  return ['super_admin', 'owner', 'admin', 'supervisor'].includes(String(role || '').toLowerCase());
}

export const PERMISSION_KEYS = [
  'can_see_all_channels',
  'can_view_dashboard',
  'can_manage_team_board',
  'can_manage_campaigns',
  'can_manage_channels',
  'can_manage_agents',
  'can_view_audit_logs',
  'can_use_soidao',
  'can_soidao_import',
  'can_soidao_void',
];

export const DEFAULT_WORKSPACE_ROLES = [
  {
    key: 'owner',
    name: 'เจ้าของ',
    color: '#2563eb',
    legacyRole: 'owner',
    permissions: {
      can_see_all_channels: true,
      can_view_dashboard: true,
      can_manage_team_board: true,
      can_manage_campaigns: true,
      can_manage_channels: true,
      can_manage_agents: true,
      can_view_audit_logs: true,
      can_use_soidao: true,
      can_soidao_import: true,
      can_soidao_void: true,
    },
  },
  {
    key: 'supervisor',
    name: 'หัวหน้าทีม',
    color: '#7c3aed',
    legacyRole: 'supervisor',
    permissions: {
      can_see_all_channels: true,
      can_view_dashboard: true,
      can_manage_team_board: true,
      can_manage_campaigns: true,
      can_manage_channels: false,
      can_manage_agents: true,
      can_view_audit_logs: true,
      can_use_soidao: true,
      can_soidao_import: true,
      can_soidao_void: true,
    },
  },
  {
    key: 'agent',
    name: 'แอดมิน',
    color: '#475569',
    legacyRole: 'agent',
    permissions: {
      can_see_all_channels: true,
      can_view_dashboard: false,
      can_manage_team_board: false,
      can_manage_campaigns: false,
      can_manage_channels: false,
      can_manage_agents: false,
      can_view_audit_logs: false,
      can_use_soidao: true,
      can_soidao_import: false,
      can_soidao_void: false,
    },
  },
];

export function sanitizePermissions(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const key of PERMISSION_KEYS) {
    if (typeof input[key] === 'boolean') {
      out[key] = input[key];
    }
  }
  return out;
}

export function resolveEffectivePermissions(
  role,
  agentPermissions = {},
  departmentPermissions = {},
  customRolePermissions = null
) {
  const isSuper = isSuperAdminRole(role);
  const hasCustomRole = customRolePermissions && typeof customRolePermissions === 'object' && Object.keys(customRolePermissions).length > 0;
  const legacyMgr = isManagerRole(role);
  const effective = {};

  for (const key of PERMISSION_KEYS) {
    if (isSuper) {
      effective[key] = true;
    } else if (typeof agentPermissions?.[key] === 'boolean') {
      effective[key] = agentPermissions[key];
    } else if (typeof departmentPermissions?.[key] === 'boolean') {
      effective[key] = departmentPermissions[key];
    } else if (hasCustomRole && typeof customRolePermissions[key] === 'boolean') {
      effective[key] = customRolePermissions[key];
    } else {
      effective[key] = key === 'can_use_soidao' ? true : legacyMgr;
    }
  }
  return effective;
}

export function deriveLegacyRoleFromPermissions(perms = {}) {
  const p = perms || {};
  if (p.can_manage_agents && p.can_manage_channels && p.can_see_all_channels) return 'owner';
  if (p.can_manage_agents || p.can_manage_channels || p.can_view_dashboard || p.can_manage_team_board || p.can_view_audit_logs) return 'supervisor';
  return 'agent';
}

/**
 * Strict 4-Tier privilege hierarchy rank (Tier 0 > Tier 1 > Tier 2 > Tier 3):
 *   4 = Tier 0 Platform Owner (Super Admin)
 *   3 = Tier 1 Brand Owner (owner)
 *   2 = Tier 2 Team Supervisor (supervisor / admin / can_manage_agents)
 *   1 = Tier 3 Chat Admin (agent)
 */
export function getAgentRank(user) {
  if (!user) return 0;
  if (user.is_super_admin || user.role === 'super_admin') return 4;
  if (user.role === 'owner') return 3;
  if (user.role === 'admin' || user.role === 'supervisor' || user.permissions?.can_manage_agents) return 2;
  return 1;
}
