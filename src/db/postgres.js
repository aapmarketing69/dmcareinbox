import crypto from 'node:crypto';
import { decryptSecret, encryptSecret } from '../services/crypto.service.js';
import {
  DEFAULT_WORKSPACE_ROLES,
  deriveLegacyRoleFromPermissions,
  hashPassword,
  isManagerRole,
  isSuperAdminRole,
  resolveEffectivePermissions,
  sanitizePermissions,
} from '../services/auth.service.js';
import {
  formatConversationSummary,
  formatSubmission,
  normalizeCustomer,
  safeJsonParse,
} from './repository.js';
import {
  LINE_REPLY_FREE_QUOTA,
  computeAgentKpiGrade,
  computeDailyTrends,
  computePeakHours,
  computeResponseMetrics,
  normalizeWorkspace,
  resolveDashboardRange,
} from './dashboard-utils.js';

const PG_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    plan_code TEXT NOT NULL DEFAULT 'pro',
    max_channels INTEGER NOT NULL DEFAULT 10,
    max_agents INTEGER NOT NULL DEFAULT 10,
    ai_enabled INTEGER NOT NULL DEFAULT 1,
    session_ttl_hours INTEGER NOT NULL DEFAULT 15,
    require_2fa_onboarding INTEGER NOT NULL DEFAULT 1,
    bundle_enter_enabled INTEGER NOT NULL DEFAULT 0,
    bundle_delay_sec INTEGER NOT NULL DEFAULT 0,
    auto_pause_webhooks_enabled INTEGER NOT NULL DEFAULT 1,
    auto_pause_threshold_min INTEGER NOT NULL DEFAULT 3,
    auto_pause_on_primary_down INTEGER NOT NULL DEFAULT 0,
    auto_paused_at TEXT,
    auto_paused_reason TEXT NOT NULL DEFAULT '',
    auto_paused_channel_ids TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT,
    contact_notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    must_setup_2fa INTEGER NOT NULL DEFAULT 0,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    totp_secret_encrypted TEXT,
    totp_recovery_hashes TEXT NOT NULL DEFAULT '[]',
    session_version INTEGER NOT NULL DEFAULT 1,
    department TEXT NOT NULL DEFAULT '',
    job_title TEXT NOT NULL DEFAULT '',
    full_name TEXT NOT NULL DEFAULT '',
    birth_date TEXT NOT NULL DEFAULT '',
    role_id TEXT,
    permissions TEXT NOT NULL DEFAULT '{}',
    role TEXT NOT NULL DEFAULT 'agent',
    avatar_color TEXT NOT NULL DEFAULT '#2563eb',
    is_active INTEGER NOT NULL DEFAULT 1,
    last_login_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    shop_code TEXT NOT NULL,
    name TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('line', 'facebook')),
    external_channel_id TEXT NOT NULL,
    access_token_enc TEXT NOT NULL,
    channel_secret_enc TEXT,
    webhook_path_key TEXT NOT NULL UNIQUE,
    theme_color TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE (platform, external_channel_id)
  )`,
  `CREATE TABLE IF NOT EXISTS agent_channel_permissions (
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    PRIMARY KEY (agent_id, channel_id)
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    external_user_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    crm_username TEXT NOT NULL DEFAULT '',
    crm_phone TEXT NOT NULL DEFAULT '',
    crm_bank TEXT NOT NULL DEFAULT '',
    crm_tier TEXT NOT NULL DEFAULT 'normal',
    tags TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE (channel_id, external_user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending', 'resolved')),
    is_replied INTEGER NOT NULL DEFAULT 0,
    last_replied_at TEXT,
    assigned_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    unread_count INTEGER NOT NULL DEFAULT 0,
    last_message_preview TEXT NOT NULL DEFAULT '',
    last_message_at TEXT NOT NULL,
    last_customer_msg_at TEXT,
    line_reply_token TEXT,
    line_reply_expires_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_conv_inbox ON conversations(status, last_message_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_conv_channel_customer ON conversations(channel_id, customer_id)`,
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    platform_message_id TEXT,
    sender_type TEXT NOT NULL CHECK (sender_type IN ('customer', 'agent', 'bot', 'system')),
    sender_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    message_type TEXT NOT NULL DEFAULT 'text',
    content_text TEXT NOT NULL DEFAULT '',
    media_url TEXT,
    delivery_status TEXT NOT NULL DEFAULT 'sent',
    delivery_method TEXT,
    raw_payload TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (channel_id, platform_message_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, created_at ASC)`,
  `CREATE TABLE IF NOT EXISTS quick_replies (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
    shortcut TEXT NOT NULL,
    title TEXT NOT NULL,
    content_text TEXT NOT NULL,
    media_url TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS custom_stickers (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT '',
    media_url TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS webhook_events (
    id BIGSERIAL PRIMARY KEY,
    platform TEXT NOT NULL,
    channel_id TEXT,
    status TEXT NOT NULL DEFAULT 'processed',
    error_message TEXT,
    payload TEXT NOT NULL,
    received_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_webhook_events_received ON webhook_events(received_at)`,
  `CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
    required_rules TEXT NOT NULL,
    reply_template TEXT NOT NULL,
    min_confidence INTEGER NOT NULL DEFAULT 90,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS vouchers (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    reward_value TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'claimed')),
    claimed_by_customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
    claimed_conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
    claimed_submission_id TEXT,
    claimed_by_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    claimed_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (campaign_id, code)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_vouchers_campaign_status ON vouchers(campaign_id, status)`,
  `CREATE TABLE IF NOT EXISTS campaign_submissions (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    image_urls TEXT NOT NULL DEFAULT '[]',
    image_hashes TEXT NOT NULL DEFAULT '[]',
    extracted_fb_name TEXT,
    ai_confidence INTEGER NOT NULL DEFAULT 0,
    ai_verdict TEXT NOT NULL CHECK (ai_verdict IN ('pass', 'needs_review', 'fraud')),
    ai_provider TEXT NOT NULL DEFAULT 'mock',
    ai_summary TEXT NOT NULL DEFAULT '',
    ai_checklist TEXT NOT NULL DEFAULT '[]',
    fraud_flags TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    voucher_id TEXT REFERENCES vouchers(id) ON DELETE SET NULL,
    voucher_code TEXT,
    reviewed_by_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_submissions_conv ON campaign_submissions(conversation_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_submissions_camp ON campaign_submissions(campaign_id, status)`,
  `CREATE TABLE IF NOT EXISTS team_announcements (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
    target_department TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    created_by_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_team_ann_ws ON team_announcements(workspace_id, is_pinned DESC, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS team_announcement_acks (
    announcement_id TEXT NOT NULL REFERENCES team_announcements(id) ON DELETE CASCADE,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    acked_at TEXT NOT NULL,
    PRIMARY KEY (announcement_id, agent_id)
  )`,
  `CREATE TABLE IF NOT EXISTS team_tasks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
    assigned_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    assigned_agent_ids TEXT NOT NULL DEFAULT '[]',
    assigned_department TEXT,
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
    due_at TEXT,
    created_by_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    completed_by_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_team_tasks_ws ON team_tasks(workspace_id, status, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS workspace_departments (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#7c3aed',
    permissions TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    UNIQUE (workspace_id, name)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ws_departments_ws ON workspace_departments(workspace_id, name ASC)`,
  `CREATE TABLE IF NOT EXISTS workspace_roles (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#475569',
    permissions TEXT NOT NULL DEFAULT '{}',
    sort_order INTEGER NOT NULL DEFAULT 10,
    created_at TEXT NOT NULL,
    UNIQUE (workspace_id, name)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ws_roles_ws ON workspace_roles(workspace_id, sort_order ASC, name ASC)`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    actor_id TEXT,
    actor_name TEXT NOT NULL DEFAULT '',
    actor_role TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'system',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_ws ON audit_logs(workspace_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS channel_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    platform TEXT NOT NULL DEFAULT 'line',
    external_user_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL CHECK (event_type IN ('follow', 'unfollow', 'unblock')),
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_channel_events_ws ON channel_events(workspace_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_channel_events_ch ON channel_events(channel_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS slip_checks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL DEFAULT 'ws_default' REFERENCES workspaces(id) ON DELETE CASCADE,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
    channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
    customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL DEFAULT '',
    customer_username TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL,
    image_sha256 TEXT NOT NULL DEFAULT '',
    qr_raw TEXT NOT NULL DEFAULT '',
    bank_code TEXT NOT NULL DEFAULT '',
    bank_name TEXT NOT NULL DEFAULT '',
    trans_ref TEXT NOT NULL DEFAULT '',
    claimed_amount DOUBLE PRECISION,
    admin_note TEXT NOT NULL DEFAULT '',
    duplicate_of_id TEXT,
    duplicate_reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    submitted_by_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    submitted_by_name TEXT NOT NULL DEFAULT '',
    reviewed_by_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    reviewed_by_name TEXT NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '',
    reviewed_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_slip_checks_ws ON slip_checks(workspace_id, status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_slip_checks_ref ON slip_checks(workspace_id, bank_code, trans_ref)`,
  `CREATE INDEX IF NOT EXISTS idx_slip_checks_sha ON slip_checks(workspace_id, image_sha256)`,
  `CREATE TABLE IF NOT EXISTS server_heartbeats (
    server_label TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'ok',
    last_seen_at TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}'
  )`,
];

const PG_MIGRATION_STATEMENTS = [
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS contact_notes TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS session_ttl_hours INTEGER NOT NULL DEFAULT 15`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS require_2fa_onboarding INTEGER NOT NULL DEFAULT 1`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS bundle_enter_enabled INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS bundle_delay_sec INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS auto_pause_webhooks_enabled INTEGER NOT NULL DEFAULT 1`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS auto_pause_threshold_min INTEGER NOT NULL DEFAULT 3`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS auto_pause_on_primary_down INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS auto_paused_at TEXT`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS auto_paused_reason TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS auto_paused_channel_ids TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'ws_default'`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS must_change_password INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS must_setup_2fa INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS totp_enabled INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS totp_secret_encrypted TEXT`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS totp_recovery_hashes TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS job_title TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS full_name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS birth_date TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS role_id TEXT`,
  `ALTER TABLE agents ADD COLUMN IF NOT EXISTS permissions TEXT NOT NULL DEFAULT '{}'`,
  `ALTER TABLE team_announcements ADD COLUMN IF NOT EXISTS target_department TEXT`,
  `ALTER TABLE team_announcements ADD COLUMN IF NOT EXISTS attachments_json TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE team_tasks ADD COLUMN IF NOT EXISTS assigned_agent_ids TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE team_tasks ADD COLUMN IF NOT EXISTS assigned_department TEXT`,
  `ALTER TABLE team_tasks ADD COLUMN IF NOT EXISTS attachments_json TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE channels ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'ws_default'`,
  `ALTER TABLE channels ADD COLUMN IF NOT EXISTS theme_color TEXT`,
  `ALTER TABLE quick_replies ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'ws_default'`,
  `ALTER TABLE quick_replies ADD COLUMN IF NOT EXISTS extra_bubbles_json TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE quick_replies ADD COLUMN IF NOT EXISTS line_quick_replies_json TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'ws_default'`,
  `ALTER TABLE conversations ADD COLUMN IF NOT EXISTS last_read_by_agent_id TEXT`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS crm_username TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS crm_phone TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS crm_bank TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS crm_tier TEXT NOT NULL DEFAULT 'normal'`,
  `ALTER TABLE conversations ADD COLUMN IF NOT EXISTS last_read_at TEXT`,
];

export async function initPgDb(
  pool,
  {
    encryptionKey,
    adminEmail = 'may@shop.local',
    adminPassword = 'admin1234',
    adminName = 'แอดมินเมย์',
    isProduction = false,
  } = {}
) {
  for (const stmt of PG_SCHEMA_STATEMENTS) {
    await pool.query(stmt);
  }

  const nowIso = new Date().toISOString();

  // Always ensure default platform workspace exists before migrations/seeds
  await pool.query(
    `INSERT INTO workspaces (id, name, slug, plan_code, max_channels, max_agents, ai_enabled, is_active, created_at)
     VALUES ('ws_default', 'DmCare Main', 'dmcare-main', 'enterprise', 50, 50, 1, 1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [nowIso]
  );

  // Safe idempotent migrations for existing v1.0 Railway PostgreSQL databases
  for (const mig of PG_MIGRATION_STATEMENTS) {
    await pool.query(mig);
  }

  const chCountRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM channels');
  const chCount = Number(chCountRes.rows[0]?.cnt || 0);

  if (chCount === 0) {
    await pool.query(
      `INSERT INTO agents (id, workspace_id, display_name, email, password_hash, role, avatar_color, is_active)
       VALUES ($1, 'ws_default', $2, $3, $4, 'super_admin', '#2563eb', 1)
       ON CONFLICT (id) DO NOTHING`,
      ['agent_1', adminName, String(adminEmail).trim().toLowerCase(), hashPassword(adminPassword)]
    );

    if (!isProduction) {
      await pool.query(
        `INSERT INTO agents (id, workspace_id, display_name, email, password_hash, role, avatar_color, is_active)
         VALUES ($1, 'ws_default', $2, $3, $4, 'agent', '#059669', 1)
         ON CONFLICT (id) DO NOTHING`,
        ['agent_2', 'แอดมินต้น', 'ton@shop.local', hashPassword('agent1234')]
      );
      await pool.query(
        `INSERT INTO agents (id, workspace_id, display_name, email, password_hash, role, avatar_color, is_active)
         VALUES ($1, 'ws_default', $2, $3, $4, 'agent', '#7c3aed', 1)
         ON CONFLICT (id) DO NOTHING`,
        ['agent_3', 'แอดมินฟ้า', 'fah@shop.local', hashPassword('agent1234')]
      );
    }

    const lineShops = [
      { code: 'a1', name: 'ร้าน a1 (แฟชั่น)', extId: '2000000001' },
      { code: 'a2', name: 'ร้าน a2 (รองเท้า)', extId: '2000000002' },
      { code: 'a3', name: 'ร้าน a3 (กระเป๋า)', extId: '2000000003' },
      { code: 'a4', name: 'ร้าน a4 (เครื่องสำอาง)', extId: '2000000004' },
      { code: 'a5', name: 'ร้าน a5 (ของแต่งบ้าน)', extId: '2000000005' },
    ];
    for (const shop of lineShops) {
      await pool.query(
        `INSERT INTO channels (id, workspace_id, shop_code, name, platform, external_channel_id, access_token_enc, channel_secret_enc, webhook_path_key, is_active, created_at)
         VALUES ($1, 'ws_default', $2, $3, 'line', $4, $5, $6, $7, 1, $8)
         ON CONFLICT (id) DO NOTHING`,
        [
          `ch_line_${shop.code}`,
          shop.code,
          shop.name,
          shop.extId,
          encryptSecret(`mock_line_access_token_${shop.code}`, encryptionKey),
          encryptSecret(`mock_line_secret_${shop.code}`, encryptionKey),
          shop.code,
          nowIso,
        ]
      );
    }

    const fbShops = [
      { code: 'b1', name: 'เพจ b1 (แฟชั่น)', pageId: '100000000001' },
      { code: 'b2', name: 'เพจ b2 (รองเท้า)', pageId: '100000000002' },
      { code: 'b3', name: 'เพจ b3 (กระเป๋า)', pageId: '100000000003' },
      { code: 'b4', name: 'เพจ b4 (เครื่องสำอาง)', pageId: '100000000004' },
      { code: 'b5', name: 'เพจ b5 (ของแต่งบ้าน)', pageId: '100000000005' },
    ];
    for (const shop of fbShops) {
      await pool.query(
        `INSERT INTO channels (id, workspace_id, shop_code, name, platform, external_channel_id, access_token_enc, channel_secret_enc, webhook_path_key, is_active, created_at)
         VALUES ($1, 'ws_default', $2, $3, 'facebook', $4, $5, NULL, $6, 1, $7)
         ON CONFLICT (id) DO NOTHING`,
        [
          `ch_fb_${shop.code}`,
          shop.code,
          shop.name,
          shop.pageId,
          encryptSecret(`mock_fb_page_token_${shop.code}`, encryptionKey),
          shop.code,
          nowIso,
        ]
      );
    }

    const starterQRs = [
      ['qr_1', '/hello', 'ทักทายลูกค้า', 'สวัสดีครับ ยินดีให้บริการครับ สนใจสินค้าตัวไหนสอบถามได้เลยนะครับ'],
      ['qr_2', '/bank', 'ส่งเลขบัญชีโอนเงิน', 'สามารถโอนชำระได้ที่ ธ.กสิกรไทย 123-4-56789-0 บจก. DmCare โอนแล้วส่งสลิปได้เลยครับ'],
      ['qr_3', '/ship', 'แจ้งรอบจัดส่ง', 'ทางร้านตัดรอบจัดส่งเวลา 14:00 น. ทุกวันจันทร์–เสาร์ และแจ้งเลขพัสดุช่วงเย็นครับ'],
      ['qr_4', '/close', 'ปิดการขาย', 'ขอบคุณที่อุดหนุนครับ หากได้รับสินค้าแล้วมีข้อสงสัยทักมาได้ตลอดเลยนะครับ'],
    ];
    for (const [id, shortcut, title, contentText] of starterQRs) {
      await pool.query(
        `INSERT INTO quick_replies (id, workspace_id, channel_id, shortcut, title, content_text)
         VALUES ($1, 'ws_default', NULL, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [id, shortcut, title, contentText]
      );
    }
  }

  // Upgrade primary admin on existing v1.0 databases to super_admin if none exists yet
  const superRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM agents WHERE role = 'super_admin'`);
  if (Number(superRes.rows[0]?.cnt || 0) === 0) {
    const primaryRes = await pool.query(
      `SELECT id FROM agents WHERE id = 'agent_1' OR role IN ('owner', 'admin', 'supervisor') ORDER BY (id = 'agent_1') DESC, id ASC LIMIT 1`
    );
    if (primaryRes.rows[0]?.id) {
      await pool.query(`UPDATE agents SET role = 'super_admin' WHERE id = $1`, [primaryRes.rows[0].id]);
    }
  }

  // Ensure default campaign seeded once
  const campMeta = await pool.query(`SELECT value FROM app_meta WHERE key = 'campaign_seeded'`);
  if (campMeta.rows.length === 0) {
    const campId = 'camp_like_share_1212';
    await pool.query(
      `INSERT INTO campaigns (id, workspace_id, name, channel_id, required_rules, reply_template, min_confidence, is_active, created_at)
       VALUES ($1, 'ws_default', $2, NULL, $3, $4, 90, 1, $5)
       ON CONFLICT (id) DO NOTHING`,
      [
        campId,
        'กิจกรรมกดไลก์เพจ + แชร์เปิดสาธารณะ (แจก Gift Voucher)',
        'ลูกค้าต้องกดไลก์/ติดตามเพจ และแชร์โพสต์กิจกรรมโดยเปิดสถานะเป็นสาธารณะ (ไอคอนลูกโลก 🌐)',
        'ยินดีด้วยครับ! หลักฐานกิจกรรมครบถ้วนแล้ว 🎁\nรหัส Gift Voucher ของคุณคือ: {{code}}\n(สามารถใช้สิทธิ์ได้ 1 ครั้งเท่านั้น)',
        nowIso,
      ]
    );
    if (!isProduction) {
      for (let i = 1; i <= 10; i++) {
        const num = String(i).padStart(3, '0');
        await pool.query(
          `INSERT INTO vouchers (id, campaign_id, code, reward_value, expires_at, status, created_at)
           VALUES ($1, $2, $3, '100 บาท', '2026-12-31', 'available', $4)
           ON CONFLICT (campaign_id, code) DO NOTHING`,
          [`vch_seed_${num}`, campId, `GV1212-A${num}`, nowIso]
        );
      }
    }
    await pool.query(
      `INSERT INTO app_meta (key, value) VALUES ('campaign_seeded', '1')
       ON CONFLICT (key) DO UPDATE SET value = '1'`
    );
  }
}

export function createPgRepository(pool, encryptionKey) {
  async function getAgentChannelIds(agentId) {
    const res = await pool.query(
      'SELECT channel_id FROM agent_channel_permissions WHERE agent_id = $1 ORDER BY channel_id ASC',
      [agentId]
    );
    return res.rows.map((r) => r.channel_id);
  }

  async function ensureWorkspaceDefaultRoles(workspaceId = 'ws_default') {
    const cntRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM workspace_roles WHERE workspace_id = $1', [workspaceId]);
    if (Number(cntRes.rows[0]?.cnt || 0) > 0) return;
    const nowIso = new Date().toISOString();
    for (let idx = 0; idx < DEFAULT_WORKSPACE_ROLES.length; idx += 1) {
      const r = DEFAULT_WORKSPACE_ROLES[idx];
      await pool.query(
        `INSERT INTO workspace_roles (id, workspace_id, name, color, permissions, sort_order, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
        [`role_${workspaceId}_${r.key}`, workspaceId, r.name, r.color, JSON.stringify(r.permissions), idx + 1, nowIso]
      );
    }
    await pool.query(
      `UPDATE agents
       SET role_id = CASE
         WHEN role IN ('owner', 'admin') THEN $1
         WHEN role = 'supervisor' THEN $2
         ELSE $3
       END
       WHERE workspace_id = $4 AND role != 'super_admin' AND (role_id IS NULL OR role_id = '')`,
      [`role_${workspaceId}_owner`, `role_${workspaceId}_supervisor`, `role_${workspaceId}_agent`, workspaceId]
    );
  }

  return {
    // -------------------------------------------------------------------------
    // SaaS Multi-Tenant Workspaces (Tier 1 Super Admin)
    // -------------------------------------------------------------------------
    async getWorkspaceById(id) {
      const res = await pool.query('SELECT * FROM workspaces WHERE id = $1', [id]);
      return normalizeWorkspace(res.rows[0]);
    },

    async listWorkspacesWithStats() {
      const { monthStartIso } = resolveDashboardRange('month');
      const wsRes = await pool.query(
        `SELECT * FROM workspaces ORDER BY (id = 'ws_default') DESC, created_at DESC`
      );
      const out = [];
      for (const row of wsRes.rows) {
        const ws = normalizeWorkspace(row);
        const [chRes, agRes, msgRes, aiRes, ownerRes] = await Promise.all([
          pool.query('SELECT COUNT(*)::int AS cnt FROM channels WHERE workspace_id = $1', [ws.id]),
          pool.query('SELECT COUNT(*)::int AS cnt FROM agents WHERE workspace_id = $1', [ws.id]),
          pool.query(
            `SELECT COUNT(*)::int AS cnt FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.workspace_id = $1 AND m.created_at >= $2`,
            [ws.id, monthStartIso]
          ),
          pool.query(
            `SELECT COUNT(*)::int AS cnt FROM campaign_submissions s JOIN campaigns camp ON camp.id = s.campaign_id WHERE camp.workspace_id = $1 AND s.created_at >= $2 AND s.ai_provider != 'manual-supervisor'`,
            [ws.id, monthStartIso]
          ),
          pool.query(
            `SELECT id, display_name, email, role FROM agents WHERE workspace_id = $1 ORDER BY (role = 'super_admin') DESC, (role = 'owner') DESC, (role = 'supervisor') DESC, id ASC LIMIT 1`,
            [ws.id]
          ),
        ]);
        const owner = ownerRes.rows[0];
        out.push({
          ...ws,
          channel_count: Number(chRes.rows[0]?.cnt || 0),
          agent_count: Number(agRes.rows[0]?.cnt || 0),
          messages_this_month: Number(msgRes.rows[0]?.cnt || 0),
          ai_checks_this_month: Number(aiRes.rows[0]?.cnt || 0),
          owner_name: owner?.display_name || '-',
          owner_email: owner?.email || '-',
        });
      }
      return out;
    },

    async createWorkspaceWithOwner({
      name,
      slug = '',
      planCode = 'starter',
      maxChannels = 5,
      maxAgents = 5,
      aiEnabled = false,
      expiresAt = null,
      contactNotes = '',
      ownerName,
      ownerEmail,
      ownerPassword,
      mustChangePassword = true,
    }) {
      const cleanName = String(name || '').trim();
      const cleanEmail = String(ownerEmail || '').trim().toLowerCase();
      if (!cleanName || !ownerName || !cleanEmail || !ownerPassword) {
        const err = new Error('กรุณากรอกชื่อองค์กร ชื่อเจ้าของ อีเมล และรหัสผ่านให้ครบ');
        err.statusCode = 400;
        throw err;
      }

      const existingEmail = await this.getAgentByEmailWithHash(cleanEmail);
      if (existingEmail) {
        const err = new Error('อีเมลนี้ถูกใช้งานในระบบแล้ว');
        err.statusCode = 409;
        throw err;
      }

      const rawSlug =
        (slug || cleanName)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'client';
      const slugCheck = await pool.query('SELECT id FROM workspaces WHERE slug = $1', [rawSlug]);
      const finalSlug = slugCheck.rows.length > 0 ? `${rawSlug}-${crypto.randomBytes(2).toString('hex')}` : rawSlug;

      const wsId = `ws_${crypto.randomBytes(5).toString('hex')}`;
      const ownerId = `agent_${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const pwHash = hashPassword(ownerPassword);

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO workspaces (id, name, slug, plan_code, max_channels, max_agents, ai_enabled, is_active, expires_at, contact_notes, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10)`,
          [
            wsId,
            cleanName,
            finalSlug,
            String(planCode || 'starter').toLowerCase(),
            Math.max(1, Number(maxChannels || 5)),
            Math.max(1, Number(maxAgents || 5)),
            aiEnabled ? 1 : 0,
            expiresAt ? String(expiresAt).trim() : null,
            String(contactNotes || '').trim(),
            nowIso,
          ]
        );
        await client.query(
          `INSERT INTO agents (id, workspace_id, display_name, email, password_hash, must_change_password, must_setup_2fa, role, avatar_color, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'owner', '#2563eb', 1)`,
          [ownerId, wsId, String(ownerName).trim(), cleanEmail, pwHash, mustChangePassword ? 1 : 0, mustChangePassword ? 1 : 0]
        );
        await client.query(
          `INSERT INTO quick_replies (id, workspace_id, channel_id, shortcut, title, content_text)
           VALUES ($1, $2, NULL, '/hello', 'ทักทายลูกค้า', 'สวัสดีครับ ยินดีให้บริการครับ สนใจสอบถามเรื่องไหนแจ้งได้เลยนะครับ')`,
          [`qr_${crypto.randomBytes(5).toString('hex')}`, wsId]
        );
        await client.query(
          `INSERT INTO quick_replies (id, workspace_id, channel_id, shortcut, title, content_text)
           VALUES ($1, $2, NULL, '/close', 'ขอบคุณลูกค้า', 'ขอบคุณที่ใช้บริการครับ หากมีข้อสงสัยเพิ่มเติมทักมาได้ตลอดเลยนะครับ')`,
          [`qr_${crypto.randomBytes(5).toString('hex')}`, wsId]
        );
        await client.query(
          `INSERT INTO campaigns (id, workspace_id, name, channel_id, required_rules, reply_template, min_confidence, is_active, created_at)
           VALUES ($1, $2, 'กิจกรรมแจกโค้ด Gift Voucher', NULL, 'ลูกค้าต้องส่งหลักฐานตามกติกาของร้านให้ครบถ้วน', 'ยินดีด้วยครับ! รหัส Gift Voucher ของคุณคือ: {{code}} (ใช้ได้ 1 ครั้ง)', 90, 1, $3)`,
          [`camp_${crypto.randomBytes(5).toString('hex')}`, wsId, nowIso]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      const list = await this.listWorkspacesWithStats();
      return {
        workspace: list.find((w) => w.id === wsId) || null,
        owner: await this.getAgentById(ownerId),
      };
    },

    async updateWorkspace(id, {
      name,
      planCode,
      maxChannels,
      maxAgents,
      aiEnabled,
      sessionTtlHours,
      require2faOnboarding,
      bundleEnterEnabled,
      bundleDelaySec,
      autoPauseWebhooksEnabled,
      autoPauseThresholdMin,
      autoPauseOnPrimaryDown,
      ownerName,
      ownerEmail,
      isActive,
      expiresAt,
      extendDays,
      contactNotes,
    }) {
      const existing = await this.getWorkspaceById(id);
      if (!existing) return null;

      if (typeof name === 'string' && name.trim()) {
        await pool.query('UPDATE workspaces SET name = $1 WHERE id = $2', [name.trim(), id]);
      }
      if (typeof planCode === 'string' && planCode.trim()) {
        await pool.query('UPDATE workspaces SET plan_code = $1 WHERE id = $2', [planCode.trim().toLowerCase(), id]);
      }
      if (maxChannels !== undefined && maxChannels !== null) {
        await pool.query('UPDATE workspaces SET max_channels = $1 WHERE id = $2', [Math.max(1, Number(maxChannels)), id]);
      }
      if (maxAgents !== undefined && maxAgents !== null) {
        await pool.query('UPDATE workspaces SET max_agents = $1 WHERE id = $2', [Math.max(1, Number(maxAgents)), id]);
      }
      if (typeof aiEnabled === 'boolean') {
        await pool.query('UPDATE workspaces SET ai_enabled = $1 WHERE id = $2', [aiEnabled ? 1 : 0, id]);
      }
      if (sessionTtlHours !== undefined && sessionTtlHours !== null && Number.isFinite(Number(sessionTtlHours))) {
        const clampedHours = Math.max(1, Math.min(72, Math.round(Number(sessionTtlHours))));
        await pool.query('UPDATE workspaces SET session_ttl_hours = $1 WHERE id = $2', [clampedHours, id]);
      }
      if (typeof require2faOnboarding === 'boolean') {
        await pool.query('UPDATE workspaces SET require_2fa_onboarding = $1 WHERE id = $2', [require2faOnboarding ? 1 : 0, id]);
      }
      if (typeof bundleEnterEnabled === 'boolean') {
        await pool.query('UPDATE workspaces SET bundle_enter_enabled = $1 WHERE id = $2', [bundleEnterEnabled ? 1 : 0, id]);
      }
      if (bundleDelaySec !== undefined && bundleDelaySec !== null && Number.isFinite(Number(bundleDelaySec))) {
        const clampedSec = Math.max(0, Math.min(30, Math.round(Number(bundleDelaySec))));
        await pool.query('UPDATE workspaces SET bundle_delay_sec = $1 WHERE id = $2', [clampedSec, id]);
      }
      if (typeof autoPauseWebhooksEnabled === 'boolean') {
        await pool.query('UPDATE workspaces SET auto_pause_webhooks_enabled = $1 WHERE id = $2', [autoPauseWebhooksEnabled ? 1 : 0, id]);
      }
      if (autoPauseThresholdMin !== undefined && autoPauseThresholdMin !== null && Number.isFinite(Number(autoPauseThresholdMin))) {
        const clampedMin = Math.max(1, Math.min(30, Math.round(Number(autoPauseThresholdMin))));
        await pool.query('UPDATE workspaces SET auto_pause_threshold_min = $1 WHERE id = $2', [clampedMin, id]);
      }
      if (typeof autoPauseOnPrimaryDown === 'boolean') {
        await pool.query('UPDATE workspaces SET auto_pause_on_primary_down = $1 WHERE id = $2', [autoPauseOnPrimaryDown ? 1 : 0, id]);
      }
      if (typeof isActive === 'boolean') {
        if (id === 'ws_default' && !isActive) {
          const err = new Error('ไม่สามารถระงับองค์กรหลักของระบบได้');
          err.statusCode = 400;
          throw err;
        }
        await pool.query('UPDATE workspaces SET is_active = $1 WHERE id = $2', [isActive ? 1 : 0, id]);
      }
      if (typeof contactNotes === 'string') {
        await pool.query('UPDATE workspaces SET contact_notes = $1 WHERE id = $2', [contactNotes.trim(), id]);
      }
      if ((typeof ownerName === 'string' && ownerName.trim()) || (typeof ownerEmail === 'string' && ownerEmail.trim())) {
        const ownerRes = await pool.query(
          `SELECT id, display_name, email
           FROM agents
           WHERE workspace_id = $1
           ORDER BY (role = 'super_admin') DESC, (role = 'owner') DESC, (role = 'supervisor') DESC, id ASC
           LIMIT 1`,
          [id]
        );
        const owner = ownerRes.rows[0];
        if (owner) {
          if (typeof ownerEmail === 'string' && ownerEmail.trim()) {
            const cleanEmail = ownerEmail.trim().toLowerCase();
            if (cleanEmail !== String(owner.email || '').toLowerCase()) {
              const dup = await pool.query('SELECT id FROM agents WHERE LOWER(email) = $1 AND id != $2', [cleanEmail, owner.id]);
              if (dup.rows.length > 0) {
                const err = new Error('อีเมลเจ้าของบัญชีนี้ถูกใช้งานโดยบัญชีอื่นแล้ว');
                err.statusCode = 409;
                throw err;
              }
              await pool.query('UPDATE agents SET email = $1 WHERE id = $2', [cleanEmail, owner.id]);
            }
          }
          if (typeof ownerName === 'string' && ownerName.trim()) {
            await pool.query('UPDATE agents SET display_name = $1 WHERE id = $2', [ownerName.trim(), owner.id]);
          }
        }
      }
      if (extendDays !== undefined && Number(extendDays) > 0) {
        const baseMs = existing.expires_at && Date.parse(existing.expires_at) > Date.now()
          ? Date.parse(existing.expires_at)
          : Date.now();
        const nextIso = new Date(baseMs + Number(extendDays) * 86_400_000).toISOString();
        await pool.query('UPDATE workspaces SET expires_at = $1, is_active = 1 WHERE id = $2', [nextIso, id]);
      } else if (expiresAt !== undefined) {
        await pool.query('UPDATE workspaces SET expires_at = $1 WHERE id = $2', [
          expiresAt ? String(expiresAt).trim() : null,
          id,
        ]);
      }
      const list = await this.listWorkspacesWithStats();
      return list.find((w) => w.id === id) || null;
    },

    async deleteWorkspace(id) {
      if (id === 'ws_default') {
        const err = new Error('ไม่สามารถลบองค์กรหลักของระบบได้');
        err.statusCode = 400;
        throw err;
      }
      const existing = await this.getWorkspaceById(id);
      if (!existing) return null;
      const res = await pool.query('DELETE FROM workspaces WHERE id = $1', [id]);
      return (res.rowCount || 0) > 0 ? { deleted: true, id, name: existing.name } : null;
    },

    async resetWorkspaceOwnerPassword(workspaceId, customTempPassword = '') {
      const ws = await this.getWorkspaceById(workspaceId);
      if (!ws) return null;
      const ownerRes = await pool.query(
        `SELECT id, display_name, email, role
         FROM agents
         WHERE workspace_id = $1
         ORDER BY (role = 'owner') DESC, (role = 'supervisor') DESC, (role = 'admin') DESC, id ASC
         LIMIT 1`,
        [workspaceId]
      );
      const owner = ownerRes.rows[0];
      if (!owner) {
        const err = new Error('ไม่พบบัญชี Owner ในองค์กรนี้');
        err.statusCode = 404;
        throw err;
      }
      const tempPassword = String(customTempPassword || '').trim() || `Dm${crypto.randomBytes(4).toString('hex')}`;
      const pwHash = hashPassword(tempPassword);
      await pool.query('UPDATE agents SET password_hash = $1, must_change_password = 1 WHERE id = $2', [pwHash, owner.id]);
      return {
        workspaceId,
        ownerId: owner.id,
        ownerName: owner.display_name,
        ownerEmail: owner.email,
        tempPassword,
        mustChangePassword: true,
      };
    },

    async listAgents(workspaceId = null) {
      if (workspaceId) await ensureWorkspaceDefaultRoles(workspaceId);
      const res = workspaceId
        ? await pool.query(
            'SELECT id, workspace_id, display_name, email, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active, must_change_password, must_setup_2fa, totp_enabled, session_version, last_login_at FROM agents WHERE workspace_id = $1 ORDER BY id ASC',
            [workspaceId]
          )
        : await pool.query(
            'SELECT id, workspace_id, display_name, email, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active, must_change_password, must_setup_2fa, totp_enabled, session_version, last_login_at FROM agents ORDER BY id ASC'
          );
      const permsRes = await pool.query(
        'SELECT agent_id, channel_id FROM agent_channel_permissions ORDER BY channel_id ASC'
      );
      const deptRes = workspaceId
        ? await pool.query('SELECT workspace_id, name, color, permissions FROM workspace_departments WHERE workspace_id = $1', [workspaceId])
        : await pool.query('SELECT workspace_id, name, color, permissions FROM workspace_departments');
      const deptMap = new Map(
        deptRes.rows.map((d) => [`${d.workspace_id}::${String(d.name).trim().toLowerCase()}`, d])
      );
      const roleRes = workspaceId
        ? await pool.query('SELECT id, workspace_id, name, color, permissions FROM workspace_roles WHERE workspace_id = $1', [workspaceId])
        : await pool.query('SELECT id, workspace_id, name, color, permissions FROM workspace_roles');
      const roleMap = new Map(roleRes.rows.map((r) => [r.id, r]));
      const permMap = new Map();
      for (const p of permsRes.rows) {
        if (!permMap.has(p.agent_id)) permMap.set(p.agent_id, []);
        permMap.get(p.agent_id).push(p.channel_id);
      }
      return res.rows.map((a) => {
        const ownPerms = sanitizePermissions(safeJsonParse(a.permissions, {}));
        const deptEntry = a.department
          ? deptMap.get(`${a.workspace_id || 'ws_default'}::${String(a.department).trim().toLowerCase()}`)
          : null;
        const deptPerms = deptEntry ? sanitizePermissions(safeJsonParse(deptEntry.permissions, {})) : {};
        const roleEntry = a.role_id ? roleMap.get(a.role_id) : null;
        const customRolePerms = roleEntry ? sanitizePermissions(safeJsonParse(roleEntry.permissions, {})) : null;
        const effectivePerms = resolveEffectivePermissions(a.role, ownPerms, deptPerms, customRolePerms);
        const isSuper = isSuperAdminRole(a.role);
        return {
          ...a,
          role_id: a.role_id || null,
          role_name: isSuper ? 'Super Admin' : (roleEntry?.name || a.role),
          role_color: isSuper ? '#7c3aed' : (roleEntry?.color || null),
          department: a.department || '',
          job_title: a.job_title || '',
          full_name: a.full_name || '',
          birth_date: a.birth_date || '',
          department_color: deptEntry?.color || null,
          custom_permissions: ownPerms,
          permissions: effectivePerms,
          is_active: Boolean(a.is_active),
          must_change_password: Boolean(a.must_change_password),
          must_setup_2fa: Boolean(a.must_setup_2fa),
          totp_enabled: Boolean(a.totp_enabled),
          session_version: Number(a.session_version || 1),
          is_super_admin: isSuper,
          is_manager: isSuper || Boolean(effectivePerms.can_manage_agents || effectivePerms.can_manage_channels || (!roleEntry && isManagerRole(a.role))),
          channel_ids: permMap.get(a.id) || [],
        };
      });
    },

    async getAgentById(id) {
      const res0 = await pool.query(
        'SELECT id, workspace_id, display_name, email, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active, must_change_password, must_setup_2fa, totp_enabled, session_version, last_login_at FROM agents WHERE id = $1',
        [id]
      );
      const a0 = res0.rows[0];
      if (!a0) return null;
      await ensureWorkspaceDefaultRoles(a0.workspace_id || 'ws_default');
      const res = await pool.query(
        'SELECT id, workspace_id, display_name, email, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active, must_change_password, must_setup_2fa, totp_enabled, session_version, last_login_at FROM agents WHERE id = $1',
        [id]
      );
      const a = res.rows[0];
      const ownPerms = sanitizePermissions(safeJsonParse(a.permissions, {}));
      const deptRes = a.department
        ? await pool.query(
            'SELECT color, permissions FROM workspace_departments WHERE workspace_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1',
            [a.workspace_id || 'ws_default', String(a.department).trim()]
          )
        : { rows: [] };
      const deptEntry = deptRes.rows[0] || null;
      const deptPerms = deptEntry ? sanitizePermissions(safeJsonParse(deptEntry.permissions, {})) : {};
      const roleRes = a.role_id
        ? await pool.query('SELECT id, name, color, permissions FROM workspace_roles WHERE id = $1', [a.role_id])
        : { rows: [] };
      const roleEntry = roleRes.rows[0] || null;
      const customRolePerms = roleEntry ? sanitizePermissions(safeJsonParse(roleEntry.permissions, {})) : null;
      const effectivePerms = resolveEffectivePermissions(a.role, ownPerms, deptPerms, customRolePerms);
      const isSuper = isSuperAdminRole(a.role);
      return {
        ...a,
        role_id: a.role_id || null,
        role_name: isSuper ? 'Super Admin' : (roleEntry?.name || a.role),
        role_color: isSuper ? '#7c3aed' : (roleEntry?.color || null),
        department: a.department || '',
        job_title: a.job_title || '',
        full_name: a.full_name || '',
        birth_date: a.birth_date || '',
        department_color: deptEntry?.color || null,
        custom_permissions: ownPerms,
        permissions: effectivePerms,
        is_active: Boolean(a.is_active),
        must_change_password: Boolean(a.must_change_password),
        must_setup_2fa: Boolean(a.must_setup_2fa),
        totp_enabled: Boolean(a.totp_enabled),
        session_version: Number(a.session_version || 1),
        is_super_admin: isSuper,
        is_manager: isSuper || Boolean(effectivePerms.can_manage_agents || effectivePerms.can_manage_channels || (!roleEntry && isManagerRole(a.role))),
        channel_ids: await getAgentChannelIds(a.id),
      };
    },

    async getAgentAuthSecretsById(id) {
      const res = await pool.query(
        'SELECT id, email, password_hash, is_active, totp_enabled, totp_secret_encrypted, totp_recovery_hashes FROM agents WHERE id = $1',
        [id]
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        ...row,
        is_active: Boolean(row.is_active),
        totp_enabled: Boolean(row.totp_enabled),
        totp_recovery_hashes: safeJsonParse(row.totp_recovery_hashes, []),
      };
    },

    async enableAgentTotp(agentId, { secretEncrypted, recoveryHashes = [] }) {
      await pool.query(
        `UPDATE agents
         SET totp_enabled = 1, must_setup_2fa = 0, totp_secret_encrypted = $1, totp_recovery_hashes = $2
         WHERE id = $3`,
        [secretEncrypted, JSON.stringify(recoveryHashes), agentId]
      );
      return this.getAgentById(agentId);
    },

    async disableAgentTotp(agentId) {
      await pool.query(
        `UPDATE agents
         SET totp_enabled = 0, totp_secret_encrypted = NULL, totp_recovery_hashes = '[]'
         WHERE id = $1`,
        [agentId]
      );
      return this.getAgentById(agentId);
    },

    async updateAgentRecoveryHashes(agentId, recoveryHashes = []) {
      await pool.query('UPDATE agents SET totp_recovery_hashes = $1 WHERE id = $2', [
        JSON.stringify(recoveryHashes),
        agentId,
      ]);
    },

    async getAgentByEmailWithHash(email) {
      const res = await pool.query(
        'SELECT * FROM agents WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [String(email || '').trim()]
      );
      return res.rows[0] || null;
    },

    async recordAgentLogin(agentId) {
      await pool.query('UPDATE agents SET last_login_at = $1 WHERE id = $2', [
        new Date().toISOString(),
        agentId,
      ]);
    },

    async createAgent({
      workspaceId = 'ws_default',
      displayName,
      email,
      password,
      role = 'agent',
      roleId = null,
      department = '',
      jobTitle = '',
      fullName = '',
      birthDate = '',
      permissions = {},
      avatarColor = '#2563eb',
      channelIds = [],
    }) {
      await ensureWorkspaceDefaultRoles(workspaceId);
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!displayName || !cleanEmail || !password) {
        const err = new Error('กรุณากรอกชื่อ อีเมล และรหัสผ่านให้ครบ');
        err.statusCode = 400;
        throw err;
      }
      let resolvedRoleId = roleId || null;
      let resolvedLegacyRole = role || 'agent';
      if (resolvedRoleId) {
        const crRes = await pool.query('SELECT id, permissions FROM workspace_roles WHERE id = $1 AND workspace_id = $2', [resolvedRoleId, workspaceId]);
        if (crRes.rows.length === 0) {
          const err = new Error('ไม่พบ Role ที่เลือกในองค์กรนี้');
          err.statusCode = 400;
          throw err;
        }
        resolvedLegacyRole = deriveLegacyRoleFromPermissions(safeJsonParse(crRes.rows[0].permissions, {}));
      } else {
        if (!['owner', 'admin', 'supervisor', 'agent'].includes(resolvedLegacyRole)) {
          const err = new Error('บทบาทไม่ถูกต้อง');
          err.statusCode = 400;
          throw err;
        }
        const fallbackKey = ['owner', 'admin'].includes(resolvedLegacyRole)
          ? 'owner'
          : resolvedLegacyRole === 'supervisor'
            ? 'supervisor'
            : 'agent';
        const fbRes = await pool.query('SELECT id FROM workspace_roles WHERE id = $1 AND workspace_id = $2', [`role_${workspaceId}_${fallbackKey}`, workspaceId]);
        resolvedRoleId = fbRes.rows[0]?.id || null;
      }
      const ws = await this.getWorkspaceById(workspaceId);
      if (ws) {
        const cntRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM agents WHERE workspace_id = $1', [workspaceId]);
        const currentAgents = Number(cntRes.rows[0]?.cnt || 0);
        if (currentAgents >= ws.max_agents) {
          const err = new Error(`จำนวนแอดมินครบโควตาของแพ็กเกจแล้ว (${currentAgents}/${ws.max_agents} คน) กรุณาอัปเกรดแพ็กเกจ`);
          err.statusCode = 403;
          throw err;
        }
      }
      const existing = await this.getAgentByEmailWithHash(cleanEmail);
      if (existing) {
        const err = new Error('อีเมลนี้ถูกใช้งานแล้ว');
        err.statusCode = 409;
        throw err;
      }

      const id = `agent_${crypto.randomBytes(4).toString('hex')}`;
      const pwHash = hashPassword(password);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const wsForPolicy = await this.getWorkspaceById(workspaceId);
        const require2faFlag = wsForPolicy?.require_2fa_onboarding === false ? 0 : 1;
        const sanitizedPerms = sanitizePermissions(permissions);
        if (Array.isArray(channelIds) && channelIds.length > 0 && resolvedLegacyRole === 'agent' && sanitizedPerms.can_see_all_channels === undefined) {
          sanitizedPerms.can_see_all_channels = false;
        }
        const cleanBirthDate = /^\d{4}-\d{2}-\d{2}$/.test(String(birthDate || '').trim()) ? String(birthDate).trim() : '';
        await client.query(
          `INSERT INTO agents (id, workspace_id, display_name, email, password_hash, must_change_password, must_setup_2fa, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active)
           VALUES ($1, $2, $3, $4, $5, 1, $6, $7, $8, $9, $10, $11, $12, $13, $14, 1)`,
          [
            id,
            workspaceId,
            displayName.trim(),
            cleanEmail,
            pwHash,
            require2faFlag,
            resolvedLegacyRole,
            resolvedRoleId,
            String(department || '').trim().slice(0, 80),
            String(jobTitle || '').trim().slice(0, 80),
            String(fullName || '').trim().slice(0, 120),
            cleanBirthDate,
            JSON.stringify(sanitizedPerms),
            avatarColor || '#2563eb',
          ]
        );
        if (Array.isArray(channelIds) && channelIds.length > 0) {
          for (const chId of channelIds) {
            const validCh = await client.query('SELECT id FROM channels WHERE id = $1 AND workspace_id = $2', [chId, workspaceId]);
            if (validCh.rows.length > 0) {
              await client.query(
                `INSERT INTO agent_channel_permissions (agent_id, channel_id)
                 VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                [id, chId]
              );
            }
          }
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return this.getAgentById(id);
    },

    async updateAgent(agentId, { displayName, role, roleId, department, jobTitle, fullName, birthDate, permissions, permissionPatch, shopScope, isActive, password, channelIds, resetTotp, forceLogout }, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT id, workspace_id, role, permissions FROM agents WHERE id = $1', [agentId]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขบัญชีแอดมินนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (typeof displayName === 'string' && displayName.trim()) {
          await client.query('UPDATE agents SET display_name = $1 WHERE id = $2', [displayName.trim(), agentId]);
        }
        if (roleId && existing.role !== 'super_admin') {
          const crRes = await client.query('SELECT id, permissions FROM workspace_roles WHERE id = $1 AND workspace_id = $2', [roleId, existing.workspace_id]);
          if (crRes.rows.length === 0) {
            const err = new Error('ไม่พบ Role ที่เลือกในองค์กรนี้');
            err.statusCode = 400;
            throw err;
          }
          const derivedLegacy = deriveLegacyRoleFromPermissions(safeJsonParse(crRes.rows[0].permissions, {}));
          await client.query('UPDATE agents SET role_id = $1, role = $2 WHERE id = $3', [roleId, derivedLegacy, agentId]);
        } else if (role && ['owner', 'admin', 'supervisor', 'agent'].includes(role) && existing.role !== 'super_admin') {
          await client.query('UPDATE agents SET role = $1 WHERE id = $2', [role, agentId]);
        }
        if (typeof department === 'string') {
          await client.query('UPDATE agents SET department = $1 WHERE id = $2', [department.trim().slice(0, 80), agentId]);
        }
        if (typeof jobTitle === 'string') {
          await client.query('UPDATE agents SET job_title = $1 WHERE id = $2', [jobTitle.trim().slice(0, 80), agentId]);
        }
        if (typeof fullName === 'string') {
          await client.query('UPDATE agents SET full_name = $1 WHERE id = $2', [fullName.trim().slice(0, 120), agentId]);
        }
        if (typeof birthDate === 'string') {
          const cleanDob = birthDate.trim();
          if (cleanDob && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
            const err = new Error('รูปแบบวันเกิดไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
            err.statusCode = 400;
            throw err;
          }
          await client.query('UPDATE agents SET birth_date = $1 WHERE id = $2', [cleanDob, agentId]);
        }
        if (permissions !== undefined && permissions !== null && typeof permissions === 'object') {
          await client.query('UPDATE agents SET permissions = $1 WHERE id = $2', [
            JSON.stringify(sanitizePermissions(permissions)),
            agentId,
          ]);
        } else if (
          ((shopScope === 'all' || shopScope === 'selected') || (permissionPatch && typeof permissionPatch === 'object')) &&
          existing.role !== 'super_admin'
        ) {
          const currentOwnPerms = sanitizePermissions(safeJsonParse(existing.permissions, {}));
          if (shopScope === 'all' || shopScope === 'selected') {
            currentOwnPerms.can_see_all_channels = shopScope === 'all';
          }
          if (permissionPatch && typeof permissionPatch === 'object') {
            Object.assign(currentOwnPerms, sanitizePermissions(permissionPatch));
            for (const [k, v] of Object.entries(permissionPatch)) {
              if (v === null) delete currentOwnPerms[k];
            }
          }
          await client.query('UPDATE agents SET permissions = $1 WHERE id = $2', [
            JSON.stringify(currentOwnPerms),
            agentId,
          ]);
        }
        if (typeof isActive === 'boolean') {
          await client.query('UPDATE agents SET is_active = $1 WHERE id = $2', [isActive ? 1 : 0, agentId]);
        }
        if (typeof password === 'string' && password.length > 0) {
          await client.query('UPDATE agents SET password_hash = $1, must_change_password = 1, session_version = COALESCE(session_version, 1) + 1 WHERE id = $2', [hashPassword(password), agentId]);
        }
        if (resetTotp === true) {
          await client.query("UPDATE agents SET totp_enabled = 0, must_setup_2fa = 1, totp_secret_encrypted = NULL, totp_recovery_hashes = '[]' WHERE id = $1", [agentId]);
        }
        if (forceLogout === true || isActive === false) {
          await client.query('UPDATE agents SET session_version = COALESCE(session_version, 1) + 1 WHERE id = $1', [agentId]);
        }
        if (Array.isArray(channelIds)) {
          await client.query('DELETE FROM agent_channel_permissions WHERE agent_id = $1', [agentId]);
          for (const chId of channelIds) {
            const validCh = await client.query('SELECT id FROM channels WHERE id = $1 AND workspace_id = $2', [chId, existing.workspace_id]);
            if (validCh.rows.length > 0) {
              await client.query(
                `INSERT INTO agent_channel_permissions (agent_id, channel_id)
                 VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                [agentId, chId]
              );
            }
          }
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return this.getAgentById(agentId);
    },

    async deleteAgent(agentId, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT id, workspace_id, display_name, email, role FROM agents WHERE id = $1', [agentId]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบบัญชีแอดมินนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('UPDATE conversations SET last_read_by_agent_id = NULL WHERE last_read_by_agent_id = $1', [agentId]);
        await client.query('DELETE FROM agents WHERE id = $1', [agentId]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return { deleted: true, id: existing.id, display_name: existing.display_name, email: existing.email };
    },

    async updateAgentPassword(agentId, newPassword, { rotateSession = true } = {}) {
      if (rotateSession) {
        await pool.query('UPDATE agents SET password_hash = $1, must_change_password = 0, session_version = COALESCE(session_version, 1) + 1 WHERE id = $2', [
          hashPassword(newPassword),
          agentId,
        ]);
      } else {
        await pool.query('UPDATE agents SET password_hash = $1, must_change_password = 0 WHERE id = $2', [
          hashPassword(newPassword),
          agentId,
        ]);
      }
    },

    async updateAgentProfile(agentId, { displayName, fullName, birthDate } = {}) {
      if (typeof displayName === 'string' && displayName.trim()) {
        await pool.query('UPDATE agents SET display_name = $1 WHERE id = $2', [displayName.trim().slice(0, 80), agentId]);
      }
      if (typeof fullName === 'string') {
        await pool.query('UPDATE agents SET full_name = $1 WHERE id = $2', [fullName.trim().slice(0, 120), agentId]);
      }
      if (typeof birthDate === 'string') {
        const cleanDob = birthDate.trim();
        if (cleanDob && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
          const err = new Error('รูปแบบวันเกิดไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
          err.statusCode = 400;
          throw err;
        }
        await pool.query('UPDATE agents SET birth_date = $1 WHERE id = $2', [cleanDob, agentId]);
      }
      return this.getAgentById(agentId);
    },

    async listQuickReplies(channelId = null, workspaceId = null) {
      const where = [];
      const params = [];
      const nextParam = (val) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (workspaceId) {
        where.push(`qr.workspace_id = ${nextParam(workspaceId)}`);
      }
      if (channelId) {
        where.push(`(qr.channel_id IS NULL OR qr.channel_id = ${nextParam(channelId)})`);
      }
      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const res = await pool.query(
        `SELECT qr.id, qr.workspace_id, qr.channel_id, qr.shortcut, qr.title, qr.content_text, qr.media_url,
                qr.extra_bubbles_json, qr.line_quick_replies_json, ch.shop_code, ch.platform
         FROM quick_replies qr
         LEFT JOIN channels ch ON ch.id = qr.channel_id
         ${whereClause}
         ORDER BY (qr.channel_id IS NULL) ASC, ch.shop_code ASC, qr.shortcut ASC`,
        params
      );
      return res.rows.map((row) => ({
        ...row,
        extra_bubbles: safeJsonParse(row.extra_bubbles_json, []),
        line_quick_replies: safeJsonParse(row.line_quick_replies_json, []),
      }));
    },

    async createQuickReply({
      workspaceId = 'ws_default',
      channelId = null,
      shortcut,
      title,
      contentText,
      mediaUrl = null,
      extraBubbles = [],
      lineQuickReplies = [],
    }) {
      const id = `qr_${crypto.randomBytes(5).toString('hex')}`;
      const normalizedShortcut = shortcut.startsWith('/') ? shortcut.trim() : `/${shortcut.trim()}`;
      const cleanExtra = (Array.isArray(extraBubbles) ? extraBubbles : [])
        .map((b) => ({
          text: String(b?.text || '').trim().slice(0, 2000),
          mediaUrl: b?.mediaUrl ? String(b.mediaUrl).trim() : null,
        }))
        .filter((b) => b.text || b.mediaUrl)
        .slice(0, 4);
      const cleanQrButtons = (Array.isArray(lineQuickReplies) ? lineQuickReplies : [])
        .map((btn) => (typeof btn === 'string' ? btn.trim() : String(btn?.label || btn?.text || '').trim()))
        .filter(Boolean)
        .slice(0, 13);

      await pool.query(
        `INSERT INTO quick_replies (
           id, workspace_id, channel_id, shortcut, title, content_text, media_url,
           extra_bubbles_json, line_quick_replies_json
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          id,
          workspaceId,
          channelId || null,
          normalizedShortcut,
          title.trim(),
          String(contentText || '').trim(),
          mediaUrl || null,
          JSON.stringify(cleanExtra),
          JSON.stringify(cleanQrButtons),
        ]
      );
      const res = await pool.query(
        `SELECT qr.id, qr.workspace_id, qr.channel_id, qr.shortcut, qr.title, qr.content_text, qr.media_url,
                qr.extra_bubbles_json, qr.line_quick_replies_json, ch.shop_code, ch.platform
         FROM quick_replies qr
         LEFT JOIN channels ch ON ch.id = qr.channel_id
         WHERE qr.id = $1`,
        [id]
      );
      const row = res.rows[0];
      return row
        ? { ...row, extra_bubbles: safeJsonParse(row.extra_bubbles_json, []), line_quick_replies: safeJsonParse(row.line_quick_replies_json, []) }
        : null;
    },

    async updateQuickReply(
      id,
      { channelId = null, shortcut, title, contentText, mediaUrl = null, extraBubbles = [], lineQuickReplies = [] },
      { workspaceId = null } = {}
    ) {
      const existing = await pool.query('SELECT id, workspace_id FROM quick_replies WHERE id = $1', [id]);
      if (existing.rows.length === 0) return null;
      if (workspaceId && existing.rows[0].workspace_id !== workspaceId) return null;

      const normalizedShortcut = shortcut.startsWith('/') ? shortcut.trim() : `/${shortcut.trim()}`;
      const cleanExtra = (Array.isArray(extraBubbles) ? extraBubbles : [])
        .map((b) => ({
          text: String(b?.text || '').trim().slice(0, 2000),
          mediaUrl: b?.mediaUrl ? String(b.mediaUrl).trim() : null,
        }))
        .filter((b) => b.text || b.mediaUrl)
        .slice(0, 4);
      const cleanQrButtons = (Array.isArray(lineQuickReplies) ? lineQuickReplies : [])
        .map((btn) => (typeof btn === 'string' ? btn.trim() : String(btn?.label || btn?.text || '').trim()))
        .filter(Boolean)
        .slice(0, 13);

      await pool.query(
        `UPDATE quick_replies
         SET channel_id = $1, shortcut = $2, title = $3, content_text = $4, media_url = $5,
             extra_bubbles_json = $6, line_quick_replies_json = $7
         WHERE id = $8`,
        [
          channelId || null,
          normalizedShortcut,
          title.trim(),
          String(contentText || '').trim(),
          mediaUrl || null,
          JSON.stringify(cleanExtra),
          JSON.stringify(cleanQrButtons),
          id,
        ]
      );
      const res = await pool.query(
        `SELECT qr.id, qr.workspace_id, qr.channel_id, qr.shortcut, qr.title, qr.content_text, qr.media_url,
                qr.extra_bubbles_json, qr.line_quick_replies_json, ch.shop_code, ch.platform
         FROM quick_replies qr
         LEFT JOIN channels ch ON ch.id = qr.channel_id
         WHERE qr.id = $1`,
        [id]
      );
      const row = res.rows[0];
      return row
        ? { ...row, extra_bubbles: safeJsonParse(row.extra_bubbles_json, []), line_quick_replies: safeJsonParse(row.line_quick_replies_json, []) }
        : null;
    },

    async deleteQuickReply(id, { workspaceId = null } = {}) {
      const res = workspaceId
        ? await pool.query('DELETE FROM quick_replies WHERE id = $1 AND workspace_id = $2', [id, workspaceId])
        : await pool.query('DELETE FROM quick_replies WHERE id = $1', [id]);
      return (res.rowCount || 0) > 0;
    },

    async listCustomStickers(workspaceId = 'ws_default') {
      const res = await pool.query(
        'SELECT * FROM custom_stickers WHERE workspace_id = $1 ORDER BY created_at DESC',
        [workspaceId]
      );
      return res.rows;
    },

    async createCustomSticker({ workspaceId = 'ws_default', label = '', mediaUrl }) {
      const id = `stk_${crypto.randomBytes(5).toString('hex')}`;
      const nowIso = new Date().toISOString();
      await pool.query(
        'INSERT INTO custom_stickers (id, workspace_id, label, media_url, created_at) VALUES ($1, $2, $3, $4, $5)',
        [id, workspaceId, String(label || '').trim(), mediaUrl, nowIso]
      );
      const res = await pool.query('SELECT * FROM custom_stickers WHERE id = $1', [id]);
      return res.rows[0] || null;
    },

    async deleteCustomSticker(id, { workspaceId = null } = {}) {
      const res = workspaceId
        ? await pool.query('DELETE FROM custom_stickers WHERE id = $1 AND workspace_id = $2', [id, workspaceId])
        : await pool.query('DELETE FROM custom_stickers WHERE id = $1', [id]);
      return (res.rowCount || 0) > 0;
    },

    async listChannelsWithStats(allowedChannelIds = null, workspaceId = null) {
      if (Array.isArray(allowedChannelIds) && allowedChannelIds.length === 0) {
        return [];
      }
      const where = [];
      const params = [];
      const nextParam = (val) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (workspaceId) {
        where.push(`c.workspace_id = ${nextParam(workspaceId)}`);
      }
      if (Array.isArray(allowedChannelIds)) {
        const placeholders = allowedChannelIds.map((cid) => nextParam(cid)).join(',');
        where.push(`c.id IN (${placeholders})`);
      }
      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';

      const res = await pool.query(
        `SELECT
          c.id,
          c.workspace_id,
          c.shop_code,
          c.name,
          c.platform,
          c.external_channel_id,
          c.access_token_enc,
          c.webhook_path_key,
          c.theme_color,
          c.is_active,
          c.created_at,
          COALESCE(SUM(CASE WHEN conv.status != 'resolved' THEN conv.unread_count ELSE 0 END), 0)::int AS unread_count,
          COUNT(CASE WHEN conv.status != 'resolved' THEN 1 END)::int AS open_conversations,
          COUNT(conv.id)::int AS total_conversations
         FROM channels c
         LEFT JOIN conversations conv ON conv.channel_id = c.id
         ${whereClause}
         GROUP BY c.id
         ORDER BY c.platform DESC, c.shop_code ASC`,
        params
      );

      return res.rows.map((row) => {
        let hasRealToken = false;
        try {
          const dec = decryptSecret(row.access_token_enc, encryptionKey);
          hasRealToken = Boolean(dec && !dec.startsWith('mock_'));
        } catch {
          hasRealToken = false;
        }
        const { access_token_enc: _hidden, ...safeRow } = row;
        return {
          ...safeRow,
          unread_count: Number(row.unread_count || 0),
          open_conversations: Number(row.open_conversations || 0),
          total_conversations: Number(row.total_conversations || 0),
          is_active: Boolean(row.is_active),
          has_real_token: hasRealToken,
          webhook_url: row.platform === 'line' ? `/webhooks/line/${row.webhook_path_key}` : '/webhooks/facebook',
        };
      });
    },

    async getChannelById(id) {
      const res = await pool.query('SELECT * FROM channels WHERE id = $1', [id]);
      return res.rows[0] || null;
    },

    async getChannelByWebhookKey(platform, webhookKey) {
      const res = await pool.query(
        'SELECT * FROM channels WHERE platform = $1 AND webhook_path_key = $2',
        [platform, webhookKey]
      );
      return res.rows[0] || null;
    },

    async getChannelByExternalId(platform, externalChannelId) {
      const res = await pool.query(
        'SELECT * FROM channels WHERE platform = $1 AND external_channel_id = $2',
        [platform, String(externalChannelId)]
      );
      return res.rows[0] || null;
    },

    async createChannel({ workspaceId = 'ws_default', shopCode, name, platform, externalChannelId, accessToken, channelSecret, themeColor = null }) {
      const ws = await this.getWorkspaceById(workspaceId);
      if (ws) {
        const cntRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM channels WHERE workspace_id = $1', [workspaceId]);
        const currentCount = Number(cntRes.rows[0]?.cnt || 0);
        if (currentCount >= ws.max_channels) {
          const err = new Error(`จำนวนร้านค้าครบโควตาของแพ็กเกจแล้ว (${currentCount}/${ws.max_channels} ร้าน) กรุณาอัปเกรดแพ็กเกจ`);
          err.statusCode = 403;
          throw err;
        }
      }

      const id = `ch_${platform}_${shopCode}_${crypto.randomBytes(3).toString('hex')}`;
      const baseKey = String(shopCode).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'shop';
      const takenRes = await pool.query('SELECT id FROM channels WHERE webhook_path_key = $1', [baseKey]);
      const webhookPathKey = takenRes.rows.length > 0 ? `${baseKey}_${crypto.randomBytes(2).toString('hex')}` : baseKey;

      const accessTokenEnc = encryptSecret(accessToken || `mock_${platform}_token_${shopCode}`, encryptionKey);
      const channelSecretEnc = channelSecret ? encryptSecret(channelSecret, encryptionKey) : null;
      const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(themeColor || '').trim())
        ? String(themeColor).trim().toLowerCase()
        : null;

      await pool.query(
        `INSERT INTO channels (id, workspace_id, shop_code, name, platform, external_channel_id, access_token_enc, channel_secret_enc, webhook_path_key, theme_color, is_active, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11)`,
        [id, workspaceId, shopCode.trim(), name.trim(), platform, String(externalChannelId).trim(), accessTokenEnc, channelSecretEnc, webhookPathKey, cleanColor, new Date().toISOString()]
      );

      const list = await this.listChannelsWithStats(null, workspaceId);
      return list.find((c) => c.id === id) || null;
    },

    async updateChannel(id, { name, externalChannelId, accessToken, channelSecret, isActive, themeColor }, { workspaceId = null } = {}) {
      const existing = await this.getChannelById(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขร้านค้านอกองค์กร');
        err.statusCode = 403;
        throw err;
      }

      if (typeof name === 'string' && name.trim()) {
        await pool.query('UPDATE channels SET name = $1 WHERE id = $2', [name.trim(), id]);
      }
      if (externalChannelId) {
        await pool.query('UPDATE channels SET external_channel_id = $1 WHERE id = $2', [
          String(externalChannelId).trim(),
          id,
        ]);
      }
      if (typeof accessToken === 'string' && accessToken.trim()) {
        await pool.query('UPDATE channels SET access_token_enc = $1 WHERE id = $2', [
          encryptSecret(accessToken.trim(), encryptionKey),
          id,
        ]);
      }
      if (typeof channelSecret === 'string' && channelSecret.trim()) {
        await pool.query('UPDATE channels SET channel_secret_enc = $1 WHERE id = $2', [
          encryptSecret(channelSecret.trim(), encryptionKey),
          id,
        ]);
      }
      if (typeof isActive === 'boolean') {
        await pool.query('UPDATE channels SET is_active = $1 WHERE id = $2', [isActive ? 1 : 0, id]);
      }
      if (themeColor !== undefined) {
        const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(themeColor || '').trim())
          ? String(themeColor).trim().toLowerCase()
          : null;
        await pool.query('UPDATE channels SET theme_color = $1 WHERE id = $2', [cleanColor, id]);
      }
      const list = await this.listChannelsWithStats(null, existing.workspace_id);
      return list.find((c) => c.id === id) || null;
    },

    async deleteChannel(id, { workspaceId = null } = {}) {
      const existing = await this.getChannelById(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบร้านค้านอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const res = await pool.query('DELETE FROM channels WHERE id = $1', [id]);
      return (res.rowCount || 0) > 0
        ? { deleted: true, id, workspaceId: existing.workspace_id, name: existing.name }
        : null;
    },

    async findCustomer(channelId, externalUserId) {
      const res = await pool.query(
        'SELECT * FROM customers WHERE channel_id = $1 AND external_user_id = $2',
        [channelId, String(externalUserId)]
      );
      return res.rows[0] ? normalizeCustomer(res.rows[0]) : null;
    },

    async upsertCustomer({ channelId, externalUserId, displayName, avatarUrl = null }) {
      const extId = String(externalUserId);
      const id = `cust_${crypto.randomBytes(6).toString('hex')}`;
      const fallbackName = displayName || `ลูกค้า ${extId.slice(-6)}`;
      const res = await pool.query(
        `INSERT INTO customers (id, channel_id, external_user_id, display_name, avatar_url, tags, notes, created_at)
         VALUES ($1, $2, $3, $4, $5, '[]', '', $6)
         ON CONFLICT (channel_id, external_user_id) DO UPDATE SET
           display_name = CASE
             WHEN $7::text IS NOT NULL AND $7::text != '' AND customers.display_name LIKE 'ลูกค้า %' THEN $7::text
             ELSE customers.display_name
           END,
           avatar_url = CASE
             WHEN $5::text IS NOT NULL AND $5::text != '' AND (customers.avatar_url IS NULL OR customers.avatar_url = '') THEN $5::text
             ELSE customers.avatar_url
           END
         RETURNING *`,
        [id, channelId, extId, fallbackName, avatarUrl || null, new Date().toISOString(), displayName || null]
      );
      return normalizeCustomer(res.rows[0]);
    },

    async findOrCreateConversation({ channelId, customerId, preview, timestampIso, replyToken, replyExpiresAt }) {
      const res = await pool.query(
        'SELECT * FROM conversations WHERE channel_id = $1 AND customer_id = $2 ORDER BY last_message_at DESC LIMIT 1',
        [channelId, customerId]
      );
      const conv = res.rows[0];

      if (!conv) {
        const id = `conv_${crypto.randomBytes(6).toString('hex')}`;
        await pool.query(
          `INSERT INTO conversations (
            id, channel_id, customer_id, status, unread_count,
            last_message_preview, last_message_at, last_customer_msg_at,
            line_reply_token, line_reply_expires_at, created_at
          ) VALUES ($1, $2, $3, 'open', 1, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            channelId,
            customerId,
            preview,
            timestampIso,
            timestampIso,
            replyToken || null,
            replyExpiresAt || null,
            new Date().toISOString(),
          ]
        );
        return this.getConversationSummaryById(id);
      }

      await pool.query(
        `UPDATE conversations
         SET
           status = CASE WHEN status = 'resolved' THEN 'open' ELSE status END,
           is_replied = 0,
           unread_count = unread_count + 1,
           last_message_preview = $1,
           last_message_at = $2,
           last_customer_msg_at = $3,
           line_reply_token = COALESCE($4, line_reply_token),
           line_reply_expires_at = COALESCE($5, line_reply_expires_at)
         WHERE id = $6`,
        [preview, timestampIso, timestampIso, replyToken || null, replyExpiresAt || null, conv.id]
      );
      return this.getConversationSummaryById(conv.id);
    },

    async findMessageByPlatformId(channelId, platformMessageId) {
      if (!platformMessageId) return null;
      const res = await pool.query(
        'SELECT * FROM messages WHERE channel_id = $1 AND platform_message_id = $2',
        [channelId, String(platformMessageId)]
      );
      return res.rows[0] || null;
    },

    async getMessageById(messageId) {
      if (!messageId) return null;
      const res = await pool.query('SELECT * FROM messages WHERE id = $1', [messageId]);
      return res.rows[0] || null;
    },

    async updateMessageMedia(messageId, { mediaUrl, messageType = null } = {}) {
      if (!messageId || !mediaUrl) return null;
      if (messageType) {
        await pool.query('UPDATE messages SET media_url = $1, message_type = $2 WHERE id = $3', [
          mediaUrl,
          messageType,
          messageId,
        ]);
      } else {
        await pool.query('UPDATE messages SET media_url = $1 WHERE id = $2', [mediaUrl, messageId]);
      }
      const res = await pool.query('SELECT * FROM messages WHERE id = $1', [messageId]);
      return res.rows[0] || null;
    },

    async insertMessage({
      conversationId,
      channelId,
      platformMessageId = null,
      senderType,
      senderAgentId = null,
      messageType = 'text',
      contentText = '',
      mediaUrl = null,
      deliveryStatus = 'sent',
      deliveryMethod = null,
      rawPayload = null,
      createdAt = new Date().toISOString(),
    }) {
      const id = `msg_${crypto.randomBytes(6).toString('hex')}`;
      try {
        await pool.query(
          `INSERT INTO messages (
            id, conversation_id, channel_id, platform_message_id,
            sender_type, sender_agent_id, message_type, content_text,
            media_url, delivery_status, delivery_method, raw_payload, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            id,
            conversationId,
            channelId,
            platformMessageId ? String(platformMessageId) : null,
            senderType,
            senderAgentId,
            messageType,
            contentText,
            mediaUrl,
            deliveryStatus,
            deliveryMethod,
            rawPayload ? JSON.stringify(rawPayload) : null,
            createdAt,
          ]
        );
      } catch (err) {
        if (err?.code === '23505' && platformMessageId) {
          const dup = await this.findMessageByPlatformId(channelId, platformMessageId);
          if (dup) return dup;
        }
        throw err;
      }
      const res = await pool.query('SELECT * FROM messages WHERE id = $1', [id]);
      return res.rows[0] || null;
    },

    async updateConversationAfterAgentReply({ conversationId, preview, timestampIso, clearReplyToken = false }) {
      if (clearReplyToken) {
        await pool.query(
          `UPDATE conversations
           SET last_message_preview = $1, last_message_at = $2, unread_count = 0,
               is_replied = 1, last_replied_at = $3,
               line_reply_token = NULL, line_reply_expires_at = NULL
           WHERE id = $4`,
          [preview, timestampIso, timestampIso, conversationId]
        );
      } else {
        await pool.query(
          `UPDATE conversations
           SET last_message_preview = $1, last_message_at = $2, unread_count = 0,
               is_replied = 1, last_replied_at = $3
           WHERE id = $4`,
          [preview, timestampIso, timestampIso, conversationId]
        );
      }
      return this.getConversationSummaryById(conversationId);
    },

    async markConversationRead(conversationId, agentId = null) {
      const nowIso = new Date().toISOString();
      if (agentId) {
        await pool.query(
          'UPDATE conversations SET unread_count = 0, last_read_by_agent_id = $1, last_read_at = $2 WHERE id = $3',
          [agentId, nowIso, conversationId]
        );
      } else {
        await pool.query('UPDATE conversations SET unread_count = 0, last_read_at = $1 WHERE id = $2', [
          nowIso,
          conversationId,
        ]);
      }
      return this.getConversationSummaryById(conversationId);
    },

    async markAgentMessagesReadByCustomer({ conversationId, upToIso }) {
      if (!conversationId || !upToIso) return 0;
      const res = await pool.query(
        `UPDATE messages
         SET delivery_status = 'read'
         WHERE conversation_id = $1
           AND sender_type = 'agent'
           AND delivery_status != 'read'
           AND created_at <= $2`,
        [conversationId, upToIso]
      );
      return Number(res.rowCount || 0);
    },

    async findLatestConversationByCustomerExternalId(channelId, externalUserId) {
      const res = await pool.query(
        `SELECT conv.id
         FROM conversations conv
         JOIN customers cust ON cust.id = conv.customer_id
         WHERE conv.channel_id = $1 AND cust.external_user_id = $2
         ORDER BY conv.last_message_at DESC
         LIMIT 1`,
        [channelId, String(externalUserId)]
      );
      return res.rows[0] ? this.getConversationSummaryById(res.rows[0].id) : null;
    },

    async updateConversationMeta(
      conversationId,
      { status, assignedAgentId, tags, notes, isReplied, customerName, customerUsername, customerPhone, customerBank, customerTier, agentId = null }
    ) {
      const convRes = await pool.query('SELECT * FROM conversations WHERE id = $1', [conversationId]);
      const conv = convRes.rows[0];
      if (!conv) return null;

      if (status && ['open', 'pending', 'resolved'].includes(status)) {
        await pool.query('UPDATE conversations SET status = $1 WHERE id = $2', [status, conversationId]);
      }
      if (typeof isReplied === 'boolean') {
        const nowIso = new Date().toISOString();
        if (isReplied) {
          await pool.query(
            `UPDATE conversations
             SET is_replied = 1,
                 unread_count = 0,
                 last_replied_at = $1,
                 last_read_by_agent_id = COALESCE($2, last_read_by_agent_id),
                 last_read_at = $1
             WHERE id = $3`,
            [nowIso, agentId, conversationId]
          );
        } else {
          await pool.query('UPDATE conversations SET is_replied = 0 WHERE id = $1', [conversationId]);
        }
      }
      if (assignedAgentId !== undefined) {
        await pool.query('UPDATE conversations SET assigned_agent_id = $1 WHERE id = $2', [
          assignedAgentId || null,
          conversationId,
        ]);
      }
      if (Array.isArray(tags)) {
        await pool.query('UPDATE customers SET tags = $1 WHERE id = $2', [
          JSON.stringify(tags),
          conv.customer_id,
        ]);
      }
      if (typeof notes === 'string') {
        await pool.query('UPDATE customers SET notes = $1 WHERE id = $2', [notes, conv.customer_id]);
      }
      if (typeof customerName === 'string' && customerName.trim()) {
        await pool.query('UPDATE customers SET display_name = $1 WHERE id = $2', [
          customerName.trim().slice(0, 120),
          conv.customer_id,
        ]);
      }
      if (typeof customerUsername === 'string') {
        await pool.query('UPDATE customers SET crm_username = $1 WHERE id = $2', [
          customerUsername.trim().slice(0, 120),
          conv.customer_id,
        ]);
      }
      if (typeof customerPhone === 'string') {
        await pool.query('UPDATE customers SET crm_phone = $1 WHERE id = $2', [
          customerPhone.trim().slice(0, 40),
          conv.customer_id,
        ]);
      }
      if (typeof customerBank === 'string') {
        await pool.query('UPDATE customers SET crm_bank = $1 WHERE id = $2', [
          customerBank.trim().slice(0, 160),
          conv.customer_id,
        ]);
      }
      if (typeof customerTier === 'string' && ['normal', 'vip', 'watchlist', 'blacklist'].includes(customerTier)) {
        await pool.query('UPDATE customers SET crm_tier = $1 WHERE id = $2', [customerTier, conv.customer_id]);
      }
      return this.getConversationSummaryById(conversationId);
    },

    async listConversations({ platform, channelId, status, box, q, searchScope = 'all', allowedChannelIds = null, workspaceId = null } = {}) {
      if (Array.isArray(allowedChannelIds) && allowedChannelIds.length === 0) return [];
      const where = [];
      const params = [];
      const cleanQ = String(q || '').trim();
      const scope = ['customer', 'agent'].includes(searchScope) ? searchScope : 'all';
      const nextParam = (val) => {
        params.push(val);
        return `$${params.length}`;
      };

      if (workspaceId) {
        where.push(`ch.workspace_id = ${nextParam(workspaceId)}`);
      }
      if (Array.isArray(allowedChannelIds)) {
        const ph = allowedChannelIds.map((cid) => nextParam(cid)).join(',');
        where.push(`conv.channel_id IN (${ph})`);
      }
      if (platform && platform !== 'all') {
        where.push(`ch.platform = ${nextParam(platform)}`);
      }
      if (channelId && channelId !== 'all') {
        where.push(`conv.channel_id = ${nextParam(channelId)}`);
      }
      if (box && box !== 'all') {
        if (box === 'unreplied') {
          where.push("conv.status = 'open' AND conv.is_replied = 0");
        } else if (box === 'pending') {
          where.push("conv.status = 'pending'");
        } else if (box === 'replied') {
          where.push("conv.status = 'open' AND conv.is_replied = 1");
        } else if (box === 'resolved') {
          where.push("conv.status = 'resolved'");
        }
      } else if (status && status !== 'all') {
        where.push(`conv.status = ${nextParam(status)}`);
      }
      if (cleanQ) {
        const like = `%${cleanQ}%`;
        const p = nextParam(like);
        if (scope === 'customer') {
          where.push(`EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.sender_type = 'customer' AND m.content_text ILIKE ${p})`);
        } else if (scope === 'agent') {
          where.push(`EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.sender_type = 'agent' AND m.content_text ILIKE ${p})`);
        } else {
          where.push(`(cust.display_name ILIKE ${p} OR cust.crm_username ILIKE ${p} OR cust.crm_phone ILIKE ${p} OR cust.crm_bank ILIKE ${p} OR cust.notes ILIKE ${p} OR cust.tags ILIKE ${p} OR conv.last_message_preview ILIKE ${p} OR ch.shop_code ILIKE ${p} OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.content_text ILIKE ${p}))`);
        }
      }

      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const res = await pool.query(
        `SELECT
          conv.*,
          ch.workspace_id,
          ch.shop_code,
          ch.name AS channel_name,
          ch.platform,
          ch.theme_color AS channel_theme_color,
          ch.external_channel_id,
          cust.display_name AS customer_name,
          cust.external_user_id AS customer_external_id,
          cust.crm_username AS customer_username,
          cust.crm_phone AS customer_phone,
          cust.crm_bank AS customer_bank,
          cust.crm_tier AS customer_tier,
          cust.tags AS customer_tags,
          cust.notes AS customer_notes,
          ag.display_name AS assigned_agent_name,
          ag.avatar_color AS assigned_agent_color,
          rag.display_name AS last_read_by_agent_name
         FROM conversations conv
         JOIN channels ch ON ch.id = conv.channel_id
         JOIN customers cust ON cust.id = conv.customer_id
         LEFT JOIN agents ag ON ag.id = conv.assigned_agent_id
         LEFT JOIN agents rag ON rag.id = conv.last_read_by_agent_id
         ${whereClause}
         ORDER BY conv.last_message_at DESC
         LIMIT 100`,
        params
      );
      const summaries = res.rows.map(formatConversationSummary);
      if (cleanQ && summaries.length > 0) {
        const convIds = summaries.map((c) => c.id);
        const senderClause = scope === 'customer'
          ? "AND m.sender_type = 'customer'"
          : scope === 'agent'
            ? "AND m.sender_type = 'agent'"
            : '';
        const matchRes = await pool.query(
          `SELECT
            m.id,
            m.conversation_id,
            m.sender_type,
            m.content_text,
            m.created_at,
            ag.display_name AS sender_agent_name
           FROM messages m
           LEFT JOIN agents ag ON ag.id = m.sender_agent_id
           WHERE m.conversation_id = ANY($1::text[])
             ${senderClause}
             AND m.content_text ILIKE $2
           ORDER BY m.created_at DESC`,
          [convIds, `%${cleanQ}%`]
        );
        const matchByConv = new Map();
        const countByConv = new Map();
        for (const mr of matchRes.rows) {
          countByConv.set(mr.conversation_id, (countByConv.get(mr.conversation_id) || 0) + 1);
          if (!matchByConv.has(mr.conversation_id)) {
            matchByConv.set(mr.conversation_id, {
              id: mr.id,
              sender_type: mr.sender_type,
              sender_agent_name: mr.sender_agent_name || null,
              content_text: mr.content_text || '',
              created_at: mr.created_at,
            });
          }
        }
        for (const s of summaries) {
          s.matched_message = matchByConv.get(s.id) || null;
          s.matched_message_count = countByConv.get(s.id) || 0;
        }
      }
      return summaries;
    },

    async getConversationCounts({ platform, channelId, q, searchScope = 'all', allowedChannelIds = null, workspaceId = null } = {}) {
      if (Array.isArray(allowedChannelIds) && allowedChannelIds.length === 0) {
        return { all: 0, unreplied: 0, pending: 0, replied: 0, resolved: 0 };
      }
      const where = [];
      const params = [];
      const cleanQ = String(q || '').trim();
      const scope = ['customer', 'agent'].includes(searchScope) ? searchScope : 'all';
      const nextParam = (val) => {
        params.push(val);
        return `$${params.length}`;
      };

      if (workspaceId) {
        where.push(`ch.workspace_id = ${nextParam(workspaceId)}`);
      }
      if (Array.isArray(allowedChannelIds)) {
        const ph = allowedChannelIds.map((cid) => nextParam(cid)).join(',');
        where.push(`conv.channel_id IN (${ph})`);
      }
      if (platform && platform !== 'all') {
        where.push(`ch.platform = ${nextParam(platform)}`);
      }
      if (channelId && channelId !== 'all') {
        where.push(`conv.channel_id = ${nextParam(channelId)}`);
      }
      if (cleanQ) {
        const like = `%${cleanQ}%`;
        const p = nextParam(like);
        if (scope === 'customer') {
          where.push(`EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.sender_type = 'customer' AND m.content_text ILIKE ${p})`);
        } else if (scope === 'agent') {
          where.push(`EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.sender_type = 'agent' AND m.content_text ILIKE ${p})`);
        } else {
          where.push(`(cust.display_name ILIKE ${p} OR cust.crm_username ILIKE ${p} OR cust.crm_phone ILIKE ${p} OR cust.crm_bank ILIKE ${p} OR cust.notes ILIKE ${p} OR cust.tags ILIKE ${p} OR conv.last_message_preview ILIKE ${p} OR ch.shop_code ILIKE ${p} OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.content_text ILIKE ${p}))`);
        }
      }

      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const res = await pool.query(
        `SELECT
          COUNT(*)::int AS total_count,
          COALESCE(SUM(CASE WHEN conv.status = 'open' AND conv.is_replied = 0 THEN 1 ELSE 0 END), 0)::int AS unreplied_count,
          COALESCE(SUM(CASE WHEN conv.status = 'pending' THEN 1 ELSE 0 END), 0)::int AS pending_count,
          COALESCE(SUM(CASE WHEN conv.status = 'open' AND conv.is_replied = 1 THEN 1 ELSE 0 END), 0)::int AS replied_count,
          COALESCE(SUM(CASE WHEN conv.status = 'resolved' THEN 1 ELSE 0 END), 0)::int AS resolved_count
         FROM conversations conv
         JOIN channels ch ON ch.id = conv.channel_id
         JOIN customers cust ON cust.id = conv.customer_id
         ${whereClause}`,
        params
      );
      const row = res.rows[0];
      return {
        all: Number(row?.total_count || 0),
        unreplied: Number(row?.unreplied_count || 0),
        pending: Number(row?.pending_count || 0),
        replied: Number(row?.replied_count || 0),
        resolved: Number(row?.resolved_count || 0),
      };
    },

    async getConversationSummaryById(id) {
      const res = await pool.query(
        `SELECT
          conv.*,
          ch.workspace_id,
          ch.shop_code,
          ch.name AS channel_name,
          ch.platform,
          ch.theme_color AS channel_theme_color,
          ch.external_channel_id,
          cust.display_name AS customer_name,
          cust.external_user_id AS customer_external_id,
          cust.crm_username AS customer_username,
          cust.crm_phone AS customer_phone,
          cust.crm_bank AS customer_bank,
          cust.crm_tier AS customer_tier,
          cust.tags AS customer_tags,
          cust.notes AS customer_notes,
          ag.display_name AS assigned_agent_name,
          ag.avatar_color AS assigned_agent_color,
          rag.display_name AS last_read_by_agent_name
         FROM conversations conv
         JOIN channels ch ON ch.id = conv.channel_id
         JOIN customers cust ON cust.id = conv.customer_id
         LEFT JOIN agents ag ON ag.id = conv.assigned_agent_id
         LEFT JOIN agents rag ON rag.id = conv.last_read_by_agent_id
         WHERE conv.id = $1`,
        [id]
      );
      return res.rows[0] ? formatConversationSummary(res.rows[0]) : null;
    },

    async listCrmCustomers({ workspaceId = null, allowedChannelIds = null, q = '', tier = 'all', channelId = 'all', limit = 150 } = {}) {
      if (Array.isArray(allowedChannelIds) && allowedChannelIds.length === 0) return [];
      const where = [];
      const params = [];
      const nextParam = (val) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (workspaceId) {
        where.push(`ch.workspace_id = ${nextParam(workspaceId)}`);
      }
      if (Array.isArray(allowedChannelIds)) {
        const ph = allowedChannelIds.map((cid) => nextParam(cid)).join(',');
        where.push(`conv.channel_id IN (${ph})`);
      }
      if (channelId && channelId !== 'all') {
        where.push(`conv.channel_id = ${nextParam(channelId)}`);
      }
      if (tier && tier !== 'all') {
        where.push(`cust.crm_tier = ${nextParam(tier)}`);
      }
      if (q && q.trim()) {
        const p = nextParam(`%${q.trim()}%`);
        where.push(`(cust.display_name ILIKE ${p} OR cust.crm_username ILIKE ${p} OR cust.crm_phone ILIKE ${p} OR cust.crm_bank ILIKE ${p} OR cust.tags ILIKE ${p} OR cust.notes ILIKE ${p} OR ch.name ILIKE ${p} OR ch.shop_code ILIKE ${p})`);
      }
      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const limParam = nextParam(Math.max(1, Math.min(300, Number(limit) || 150)));
      const res = await pool.query(
        `SELECT
          conv.id AS conversation_id,
          conv.channel_id,
          conv.status,
          conv.unread_count,
          conv.last_message_preview,
          conv.last_message_at,
          ch.platform,
          ch.shop_code,
          ch.name AS channel_name,
          ch.theme_color AS channel_theme_color,
          cust.id AS customer_id,
          cust.display_name AS customer_name,
          cust.crm_username AS customer_username,
          cust.crm_phone AS customer_phone,
          cust.crm_bank AS customer_bank,
          cust.crm_tier AS customer_tier,
          cust.tags AS customer_tags,
          cust.notes AS customer_notes,
          cust.created_at AS customer_created_at
         FROM conversations conv
         JOIN channels ch ON ch.id = conv.channel_id
         JOIN customers cust ON cust.id = conv.customer_id
         ${whereClause}
         ORDER BY
           CASE cust.crm_tier WHEN 'vip' THEN 1 WHEN 'blacklist' THEN 2 WHEN 'watchlist' THEN 3 ELSE 4 END ASC,
           conv.last_message_at DESC
         LIMIT ${limParam}`,
        params
      );
      return res.rows.map((r) => ({
        ...r,
        customer_username: r.customer_username || '',
        customer_phone: r.customer_phone || '',
        customer_bank: r.customer_bank || '',
        customer_tier: r.customer_tier || 'normal',
        customer_tags: safeJsonParse(r.customer_tags, []),
        customer_notes: r.customer_notes || '',
      }));
    },

    async createAuditLog({ workspaceId = 'ws_default', actor = null, category = 'system', action = 'event', targetType = '', targetId = '', summary = '', details = {} } = {}) {
      const id = `alog_${crypto.randomBytes(6).toString('hex')}`;
      const nowIso = new Date().toISOString();
      await pool.query(
        `INSERT INTO audit_logs (id, workspace_id, actor_id, actor_name, actor_role, category, action, target_type, target_id, summary, details_json, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          id,
          workspaceId || 'ws_default',
          actor?.id || null,
          actor?.display_name || 'System',
          actor?.role_name || actor?.role || '',
          category,
          action,
          targetType,
          String(targetId || ''),
          String(summary || '').slice(0, 400),
          JSON.stringify(details || {}),
          nowIso,
        ]
      );
      return { id, created_at: nowIso };
    },

    async listAuditLogs({ workspaceId = 'ws_default', category = 'all', q = '', limit = 150 } = {}) {
      const where = ['workspace_id = $1'];
      const params = [workspaceId];
      const nextParam = (val) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (category && category !== 'all') {
        where.push(`category = ${nextParam(category)}`);
      }
      if (q && q.trim()) {
        const p = nextParam(`%${q.trim()}%`);
        where.push(`(actor_name ILIKE ${p} OR summary ILIKE ${p} OR action ILIKE ${p} OR target_id ILIKE ${p})`);
      }
      const limParam = nextParam(Math.max(1, Math.min(300, Number(limit) || 150)));
      const res = await pool.query(
        `SELECT *
         FROM audit_logs
         WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC
         LIMIT ${limParam}`,
        params
      );
      return res.rows.map((r) => ({
        ...r,
        details: safeJsonParse(r.details_json, {}),
      }));
    },

    async getConversationMessages(conversationId) {
      const res = await pool.query(
        `SELECT m.*, ag.display_name AS sender_agent_name
         FROM messages m
         LEFT JOIN agents ag ON ag.id = m.sender_agent_id
         WHERE m.conversation_id = $1
         ORDER BY m.created_at ASC`,
        [conversationId]
      );
      return res.rows;
    },

    async logWebhookEvent({ platform, channelId = null, status = 'processed', errorMessage = null, payload }) {
      await pool.query(
        `INSERT INTO webhook_events (platform, channel_id, status, error_message, payload, received_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          platform,
          channelId,
          status,
          errorMessage,
          typeof payload === 'string' ? payload : JSON.stringify(payload),
          new Date().toISOString(),
        ]
      );
    },

    async cleanupOldWebhookEvents(retentionDays = 14) {
      const days = Math.max(1, Number(retentionDays || 14));
      const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();
      const res = await pool.query('DELETE FROM webhook_events WHERE received_at < $1', [cutoffIso]);
      return Number(res.rowCount || 0);
    },

    async listCampaignsWithStats(workspaceId = null) {
      const whereClause = workspaceId ? 'WHERE c.workspace_id = $1' : '';
      const params = workspaceId ? [workspaceId] : [];
      const res = await pool.query(
        `SELECT
          c.*,
          ch.shop_code,
          ch.platform,
          COUNT(v.id)::int AS total_vouchers,
          COALESCE(SUM(CASE WHEN v.status = 'available' THEN 1 ELSE 0 END), 0)::int AS available_vouchers,
          COALESCE(SUM(CASE WHEN v.status = 'claimed' THEN 1 ELSE 0 END), 0)::int AS claimed_vouchers
         FROM campaigns c
         LEFT JOIN channels ch ON ch.id = c.channel_id
         LEFT JOIN vouchers v ON v.campaign_id = c.id
         ${whereClause}
         GROUP BY c.id, ch.shop_code, ch.platform
         ORDER BY c.created_at DESC`,
        params
      );
      return res.rows.map((r) => ({
        ...r,
        is_active: Boolean(r.is_active),
        total_vouchers: Number(r.total_vouchers || 0),
        available_vouchers: Number(r.available_vouchers || 0),
        claimed_vouchers: Number(r.claimed_vouchers || 0),
      }));
    },

    async getCampaignById(id) {
      const res = await pool.query('SELECT * FROM campaigns WHERE id = $1', [id]);
      return res.rows[0] || null;
    },

    async createCampaign({ workspaceId = 'ws_default', name, channelId = null, requiredRules, replyTemplate, minConfidence = 90 }) {
      const id = `camp_${crypto.randomBytes(5).toString('hex')}`;
      await pool.query(
        `INSERT INTO campaigns (id, workspace_id, name, channel_id, required_rules, reply_template, min_confidence, is_active, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8)`,
        [
          id,
          workspaceId,
          name.trim(),
          channelId || null,
          requiredRules.trim(),
          replyTemplate.trim(),
          Math.max(50, Math.min(100, Number(minConfidence || 90))),
          new Date().toISOString(),
        ]
      );
      const list = await this.listCampaignsWithStats(workspaceId);
      return list.find((c) => c.id === id) || null;
    },

    async importVouchers(campaignId, rows) {
      let inserted = 0;
      let skipped = 0;
      const nowIso = new Date().toISOString();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const r of rows) {
          const code = String(r.code || '').trim();
          if (!code) continue;
          const res = await client.query(
            `INSERT INTO vouchers (id, campaign_id, code, reward_value, expires_at, status, created_at)
             VALUES ($1, $2, $3, $4, $5, 'available', $6)
             ON CONFLICT (campaign_id, code) DO NOTHING`,
            [
              `vch_${crypto.randomBytes(6).toString('hex')}`,
              campaignId,
              code,
              String(r.rewardValue || ''),
              String(r.expiresAt || ''),
              nowIso,
            ]
          );
          if ((res.rowCount || 0) > 0) inserted += 1;
          else skipped += 1;
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return { inserted, skipped };
    },

    async listVouchers(campaignId) {
      const res = await pool.query(
        `SELECT
          v.*,
          cust.display_name AS customer_name,
          ch.platform,
          ch.shop_code,
          ag.display_name AS agent_name,
          sub.ai_confidence,
          sub.extracted_fb_name
         FROM vouchers v
         LEFT JOIN customers cust ON cust.id = v.claimed_by_customer_id
         LEFT JOIN conversations conv ON conv.id = v.claimed_conversation_id
         LEFT JOIN channels ch ON ch.id = conv.channel_id
         LEFT JOIN agents ag ON ag.id = v.claimed_by_agent_id
         LEFT JOIN campaign_submissions sub ON sub.id = v.claimed_submission_id
         WHERE v.campaign_id = $1
         ORDER BY (v.status = 'claimed') DESC, v.claimed_at DESC NULLS LAST, v.created_at ASC, v.id ASC`,
        [campaignId]
      );
      return res.rows;
    },

    async findCustomerClaimInCampaign(campaignId, customerId) {
      const res = await pool.query(
        `SELECT v.id, v.code, v.reward_value, v.claimed_at
         FROM vouchers v
         WHERE v.campaign_id = $1 AND v.claimed_by_customer_id = $2 AND v.status = 'claimed'
         LIMIT 1`,
        [campaignId, customerId]
      );
      return res.rows[0] || null;
    },

    async findDuplicateSubmissionImages(campaignId, hashes, excludeCustomerId) {
      if (!Array.isArray(hashes) || hashes.length === 0) return [];
      const hashSet = new Set(hashes);
      const res = await pool.query(
        `SELECT s.id, s.customer_id, s.conversation_id, s.image_hashes, s.status,
                cust.display_name AS customer_name, ch.platform, ch.shop_code
         FROM campaign_submissions s
         JOIN customers cust ON cust.id = s.customer_id
         JOIN channels ch ON ch.id = s.channel_id
         WHERE s.campaign_id = $1 AND s.customer_id != $2 AND s.status != 'rejected'`,
        [campaignId, excludeCustomerId]
      );
      const matches = [];
      for (const row of res.rows) {
        const storedHashes = safeJsonParse(row.image_hashes, []);
        if (storedHashes.some((h) => hashSet.has(h))) {
          matches.push(row);
        }
      }
      return matches;
    },

    async findDuplicateFbNameClaim(campaignId, fbName, excludeCustomerId) {
      if (!fbName || !String(fbName).trim()) return null;
      const res = await pool.query(
        `SELECT s.id, s.voucher_code, ch.shop_code, ch.platform, cust.display_name AS customer_name
         FROM campaign_submissions s
         JOIN channels ch ON ch.id = s.channel_id
         JOIN customers cust ON cust.id = s.customer_id
         WHERE s.campaign_id = $1
           AND s.status = 'approved'
           AND s.customer_id != $2
           AND LOWER(TRIM(s.extracted_fb_name)) = LOWER(TRIM($3))
         LIMIT 1`,
        [campaignId, excludeCustomerId, String(fbName)]
      );
      return res.rows[0] || null;
    },

    async createSubmission({
      campaignId,
      conversationId,
      customerId,
      channelId,
      imageUrls,
      imageHashes,
      extractedFbName = null,
      aiConfidence,
      aiVerdict,
      aiProvider,
      aiSummary,
      aiChecklist,
      fraudFlags,
    }) {
      const id = `sub_${crypto.randomBytes(6).toString('hex')}`;
      const nowIso = new Date().toISOString();
      await pool.query(
        `INSERT INTO campaign_submissions (
          id, campaign_id, conversation_id, customer_id, channel_id,
          image_urls, image_hashes, extracted_fb_name,
          ai_confidence, ai_verdict, ai_provider, ai_summary,
          ai_checklist, fraud_flags, status, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'pending', $15)`,
        [
          id,
          campaignId,
          conversationId,
          customerId,
          channelId,
          JSON.stringify(imageUrls || []),
          JSON.stringify(imageHashes || []),
          extractedFbName || null,
          Number(aiConfidence || 0),
          aiVerdict,
          aiProvider || 'mock',
          aiSummary || '',
          JSON.stringify(aiChecklist || []),
          JSON.stringify(fraudFlags || []),
          nowIso,
        ]
      );
      return this.getSubmissionById(id);
    },

    async getSubmissionById(id) {
      const res = await pool.query(
        `SELECT s.*, c.name AS campaign_name, c.min_confidence, c.reply_template, ag.display_name AS reviewed_by_agent_name
         FROM campaign_submissions s
         JOIN campaigns c ON c.id = s.campaign_id
         LEFT JOIN agents ag ON ag.id = s.reviewed_by_agent_id
         WHERE s.id = $1`,
        [id]
      );
      return res.rows[0] ? formatSubmission(res.rows[0]) : null;
    },

    async listConversationSubmissions(conversationId) {
      const res = await pool.query(
        `SELECT s.*, c.name AS campaign_name, c.min_confidence, c.reply_template, ag.display_name AS reviewed_by_agent_name
         FROM campaign_submissions s
         JOIN campaigns c ON c.id = s.campaign_id
         LEFT JOIN agents ag ON ag.id = s.reviewed_by_agent_id
         WHERE s.conversation_id = $1
         ORDER BY s.created_at DESC
         LIMIT 20`,
        [conversationId]
      );
      return res.rows.map(formatSubmission);
    },

    async claimVoucherAtomic({ submissionId, agentId, allowOverride = false }) {
      const nowIso = new Date().toISOString();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const subRes = await client.query(
          `SELECT s.*, c.min_confidence, c.reply_template
           FROM campaign_submissions s
           JOIN campaigns c ON c.id = s.campaign_id
           WHERE s.id = $1
           FOR UPDATE OF s`,
          [submissionId]
        );
        const subRow = subRes.rows[0];
        if (!subRow) {
          const err = new Error('ไม่พบรายการตรวจหลักฐานนี้');
          err.statusCode = 404;
          throw err;
        }
        if (subRow.status === 'approved' && subRow.voucher_code) {
          const err = new Error(`รายการนี้ได้อนุมัติและแจกโค้ดไปแล้ว (${subRow.voucher_code})`);
          err.statusCode = 409;
          throw err;
        }

        const fraudFlags = safeJsonParse(subRow.fraud_flags, []);
        if (fraudFlags.length > 0) {
          const err = new Error('ไม่สามารถแจกโค้ดได้ เนื่องจากพบความเสี่ยง Fraud / รูปซ้ำ / รับสิทธิ์ซ้ำ');
          err.statusCode = 422;
          throw err;
        }

        const minConf = Number(subRow.min_confidence || 90);
        if (!allowOverride && (subRow.ai_verdict !== 'pass' || Number(subRow.ai_confidence) < minConf)) {
          const err = new Error(`คะแนนความน่าเชื่อถือ (${subRow.ai_confidence}%) ต่ำกว่าเกณฑ์ ${minConf}%`);
          err.statusCode = 422;
          throw err;
        }

        const existingClaimRes = await client.query(
          `SELECT code FROM vouchers
           WHERE campaign_id = $1 AND claimed_by_customer_id = $2 AND status = 'claimed'
           LIMIT 1`,
          [subRow.campaign_id, subRow.customer_id]
        );
        if (existingClaimRes.rows[0]) {
          const err = new Error(`ลูกค้ารายนี้เคยรับโค้ดในกิจกรรมนี้ไปแล้ว (${existingClaimRes.rows[0].code})`);
          err.statusCode = 409;
          throw err;
        }

        const nextVoucherRes = await client.query(
          `SELECT id, code, reward_value, expires_at
           FROM vouchers
           WHERE campaign_id = $1 AND status = 'available'
           ORDER BY created_at ASC, id ASC
           LIMIT 1
           FOR UPDATE SKIP LOCKED`,
          [subRow.campaign_id]
        );
        const nextVoucher = nextVoucherRes.rows[0];
        if (!nextVoucher) {
          const err = new Error('โค้ด Gift Voucher ในคลังหมดแล้ว กรุณานำเข้าไฟล์ .xls เพิ่ม');
          err.statusCode = 409;
          throw err;
        }

        const claimRes = await client.query(
          `UPDATE vouchers
           SET status = 'claimed',
               claimed_by_customer_id = $1,
               claimed_conversation_id = $2,
               claimed_submission_id = $3,
               claimed_by_agent_id = $4,
               claimed_at = $5
           WHERE id = $6 AND status = 'available'`,
          [subRow.customer_id, subRow.conversation_id, subRow.id, agentId, nowIso, nextVoucher.id]
        );
        if ((claimRes.rowCount || 0) !== 1) {
          const err = new Error('เกิดการแย่งดึงโค้ดพร้อมกัน กรุณากดใหม่อีกครั้ง');
          err.statusCode = 409;
          throw err;
        }

        await client.query(
          `UPDATE campaign_submissions
           SET status = 'approved',
               voucher_id = $1,
               voucher_code = $2,
               reviewed_by_agent_id = $3,
               reviewed_at = $4
           WHERE id = $5`,
          [nextVoucher.id, nextVoucher.code, agentId, nowIso, subRow.id]
        );

        const custRes = await client.query('SELECT tags FROM customers WHERE id = $1', [subRow.customer_id]);
        const tags = safeJsonParse(custRes.rows[0]?.tags, []);
        if (!tags.includes('รับโค้ดแล้ว')) {
          tags.push('รับโค้ดแล้ว');
          await client.query('UPDATE customers SET tags = $1 WHERE id = $2', [
            JSON.stringify(tags),
            subRow.customer_id,
          ]);
        }

        await client.query('COMMIT');

        return {
          voucher: nextVoucher,
          submission: await this.getSubmissionById(subRow.id),
          replyTemplate: subRow.reply_template,
        };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async rejectSubmission({ submissionId, agentId }) {
      const nowIso = new Date().toISOString();
      const res = await pool.query(
        `UPDATE campaign_submissions
         SET status = 'rejected', reviewed_by_agent_id = $1, reviewed_at = $2
         WHERE id = $3 AND status = 'pending'`,
        [agentId, nowIso, submissionId]
      );
      if ((res.rowCount || 0) === 0) return null;
      return this.getSubmissionById(submissionId);
    },

    async recordChannelEvent({ workspaceId = 'ws_default', channelId, platform = 'line', externalUserId = '', eventType, createdAt = null }) {
      if (!channelId || !['follow', 'unfollow', 'unblock'].includes(eventType)) return null;
      const id = `chev_${crypto.randomBytes(6).toString('hex')}`;
      const ts = createdAt || new Date().toISOString();
      await pool.query(
        `INSERT INTO channel_events (id, workspace_id, channel_id, platform, external_user_id, event_type, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, workspaceId || 'ws_default', channelId, platform, String(externalUserId || ''), eventType, ts]
      );
      return { id, workspace_id: workspaceId, channel_id: channelId, event_type: eventType, created_at: ts };
    },

    // -------------------------------------------------------------------------
    // Dashboards (Tier 0/1/2 Workspace Analytics & KPI)
    // -------------------------------------------------------------------------
    async getWorkspaceDashboard(workspaceId = 'ws_default', { range = '30d', startDate = '', endDate = '', slaTargetMin = 3 } = {}) {
      const {
        range: normalizedRange,
        startIso,
        endIso,
        startDate: resolvedStartDate,
        endDate: resolvedEndDate,
        monthStartIso,
      } = resolveDashboardRange(range, { startDate, endDate });
      const workspace = await this.getWorkspaceById(workspaceId);
      const convCounts = await this.getConversationCounts({ workspaceId });

      const [msgTotalsRes, msgSlaRes, chEventsRes, channelRes, agentRes, voucherRes, subRes] = await Promise.all([
        pool.query(
          `SELECT
            COALESCE(SUM(CASE WHEN m.sender_type = 'customer' THEN 1 ELSE 0 END), 0)::int AS inbound_messages,
            COALESCE(SUM(CASE WHEN m.sender_type = 'agent' THEN 1 ELSE 0 END), 0)::int AS outbound_messages,
            COALESCE(SUM(CASE WHEN m.sender_type = 'customer' AND c.platform = 'line' THEN 1 ELSE 0 END), 0)::int AS line_inbound,
            COALESCE(SUM(CASE WHEN m.sender_type = 'customer' AND c.platform = 'facebook' THEN 1 ELSE 0 END), 0)::int AS fb_inbound
           FROM messages m
           JOIN channels c ON c.id = m.channel_id
           WHERE c.workspace_id = $1 AND m.created_at >= $2 AND m.created_at <= $3`,
          [workspaceId, startIso, endIso]
        ),
        pool.query(
          `SELECT m.conversation_id, m.sender_type, m.sender_agent_id, m.created_at
           FROM messages m
           JOIN channels c ON c.id = m.channel_id
           WHERE c.workspace_id = $1 AND m.created_at >= $2 AND m.created_at <= $3
           ORDER BY m.conversation_id ASC, m.created_at ASC`,
          [workspaceId, startIso, endIso]
        ),
        pool.query(
          `SELECT channel_id, event_type, created_at
           FROM channel_events
           WHERE workspace_id = $1 AND created_at >= $2 AND created_at <= $3`,
          [workspaceId, startIso, endIso]
        ),
        pool.query(
          `SELECT
            c.id,
            c.shop_code,
            c.name,
            c.platform,
            c.is_active,
            (SELECT COUNT(*)::int FROM conversations cv WHERE cv.channel_id = c.id AND cv.status != 'resolved') AS open_conversations,
            (SELECT COALESCE(SUM(CASE WHEN cv.status != 'resolved' THEN cv.unread_count ELSE 0 END), 0)::int FROM conversations cv WHERE cv.channel_id = c.id) AS unread_count,
            (SELECT COUNT(*)::int FROM messages m WHERE m.channel_id = c.id AND m.sender_type = 'customer' AND m.created_at >= $1 AND m.created_at <= $2) AS inbound_count,
            (SELECT COUNT(*)::int FROM messages m WHERE m.channel_id = c.id AND m.sender_type = 'agent' AND m.created_at >= $1 AND m.created_at <= $2) AS outbound_count,
            (SELECT COUNT(*)::int FROM messages m WHERE m.channel_id = c.id AND m.delivery_method = 'line_reply' AND m.created_at >= $3) AS line_reply_month,
            (SELECT COUNT(*)::int FROM messages m WHERE m.channel_id = c.id AND m.delivery_method = 'line_push' AND m.created_at >= $3) AS line_push_month,
            (SELECT COUNT(*)::int FROM messages m WHERE m.channel_id = c.id AND m.delivery_method IN ('fb_standard', 'fb_human_agent') AND m.created_at >= $3) AS fb_outbound_month
           FROM channels c
           WHERE c.workspace_id = $4
           ORDER BY c.platform DESC, c.shop_code ASC`,
          [startIso, endIso, monthStartIso, workspaceId]
        ),
        pool.query(
          `SELECT
            a.id,
            a.display_name,
            a.email,
            a.role,
            a.role_id,
            a.department,
            a.is_active,
            a.last_login_at,
            wr.name AS role_name,
            wr.color AS role_color,
            (SELECT COUNT(*)::int FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.workspace_id = a.workspace_id AND m.sender_agent_id = a.id AND m.created_at >= $1 AND m.created_at <= $2) AS messages_sent,
            (SELECT COUNT(DISTINCT m.conversation_id)::int FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.workspace_id = a.workspace_id AND m.sender_agent_id = a.id AND m.created_at >= $1 AND m.created_at <= $2) AS unique_chats,
            (SELECT COUNT(*)::int FROM team_tasks t WHERE t.workspace_id = a.workspace_id AND t.completed_by_agent_id = a.id AND t.status = 'done' AND t.completed_at >= $1 AND t.completed_at <= $2) AS tasks_completed,
            (SELECT COUNT(*)::int FROM conversations cv JOIN channels c ON c.id = cv.channel_id WHERE c.workspace_id = a.workspace_id AND cv.assigned_agent_id = a.id AND cv.status = 'resolved') AS resolved_conversations
           FROM agents a
           LEFT JOIN workspace_roles wr ON wr.id = a.role_id
           WHERE a.workspace_id = $3
           ORDER BY messages_sent DESC, a.id ASC`,
          [startIso, endIso, workspaceId]
        ),
        pool.query(
          `SELECT
            COUNT(v.id)::int AS total_vouchers,
            COALESCE(SUM(CASE WHEN v.status = 'available' THEN 1 ELSE 0 END), 0)::int AS available_vouchers,
            COALESCE(SUM(CASE WHEN v.status = 'claimed' THEN 1 ELSE 0 END), 0)::int AS claimed_vouchers
           FROM vouchers v
           JOIN campaigns camp ON camp.id = v.campaign_id
           WHERE camp.workspace_id = $1`,
          [workspaceId]
        ),
        pool.query(
          `SELECT
            COUNT(s.id)::int AS total_checks,
            COALESCE(SUM(CASE WHEN s.ai_verdict = 'pass' THEN 1 ELSE 0 END), 0)::int AS pass_count,
            COALESCE(SUM(CASE WHEN s.ai_verdict = 'fraud' THEN 1 ELSE 0 END), 0)::int AS fraud_blocked_count
           FROM campaign_submissions s
           JOIN campaigns camp ON camp.id = s.campaign_id
           WHERE camp.workspace_id = $1 AND s.created_at >= $2 AND s.created_at <= $3`,
          [workspaceId, startIso, endIso]
        ),
      ]);

      const sla = computeResponseMetrics(msgSlaRes.rows, { slaTargetMin });
      const peakHours = computePeakHours(msgSlaRes.rows);
      const dailyTrends = computeDailyTrends(msgSlaRes.rows, chEventsRes.rows, { startIso, endIso });
      const msgTotals = msgTotalsRes.rows[0] || {};
      const voucherRow = voucherRes.rows[0] || {};
      const subRow = subRes.rows[0] || {};

      let totalFollows = 0;
      let totalUnblocks = 0;
      let totalBlocks = 0;
      const chEventsMap = new Map();
      for (const ev of chEventsRes.rows) {
        const cur = chEventsMap.get(ev.channel_id) || { follows: 0, unblocks: 0, blocks: 0 };
        if (ev.event_type === 'unfollow') {
          cur.blocks += 1;
          totalBlocks += 1;
        } else if (ev.event_type === 'unblock') {
          cur.unblocks += 1;
          totalUnblocks += 1;
        } else if (ev.event_type === 'follow') {
          cur.follows += 1;
          totalFollows += 1;
        }
        chEventsMap.set(ev.channel_id, cur);
      }

      const totalBlockDenom = totalFollows + totalUnblocks + totalBlocks;
      const agentsFormatted = agentRes.rows.map((a) => {
        const det = sla.byAgentDetailed.get(a.id) || null;
        const messagesSent = Number(a.messages_sent || 0);
        const uniqueChats = Number(a.unique_chats || 0);
        const tasksCompleted = Number(a.tasks_completed || 0);
        const replyTurns = det ? det.replyTurns : 0;
        const slaRatePct = det ? det.slaRatePct : null;
        const slaBreached = det ? det.slaBreachedReplies : 0;
        const avgResp = det ? det.avgResponseMinutes : null;
        const kpiGrade = computeAgentKpiGrade({ messagesSent, replyTurns, slaRatePct, tasksCompleted });
        return {
          id: a.id,
          display_name: a.display_name,
          email: a.email,
          role: a.role,
          role_name: a.role === 'super_admin' ? 'เจ้าของระบบ' : (a.role_name || (a.role === 'agent' ? 'แอดมิน' : a.role)),
          role_color: a.role === 'super_admin' ? '#7c3aed' : (a.role_color || null),
          department: a.department || '',
          is_active: Boolean(a.is_active),
          last_login_at: a.last_login_at,
          messages_sent: messagesSent,
          unique_chats: uniqueChats,
          reply_turns: replyTurns,
          tasks_completed: tasksCompleted,
          resolved_conversations: Number(a.resolved_conversations || 0),
          avg_response_minutes: avgResp,
          sla_rate_pct: slaRatePct,
          sla_breached: slaBreached,
          kpi_grade: kpiGrade,
        };
      });

      agentsFormatted.sort((a, b) => {
        if (b.unique_chats !== a.unique_chats) return b.unique_chats - a.unique_chats;
        if (b.messages_sent !== a.messages_sent) return b.messages_sent - a.messages_sent;
        return (b.sla_rate_pct ?? -1) - (a.sla_rate_pct ?? -1);
      });

      return {
        range: normalizedRange,
        startDate: resolvedStartDate,
        endDate: resolvedEndDate,
        slaTargetMin: sla.slaTargetMin,
        workspace: {
          ...workspace,
          channels_used: channelRes.rows.length,
          agents_used: agentRes.rows.length,
        },
        summary: {
          ...convCounts,
          inboundMessages: Number(msgTotals.inbound_messages || 0),
          outboundMessages: Number(msgTotals.outbound_messages || 0),
          lineInbound: Number(msgTotals.line_inbound || 0),
          fbInbound: Number(msgTotals.fb_inbound || 0),
          avgResponseMinutes: sla.avgResponseMinutes,
          measuredReplies: sla.measuredReplies,
          onTimeReplies: sla.onTimeReplies,
          slaBreachedReplies: sla.slaBreachedReplies,
          slaRatePct: sla.slaRatePct,
          followsCount: totalFollows,
          unblocksCount: totalUnblocks,
          blocksCount: totalBlocks,
          blockRatePct: totalBlockDenom > 0 ? Number(((totalBlocks / totalBlockDenom) * 100).toFixed(1)) : 0,
        },
        peakHours,
        dailyTrends,
        channels: channelRes.rows.map((c) => {
          const ev = chEventsMap.get(c.id) || { follows: 0, unblocks: 0, blocks: 0 };
          const denom = ev.follows + ev.unblocks + ev.blocks;
          return {
            id: c.id,
            shop_code: c.shop_code,
            name: c.name,
            platform: c.platform,
            is_active: Boolean(c.is_active),
            open_conversations: Number(c.open_conversations || 0),
            unread_count: Number(c.unread_count || 0),
            inbound_count: Number(c.inbound_count || 0),
            outbound_count: Number(c.outbound_count || 0),
            follows_count: ev.follows,
            unblocks_count: ev.unblocks,
            blocks_count: ev.blocks,
            block_rate_pct: denom > 0 ? Number(((ev.blocks / denom) * 100).toFixed(1)) : 0,
            line_reply_month: Number(c.line_reply_month || 0),
            line_reply_quota: LINE_REPLY_FREE_QUOTA,
            line_push_month: Number(c.line_push_month || 0),
            fb_outbound_month: Number(c.fb_outbound_month || 0),
          };
        }),
        agents: agentsFormatted,
        vouchers: {
          totalVouchers: Number(voucherRow.total_vouchers || 0),
          availableVouchers: Number(voucherRow.available_vouchers || 0),
          claimedVouchers: Number(voucherRow.claimed_vouchers || 0),
          aiChecksCount: Number(subRow.total_checks || 0),
          aiPassCount: Number(subRow.pass_count || 0),
          fraudBlockedCount: Number(subRow.fraud_blocked_count || 0),
        },
      };
    },

    async getSuperAdminDashboard() {
      const workspaces = await this.listWorkspacesWithStats();
      const now = Date.now();
      const sevenDaysMs = 7 * 86_400_000;

      let activeWorkspaces = 0;
      let expiringSoonWorkspaces = 0;
      let totalChannels = 0;
      let totalAgents = 0;
      let messagesThisMonth = 0;
      let aiChecksThisMonth = 0;

      for (const ws of workspaces) {
        if (ws.is_active && !ws.is_expired) activeWorkspaces += 1;
        if (ws.is_active && ws.expires_at) {
          const expMs = Date.parse(ws.expires_at);
          if (expMs >= now && expMs - now <= sevenDaysMs) {
            expiringSoonWorkspaces += 1;
          }
        }
        totalChannels += ws.channel_count;
        totalAgents += ws.agent_count;
        messagesThisMonth += ws.messages_this_month;
        aiChecksThisMonth += ws.ai_checks_this_month;
      }

      return {
        summary: {
          totalWorkspaces: workspaces.length,
          activeWorkspaces,
          expiringSoonWorkspaces,
          totalChannels,
          totalAgents,
          messagesThisMonth,
          aiChecksThisMonth,
        },
        workspaces,
      };
    },

    // =========================================================================
    // TEAM BOARD: ANNOUNCEMENTS & SHIFT TO-DO LIST (Workspace Isolated)
    // =========================================================================
    async listTeamAnnouncements(workspaceId = 'ws_default', { viewerAgentId = null, viewerDepartment = '', isManager = true } = {}) {
      const res = await pool.query(
        `SELECT a.*, ag.display_name AS created_by_name
         FROM team_announcements a
         LEFT JOIN agents ag ON ag.id = a.created_by_agent_id
         WHERE a.workspace_id = $1
         ORDER BY a.is_pinned DESC, a.created_at DESC
         LIMIT 80`,
        [workspaceId]
      );
      const ackRes = await pool.query(
        `SELECT ack.announcement_id, ack.agent_id, ack.acked_at, ag.display_name
         FROM team_announcement_acks ack
         JOIN team_announcements a ON a.id = ack.announcement_id
         LEFT JOIN agents ag ON ag.id = ack.agent_id
         WHERE a.workspace_id = $1
         ORDER BY ack.acked_at ASC`,
        [workspaceId]
      );
      const ackMap = new Map();
      for (const r of ackRes.rows) {
        if (!ackMap.has(r.announcement_id)) ackMap.set(r.announcement_id, []);
        ackMap.get(r.announcement_id).push({
          agent_id: r.agent_id,
          display_name: r.display_name || 'แอดมิน',
          acked_at: r.acked_at,
        });
      }
      const normDept = String(viewerDepartment || '').trim().toLowerCase();
      const isAllArea = normDept === 'all_area';
      return res.rows
        .filter((row) => {
          if (isManager || isAllArea || !row.target_department) return true;
          return normDept && String(row.target_department).trim().toLowerCase() === normDept;
        })
        .map((row) => {
          const acks = ackMap.get(row.id) || [];
          return {
            ...row,
            target_department: row.target_department || null,
            is_pinned: Boolean(row.is_pinned),
            attachments: safeJsonParse(row.attachments_json, []),
            acked_by: acks,
            ack_count: acks.length,
            acked_by_me: viewerAgentId ? acks.some((x) => x.agent_id === viewerAgentId) : false,
          };
        });
    },

    async createTeamAnnouncement({
      workspaceId = 'ws_default',
      title,
      body = '',
      priority = 'normal',
      targetDepartment = null,
      isPinned = false,
      attachments = [],
      createdByAgentId = null,
    }) {
      const cleanTitle = String(title || '').trim();
      if (!cleanTitle) {
        const err = new Error('กรุณากรอกหัวข้อประกาศ');
        err.statusCode = 400;
        throw err;
      }
      const safePriority = ['normal', 'important', 'urgent'].includes(priority) ? priority : 'normal';
      const cleanDept = String(targetDepartment || '').trim().slice(0, 80) || null;
      const cleanAtts = Array.isArray(attachments)
        ? attachments
            .filter((x) => x && typeof x.url === 'string' && x.url.trim())
            .slice(0, 6)
            .map((x) => ({
              url: String(x.url).trim().slice(0, 500),
              name: String(x.name || 'file').trim().slice(0, 120),
              mimeType: String(x.mimeType || '').slice(0, 100),
              size: Math.max(0, Number(x.size || 0)),
              isImage: Boolean(x.isImage),
            }))
        : [];
      const id = `ann_${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      await pool.query(
        `INSERT INTO team_announcements (id, workspace_id, title, body, priority, target_department, is_pinned, attachments_json, created_by_agent_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, workspaceId, cleanTitle.slice(0, 180), String(body || '').trim(), safePriority, cleanDept, isPinned ? 1 : 0, JSON.stringify(cleanAtts), createdByAgentId, nowIso]
      );
      if (createdByAgentId) {
        await pool.query(
          `INSERT INTO team_announcement_acks (announcement_id, agent_id, acked_at)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [id, createdByAgentId, nowIso]
        );
      }
      const list = await this.listTeamAnnouncements(workspaceId, { viewerAgentId: createdByAgentId, isManager: true });
      return list.find((a) => a.id === id) || null;
    },

    async updateTeamAnnouncement(id, { title, body, priority, isPinned, targetDepartment, attachments }, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT * FROM team_announcements WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขประกาศนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      if (typeof title === 'string' && title.trim()) {
        await pool.query('UPDATE team_announcements SET title = $1 WHERE id = $2', [title.trim().slice(0, 180), id]);
      }
      if (typeof body === 'string') {
        await pool.query('UPDATE team_announcements SET body = $1 WHERE id = $2', [body.trim(), id]);
      }
      if (priority && ['normal', 'important', 'urgent'].includes(priority)) {
        await pool.query('UPDATE team_announcements SET priority = $1 WHERE id = $2', [priority, id]);
      }
      if (typeof isPinned === 'boolean') {
        await pool.query('UPDATE team_announcements SET is_pinned = $1 WHERE id = $2', [isPinned ? 1 : 0, id]);
      }
      if (targetDepartment !== undefined) {
        const cleanDept = String(targetDepartment || '').trim().slice(0, 80) || null;
        await pool.query('UPDATE team_announcements SET target_department = $1 WHERE id = $2', [cleanDept, id]);
      }
      if (Array.isArray(attachments)) {
        const cleanAtts = attachments
          .filter((x) => x && typeof x.url === 'string' && x.url.trim())
          .slice(0, 6)
          .map((x) => ({
            url: String(x.url).trim().slice(0, 500),
            name: String(x.name || 'file').trim().slice(0, 120),
            mimeType: String(x.mimeType || '').slice(0, 100),
            size: Math.max(0, Number(x.size || 0)),
            isImage: Boolean(x.isImage),
          }));
        await pool.query('UPDATE team_announcements SET attachments_json = $1 WHERE id = $2', [JSON.stringify(cleanAtts), id]);
      }
      const list = await this.listTeamAnnouncements(existing.workspace_id, { isManager: true });
      return list.find((a) => a.id === id) || null;
    },

    async acknowledgeTeamAnnouncement(id, agentId, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT * FROM team_announcements WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์เข้าถึงประกาศนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      await pool.query(
        `INSERT INTO team_announcement_acks (announcement_id, agent_id, acked_at)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [id, agentId, new Date().toISOString()]
      );
      const list = await this.listTeamAnnouncements(existing.workspace_id, { viewerAgentId: agentId });
      return list.find((a) => a.id === id) || null;
    },

    async deleteTeamAnnouncement(id, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT * FROM team_announcements WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบประกาศนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      await pool.query('DELETE FROM team_announcements WHERE id = $1', [id]);
      return { deleted: true, id };
    },

    async listTeamTasks(workspaceId = 'ws_default', { viewerAgentId = null, viewerDepartment = '', isManager = true } = {}) {
      const res = await pool.query(
        `SELECT
          t.*,
          ch.shop_code AS channel_shop_code,
          ch.name AS channel_name,
          ch.platform AS channel_platform,
          ch.theme_color AS channel_theme_color,
          asg.display_name AS assigned_agent_name,
          cr.display_name AS created_by_name,
          cp.display_name AS completed_by_name
         FROM team_tasks t
         LEFT JOIN channels ch ON ch.id = t.channel_id
         LEFT JOIN agents asg ON asg.id = t.assigned_agent_id
         LEFT JOIN agents cr ON cr.id = t.created_by_agent_id
         LEFT JOIN agents cp ON cp.id = t.completed_by_agent_id
         WHERE t.workspace_id = $1
         ORDER BY
           CASE t.status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END,
           CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
           t.created_at DESC
         LIMIT 200`,
        [workspaceId]
      );
      const agRes = await pool.query('SELECT id, display_name FROM agents WHERE workspace_id = $1', [workspaceId]);
      const agentMap = new Map(agRes.rows.map((a) => [a.id, a.display_name]));
      const normDept = String(viewerDepartment || '').trim().toLowerCase();

      return res.rows
        .map((row) => {
          const parsedIds = safeJsonParse(row.assigned_agent_ids, []);
          const ids = Array.isArray(parsedIds) && parsedIds.length > 0
            ? [...new Set(parsedIds.filter(Boolean))]
            : row.assigned_agent_id
              ? [row.assigned_agent_id]
              : [];
          const names = ids.map((id) => agentMap.get(id)).filter(Boolean);
          return {
            ...row,
            assigned_agent_ids: ids,
            assigned_agent_names: names,
            assigned_department: row.assigned_department || null,
            attachments: safeJsonParse(row.attachments_json, []),
          };
        })
        .filter((task) => {
          if (isManager || !viewerAgentId) return true;
          const isEveryone = !task.assigned_department && task.assigned_agent_ids.length === 0;
          const matchesMe = task.assigned_agent_ids.includes(viewerAgentId);
          const isAllArea = normDept === 'all_area';
          const matchesDept =
            Boolean(task.assigned_department) &&
            (isAllArea || (Boolean(normDept) && String(task.assigned_department).trim().toLowerCase() === normDept));
          return isEveryone || matchesMe || matchesDept;
        });
    },

    async createTeamTask({
      workspaceId = 'ws_default',
      title,
      description = '',
      channelId = null,
      assignedAgentId = null,
      assignedAgentIds = null,
      assignedDepartment = null,
      priority = 'normal',
      dueAt = null,
      attachments = [],
      createdByAgentId = null,
    }) {
      const cleanTitle = String(title || '').trim();
      if (!cleanTitle) {
        const err = new Error('กรุณากรอกชื่องาน');
        err.statusCode = 400;
        throw err;
      }
      const safePriority = ['low', 'normal', 'high'].includes(priority) ? priority : 'normal';
      const cleanDept = String(assignedDepartment || '').trim().slice(0, 80) || null;
      const cleanIds = cleanDept
        ? []
        : Array.isArray(assignedAgentIds)
          ? [...new Set(assignedAgentIds.map((x) => String(x || '').trim()).filter(Boolean))]
          : assignedAgentId
            ? [String(assignedAgentId).trim()]
            : [];
      const cleanAtts = Array.isArray(attachments)
        ? attachments
            .filter((x) => x && typeof x.url === 'string' && x.url.trim())
            .slice(0, 6)
            .map((x) => ({
              url: String(x.url).trim().slice(0, 500),
              name: String(x.name || 'file').trim().slice(0, 120),
              mimeType: String(x.mimeType || '').slice(0, 100),
              size: Math.max(0, Number(x.size || 0)),
              isImage: Boolean(x.isImage),
            }))
        : [];
      const primaryAgentId = cleanIds[0] || null;
      const id = `task_${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      await pool.query(
        `INSERT INTO team_tasks (
           id, workspace_id, title, description, channel_id, assigned_agent_id, assigned_agent_ids, assigned_department,
           priority, status, due_at, attachments_json, created_by_agent_id, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'todo', $10, $11, $12, $13, $14)`,
        [
          id,
          workspaceId,
          cleanTitle.slice(0, 200),
          String(description || '').trim(),
          channelId || null,
          primaryAgentId,
          JSON.stringify(cleanIds),
          cleanDept,
          safePriority,
          dueAt ? String(dueAt).trim() : null,
          JSON.stringify(cleanAtts),
          createdByAgentId,
          nowIso,
          nowIso,
        ]
      );
      const list = await this.listTeamTasks(workspaceId, { isManager: true });
      return list.find((t) => t.id === id) || null;
    },

    async updateTeamTask(
      id,
      { title, description, channelId, assignedAgentId, assignedAgentIds, assignedDepartment, priority, status, dueAt, actorAgentId = null, actorDepartment = '', isManager = true },
      { workspaceId = null } = {}
    ) {
      const existingRes = await pool.query('SELECT * FROM team_tasks WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขงานนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const existingIds = safeJsonParse(existing.assigned_agent_ids, []);
      const allAssignedIds = Array.isArray(existingIds) && existingIds.length > 0
        ? existingIds
        : existing.assigned_agent_id
          ? [existing.assigned_agent_id]
          : [];
      if (!isManager) {
        const isEveryone = !existing.assigned_department && allAssignedIds.length === 0;
        const matchesMe = allAssignedIds.includes(actorAgentId);
        const matchesDept =
          Boolean(existing.assigned_department) &&
          Boolean(actorDepartment) &&
          String(existing.assigned_department).trim().toLowerCase() === String(actorDepartment).trim().toLowerCase();
        if (!isEveryone && !matchesMe && !matchesDept) {
          const err = new Error('คุณสามารถอัปเดตได้เฉพาะงานที่มอบหมายให้คุณ แผนกของคุณ หรืองานส่วนรวมเท่านั้น');
          err.statusCode = 403;
          throw err;
        }
      }

      const nowIso = new Date().toISOString();
      if (isManager) {
        if (typeof title === 'string' && title.trim()) {
          await pool.query('UPDATE team_tasks SET title = $1 WHERE id = $2', [title.trim().slice(0, 200), id]);
        }
        if (typeof description === 'string') {
          await pool.query('UPDATE team_tasks SET description = $1 WHERE id = $2', [description.trim(), id]);
        }
        if (channelId !== undefined) {
          await pool.query('UPDATE team_tasks SET channel_id = $1 WHERE id = $2', [channelId || null, id]);
        }
        if (assignedDepartment !== undefined || assignedAgentIds !== undefined || assignedAgentId !== undefined) {
          const cleanDept = String(assignedDepartment || '').trim().slice(0, 80) || null;
          const cleanIds = cleanDept
            ? []
            : Array.isArray(assignedAgentIds)
              ? [...new Set(assignedAgentIds.map((x) => String(x || '').trim()).filter(Boolean))]
              : assignedAgentId
                ? [String(assignedAgentId).trim()]
                : [];
          await pool.query(
            'UPDATE team_tasks SET assigned_agent_id = $1, assigned_agent_ids = $2, assigned_department = $3 WHERE id = $4',
            [cleanIds[0] || null, JSON.stringify(cleanIds), cleanDept, id]
          );
        }
        if (priority && ['low', 'normal', 'high'].includes(priority)) {
          await pool.query('UPDATE team_tasks SET priority = $1 WHERE id = $2', [priority, id]);
        }
        if (dueAt !== undefined) {
          await pool.query('UPDATE team_tasks SET due_at = $1 WHERE id = $2', [dueAt ? String(dueAt).trim() : null, id]);
        }
      }

      if (status && ['todo', 'in_progress', 'done'].includes(status)) {
        if (status === 'done') {
          await pool.query(
            'UPDATE team_tasks SET status = $1, completed_by_agent_id = $2, completed_at = $3, updated_at = $3 WHERE id = $4',
            ['done', actorAgentId, nowIso, id]
          );
        } else {
          await pool.query(
            'UPDATE team_tasks SET status = $1, completed_by_agent_id = NULL, completed_at = NULL, updated_at = $2 WHERE id = $3',
            [status, nowIso, id]
          );
        }
      } else {
        await pool.query('UPDATE team_tasks SET updated_at = $1 WHERE id = $2', [nowIso, id]);
      }

      const list = await this.listTeamTasks(existing.workspace_id, { isManager: true });
      return list.find((t) => t.id === id) || null;
    },

    async deleteTeamTask(id, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT * FROM team_tasks WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบงานนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      await pool.query('DELETE FROM team_tasks WHERE id = $1', [id]);
      return { deleted: true, id };
    },

    // =========================================================================
    // CUSTOM WORKSPACE DEPARTMENTS & PERMISSION PROFILES (Tier 2+)
    // =========================================================================
    async listDepartments(workspaceId = 'ws_default') {
      const res = await pool.query(
        'SELECT * FROM workspace_departments WHERE workspace_id = $1 ORDER BY name ASC',
        [workspaceId]
      );
      const agRes = await pool.query(
        'SELECT id, display_name, department FROM agents WHERE workspace_id = $1',
        [workspaceId]
      );
      return res.rows.map((row) => {
        const norm = String(row.name || '').trim().toLowerCase();
        const members = agRes.rows.filter((a) => String(a.department || '').trim().toLowerCase() === norm);
        return {
          ...row,
          permissions: sanitizePermissions(safeJsonParse(row.permissions, {})),
          member_count: members.length,
          member_ids: members.map((m) => m.id),
          member_names: members.map((m) => m.display_name),
        };
      });
    },

    async createDepartment({ workspaceId = 'ws_default', name, color = '#7c3aed', permissions = {}, memberIds = null }) {
      const cleanName = String(name || '').trim().slice(0, 80);
      if (!cleanName) {
        const err = new Error('กรุณากรอกชื่อฝ่าย / แผนก');
        err.statusCode = 400;
        throw err;
      }
      const dup = await pool.query(
        'SELECT id FROM workspace_departments WHERE workspace_id = $1 AND LOWER(name) = LOWER($2)',
        [workspaceId, cleanName]
      );
      if (dup.rows.length > 0) {
        const err = new Error(`มีฝ่าย "${cleanName}" อยู่ในองค์กรนี้แล้ว`);
        err.statusCode = 409;
        throw err;
      }
      const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(color || '').trim())
        ? String(color).trim().toLowerCase()
        : '#7c3aed';
      const id = `dept_${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO workspace_departments (id, workspace_id, name, color, permissions, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, workspaceId, cleanName, cleanColor, JSON.stringify(sanitizePermissions(permissions)), nowIso]
        );
        if (Array.isArray(memberIds) && memberIds.length > 0) {
          for (const agId of memberIds) {
            await client.query('UPDATE agents SET department = $1 WHERE id = $2 AND workspace_id = $3', [
              cleanName,
              agId,
              workspaceId,
            ]);
          }
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      const list = await this.listDepartments(workspaceId);
      return list.find((d) => d.id === id) || null;
    },

    async updateDepartment(id, { name, color, permissions, memberIds }, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT * FROM workspace_departments WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขฝ่ายนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const targetName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : existing.name;
      if (targetName.toLowerCase() !== String(existing.name).toLowerCase()) {
        const dup = await pool.query(
          'SELECT id FROM workspace_departments WHERE workspace_id = $1 AND LOWER(name) = LOWER($2) AND id != $3',
          [existing.workspace_id, targetName, id]
        );
        if (dup.rows.length > 0) {
          const err = new Error(`มีฝ่าย "${targetName}" อยู่ในองค์กรนี้แล้ว`);
          err.statusCode = 409;
          throw err;
        }
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (targetName !== existing.name) {
          await client.query('UPDATE workspace_departments SET name = $1 WHERE id = $2', [targetName, id]);
          await client.query(
            'UPDATE agents SET department = $1 WHERE workspace_id = $2 AND LOWER(department) = LOWER($3)',
            [targetName, existing.workspace_id, existing.name]
          );
          await client.query(
            'UPDATE team_tasks SET assigned_department = $1 WHERE workspace_id = $2 AND LOWER(assigned_department) = LOWER($3)',
            [targetName, existing.workspace_id, existing.name]
          );
          await client.query(
            'UPDATE team_announcements SET target_department = $1 WHERE workspace_id = $2 AND LOWER(target_department) = LOWER($3)',
            [targetName, existing.workspace_id, existing.name]
          );
        }
        if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
          await client.query('UPDATE workspace_departments SET color = $1 WHERE id = $2', [
            color.trim().toLowerCase(),
            id,
          ]);
        }
        if (permissions && typeof permissions === 'object') {
          await client.query('UPDATE workspace_departments SET permissions = $1 WHERE id = $2', [
            JSON.stringify(sanitizePermissions(permissions)),
            id,
          ]);
        }
        if (Array.isArray(memberIds)) {
          await client.query(
            "UPDATE agents SET department = '' WHERE workspace_id = $1 AND LOWER(department) = LOWER($2)",
            [existing.workspace_id, targetName]
          );
          for (const agId of memberIds) {
            await client.query('UPDATE agents SET department = $1 WHERE id = $2 AND workspace_id = $3', [
              targetName,
              agId,
              existing.workspace_id,
            ]);
          }
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      const list = await this.listDepartments(existing.workspace_id);
      return list.find((d) => d.id === id) || null;
    },

    async deleteDepartment(id, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT * FROM workspace_departments WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบฝ่ายนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          "UPDATE agents SET department = '' WHERE workspace_id = $1 AND LOWER(department) = LOWER($2)",
          [existing.workspace_id, existing.name]
        );
        await client.query('DELETE FROM workspace_departments WHERE id = $1', [id]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return { deleted: true, id };
    },

    // =========================================================================
    // CUSTOM WORKSPACE ROLES (Tier 1 & Tier 2 — Create, Rename, Configure Perms)
    // =========================================================================
    async listRoles(workspaceId = 'ws_default') {
      await ensureWorkspaceDefaultRoles(workspaceId);
      const res = await pool.query(
        `SELECT * FROM workspace_roles
         WHERE workspace_id = $1
         ORDER BY sort_order ASC, created_at ASC, name ASC`,
        [workspaceId]
      );
      const agRes = await pool.query(
        "SELECT id, display_name, role_id FROM agents WHERE workspace_id = $1 AND role != 'super_admin'",
        [workspaceId]
      );
      return res.rows.map((row) => {
        const members = agRes.rows.filter((a) => a.role_id === row.id);
        return {
          ...row,
          permissions: sanitizePermissions(safeJsonParse(row.permissions, {})),
          member_count: members.length,
          member_ids: members.map((m) => m.id),
          member_names: members.map((m) => m.display_name),
        };
      });
    },

    async createRole({ workspaceId = 'ws_default', name, color = '#475569', permissions = {} }) {
      await ensureWorkspaceDefaultRoles(workspaceId);
      const cleanName = String(name || '').trim().slice(0, 60);
      if (!cleanName) {
        const err = new Error('กรุณากรอกชื่อ Role');
        err.statusCode = 400;
        throw err;
      }
      const dup = await pool.query(
        'SELECT id FROM workspace_roles WHERE workspace_id = $1 AND LOWER(name) = LOWER($2)',
        [workspaceId, cleanName]
      );
      if (dup.rows.length > 0) {
        const err = new Error(`มี Role ชื่อ "${cleanName}" อยู่ในองค์กรนี้แล้ว`);
        err.statusCode = 409;
        throw err;
      }
      const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(color || '').trim())
        ? String(color).trim().toLowerCase()
        : '#475569';
      const id = `role_${crypto.randomBytes(4).toString('hex')}`;
      const maxRes = await pool.query(
        'SELECT COALESCE(MAX(sort_order), 0)::int AS m FROM workspace_roles WHERE workspace_id = $1',
        [workspaceId]
      );
      await pool.query(
        `INSERT INTO workspace_roles (id, workspace_id, name, color, permissions, sort_order, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, workspaceId, cleanName, cleanColor, JSON.stringify(sanitizePermissions(permissions)), Number(maxRes.rows[0]?.m || 0) + 1, new Date().toISOString()]
      );
      const list = await this.listRoles(workspaceId);
      return list.find((r) => r.id === id) || null;
    },

    async updateRole(id, { name, color, permissions }, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT * FROM workspace_roles WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไข Role นอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const targetName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : existing.name;
      if (targetName.toLowerCase() !== String(existing.name).toLowerCase()) {
        const dup = await pool.query(
          'SELECT id FROM workspace_roles WHERE workspace_id = $1 AND LOWER(name) = LOWER($2) AND id != $3',
          [existing.workspace_id, targetName, id]
        );
        if (dup.rows.length > 0) {
          const err = new Error(`มี Role ชื่อ "${targetName}" อยู่ในองค์กรนี้แล้ว`);
          err.statusCode = 409;
          throw err;
        }
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (targetName !== existing.name) {
          await client.query('UPDATE workspace_roles SET name = $1 WHERE id = $2', [targetName, id]);
        }
        if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
          await client.query('UPDATE workspace_roles SET color = $1 WHERE id = $2', [color.trim().toLowerCase(), id]);
        }
        if (permissions && typeof permissions === 'object') {
          const cleanPerms = sanitizePermissions(permissions);
          await client.query('UPDATE workspace_roles SET permissions = $1 WHERE id = $2', [JSON.stringify(cleanPerms), id]);
          const derivedLegacy = deriveLegacyRoleFromPermissions(cleanPerms);
          await client.query("UPDATE agents SET role = $1 WHERE role_id = $2 AND role != 'super_admin'", [derivedLegacy, id]);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      const list = await this.listRoles(existing.workspace_id);
      return list.find((r) => r.id === id) || null;
    },

    async deleteRole(id, { workspaceId = null } = {}) {
      const existingRes = await pool.query('SELECT * FROM workspace_roles WHERE id = $1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบ Role นอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const totalRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM workspace_roles WHERE workspace_id = $1', [existing.workspace_id]);
      if (Number(totalRes.rows[0]?.cnt || 0) <= 1) {
        const err = new Error('ต้องมี Role อย่างน้อย 1 รายการในองค์กร');
        err.statusCode = 400;
        throw err;
      }
      const inUseRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM agents WHERE role_id = $1 AND role != 'super_admin'", [id]);
      const inUse = Number(inUseRes.rows[0]?.cnt || 0);
      if (inUse > 0) {
        const err = new Error(`ไม่สามารถลบ Role "${existing.name}" ได้ เนื่องจากยังมีพนักงานใช้งานอยู่ ${inUse} คน กรุณาเปลี่ยน Role ให้พนักงานก่อน`);
        err.statusCode = 409;
        throw err;
      }
      await pool.query('DELETE FROM workspace_roles WHERE id = $1', [id]);
      return { deleted: true, id };
    },

    // ---- Slip Verification Queue & Anti-Fraud Duplicate Detection ----
    async findDuplicateSlipCheck({ workspaceId = 'ws_default', bankCode = '', transRef = '', imageSha256 = '', excludeId = null } = {}) {
      const cleanRef = String(transRef || '').trim();
      const cleanBank = String(bankCode || '').trim();
      const cleanSha = String(imageSha256 || '').trim();

      if (cleanRef) {
        const res = await pool.query(`
          SELECT s.*, ch.shop_code AS channel_shop_code, ch.name AS channel_name, ch.platform AS channel_platform
          FROM slip_checks s
          LEFT JOIN channels ch ON ch.id = s.channel_id
          WHERE s.workspace_id = $1
            AND s.trans_ref = $2
            AND ($3 = '' OR s.bank_code = $3)
            AND ($4::text IS NULL OR s.id != $4)
          ORDER BY s.created_at ASC
          LIMIT 1
        `, [workspaceId, cleanRef, cleanBank, excludeId || null]);
        if (res.rows[0]) return { matchType: 'qr_trans_ref', existing: res.rows[0] };
      }

      if (cleanSha) {
        const res = await pool.query(`
          SELECT s.*, ch.shop_code AS channel_shop_code, ch.name AS channel_name, ch.platform AS channel_platform
          FROM slip_checks s
          LEFT JOIN channels ch ON ch.id = s.channel_id
          WHERE s.workspace_id = $1
            AND s.image_sha256 = $2
            AND ($3::text IS NULL OR s.id != $3)
          ORDER BY s.created_at ASC
          LIMIT 1
        `, [workspaceId, cleanSha, excludeId || null]);
        if (res.rows[0]) return { matchType: 'image_sha256', existing: res.rows[0] };
      }

      return null;
    },

    async createSlipCheck({
      workspaceId = 'ws_default',
      conversationId = null,
      channelId = null,
      customerId = null,
      customerName = '',
      customerUsername = '',
      imageUrl,
      imageSha256 = '',
      qrRaw = '',
      bankCode = '',
      bankName = '',
      transRef = '',
      claimedAmount = null,
      adminNote = '',
      duplicateOfId = null,
      duplicateReason = '',
      submittedByAgentId = null,
      submittedByName = '',
    }) {
      const id = `slip_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const amtNum = claimedAmount !== null && claimedAmount !== '' && Number.isFinite(Number(claimedAmount))
        ? Number(claimedAmount)
        : null;
      await pool.query(`
        INSERT INTO slip_checks (
          id, workspace_id, conversation_id, channel_id, customer_id,
          customer_name, customer_username, image_url, image_sha256,
          qr_raw, bank_code, bank_name, trans_ref, claimed_amount,
          admin_note, duplicate_of_id, duplicate_reason, status,
          submitted_by_agent_id, submitted_by_name, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 'pending', $18, $19, $20)
      `, [
        id,
        workspaceId,
        conversationId || null,
        channelId || null,
        customerId || null,
        String(customerName || '').trim().slice(0, 120),
        String(customerUsername || '').trim().slice(0, 120),
        String(imageUrl || '').trim(),
        String(imageSha256 || '').trim(),
        String(qrRaw || '').trim().slice(0, 500),
        String(bankCode || '').trim().slice(0, 16),
        String(bankName || '').trim().slice(0, 120),
        String(transRef || '').trim().slice(0, 120),
        amtNum,
        String(adminNote || '').trim().slice(0, 500),
        duplicateOfId || null,
        String(duplicateReason || '').trim().slice(0, 300),
        submittedByAgentId || null,
        String(submittedByName || '').trim().slice(0, 120),
        nowIso,
      ]);
      return this.getSlipCheckById(id);
    },

    async getSlipCheckById(id) {
      const res = await pool.query(`
        SELECT s.*, ch.shop_code AS channel_shop_code, ch.name AS channel_name,
               ch.platform AS channel_platform, ch.theme_color AS channel_theme_color
        FROM slip_checks s
        LEFT JOIN channels ch ON ch.id = s.channel_id
        WHERE s.id = $1
      `, [id]);
      return res.rows[0] || null;
    },

    async listSlipChecks({ workspaceId = 'ws_default', status = 'all', q = '', limit = 100 } = {}) {
      const clauses = ['s.workspace_id = $1'];
      const params = [workspaceId];
      let idx = 2;
      if (status && ['pending', 'approved', 'rejected'].includes(status)) {
        clauses.push(`s.status = $${idx++}`);
        params.push(status);
      }
      const cleanQ = String(q || '').trim().toLowerCase();
      if (cleanQ) {
        const like = `%${cleanQ}%`;
        clauses.push(`(
          LOWER(s.customer_name) LIKE $${idx}
          OR LOWER(s.customer_username) LIKE $${idx}
          OR LOWER(s.trans_ref) LIKE $${idx}
          OR LOWER(s.bank_name) LIKE $${idx}
          OR LOWER(s.admin_note) LIKE $${idx}
          OR LOWER(s.submitted_by_name) LIKE $${idx}
        )`);
        params.push(like);
        idx += 1;
      }
      params.push(Math.min(200, Math.max(10, Number(limit) || 100)));
      const res = await pool.query(`
        SELECT s.*, ch.shop_code AS channel_shop_code, ch.name AS channel_name,
               ch.platform AS channel_platform, ch.theme_color AS channel_theme_color
        FROM slip_checks s
        LEFT JOIN channels ch ON ch.id = s.channel_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY CASE s.status WHEN 'pending' THEN 0 ELSE 1 END, s.created_at DESC
        LIMIT $${idx}
      `, params);
      return res.rows;
    },

    async countPendingSlipChecks(workspaceId = 'ws_default') {
      const res = await pool.query(
        "SELECT COUNT(*)::int AS cnt FROM slip_checks WHERE workspace_id = $1 AND status = 'pending'",
        [workspaceId]
      );
      return Number(res.rows[0]?.cnt || 0);
    },

    async reviewSlipCheck({ id, workspaceId = 'ws_default', status, reviewNote = '', reviewerId = null, reviewerName = '' }) {
      const existing = await this.getSlipCheckById(id);
      if (!existing || existing.workspace_id !== workspaceId) return null;
      if (!['approved', 'rejected', 'pending'].includes(status)) {
        const err = new Error('สถานะไม่ถูกต้อง');
        err.statusCode = 400;
        throw err;
      }
      const nowIso = status === 'pending' ? null : new Date().toISOString();
      await pool.query(`
        UPDATE slip_checks
        SET status = $1,
            review_note = $2,
            reviewed_by_agent_id = $3,
            reviewed_by_name = $4,
            reviewed_at = $5
        WHERE id = $6 AND workspace_id = $7
      `, [
        status,
        String(reviewNote || '').trim().slice(0, 500),
        status === 'pending' ? null : reviewerId,
        status === 'pending' ? '' : String(reviewerName || '').trim().slice(0, 120),
        nowIso,
        id,
        workspaceId,
      ]);
      return this.getSlipCheckById(id);
    },

    async deleteSlipCheck(id, workspaceId = 'ws_default') {
      const existing = await this.getSlipCheckById(id);
      if (!existing || existing.workspace_id !== workspaceId) return null;
      await pool.query('DELETE FROM slip_checks WHERE id = $1 AND workspace_id = $2', [id, workspaceId]);
      return { deleted: true, id };
    },

    async upsertServerHeartbeat({ serverLabel, status = 'ok', lastSeenAt = new Date().toISOString(), details = {} }) {
      const label = String(serverLabel || 'primary').trim().slice(0, 80);
      await pool.query(
        `INSERT INTO server_heartbeats (server_label, status, last_seen_at, details)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (server_label) DO UPDATE SET
           status = EXCLUDED.status,
           last_seen_at = EXCLUDED.last_seen_at,
           details = EXCLUDED.details`,
        [label, String(status || 'ok').slice(0, 32), lastSeenAt, JSON.stringify(details || {})]
      );
      return { server_label: label, status, last_seen_at: lastSeenAt, details };
    },

    async listServerHeartbeats() {
      const res = await pool.query(
        'SELECT server_label, status, last_seen_at, details FROM server_heartbeats ORDER BY last_seen_at DESC'
      );
      return res.rows.map((r) => ({
        server_label: r.server_label,
        status: r.status,
        last_seen_at: r.last_seen_at,
        details: safeJsonParse(r.details, {}),
      }));
    },

    async pauseWorkspaceChannels(workspaceId = 'ws_default', { reason = '' } = {}) {
      const ws = await this.getWorkspaceById(workspaceId);
      if (!ws) return null;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const activeRes = await client.query(
          'SELECT id FROM channels WHERE workspace_id = $1 AND is_active = 1',
          [workspaceId]
        );
        const activeIds = activeRes.rows.map((r) => r.id);
        const prevSaved = Array.isArray(ws.auto_paused_channel_ids) ? ws.auto_paused_channel_ids : [];
        const mergedIds = Array.from(new Set([...prevSaved, ...activeIds]));
        const nowIso = new Date().toISOString();
        if (activeIds.length > 0) {
          await client.query('UPDATE channels SET is_active = 0 WHERE workspace_id = $1 AND is_active = 1', [workspaceId]);
        }
        await client.query(
          `UPDATE workspaces
           SET auto_paused_at = $1, auto_paused_reason = $2, auto_paused_channel_ids = $3
           WHERE id = $4`,
          [nowIso, String(reason || '').trim().slice(0, 300), JSON.stringify(mergedIds), workspaceId]
        );
        await client.query('COMMIT');
        return {
          pausedCount: activeIds.length,
          pausedChannelIds: mergedIds,
          pausedAt: nowIso,
          reason: String(reason || '').trim().slice(0, 300),
        };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async resumeWorkspaceChannels(workspaceId = 'ws_default', { restoreAll = false } = {}) {
      const ws = await this.getWorkspaceById(workspaceId);
      if (!ws) return null;
      const savedIds = Array.isArray(ws.auto_paused_channel_ids) ? ws.auto_paused_channel_ids : [];
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let resumedCount = 0;
        if (!restoreAll && savedIds.length > 0) {
          const upd = await client.query(
            'UPDATE channels SET is_active = 1 WHERE workspace_id = $1 AND id = ANY($2::text[]) AND is_active = 0',
            [workspaceId, savedIds]
          );
          resumedCount = Number(upd.rowCount || 0);
        } else {
          const upd = await client.query(
            'UPDATE channels SET is_active = 1 WHERE workspace_id = $1 AND is_active = 0',
            [workspaceId]
          );
          resumedCount = Number(upd.rowCount || 0);
        }
        await client.query(
          `UPDATE workspaces
           SET auto_paused_at = NULL, auto_paused_reason = '', auto_paused_channel_ids = '[]'
           WHERE id = $1`,
          [workspaceId]
        );
        await client.query('COMMIT');
        return { resumedCount, restoredFromSaved: !restoreAll && savedIds.length > 0 };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async ping() {
      await pool.query('SELECT 1');
      return true;
    },
  };
}
