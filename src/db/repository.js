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
  LINE_REPLY_FREE_QUOTA,
  computeAgentKpiGrade,
  computeDailyTrends,
  computePeakHours,
  computeResponseMetrics,
  normalizeWorkspace,
  resolveDashboardRange,
} from './dashboard-utils.js';

export function createRepository(db, encryptionKey) {
  function getAgentChannelIds(agentId) {
    return db
      .prepare('SELECT channel_id FROM agent_channel_permissions WHERE agent_id = ? ORDER BY channel_id ASC')
      .all(agentId)
      .map((r) => r.channel_id);
  }

  function ensureWorkspaceDefaultRoles(workspaceId = 'ws_default') {
    const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM workspace_roles WHERE workspace_id = ?').get(workspaceId)?.cnt || 0;
    if (Number(cnt) > 0) return;
    const nowIso = new Date().toISOString();
    const ins = db.prepare(`
      INSERT OR IGNORE INTO workspace_roles (id, workspace_id, name, color, permissions, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    DEFAULT_WORKSPACE_ROLES.forEach((r, idx) => {
      const roleId = `role_${workspaceId}_${r.key}`;
      ins.run(roleId, workspaceId, r.name, r.color, JSON.stringify(r.permissions), idx + 1, nowIso);
    });
    db.prepare(`
      UPDATE agents
      SET role_id = CASE
        WHEN role IN ('owner', 'admin') THEN ?
        WHEN role = 'supervisor' THEN ?
        ELSE ?
      END
      WHERE workspace_id = ? AND role != 'super_admin' AND (role_id IS NULL OR role_id = '')
    `).run(
      `role_${workspaceId}_owner`,
      `role_${workspaceId}_supervisor`,
      `role_${workspaceId}_agent`,
      workspaceId
    );
  }

  return {
    // -------------------------------------------------------------------------
    // SaaS Multi-Tenant Workspaces (Tier 1 Super Admin)
    // -------------------------------------------------------------------------
    getWorkspaceById(id) {
      const row = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id);
      return normalizeWorkspace(row);
    },

    listWorkspacesWithStats() {
      const { monthStartIso } = resolveDashboardRange('month');
      const rows = db.prepare('SELECT * FROM workspaces ORDER BY (id = \'ws_default\') DESC, created_at DESC').all();
      return rows.map((row) => {
        const ws = normalizeWorkspace(row);
        const chCount = db.prepare('SELECT COUNT(*) AS cnt FROM channels WHERE workspace_id = ?').get(ws.id)?.cnt || 0;
        const agCount = db.prepare('SELECT COUNT(*) AS cnt FROM agents WHERE workspace_id = ?').get(ws.id)?.cnt || 0;
        const msgMonth = db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM messages m
          JOIN channels c ON c.id = m.channel_id
          WHERE c.workspace_id = ? AND m.created_at >= ?
        `).get(ws.id, monthStartIso)?.cnt || 0;
        const aiMonth = db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM campaign_submissions s
          JOIN campaigns camp ON camp.id = s.campaign_id
          WHERE camp.workspace_id = ? AND s.created_at >= ? AND s.ai_provider != 'manual-supervisor'
        `).get(ws.id, monthStartIso)?.cnt || 0;
        const owner = db.prepare(`
          SELECT id, display_name, email, role
          FROM agents
          WHERE workspace_id = ?
          ORDER BY (role = 'super_admin') DESC, (role = 'owner') DESC, (role = 'supervisor') DESC, id ASC
          LIMIT 1
        `).get(ws.id);

        return {
          ...ws,
          channel_count: Number(chCount),
          agent_count: Number(agCount),
          messages_this_month: Number(msgMonth),
          ai_checks_this_month: Number(aiMonth),
          owner_name: owner?.display_name || '-',
          owner_email: owner?.email || '-',
        };
      });
    },

    createWorkspaceWithOwner({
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

      const existingEmail = this.getAgentByEmailWithHash(cleanEmail);
      if (existingEmail) {
        const err = new Error('อีเมลนี้ถูกใช้งานในระบบแล้ว');
        err.statusCode = 409;
        throw err;
      }

      const rawSlug = (slug || cleanName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'client';
      const existingSlug = db.prepare('SELECT id FROM workspaces WHERE slug = ?').get(rawSlug);
      const finalSlug = existingSlug ? `${rawSlug}-${crypto.randomBytes(2).toString('hex')}` : rawSlug;

      const wsId = `ws_${crypto.randomBytes(5).toString('hex')}`;
      const ownerId = `agent_${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const pwHash = hashPassword(ownerPassword);

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          INSERT INTO workspaces (id, name, slug, plan_code, max_channels, max_agents, ai_enabled, is_active, expires_at, contact_notes, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
        `).run(
          wsId,
          cleanName,
          finalSlug,
          String(planCode || 'starter').toLowerCase(),
          Math.max(1, Number(maxChannels || 5)),
          Math.max(1, Number(maxAgents || 5)),
          aiEnabled ? 1 : 0,
          expiresAt ? String(expiresAt).trim() : null,
          String(contactNotes || '').trim(),
          nowIso
        );

        db.prepare(`
          INSERT INTO agents (id, workspace_id, display_name, email, password_hash, must_change_password, must_setup_2fa, role, avatar_color, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'owner', '#2563eb', 1)
        `).run(ownerId, wsId, String(ownerName).trim(), cleanEmail, pwHash, mustChangePassword ? 1 : 0, mustChangePassword ? 1 : 0);

        // Clean starter workspace: 2 helpful global quick replies + 1 empty starter campaign (ZERO dummy channels!)
        db.prepare(`
          INSERT INTO quick_replies (id, workspace_id, channel_id, shortcut, title, content_text)
          VALUES (?, ?, NULL, '/hello', 'ทักทายลูกค้า', 'สวัสดีครับ ยินดีให้บริการครับ สนใจสอบถามเรื่องไหนแจ้งได้เลยนะครับ')
        `).run(`qr_${crypto.randomBytes(5).toString('hex')}`, wsId);
        db.prepare(`
          INSERT INTO quick_replies (id, workspace_id, channel_id, shortcut, title, content_text)
          VALUES (?, ?, NULL, '/close', 'ขอบคุณลูกค้า', 'ขอบคุณที่ใช้บริการครับ หากมีข้อสงสัยเพิ่มเติมทักมาได้ตลอดเลยนะครับ')
        `).run(`qr_${crypto.randomBytes(5).toString('hex')}`, wsId);

        db.prepare(`
          INSERT INTO campaigns (id, workspace_id, name, channel_id, required_rules, reply_template, min_confidence, is_active, created_at)
          VALUES (?, ?, 'กิจกรรมแจกโค้ด Gift Voucher', NULL, 'ลูกค้าต้องส่งหลักฐานตามกติกาของร้านให้ครบถ้วน', 'ยินดีด้วยครับ! รหัส Gift Voucher ของคุณคือ: {{code}} (ใช้ได้ 1 ครั้ง)', 90, 1, ?)
        `).run(`camp_${crypto.randomBytes(5).toString('hex')}`, wsId, nowIso);

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return {
        workspace: this.listWorkspacesWithStats().find((w) => w.id === wsId),
        owner: this.getAgentById(ownerId),
      };
    },

    updateWorkspace(id, {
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
      const existing = this.getWorkspaceById(id);
      if (!existing) return null;

      if (typeof name === 'string' && name.trim()) {
        db.prepare('UPDATE workspaces SET name = ? WHERE id = ?').run(name.trim(), id);
      }
      if (typeof planCode === 'string' && planCode.trim()) {
        db.prepare('UPDATE workspaces SET plan_code = ? WHERE id = ?').run(planCode.trim().toLowerCase(), id);
      }
      if (maxChannels !== undefined && maxChannels !== null) {
        db.prepare('UPDATE workspaces SET max_channels = ? WHERE id = ?').run(Math.max(1, Number(maxChannels)), id);
      }
      if (maxAgents !== undefined && maxAgents !== null) {
        db.prepare('UPDATE workspaces SET max_agents = ? WHERE id = ?').run(Math.max(1, Number(maxAgents)), id);
      }
      if (typeof aiEnabled === 'boolean') {
        db.prepare('UPDATE workspaces SET ai_enabled = ? WHERE id = ?').run(aiEnabled ? 1 : 0, id);
      }
      if (sessionTtlHours !== undefined && sessionTtlHours !== null && Number.isFinite(Number(sessionTtlHours))) {
        const clampedHours = Math.max(1, Math.min(72, Math.round(Number(sessionTtlHours))));
        db.prepare('UPDATE workspaces SET session_ttl_hours = ? WHERE id = ?').run(clampedHours, id);
      }
      if (typeof require2faOnboarding === 'boolean') {
        db.prepare('UPDATE workspaces SET require_2fa_onboarding = ? WHERE id = ?').run(require2faOnboarding ? 1 : 0, id);
      }
      if (typeof bundleEnterEnabled === 'boolean') {
        db.prepare('UPDATE workspaces SET bundle_enter_enabled = ? WHERE id = ?').run(bundleEnterEnabled ? 1 : 0, id);
      }
      if (bundleDelaySec !== undefined && bundleDelaySec !== null && Number.isFinite(Number(bundleDelaySec))) {
        const clampedSec = Math.max(0, Math.min(30, Math.round(Number(bundleDelaySec))));
        db.prepare('UPDATE workspaces SET bundle_delay_sec = ? WHERE id = ?').run(clampedSec, id);
      }
      if (typeof autoPauseWebhooksEnabled === 'boolean') {
        db.prepare('UPDATE workspaces SET auto_pause_webhooks_enabled = ? WHERE id = ?').run(autoPauseWebhooksEnabled ? 1 : 0, id);
      }
      if (autoPauseThresholdMin !== undefined && autoPauseThresholdMin !== null && Number.isFinite(Number(autoPauseThresholdMin))) {
        const clampedMin = Math.max(1, Math.min(30, Math.round(Number(autoPauseThresholdMin))));
        db.prepare('UPDATE workspaces SET auto_pause_threshold_min = ? WHERE id = ?').run(clampedMin, id);
      }
      if (typeof autoPauseOnPrimaryDown === 'boolean') {
        db.prepare('UPDATE workspaces SET auto_pause_on_primary_down = ? WHERE id = ?').run(autoPauseOnPrimaryDown ? 1 : 0, id);
      }
      if (typeof isActive === 'boolean') {
        if (id === 'ws_default' && !isActive) {
          const err = new Error('ไม่สามารถระงับองค์กรหลักของระบบได้');
          err.statusCode = 400;
          throw err;
        }
        db.prepare('UPDATE workspaces SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, id);
      }
      if (typeof contactNotes === 'string') {
        db.prepare('UPDATE workspaces SET contact_notes = ? WHERE id = ?').run(contactNotes.trim(), id);
      }
      if ((typeof ownerName === 'string' && ownerName.trim()) || (typeof ownerEmail === 'string' && ownerEmail.trim())) {
        const owner = db.prepare(`
          SELECT id, display_name, email
          FROM agents
          WHERE workspace_id = ?
          ORDER BY (role = 'super_admin') DESC, (role = 'owner') DESC, (role = 'supervisor') DESC, id ASC
          LIMIT 1
        `).get(id);
        if (owner) {
          if (typeof ownerEmail === 'string' && ownerEmail.trim()) {
            const cleanEmail = ownerEmail.trim().toLowerCase();
            if (cleanEmail !== String(owner.email || '').toLowerCase()) {
              const dup = db.prepare('SELECT id FROM agents WHERE LOWER(email) = ? AND id != ?').get(cleanEmail, owner.id);
              if (dup) {
                const err = new Error('อีเมลเจ้าของบัญชีนี้ถูกใช้งานโดยบัญชีอื่นแล้ว');
                err.statusCode = 409;
                throw err;
              }
              db.prepare('UPDATE agents SET email = ? WHERE id = ?').run(cleanEmail, owner.id);
            }
          }
          if (typeof ownerName === 'string' && ownerName.trim()) {
            db.prepare('UPDATE agents SET display_name = ? WHERE id = ?').run(ownerName.trim(), owner.id);
          }
        }
      }
      if (extendDays !== undefined && Number(extendDays) > 0) {
        const baseMs = existing.expires_at && Date.parse(existing.expires_at) > Date.now()
          ? Date.parse(existing.expires_at)
          : Date.now();
        const nextIso = new Date(baseMs + Number(extendDays) * 86_400_000).toISOString();
        db.prepare('UPDATE workspaces SET expires_at = ?, is_active = 1 WHERE id = ?').run(nextIso, id);
      } else if (expiresAt !== undefined) {
        db.prepare('UPDATE workspaces SET expires_at = ? WHERE id = ?').run(
          expiresAt ? String(expiresAt).trim() : null,
          id
        );
      }
      return this.listWorkspacesWithStats().find((w) => w.id === id);
    },

    deleteWorkspace(id) {
      if (id === 'ws_default') {
        const err = new Error('ไม่สามารถลบองค์กรหลักของระบบได้');
        err.statusCode = 400;
        throw err;
      }
      const existing = this.getWorkspaceById(id);
      if (!existing) return null;
      const res = db.prepare('DELETE FROM workspaces WHERE id = ?').run(id);
      return res.changes > 0 ? { deleted: true, id, name: existing.name } : null;
    },

    resetWorkspaceOwnerPassword(workspaceId, customTempPassword = '') {
      const ws = this.getWorkspaceById(workspaceId);
      if (!ws) return null;
      const owner = db.prepare(`
        SELECT id, display_name, email, role
        FROM agents
        WHERE workspace_id = ?
        ORDER BY (role = 'owner') DESC, (role = 'supervisor') DESC, (role = 'admin') DESC, id ASC
        LIMIT 1
      `).get(workspaceId);
      if (!owner) {
        const err = new Error('ไม่พบบัญชี Owner ในองค์กรนี้');
        err.statusCode = 404;
        throw err;
      }
      const tempPassword = String(customTempPassword || '').trim() || `Dm${crypto.randomBytes(4).toString('hex')}`;
      const pwHash = hashPassword(tempPassword);
      db.prepare('UPDATE agents SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(pwHash, owner.id);
      return {
        workspaceId,
        ownerId: owner.id,
        ownerName: owner.display_name,
        ownerEmail: owner.email,
        tempPassword,
        mustChangePassword: true,
      };
    },

    listAgents(workspaceId = null) {
      if (workspaceId) ensureWorkspaceDefaultRoles(workspaceId);
      const sql = workspaceId
        ? 'SELECT id, workspace_id, display_name, email, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active, must_change_password, must_setup_2fa, totp_enabled, session_version, last_login_at FROM agents WHERE workspace_id = ? ORDER BY id ASC'
        : 'SELECT id, workspace_id, display_name, email, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active, must_change_password, must_setup_2fa, totp_enabled, session_version, last_login_at FROM agents ORDER BY id ASC';
      const rows = workspaceId ? db.prepare(sql).all(workspaceId) : db.prepare(sql).all();
      const deptRows = workspaceId
        ? db.prepare('SELECT workspace_id, name, color, permissions FROM workspace_departments WHERE workspace_id = ?').all(workspaceId)
        : db.prepare('SELECT workspace_id, name, color, permissions FROM workspace_departments').all();
      const deptMap = new Map(
        deptRows.map((d) => [`${d.workspace_id}::${String(d.name).trim().toLowerCase()}`, d])
      );
      const roleRows = workspaceId
        ? db.prepare('SELECT id, workspace_id, name, color, permissions FROM workspace_roles WHERE workspace_id = ?').all(workspaceId)
        : db.prepare('SELECT id, workspace_id, name, color, permissions FROM workspace_roles').all();
      const roleMap = new Map(roleRows.map((r) => [r.id, r]));

      return rows.map((a) => {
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
          channel_ids: getAgentChannelIds(a.id),
        };
      });
    },

    getAgentById(id) {
      const a = db
        .prepare('SELECT id, workspace_id, display_name, email, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active, must_change_password, must_setup_2fa, totp_enabled, session_version, last_login_at FROM agents WHERE id = ?')
        .get(id);
      if (!a) return null;
      ensureWorkspaceDefaultRoles(a.workspace_id || 'ws_default');
      const fresh = db
        .prepare('SELECT id, workspace_id, display_name, email, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active, must_change_password, must_setup_2fa, totp_enabled, session_version, last_login_at FROM agents WHERE id = ?')
        .get(id);
      const ownPerms = sanitizePermissions(safeJsonParse(fresh.permissions, {}));
      const deptEntry = fresh.department
        ? db
            .prepare('SELECT color, permissions FROM workspace_departments WHERE workspace_id = ? AND LOWER(name) = LOWER(?) LIMIT 1')
            .get(fresh.workspace_id || 'ws_default', String(fresh.department).trim())
        : null;
      const deptPerms = deptEntry ? sanitizePermissions(safeJsonParse(deptEntry.permissions, {})) : {};
      const roleEntry = fresh.role_id
        ? db.prepare('SELECT id, name, color, permissions FROM workspace_roles WHERE id = ?').get(fresh.role_id)
        : null;
      const customRolePerms = roleEntry ? sanitizePermissions(safeJsonParse(roleEntry.permissions, {})) : null;
      const effectivePerms = resolveEffectivePermissions(fresh.role, ownPerms, deptPerms, customRolePerms);
      const isSuper = isSuperAdminRole(fresh.role);
      return {
        ...fresh,
        role_id: fresh.role_id || null,
        role_name: isSuper ? 'Super Admin' : (roleEntry?.name || fresh.role),
        role_color: isSuper ? '#7c3aed' : (roleEntry?.color || null),
        department: fresh.department || '',
        job_title: fresh.job_title || '',
        full_name: fresh.full_name || '',
        birth_date: fresh.birth_date || '',
        department_color: deptEntry?.color || null,
        custom_permissions: ownPerms,
        permissions: effectivePerms,
        is_active: Boolean(fresh.is_active),
        must_change_password: Boolean(fresh.must_change_password),
        must_setup_2fa: Boolean(fresh.must_setup_2fa),
        totp_enabled: Boolean(fresh.totp_enabled),
        session_version: Number(fresh.session_version || 1),
        is_super_admin: isSuper,
        is_manager: isSuper || Boolean(effectivePerms.can_manage_agents || effectivePerms.can_manage_channels || (!roleEntry && isManagerRole(fresh.role))),
        channel_ids: getAgentChannelIds(fresh.id),
      };
    },

    getAgentAuthSecretsById(id) {
      const row = db
        .prepare('SELECT id, email, password_hash, is_active, totp_enabled, totp_secret_encrypted, totp_recovery_hashes FROM agents WHERE id = ?')
        .get(id);
      if (!row) return null;
      return {
        ...row,
        is_active: Boolean(row.is_active),
        totp_enabled: Boolean(row.totp_enabled),
        totp_recovery_hashes: safeJsonParse(row.totp_recovery_hashes, []),
      };
    },

    enableAgentTotp(agentId, { secretEncrypted, recoveryHashes = [] }) {
      db.prepare(`
        UPDATE agents
        SET totp_enabled = 1, must_setup_2fa = 0, totp_secret_encrypted = ?, totp_recovery_hashes = ?
        WHERE id = ?
      `).run(secretEncrypted, JSON.stringify(recoveryHashes), agentId);
      return this.getAgentById(agentId);
    },

    disableAgentTotp(agentId) {
      db.prepare(`
        UPDATE agents
        SET totp_enabled = 0, totp_secret_encrypted = NULL, totp_recovery_hashes = '[]'
        WHERE id = ?
      `).run(agentId);
      return this.getAgentById(agentId);
    },

    updateAgentRecoveryHashes(agentId, recoveryHashes = []) {
      db.prepare('UPDATE agents SET totp_recovery_hashes = ? WHERE id = ?').run(
        JSON.stringify(recoveryHashes),
        agentId
      );
    },

    getAgentByEmailWithHash(email) {
      return db
        .prepare('SELECT * FROM agents WHERE LOWER(email) = LOWER(?)')
        .get(String(email || '').trim()) || null;
    },

    recordAgentLogin(agentId) {
      db.prepare('UPDATE agents SET last_login_at = ? WHERE id = ?').run(new Date().toISOString(), agentId);
    },

    createAgent({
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
      ensureWorkspaceDefaultRoles(workspaceId);
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!displayName || !cleanEmail || !password) {
        const err = new Error('กรุณากรอกชื่อ อีเมล และรหัสผ่านให้ครบ');
        err.statusCode = 400;
        throw err;
      }
      let resolvedRoleId = roleId || null;
      let resolvedLegacyRole = role || 'agent';
      if (resolvedRoleId) {
        const customRole = db
          .prepare('SELECT id, permissions FROM workspace_roles WHERE id = ? AND workspace_id = ?')
          .get(resolvedRoleId, workspaceId);
        if (!customRole) {
          const err = new Error('ไม่พบ Role ที่เลือกในองค์กรนี้');
          err.statusCode = 400;
          throw err;
        }
        resolvedLegacyRole = deriveLegacyRoleFromPermissions(safeJsonParse(customRole.permissions, {}));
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
        const fallbackRow = db
          .prepare('SELECT id FROM workspace_roles WHERE id = ? AND workspace_id = ?')
          .get(`role_${workspaceId}_${fallbackKey}`, workspaceId);
        resolvedRoleId = fallbackRow?.id || null;
      }
      const ws = this.getWorkspaceById(workspaceId);
      if (ws) {
        const currentAgents = db.prepare('SELECT COUNT(*) AS cnt FROM agents WHERE workspace_id = ?').get(workspaceId)?.cnt || 0;
        if (Number(currentAgents) >= ws.max_agents) {
          const err = new Error(`จำนวนแอดมินครบโควตาของแพ็กเกจแล้ว (${currentAgents}/${ws.max_agents} คน) กรุณาอัปเกรดแพ็กเกจ`);
          err.statusCode = 403;
          throw err;
        }
      }

      const existing = this.getAgentByEmailWithHash(cleanEmail);
      if (existing) {
        const err = new Error('อีเมลนี้ถูกใช้งานแล้ว');
        err.statusCode = 409;
        throw err;
      }

      const id = `agent_${crypto.randomBytes(4).toString('hex')}`;
      const pwHash = hashPassword(password);

      db.exec('BEGIN IMMEDIATE');
      try {
        const wsForPolicy = this.getWorkspaceById(workspaceId);
        const require2faFlag = wsForPolicy?.require_2fa_onboarding === false ? 0 : 1;
        const sanitizedPerms = sanitizePermissions(permissions);
        if (Array.isArray(channelIds) && channelIds.length > 0 && resolvedLegacyRole === 'agent' && sanitizedPerms.can_see_all_channels === undefined) {
          sanitizedPerms.can_see_all_channels = false;
        }
        const cleanPerms = JSON.stringify(sanitizedPerms);
        const cleanBirthDate = /^\d{4}-\d{2}-\d{2}$/.test(String(birthDate || '').trim()) ? String(birthDate).trim() : '';
        db.prepare(`
          INSERT INTO agents (id, workspace_id, display_name, email, password_hash, must_change_password, must_setup_2fa, role, role_id, department, job_title, full_name, birth_date, permissions, avatar_color, is_active)
          VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `).run(id, workspaceId, displayName.trim(), cleanEmail, pwHash, require2faFlag, resolvedLegacyRole, resolvedRoleId, String(department || '').trim().slice(0, 80), String(jobTitle || '').trim().slice(0, 80), String(fullName || '').trim().slice(0, 120), cleanBirthDate, cleanPerms, avatarColor || '#2563eb');

        if (Array.isArray(channelIds) && channelIds.length > 0) {
          const validCh = db.prepare('SELECT id FROM channels WHERE id = ? AND workspace_id = ?');
          const ins = db.prepare('INSERT OR IGNORE INTO agent_channel_permissions (agent_id, channel_id) VALUES (?, ?)');
          for (const chId of channelIds) {
            if (validCh.get(chId, workspaceId)) {
              ins.run(id, chId);
            }
          }
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return this.getAgentById(id);
    },

    updateAgent(agentId, { displayName, role, roleId, department, jobTitle, fullName, birthDate, permissions, permissionPatch, shopScope, isActive, password, channelIds, resetTotp, forceLogout }, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT id, workspace_id, role, permissions FROM agents WHERE id = ?').get(agentId);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขบัญชีแอดมินนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        if (typeof displayName === 'string' && displayName.trim()) {
          db.prepare('UPDATE agents SET display_name = ? WHERE id = ?').run(displayName.trim(), agentId);
        }
        if (roleId && existing.role !== 'super_admin') {
          const customRole = db
            .prepare('SELECT id, permissions FROM workspace_roles WHERE id = ? AND workspace_id = ?')
            .get(roleId, existing.workspace_id);
          if (!customRole) {
            const err = new Error('ไม่พบ Role ที่เลือกในองค์กรนี้');
            err.statusCode = 400;
            throw err;
          }
          const derivedLegacy = deriveLegacyRoleFromPermissions(safeJsonParse(customRole.permissions, {}));
          db.prepare('UPDATE agents SET role_id = ?, role = ? WHERE id = ?').run(roleId, derivedLegacy, agentId);
        } else if (role && ['owner', 'admin', 'supervisor', 'agent'].includes(role) && existing.role !== 'super_admin') {
          db.prepare('UPDATE agents SET role = ? WHERE id = ?').run(role, agentId);
        }
        if (typeof department === 'string') {
          db.prepare('UPDATE agents SET department = ? WHERE id = ?').run(department.trim().slice(0, 80), agentId);
        }
        if (typeof jobTitle === 'string') {
          db.prepare('UPDATE agents SET job_title = ? WHERE id = ?').run(jobTitle.trim().slice(0, 80), agentId);
        }
        if (typeof fullName === 'string') {
          db.prepare('UPDATE agents SET full_name = ? WHERE id = ?').run(fullName.trim().slice(0, 120), agentId);
        }
        if (typeof birthDate === 'string') {
          const cleanDob = birthDate.trim();
          if (cleanDob && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
            const err = new Error('รูปแบบวันเกิดไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
            err.statusCode = 400;
            throw err;
          }
          db.prepare('UPDATE agents SET birth_date = ? WHERE id = ?').run(cleanDob, agentId);
        }
        if (permissions !== undefined && permissions !== null && typeof permissions === 'object') {
          db.prepare('UPDATE agents SET permissions = ? WHERE id = ?').run(
            JSON.stringify(sanitizePermissions(permissions)),
            agentId
          );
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
          db.prepare('UPDATE agents SET permissions = ? WHERE id = ?').run(
            JSON.stringify(currentOwnPerms),
            agentId
          );
        }
        if (typeof isActive === 'boolean') {
          db.prepare('UPDATE agents SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, agentId);
        }
        if (typeof password === 'string' && password.length > 0) {
          const pwHash = hashPassword(password);
          db.prepare('UPDATE agents SET password_hash = ?, must_change_password = 1, session_version = COALESCE(session_version, 1) + 1 WHERE id = ?').run(pwHash, agentId);
        }
        if (resetTotp === true) {
          db.prepare("UPDATE agents SET totp_enabled = 0, must_setup_2fa = 1, totp_secret_encrypted = NULL, totp_recovery_hashes = '[]' WHERE id = ?").run(agentId);
        }
        if (forceLogout === true || isActive === false) {
          db.prepare('UPDATE agents SET session_version = COALESCE(session_version, 1) + 1 WHERE id = ?').run(agentId);
        }
        if (Array.isArray(channelIds)) {
          db.prepare('DELETE FROM agent_channel_permissions WHERE agent_id = ?').run(agentId);
          const validCh = db.prepare('SELECT id FROM channels WHERE id = ? AND workspace_id = ?');
          const ins = db.prepare('INSERT OR IGNORE INTO agent_channel_permissions (agent_id, channel_id) VALUES (?, ?)');
          for (const chId of channelIds) {
            if (validCh.get(chId, existing.workspace_id)) {
              ins.run(agentId, chId);
            }
          }
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return this.getAgentById(agentId);
    },

    deleteAgent(agentId, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT id, workspace_id, display_name, email, role FROM agents WHERE id = ?').get(agentId);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบบัญชีแอดมินนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('UPDATE conversations SET last_read_by_agent_id = NULL WHERE last_read_by_agent_id = ?').run(agentId);
        db.prepare('DELETE FROM agents WHERE id = ?').run(agentId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return { deleted: true, id: existing.id, display_name: existing.display_name, email: existing.email };
    },

    updateAgentPassword(agentId, newPassword, { rotateSession = true } = {}) {
      const pwHash = hashPassword(newPassword);
      if (rotateSession) {
        db.prepare('UPDATE agents SET password_hash = ?, must_change_password = 0, session_version = COALESCE(session_version, 1) + 1 WHERE id = ?').run(pwHash, agentId);
      } else {
        db.prepare('UPDATE agents SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(pwHash, agentId);
      }
    },

    updateAgentProfile(agentId, { displayName, fullName, birthDate } = {}) {
      if (typeof displayName === 'string' && displayName.trim()) {
        db.prepare('UPDATE agents SET display_name = ? WHERE id = ?').run(displayName.trim().slice(0, 80), agentId);
      }
      if (typeof fullName === 'string') {
        db.prepare('UPDATE agents SET full_name = ? WHERE id = ?').run(fullName.trim().slice(0, 120), agentId);
      }
      if (typeof birthDate === 'string') {
        const cleanDob = birthDate.trim();
        if (cleanDob && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
          const err = new Error('รูปแบบวันเกิดไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
          err.statusCode = 400;
          throw err;
        }
        db.prepare('UPDATE agents SET birth_date = ? WHERE id = ?').run(cleanDob, agentId);
      }
      return this.getAgentById(agentId);
    },

    listQuickReplies(channelId = null, workspaceId = null) {
      const where = [];
      const params = [];
      if (workspaceId) {
        where.push('qr.workspace_id = ?');
        params.push(workspaceId);
      }
      if (channelId) {
        where.push('(qr.channel_id IS NULL OR qr.channel_id = ?)');
        params.push(channelId);
      }
      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      return db.prepare(`
        SELECT qr.id, qr.workspace_id, qr.channel_id, qr.shortcut, qr.title, qr.content_text, qr.media_url,
               qr.extra_bubbles_json, qr.line_quick_replies_json, ch.shop_code, ch.platform
        FROM quick_replies qr
        LEFT JOIN channels ch ON ch.id = qr.channel_id
        ${whereClause}
        ORDER BY (qr.channel_id IS NULL) ASC, ch.shop_code ASC, qr.shortcut ASC
      `).all(...params).map((row) => ({
        ...row,
        extra_bubbles: safeJsonParse(row.extra_bubbles_json, []),
        line_quick_replies: safeJsonParse(row.line_quick_replies_json, []),
      }));
    },

    createQuickReply({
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

      db.prepare(`
        INSERT INTO quick_replies (
          id, workspace_id, channel_id, shortcut, title, content_text, media_url,
          extra_bubbles_json, line_quick_replies_json
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        workspaceId,
        channelId || null,
        normalizedShortcut,
        title.trim(),
        String(contentText || '').trim(),
        mediaUrl || null,
        JSON.stringify(cleanExtra),
        JSON.stringify(cleanQrButtons)
      );

      const row = db.prepare(`
        SELECT qr.id, qr.workspace_id, qr.channel_id, qr.shortcut, qr.title, qr.content_text, qr.media_url,
               qr.extra_bubbles_json, qr.line_quick_replies_json, ch.shop_code, ch.platform
        FROM quick_replies qr
        LEFT JOIN channels ch ON ch.id = qr.channel_id
        WHERE qr.id = ?
      `).get(id);
      return row
        ? { ...row, extra_bubbles: safeJsonParse(row.extra_bubbles_json, []), line_quick_replies: safeJsonParse(row.line_quick_replies_json, []) }
        : null;
    },

    updateQuickReply(
      id,
      { channelId = null, shortcut, title, contentText, mediaUrl = null, extraBubbles = [], lineQuickReplies = [] },
      { workspaceId = null } = {}
    ) {
      const existing = db.prepare('SELECT id, workspace_id FROM quick_replies WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) return null;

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

      db.prepare(`
        UPDATE quick_replies
        SET channel_id = ?, shortcut = ?, title = ?, content_text = ?, media_url = ?,
            extra_bubbles_json = ?, line_quick_replies_json = ?
        WHERE id = ?
      `).run(
        channelId || null,
        normalizedShortcut,
        title.trim(),
        String(contentText || '').trim(),
        mediaUrl || null,
        JSON.stringify(cleanExtra),
        JSON.stringify(cleanQrButtons),
        id
      );

      const row = db.prepare(`
        SELECT qr.id, qr.workspace_id, qr.channel_id, qr.shortcut, qr.title, qr.content_text, qr.media_url,
               qr.extra_bubbles_json, qr.line_quick_replies_json, ch.shop_code, ch.platform
        FROM quick_replies qr
        LEFT JOIN channels ch ON ch.id = qr.channel_id
        WHERE qr.id = ?
      `).get(id);
      return row
        ? { ...row, extra_bubbles: safeJsonParse(row.extra_bubbles_json, []), line_quick_replies: safeJsonParse(row.line_quick_replies_json, []) }
        : null;
    },

    deleteQuickReply(id, { workspaceId = null } = {}) {
      if (workspaceId) {
        const result = db.prepare('DELETE FROM quick_replies WHERE id = ? AND workspace_id = ?').run(id, workspaceId);
        return result.changes > 0;
      }
      const result = db.prepare('DELETE FROM quick_replies WHERE id = ?').run(id);
      return result.changes > 0;
    },

    listCustomStickers(workspaceId = 'ws_default') {
      return db
        .prepare('SELECT * FROM custom_stickers WHERE workspace_id = ? ORDER BY created_at DESC')
        .all(workspaceId);
    },

    createCustomSticker({ workspaceId = 'ws_default', label = '', mediaUrl }) {
      const id = `stk_${crypto.randomBytes(5).toString('hex')}`;
      const nowIso = new Date().toISOString();
      db.prepare('INSERT INTO custom_stickers (id, workspace_id, label, media_url, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, workspaceId, String(label || '').trim(), mediaUrl, nowIso);
      return db.prepare('SELECT * FROM custom_stickers WHERE id = ?').get(id);
    },

    deleteCustomSticker(id, { workspaceId = null } = {}) {
      const res = workspaceId
        ? db.prepare('DELETE FROM custom_stickers WHERE id = ? AND workspace_id = ?').run(id, workspaceId)
        : db.prepare('DELETE FROM custom_stickers WHERE id = ?').run(id);
      return res.changes > 0;
    },

    listChannelsWithStats(allowedChannelIds = null, workspaceId = null) {
      if (Array.isArray(allowedChannelIds) && allowedChannelIds.length === 0) {
        return [];
      }
      const where = [];
      const params = [];
      if (workspaceId) {
        where.push('c.workspace_id = ?');
        params.push(workspaceId);
      }
      if (Array.isArray(allowedChannelIds)) {
        where.push(`c.id IN (${allowedChannelIds.map(() => '?').join(',')})`);
        params.push(...allowedChannelIds);
      }
      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';

      const rows = db.prepare(`
        SELECT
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
          COALESCE(SUM(CASE WHEN conv.status != 'resolved' THEN conv.unread_count ELSE 0 END), 0) AS unread_count,
          COUNT(CASE WHEN conv.status != 'resolved' THEN 1 END) AS open_conversations,
          COUNT(conv.id) AS total_conversations
        FROM channels c
        LEFT JOIN conversations conv ON conv.channel_id = c.id
        ${whereClause}
        GROUP BY c.id
        ORDER BY c.platform DESC, c.shop_code ASC
      `).all(...params);

      return rows.map((row) => {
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

    getChannelById(id) {
      return db.prepare('SELECT * FROM channels WHERE id = ?').get(id) || null;
    },

    getChannelByWebhookKey(platform, webhookKey) {
      return db
        .prepare('SELECT * FROM channels WHERE platform = ? AND webhook_path_key = ?')
        .get(platform, webhookKey) || null;
    },

    getChannelByExternalId(platform, externalChannelId) {
      return db
        .prepare('SELECT * FROM channels WHERE platform = ? AND external_channel_id = ?')
        .get(platform, String(externalChannelId)) || null;
    },

    createChannel({ workspaceId = 'ws_default', shopCode, name, platform, externalChannelId, accessToken, channelSecret, themeColor = null }) {
      const ws = this.getWorkspaceById(workspaceId);
      if (ws) {
        const currentCount = db.prepare('SELECT COUNT(*) AS cnt FROM channels WHERE workspace_id = ?').get(workspaceId)?.cnt || 0;
        if (Number(currentCount) >= ws.max_channels) {
          const err = new Error(`จำนวนร้านค้าครบโควตาของแพ็กเกจแล้ว (${currentCount}/${ws.max_channels} ร้าน) กรุณาอัปเกรดแพ็กเกจ`);
          err.statusCode = 403;
          throw err;
        }
      }

      const id = `ch_${platform}_${shopCode}_${crypto.randomBytes(3).toString('hex')}`;
      const baseKey = String(shopCode).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'shop';
      const keyTaken = db.prepare('SELECT id FROM channels WHERE webhook_path_key = ?').get(baseKey);
      const webhookPathKey = keyTaken ? `${baseKey}_${crypto.randomBytes(2).toString('hex')}` : baseKey;

      const accessTokenEnc = encryptSecret(accessToken || `mock_${platform}_token_${shopCode}`, encryptionKey);
      const channelSecretEnc = channelSecret ? encryptSecret(channelSecret, encryptionKey) : null;
      const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(themeColor || '').trim())
        ? String(themeColor).trim().toLowerCase()
        : null;

      db.prepare(`
        INSERT INTO channels (id, workspace_id, shop_code, name, platform, external_channel_id, access_token_enc, channel_secret_enc, webhook_path_key, theme_color, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(id, workspaceId, shopCode.trim(), name.trim(), platform, String(externalChannelId).trim(), accessTokenEnc, channelSecretEnc, webhookPathKey, cleanColor);

      return this.listChannelsWithStats(null, workspaceId).find((c) => c.id === id);
    },

    updateChannel(id, { name, externalChannelId, accessToken, channelSecret, isActive, themeColor }, { workspaceId = null } = {}) {
      const existing = this.getChannelById(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขร้านค้านอกองค์กร');
        err.statusCode = 403;
        throw err;
      }

      if (typeof name === 'string' && name.trim()) {
        db.prepare('UPDATE channels SET name = ? WHERE id = ?').run(name.trim(), id);
      }
      if (externalChannelId) {
        db.prepare('UPDATE channels SET external_channel_id = ? WHERE id = ?').run(String(externalChannelId).trim(), id);
      }
      if (typeof accessToken === 'string' && accessToken.trim()) {
        db.prepare('UPDATE channels SET access_token_enc = ? WHERE id = ?').run(
          encryptSecret(accessToken.trim(), encryptionKey),
          id
        );
      }
      if (typeof channelSecret === 'string' && channelSecret.trim()) {
        db.prepare('UPDATE channels SET channel_secret_enc = ? WHERE id = ?').run(
          encryptSecret(channelSecret.trim(), encryptionKey),
          id
        );
      }
      if (typeof isActive === 'boolean') {
        db.prepare('UPDATE channels SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, id);
      }
      if (themeColor !== undefined) {
        const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(themeColor || '').trim())
          ? String(themeColor).trim().toLowerCase()
          : null;
        db.prepare('UPDATE channels SET theme_color = ? WHERE id = ?').run(cleanColor, id);
      }
      return this.listChannelsWithStats(null, existing.workspace_id).find((c) => c.id === id);
    },

    deleteChannel(id, { workspaceId = null } = {}) {
      const existing = this.getChannelById(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบร้านค้านอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const res = db.prepare('DELETE FROM channels WHERE id = ?').run(id);
      return res.changes > 0 ? { deleted: true, id, workspaceId: existing.workspace_id, name: existing.name } : null;
    },

    findCustomer(channelId, externalUserId) {
      const row = db
        .prepare('SELECT * FROM customers WHERE channel_id = ? AND external_user_id = ?')
        .get(channelId, String(externalUserId));
      return row ? normalizeCustomer(row) : null;
    },

    upsertCustomer({ channelId, externalUserId, displayName, avatarUrl = null }) {
      const extId = String(externalUserId);
      const id = `cust_${crypto.randomBytes(6).toString('hex')}`;
      const fallbackName = displayName || `ลูกค้า ${extId.slice(-6)}`;
      db.prepare(`
        INSERT INTO customers (id, channel_id, external_user_id, display_name, avatar_url, tags, notes)
        VALUES (?, ?, ?, ?, ?, '[]', '')
        ON CONFLICT(channel_id, external_user_id) DO UPDATE SET
          display_name = CASE
            WHEN ? IS NOT NULL AND ? != '' AND customers.display_name LIKE 'ลูกค้า %' THEN ?
            ELSE customers.display_name
          END,
          avatar_url = CASE
            WHEN ? IS NOT NULL AND ? != '' AND (customers.avatar_url IS NULL OR customers.avatar_url = '') THEN ?
            ELSE customers.avatar_url
          END
      `).run(
        id,
        channelId,
        extId,
        fallbackName,
        avatarUrl || null,
        displayName || null,
        displayName || null,
        displayName || null,
        avatarUrl || null,
        avatarUrl || null,
        avatarUrl || null
      );

      const row = db
        .prepare('SELECT * FROM customers WHERE channel_id = ? AND external_user_id = ?')
        .get(channelId, extId);
      return normalizeCustomer(row);
    },

    findOrCreateConversation({ channelId, customerId, preview, timestampIso, replyToken, replyExpiresAt }) {
      let conv = db
        .prepare('SELECT * FROM conversations WHERE channel_id = ? AND customer_id = ? ORDER BY last_message_at DESC LIMIT 1')
        .get(channelId, customerId);

      if (!conv) {
        const id = `conv_${crypto.randomBytes(6).toString('hex')}`;
        db.prepare(`
          INSERT INTO conversations (
            id, channel_id, customer_id, status, unread_count,
            last_message_preview, last_message_at, last_customer_msg_at,
            line_reply_token, line_reply_expires_at
          ) VALUES (?, ?, ?, 'open', 1, ?, ?, ?, ?, ?)
        `).run(
          id, channelId, customerId, preview, timestampIso, timestampIso,
          replyToken || null, replyExpiresAt || null
        );
        return this.getConversationSummaryById(id);
      }

      db.prepare(`
        UPDATE conversations
        SET
          status = CASE WHEN status = 'resolved' THEN 'open' ELSE status END,
          is_replied = 0,
          unread_count = unread_count + 1,
          last_message_preview = ?,
          last_message_at = ?,
          last_customer_msg_at = ?,
          line_reply_token = COALESCE(?, line_reply_token),
          line_reply_expires_at = COALESCE(?, line_reply_expires_at)
        WHERE id = ?
      `).run(preview, timestampIso, timestampIso, replyToken || null, replyExpiresAt || null, conv.id);

      return this.getConversationSummaryById(conv.id);
    },

    findMessageByPlatformId(channelId, platformMessageId) {
      if (!platformMessageId) return null;
      return db
        .prepare('SELECT * FROM messages WHERE channel_id = ? AND platform_message_id = ?')
        .get(channelId, String(platformMessageId)) || null;
    },

    getMessageById(messageId) {
      if (!messageId) return null;
      return db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId) || null;
    },

    updateMessageMedia(messageId, { mediaUrl, messageType = null } = {}) {
      if (!messageId || !mediaUrl) return null;
      if (messageType) {
        db.prepare('UPDATE messages SET media_url = ?, message_type = ? WHERE id = ?').run(mediaUrl, messageType, messageId);
      } else {
        db.prepare('UPDATE messages SET media_url = ? WHERE id = ?').run(mediaUrl, messageId);
      }
      return db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId) || null;
    },

    insertMessage({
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
      db.prepare(`
        INSERT INTO messages (
          id, conversation_id, channel_id, platform_message_id,
          sender_type, sender_agent_id, message_type, content_text,
          media_url, delivery_status, delivery_method, raw_payload, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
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
        createdAt
      );

      return db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
    },

    updateConversationAfterAgentReply({ conversationId, preview, timestampIso, clearReplyToken = false }) {
      if (clearReplyToken) {
        db.prepare(`
          UPDATE conversations
          SET last_message_preview = ?, last_message_at = ?, unread_count = 0,
              is_replied = 1, last_replied_at = ?,
              line_reply_token = NULL, line_reply_expires_at = NULL
          WHERE id = ?
        `).run(preview, timestampIso, timestampIso, conversationId);
      } else {
        db.prepare(`
          UPDATE conversations
          SET last_message_preview = ?, last_message_at = ?, unread_count = 0,
              is_replied = 1, last_replied_at = ?
          WHERE id = ?
        `).run(preview, timestampIso, timestampIso, conversationId);
      }
      return this.getConversationSummaryById(conversationId);
    },

    markConversationRead(conversationId, agentId = null) {
      const nowIso = new Date().toISOString();
      if (agentId) {
        db.prepare('UPDATE conversations SET unread_count = 0, last_read_by_agent_id = ?, last_read_at = ? WHERE id = ?')
          .run(agentId, nowIso, conversationId);
      } else {
        db.prepare('UPDATE conversations SET unread_count = 0, last_read_at = ? WHERE id = ?')
          .run(nowIso, conversationId);
      }
      return this.getConversationSummaryById(conversationId);
    },

    markAgentMessagesReadByCustomer({ conversationId, upToIso }) {
      if (!conversationId || !upToIso) return 0;
      const res = db.prepare(`
        UPDATE messages
        SET delivery_status = 'read'
        WHERE conversation_id = ?
          AND sender_type = 'agent'
          AND delivery_status != 'read'
          AND created_at <= ?
      `).run(conversationId, upToIso);
      return Number(res.changes || 0);
    },

    findLatestConversationByCustomerExternalId(channelId, externalUserId) {
      const row = db.prepare(`
        SELECT conv.id
        FROM conversations conv
        JOIN customers cust ON cust.id = conv.customer_id
        WHERE conv.channel_id = ? AND cust.external_user_id = ?
        ORDER BY conv.last_message_at DESC
        LIMIT 1
      `).get(channelId, String(externalUserId));
      return row ? this.getConversationSummaryById(row.id) : null;
    },

    updateConversationMeta(
      conversationId,
      { status, assignedAgentId, tags, notes, isReplied, customerName, customerUsername, customerPhone, customerBank, customerTier, agentId = null }
    ) {
      const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId);
      if (!conv) return null;

      if (status && ['open', 'pending', 'resolved'].includes(status)) {
        db.prepare('UPDATE conversations SET status = ? WHERE id = ?').run(status, conversationId);
      }
      if (typeof isReplied === 'boolean') {
        const nowIso = new Date().toISOString();
        if (isReplied) {
          db.prepare(`
            UPDATE conversations
            SET is_replied = 1,
                unread_count = 0,
                last_replied_at = ?,
                last_read_by_agent_id = COALESCE(?, last_read_by_agent_id),
                last_read_at = ?
            WHERE id = ?
          `).run(nowIso, agentId, nowIso, conversationId);
        } else {
          db.prepare('UPDATE conversations SET is_replied = 0 WHERE id = ?').run(conversationId);
        }
      }
      if (assignedAgentId !== undefined) {
        db.prepare('UPDATE conversations SET assigned_agent_id = ? WHERE id = ?').run(
          assignedAgentId || null,
          conversationId
        );
      }
      if (Array.isArray(tags)) {
        db.prepare('UPDATE customers SET tags = ? WHERE id = ?').run(JSON.stringify(tags), conv.customer_id);
      }
      if (typeof notes === 'string') {
        db.prepare('UPDATE customers SET notes = ? WHERE id = ?').run(notes, conv.customer_id);
      }
      if (typeof customerName === 'string' && customerName.trim()) {
        db.prepare('UPDATE customers SET display_name = ? WHERE id = ?').run(
          customerName.trim().slice(0, 120),
          conv.customer_id
        );
      }
      if (typeof customerUsername === 'string') {
        db.prepare('UPDATE customers SET crm_username = ? WHERE id = ?').run(
          customerUsername.trim().slice(0, 120),
          conv.customer_id
        );
      }
      if (typeof customerPhone === 'string') {
        db.prepare('UPDATE customers SET crm_phone = ? WHERE id = ?').run(
          customerPhone.trim().slice(0, 40),
          conv.customer_id
        );
      }
      if (typeof customerBank === 'string') {
        db.prepare('UPDATE customers SET crm_bank = ? WHERE id = ?').run(
          customerBank.trim().slice(0, 160),
          conv.customer_id
        );
      }
      if (typeof customerTier === 'string' && ['normal', 'vip', 'watchlist', 'blacklist'].includes(customerTier)) {
        db.prepare('UPDATE customers SET crm_tier = ? WHERE id = ?').run(customerTier, conv.customer_id);
      }

      return this.getConversationSummaryById(conversationId);
    },

    listConversations({ platform, channelId, status, box, q, searchScope = 'all', allowedChannelIds = null, workspaceId = null } = {}) {
      if (Array.isArray(allowedChannelIds) && allowedChannelIds.length === 0) {
        return [];
      }
      const where = [];
      const params = [];
      const cleanQ = String(q || '').trim();
      const scope = ['customer', 'agent'].includes(searchScope) ? searchScope : 'all';

      if (workspaceId) {
        where.push('ch.workspace_id = ?');
        params.push(workspaceId);
      }
      if (Array.isArray(allowedChannelIds)) {
        where.push(`conv.channel_id IN (${allowedChannelIds.map(() => '?').join(',')})`);
        params.push(...allowedChannelIds);
      }
      if (platform && platform !== 'all') {
        where.push('ch.platform = ?');
        params.push(platform);
      }
      if (channelId && channelId !== 'all') {
        where.push('conv.channel_id = ?');
        params.push(channelId);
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
        where.push('conv.status = ?');
        params.push(status);
      }
      if (cleanQ) {
        const like = `%${cleanQ}%`;
        if (scope === 'customer') {
          where.push("EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.sender_type = 'customer' AND m.content_text LIKE ?)");
          params.push(like);
        } else if (scope === 'agent') {
          where.push("EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.sender_type = 'agent' AND m.content_text LIKE ?)");
          params.push(like);
        } else {
          where.push('(cust.display_name LIKE ? OR cust.crm_username LIKE ? OR cust.crm_phone LIKE ? OR cust.crm_bank LIKE ? OR cust.notes LIKE ? OR cust.tags LIKE ? OR conv.last_message_preview LIKE ? OR ch.shop_code LIKE ? OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.content_text LIKE ?))');
          params.push(like, like, like, like, like, like, like, like, like);
        }
      }

      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const rows = db.prepare(`
        SELECT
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
        LIMIT 100
      `).all(...params);

      const summaries = rows.map(formatConversationSummary);
      if (cleanQ && summaries.length > 0) {
        const like = `%${cleanQ}%`;
        const convIds = summaries.map((c) => c.id);
        const ph = convIds.map(() => '?').join(',');
        const senderClause = scope === 'customer'
          ? "AND m.sender_type = 'customer'"
          : scope === 'agent'
            ? "AND m.sender_type = 'agent'"
            : '';
        const matchRows = db.prepare(`
          SELECT
            m.id,
            m.conversation_id,
            m.sender_type,
            m.content_text,
            m.created_at,
            ag.display_name AS sender_agent_name
          FROM messages m
          LEFT JOIN agents ag ON ag.id = m.sender_agent_id
          WHERE m.conversation_id IN (${ph})
            ${senderClause}
            AND m.content_text LIKE ?
          ORDER BY m.created_at DESC
        `).all(...convIds, like);

        const matchByConv = new Map();
        const countByConv = new Map();
        for (const mr of matchRows) {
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

    getConversationCounts({ platform, channelId, q, searchScope = 'all', allowedChannelIds = null, workspaceId = null } = {}) {
      if (Array.isArray(allowedChannelIds) && allowedChannelIds.length === 0) {
        return { all: 0, unreplied: 0, pending: 0, replied: 0, resolved: 0 };
      }
      const where = [];
      const params = [];
      const cleanQ = String(q || '').trim();
      const scope = ['customer', 'agent'].includes(searchScope) ? searchScope : 'all';

      if (workspaceId) {
        where.push('ch.workspace_id = ?');
        params.push(workspaceId);
      }
      if (Array.isArray(allowedChannelIds)) {
        where.push(`conv.channel_id IN (${allowedChannelIds.map(() => '?').join(',')})`);
        params.push(...allowedChannelIds);
      }
      if (platform && platform !== 'all') {
        where.push('ch.platform = ?');
        params.push(platform);
      }
      if (channelId && channelId !== 'all') {
        where.push('conv.channel_id = ?');
        params.push(channelId);
      }
      if (cleanQ) {
        const like = `%${cleanQ}%`;
        if (scope === 'customer') {
          where.push("EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.sender_type = 'customer' AND m.content_text LIKE ?)");
          params.push(like);
        } else if (scope === 'agent') {
          where.push("EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.sender_type = 'agent' AND m.content_text LIKE ?)");
          params.push(like);
        } else {
          where.push('(cust.display_name LIKE ? OR cust.crm_username LIKE ? OR cust.crm_phone LIKE ? OR cust.crm_bank LIKE ? OR cust.notes LIKE ? OR cust.tags LIKE ? OR conv.last_message_preview LIKE ? OR ch.shop_code LIKE ? OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = conv.id AND m.content_text LIKE ?))');
          params.push(like, like, like, like, like, like, like, like, like);
        }
      }

      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const row = db.prepare(`
        SELECT
          COUNT(*) AS total_count,
          SUM(CASE WHEN conv.status = 'open' AND conv.is_replied = 0 THEN 1 ELSE 0 END) AS unreplied_count,
          SUM(CASE WHEN conv.status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
          SUM(CASE WHEN conv.status = 'open' AND conv.is_replied = 1 THEN 1 ELSE 0 END) AS replied_count,
          SUM(CASE WHEN conv.status = 'resolved' THEN 1 ELSE 0 END) AS resolved_count
        FROM conversations conv
        JOIN channels ch ON ch.id = conv.channel_id
        JOIN customers cust ON cust.id = conv.customer_id
        ${whereClause}
      `).get(...params);

      return {
        all: Number(row?.total_count || 0),
        unreplied: Number(row?.unreplied_count || 0),
        pending: Number(row?.pending_count || 0),
        replied: Number(row?.replied_count || 0),
        resolved: Number(row?.resolved_count || 0),
      };
    },

    getConversationSummaryById(id) {
      const row = db.prepare(`
        SELECT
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
        WHERE conv.id = ?
      `).get(id);

      return row ? formatConversationSummary(row) : null;
    },

    listCrmCustomers({ workspaceId = null, allowedChannelIds = null, q = '', tier = 'all', channelId = 'all', limit = 150 } = {}) {
      if (Array.isArray(allowedChannelIds) && allowedChannelIds.length === 0) return [];
      const where = [];
      const params = [];
      if (workspaceId) {
        where.push('ch.workspace_id = ?');
        params.push(workspaceId);
      }
      if (Array.isArray(allowedChannelIds)) {
        where.push(`conv.channel_id IN (${allowedChannelIds.map(() => '?').join(',')})`);
        params.push(...allowedChannelIds);
      }
      if (channelId && channelId !== 'all') {
        where.push('conv.channel_id = ?');
        params.push(channelId);
      }
      if (tier && tier !== 'all') {
        where.push('cust.crm_tier = ?');
        params.push(tier);
      }
      if (q && q.trim()) {
        where.push('(cust.display_name LIKE ? OR cust.crm_username LIKE ? OR cust.crm_phone LIKE ? OR cust.crm_bank LIKE ? OR cust.tags LIKE ? OR cust.notes LIKE ? OR ch.name LIKE ? OR ch.shop_code LIKE ?)');
        const like = `%${q.trim()}%`;
        params.push(like, like, like, like, like, like, like, like);
      }
      const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const rows = db.prepare(`
        SELECT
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
        LIMIT ?
      `).all(...params, Math.max(1, Math.min(300, Number(limit) || 150)));
      return rows.map((r) => ({
        ...r,
        customer_username: r.customer_username || '',
        customer_phone: r.customer_phone || '',
        customer_bank: r.customer_bank || '',
        customer_tier: r.customer_tier || 'normal',
        customer_tags: safeJsonParse(r.customer_tags, []),
        customer_notes: r.customer_notes || '',
      }));
    },

    createAuditLog({ workspaceId = 'ws_default', actor = null, category = 'system', action = 'event', targetType = '', targetId = '', summary = '', details = {} } = {}) {
      const id = `alog_${crypto.randomBytes(6).toString('hex')}`;
      const nowIso = new Date().toISOString();
      db.prepare(`
        INSERT INTO audit_logs (id, workspace_id, actor_id, actor_name, actor_role, category, action, target_type, target_id, summary, details_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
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
        nowIso
      );
      return { id, created_at: nowIso };
    },

    listAuditLogs({ workspaceId = 'ws_default', category = 'all', q = '', limit = 150 } = {}) {
      const where = ['workspace_id = ?'];
      const params = [workspaceId];
      if (category && category !== 'all') {
        where.push('category = ?');
        params.push(category);
      }
      if (q && q.trim()) {
        where.push('(actor_name LIKE ? OR summary LIKE ? OR action LIKE ? OR target_id LIKE ?)');
        const like = `%${q.trim()}%`;
        params.push(like, like, like, like);
      }
      const rows = db.prepare(`
        SELECT *
        FROM audit_logs
        WHERE ${where.join(' AND ')}
        ORDER BY created_at DESC
        LIMIT ?
      `).all(...params, Math.max(1, Math.min(300, Number(limit) || 150)));
      return rows.map((r) => ({
        ...r,
        details: safeJsonParse(r.details_json, {}),
      }));
    },

    getConversationMessages(conversationId) {
      return db.prepare(`
        SELECT
          m.*,
          ag.display_name AS sender_agent_name
        FROM messages m
        LEFT JOIN agents ag ON ag.id = m.sender_agent_id
        WHERE m.conversation_id = ?
        ORDER BY m.created_at ASC
      `).all(conversationId);
    },

    logWebhookEvent({ platform, channelId = null, status = 'processed', errorMessage = null, payload }) {
      db.prepare(`
        INSERT INTO webhook_events (platform, channel_id, status, error_message, payload)
        VALUES (?, ?, ?, ?, ?)
      `).run(platform, channelId, status, errorMessage, typeof payload === 'string' ? payload : JSON.stringify(payload));
    },

    cleanupOldWebhookEvents(retentionDays = 14) {
      const days = Math.max(1, Number(retentionDays || 14));
      const res = db
        .prepare(`DELETE FROM webhook_events WHERE datetime(received_at) < datetime('now', ?)`)
        .run(`-${days} days`);
      return Number(res.changes || 0);
    },

    // -------------------------------------------------------------------------
    // Campaigns, Gift Vouchers (1 code / 1 time) & AI Evidence Submissions
    // -------------------------------------------------------------------------
    listCampaignsWithStats(workspaceId = null) {
      const whereClause = workspaceId ? 'WHERE c.workspace_id = ?' : '';
      const params = workspaceId ? [workspaceId] : [];
      const rows = db.prepare(`
        SELECT
          c.*,
          ch.shop_code,
          ch.platform,
          COUNT(v.id) AS total_vouchers,
          SUM(CASE WHEN v.status = 'available' THEN 1 ELSE 0 END) AS available_vouchers,
          SUM(CASE WHEN v.status = 'claimed' THEN 1 ELSE 0 END) AS claimed_vouchers
        FROM campaigns c
        LEFT JOIN channels ch ON ch.id = c.channel_id
        LEFT JOIN vouchers v ON v.campaign_id = c.id
        ${whereClause}
        GROUP BY c.id
        ORDER BY c.created_at DESC
      `).all(...params);

      return rows.map((r) => ({
        ...r,
        is_active: Boolean(r.is_active),
        total_vouchers: Number(r.total_vouchers || 0),
        available_vouchers: Number(r.available_vouchers || 0),
        claimed_vouchers: Number(r.claimed_vouchers || 0),
      }));
    },

    getCampaignById(id) {
      return db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) || null;
    },

    createCampaign({ workspaceId = 'ws_default', name, channelId = null, requiredRules, replyTemplate, minConfidence = 90 }) {
      const id = `camp_${crypto.randomBytes(5).toString('hex')}`;
      db.prepare(`
        INSERT INTO campaigns (id, workspace_id, name, channel_id, required_rules, reply_template, min_confidence, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        id,
        workspaceId,
        name.trim(),
        channelId || null,
        requiredRules.trim(),
        replyTemplate.trim(),
        Math.max(50, Math.min(100, Number(minConfidence || 90)))
      );
      return this.listCampaignsWithStats(workspaceId).find((c) => c.id === id);
    },

    importVouchers(campaignId, rows) {
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO vouchers (id, campaign_id, code, reward_value, expires_at, status)
        VALUES (?, ?, ?, ?, ?, 'available')
      `);
      let inserted = 0;
      let skipped = 0;

      db.exec('BEGIN IMMEDIATE');
      try {
        for (const r of rows) {
          const code = String(r.code || '').trim();
          if (!code) continue;
          const res = stmt.run(
            `vch_${crypto.randomBytes(6).toString('hex')}`,
            campaignId,
            code,
            String(r.rewardValue || ''),
            String(r.expiresAt || '')
          );
          if (res.changes > 0) inserted += 1;
          else skipped += 1;
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return { inserted, skipped };
    },

    listVouchers(campaignId) {
      return db.prepare(`
        SELECT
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
        WHERE v.campaign_id = ?
        ORDER BY (v.status = 'claimed') DESC, v.claimed_at DESC, v.rowid ASC
      `).all(campaignId);
    },

    findCustomerClaimInCampaign(campaignId, customerId) {
      return db.prepare(`
        SELECT v.id, v.code, v.reward_value, v.claimed_at
        FROM vouchers v
        WHERE v.campaign_id = ? AND v.claimed_by_customer_id = ? AND v.status = 'claimed'
        LIMIT 1
      `).get(campaignId, customerId) || null;
    },

    findDuplicateSubmissionImages(campaignId, hashes, excludeCustomerId) {
      if (!Array.isArray(hashes) || hashes.length === 0) return [];
      const hashSet = new Set(hashes);
      const rows = db.prepare(`
        SELECT s.id, s.customer_id, s.conversation_id, s.image_hashes, s.status,
               cust.display_name AS customer_name, ch.platform, ch.shop_code
        FROM campaign_submissions s
        JOIN customers cust ON cust.id = s.customer_id
        JOIN channels ch ON ch.id = s.channel_id
        WHERE s.campaign_id = ? AND s.customer_id != ? AND s.status != 'rejected'
      `).all(campaignId, excludeCustomerId);

      const matches = [];
      for (const row of rows) {
        const storedHashes = safeJsonParse(row.image_hashes, []);
        if (storedHashes.some((h) => hashSet.has(h))) {
          matches.push(row);
        }
      }
      return matches;
    },

    findDuplicateFbNameClaim(campaignId, fbName, excludeCustomerId) {
      if (!fbName || !String(fbName).trim()) return null;
      return db.prepare(`
        SELECT s.id, s.voucher_code, ch.shop_code, ch.platform, cust.display_name AS customer_name
        FROM campaign_submissions s
        JOIN channels ch ON ch.id = s.channel_id
        JOIN customers cust ON cust.id = s.customer_id
        WHERE s.campaign_id = ?
          AND s.status = 'approved'
          AND s.customer_id != ?
          AND LOWER(TRIM(s.extracted_fb_name)) = LOWER(TRIM(?))
        LIMIT 1
      `).get(campaignId, excludeCustomerId, String(fbName)) || null;
    },

    createSubmission({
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
      db.prepare(`
        INSERT INTO campaign_submissions (
          id, campaign_id, conversation_id, customer_id, channel_id,
          image_urls, image_hashes, extracted_fb_name,
          ai_confidence, ai_verdict, ai_provider, ai_summary,
          ai_checklist, fraud_flags, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(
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
        nowIso
      );
      return this.getSubmissionById(id);
    },

    getSubmissionById(id) {
      const row = db.prepare(`
        SELECT s.*, c.name AS campaign_name, c.min_confidence, c.reply_template, ag.display_name AS reviewed_by_agent_name
        FROM campaign_submissions s
        JOIN campaigns c ON c.id = s.campaign_id
        LEFT JOIN agents ag ON ag.id = s.reviewed_by_agent_id
        WHERE s.id = ?
      `).get(id);
      return row ? formatSubmission(row) : null;
    },

    listConversationSubmissions(conversationId) {
      const rows = db.prepare(`
        SELECT s.*, c.name AS campaign_name, c.min_confidence, c.reply_template, ag.display_name AS reviewed_by_agent_name
        FROM campaign_submissions s
        JOIN campaigns c ON c.id = s.campaign_id
        LEFT JOIN agents ag ON ag.id = s.reviewed_by_agent_id
        WHERE s.conversation_id = ?
        ORDER BY s.created_at DESC
        LIMIT 20
      `).all(conversationId);
      return rows.map(formatSubmission);
    },

    /**
     * Atomically claims 1 available voucher (1 code / 1 time) and marks the submission approved.
     * Enforces >= min_confidence and zero fraud flags unless supervisor explicitly overrides.
     */
    claimVoucherAtomic({ submissionId, agentId, allowOverride = false }) {
      const nowIso = new Date().toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
        const subRow = db.prepare(`
          SELECT s.*, c.min_confidence, c.reply_template
          FROM campaign_submissions s
          JOIN campaigns c ON c.id = s.campaign_id
          WHERE s.id = ?
        `).get(submissionId);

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

        // Enforce 1 customer / 1 voucher per campaign
        const existingClaim = db.prepare(`
          SELECT code FROM vouchers
          WHERE campaign_id = ? AND claimed_by_customer_id = ? AND status = 'claimed'
          LIMIT 1
        `).get(subRow.campaign_id, subRow.customer_id);
        if (existingClaim) {
          const err = new Error(`ลูกค้ารายนี้เคยรับโค้ดในกิจกรรมนี้ไปแล้ว (${existingClaim.code})`);
          err.statusCode = 409;
          throw err;
        }

        // Atomically claim exactly 1 unused voucher (1 code / 1 time)
        const nextVoucher = db.prepare(`
          SELECT id, code, reward_value, expires_at
          FROM vouchers
          WHERE campaign_id = ? AND status = 'available'
          ORDER BY rowid ASC
          LIMIT 1
        `).get(subRow.campaign_id);

        if (!nextVoucher) {
          const err = new Error('โค้ด Gift Voucher ในคลังหมดแล้ว กรุณานำเข้าไฟล์ .xls เพิ่ม');
          err.statusCode = 409;
          throw err;
        }

        const claimRes = db.prepare(`
          UPDATE vouchers
          SET status = 'claimed',
              claimed_by_customer_id = ?,
              claimed_conversation_id = ?,
              claimed_submission_id = ?,
              claimed_by_agent_id = ?,
              claimed_at = ?
          WHERE id = ? AND status = 'available'
        `).run(subRow.customer_id, subRow.conversation_id, subRow.id, agentId, nowIso, nextVoucher.id);

        if (claimRes.changes !== 1) {
          const err = new Error('เกิดการแย่งดึงโค้ดพร้อมกัน กรุณากดใหม่อีกครั้ง');
          err.statusCode = 409;
          throw err;
        }

        db.prepare(`
          UPDATE campaign_submissions
          SET status = 'approved',
              voucher_id = ?,
              voucher_code = ?,
              reviewed_by_agent_id = ?,
              reviewed_at = ?
          WHERE id = ?
        `).run(nextVoucher.id, nextVoucher.code, agentId, nowIso, subRow.id);

        // Add 'รับโค้ดแล้ว' tag to customer
        const custRow = db.prepare('SELECT tags FROM customers WHERE id = ?').get(subRow.customer_id);
        const tags = safeJsonParse(custRow?.tags, []);
        if (!tags.includes('รับโค้ดแล้ว')) {
          tags.push('รับโค้ดแล้ว');
          db.prepare('UPDATE customers SET tags = ? WHERE id = ?').run(JSON.stringify(tags), subRow.customer_id);
        }

        db.exec('COMMIT');

        return {
          voucher: nextVoucher,
          submission: this.getSubmissionById(subRow.id),
          replyTemplate: subRow.reply_template,
        };
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    rejectSubmission({ submissionId, agentId }) {
      const nowIso = new Date().toISOString();
      const res = db.prepare(`
        UPDATE campaign_submissions
        SET status = 'rejected', reviewed_by_agent_id = ?, reviewed_at = ?
        WHERE id = ? AND status = 'pending'
      `).run(agentId, nowIso, submissionId);
      if (res.changes === 0) return null;
      return this.getSubmissionById(submissionId);
    },

    // -------------------------------------------------------------------------
    // Dashboards (Tier 2 Workspace Owner/Supervisor & Tier 1 Super Admin)
    // -------------------------------------------------------------------------
    recordChannelEvent({ workspaceId = 'ws_default', channelId, platform = 'line', externalUserId = '', eventType, createdAt = null }) {
      if (!channelId || !['follow', 'unfollow', 'unblock'].includes(eventType)) return null;
      const id = `chev_${crypto.randomBytes(6).toString('hex')}`;
      const ts = createdAt || new Date().toISOString();
      db.prepare(`
        INSERT INTO channel_events (id, workspace_id, channel_id, platform, external_user_id, event_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, workspaceId || 'ws_default', channelId, platform, String(externalUserId || ''), eventType, ts);
      return { id, workspace_id: workspaceId, channel_id: channelId, event_type: eventType, created_at: ts };
    },

    getWorkspaceDashboard(workspaceId = 'ws_default', { range = '30d', startDate = '', endDate = '', slaTargetMin = 3 } = {}) {
      const {
        range: normalizedRange,
        startIso,
        endIso,
        startDate: resolvedStartDate,
        endDate: resolvedEndDate,
        monthStartIso,
      } = resolveDashboardRange(range, { startDate, endDate });
      const workspace = this.getWorkspaceById(workspaceId);
      const convCounts = this.getConversationCounts({ workspaceId });

      const msgTotals = db.prepare(`
        SELECT
          SUM(CASE WHEN m.sender_type = 'customer' THEN 1 ELSE 0 END) AS inbound_messages,
          SUM(CASE WHEN m.sender_type = 'agent' THEN 1 ELSE 0 END) AS outbound_messages,
          SUM(CASE WHEN m.sender_type = 'customer' AND c.platform = 'line' THEN 1 ELSE 0 END) AS line_inbound,
          SUM(CASE WHEN m.sender_type = 'customer' AND c.platform = 'facebook' THEN 1 ELSE 0 END) AS fb_inbound
        FROM messages m
        JOIN channels c ON c.id = m.channel_id
        WHERE c.workspace_id = ? AND m.created_at >= ? AND m.created_at <= ?
      `).get(workspaceId, startIso, endIso);

      const msgRowsForSla = db.prepare(`
        SELECT m.conversation_id, m.sender_type, m.sender_agent_id, m.created_at
        FROM messages m
        JOIN channels c ON c.id = m.channel_id
        WHERE c.workspace_id = ? AND m.created_at >= ? AND m.created_at <= ?
        ORDER BY m.conversation_id ASC, m.created_at ASC
      `).all(workspaceId, startIso, endIso);

      const channelEventRows = db.prepare(`
        SELECT channel_id, event_type, created_at
        FROM channel_events
        WHERE workspace_id = ? AND created_at >= ? AND created_at <= ?
      `).all(workspaceId, startIso, endIso);

      const sla = computeResponseMetrics(msgRowsForSla, { slaTargetMin });
      const peakHours = computePeakHours(msgRowsForSla);
      const dailyTrends = computeDailyTrends(msgRowsForSla, channelEventRows, { startIso, endIso });

      // Aggregate follows / unblocks / blocks overall and per channel
      let totalFollows = 0;
      let totalUnblocks = 0;
      let totalBlocks = 0;
      const chEventsMap = new Map();
      for (const ev of channelEventRows) {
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

      const channelRows = db.prepare(`
        SELECT
          c.id,
          c.shop_code,
          c.name,
          c.platform,
          c.is_active,
          (SELECT COUNT(*) FROM conversations cv WHERE cv.channel_id = c.id AND cv.status != 'resolved') AS open_conversations,
          (SELECT COALESCE(SUM(CASE WHEN cv.status != 'resolved' THEN cv.unread_count ELSE 0 END), 0) FROM conversations cv WHERE cv.channel_id = c.id) AS unread_count,
          (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND m.sender_type = 'customer' AND m.created_at >= ? AND m.created_at <= ?) AS inbound_count,
          (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND m.sender_type = 'agent' AND m.created_at >= ? AND m.created_at <= ?) AS outbound_count,
          (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND m.delivery_method = 'line_reply' AND m.created_at >= ?) AS line_reply_month,
          (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND m.delivery_method = 'line_push' AND m.created_at >= ?) AS line_push_month,
          (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND m.delivery_method IN ('fb_standard', 'fb_human_agent') AND m.created_at >= ?) AS fb_outbound_month
        FROM channels c
        WHERE c.workspace_id = ?
        ORDER BY c.platform DESC, c.shop_code ASC
      `).all(startIso, endIso, startIso, endIso, monthStartIso, monthStartIso, monthStartIso, workspaceId);

      const agentRows = db.prepare(`
        SELECT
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
          (SELECT COUNT(*) FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.workspace_id = a.workspace_id AND m.sender_agent_id = a.id AND m.created_at >= ? AND m.created_at <= ?) AS messages_sent,
          (SELECT COUNT(DISTINCT m.conversation_id) FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.workspace_id = a.workspace_id AND m.sender_agent_id = a.id AND m.created_at >= ? AND m.created_at <= ?) AS unique_chats,
          (SELECT COUNT(*) FROM team_tasks t WHERE t.workspace_id = a.workspace_id AND t.completed_by_agent_id = a.id AND t.status = 'done' AND t.completed_at >= ? AND t.completed_at <= ?) AS tasks_completed,
          (SELECT COUNT(*) FROM conversations cv JOIN channels c ON c.id = cv.channel_id WHERE c.workspace_id = a.workspace_id AND cv.assigned_agent_id = a.id AND cv.status = 'resolved') AS resolved_conversations
        FROM agents a
        LEFT JOIN workspace_roles wr ON wr.id = a.role_id
        WHERE a.workspace_id = ?
        ORDER BY messages_sent DESC, a.id ASC
      `).all(startIso, endIso, startIso, endIso, startIso, endIso, workspaceId);

      const voucherRow = db.prepare(`
        SELECT
          COUNT(v.id) AS total_vouchers,
          SUM(CASE WHEN v.status = 'available' THEN 1 ELSE 0 END) AS available_vouchers,
          SUM(CASE WHEN v.status = 'claimed' THEN 1 ELSE 0 END) AS claimed_vouchers
        FROM vouchers v
        JOIN campaigns camp ON camp.id = v.campaign_id
        WHERE camp.workspace_id = ?
      `).get(workspaceId);

      const subRow = db.prepare(`
        SELECT
          COUNT(s.id) AS total_checks,
          SUM(CASE WHEN s.ai_verdict = 'pass' THEN 1 ELSE 0 END) AS pass_count,
          SUM(CASE WHEN s.ai_verdict = 'fraud' THEN 1 ELSE 0 END) AS fraud_blocked_count
        FROM campaign_submissions s
        JOIN campaigns camp ON camp.id = s.campaign_id
        WHERE camp.workspace_id = ? AND s.created_at >= ? AND s.created_at <= ?
      `).get(workspaceId, startIso, endIso);

      const totalBlockDenom = totalFollows + totalUnblocks + totalBlocks;
      const agentsFormatted = agentRows.map((a) => {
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
          channels_used: channelRows.length,
          agents_used: agentRows.length,
        },
        summary: {
          ...convCounts,
          inboundMessages: Number(msgTotals?.inbound_messages || 0),
          outboundMessages: Number(msgTotals?.outbound_messages || 0),
          lineInbound: Number(msgTotals?.line_inbound || 0),
          fbInbound: Number(msgTotals?.fb_inbound || 0),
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
        channels: channelRows.map((c) => {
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
          totalVouchers: Number(voucherRow?.total_vouchers || 0),
          availableVouchers: Number(voucherRow?.available_vouchers || 0),
          claimedVouchers: Number(voucherRow?.claimed_vouchers || 0),
          aiChecksCount: Number(subRow?.total_checks || 0),
          aiPassCount: Number(subRow?.pass_count || 0),
          fraudBlockedCount: Number(subRow?.fraud_blocked_count || 0),
        },
      };
    },

    getSuperAdminDashboard() {
      const workspaces = this.listWorkspacesWithStats();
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
    listTeamAnnouncements(workspaceId = 'ws_default', { viewerAgentId = null, viewerDepartment = '', isManager = true } = {}) {
      const rows = db.prepare(`
        SELECT
          a.*,
          ag.display_name AS created_by_name
        FROM team_announcements a
        LEFT JOIN agents ag ON ag.id = a.created_by_agent_id
        WHERE a.workspace_id = ?
        ORDER BY a.is_pinned DESC, a.created_at DESC
        LIMIT 80
      `).all(workspaceId);

      const ackRows = db.prepare(`
        SELECT ack.announcement_id, ack.agent_id, ack.acked_at, ag.display_name
        FROM team_announcement_acks ack
        JOIN team_announcements a ON a.id = ack.announcement_id
        LEFT JOIN agents ag ON ag.id = ack.agent_id
        WHERE a.workspace_id = ?
        ORDER BY ack.acked_at ASC
      `).all(workspaceId);

      const ackMap = new Map();
      for (const r of ackRows) {
        if (!ackMap.has(r.announcement_id)) ackMap.set(r.announcement_id, []);
        ackMap.get(r.announcement_id).push({
          agent_id: r.agent_id,
          display_name: r.display_name || 'แอดมิน',
          acked_at: r.acked_at,
        });
      }

      const normDept = String(viewerDepartment || '').trim().toLowerCase();
      const isAllArea = normDept === 'all_area';
      return rows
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

    createTeamAnnouncement({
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
      db.prepare(`
        INSERT INTO team_announcements (id, workspace_id, title, body, priority, target_department, is_pinned, attachments_json, created_by_agent_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, workspaceId, cleanTitle.slice(0, 180), String(body || '').trim(), safePriority, cleanDept, isPinned ? 1 : 0, JSON.stringify(cleanAtts), createdByAgentId, nowIso);

      if (createdByAgentId) {
        db.prepare(`
          INSERT OR IGNORE INTO team_announcement_acks (announcement_id, agent_id, acked_at)
          VALUES (?, ?, ?)
        `).run(id, createdByAgentId, nowIso);
      }

      return this.listTeamAnnouncements(workspaceId, { viewerAgentId: createdByAgentId, isManager: true }).find((a) => a.id === id) || null;
    },

    updateTeamAnnouncement(id, { title, body, priority, isPinned, targetDepartment, attachments }, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT * FROM team_announcements WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขประกาศนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      if (typeof title === 'string' && title.trim()) {
        db.prepare('UPDATE team_announcements SET title = ? WHERE id = ?').run(title.trim().slice(0, 180), id);
      }
      if (typeof body === 'string') {
        db.prepare('UPDATE team_announcements SET body = ? WHERE id = ?').run(body.trim(), id);
      }
      if (priority && ['normal', 'important', 'urgent'].includes(priority)) {
        db.prepare('UPDATE team_announcements SET priority = ? WHERE id = ?').run(priority, id);
      }
      if (typeof isPinned === 'boolean') {
        db.prepare('UPDATE team_announcements SET is_pinned = ? WHERE id = ?').run(isPinned ? 1 : 0, id);
      }
      if (targetDepartment !== undefined) {
        const cleanDept = String(targetDepartment || '').trim().slice(0, 80) || null;
        db.prepare('UPDATE team_announcements SET target_department = ? WHERE id = ?').run(cleanDept, id);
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
        db.prepare('UPDATE team_announcements SET attachments_json = ? WHERE id = ?').run(JSON.stringify(cleanAtts), id);
      }
      return this.listTeamAnnouncements(existing.workspace_id, { isManager: true }).find((a) => a.id === id) || null;
    },

    acknowledgeTeamAnnouncement(id, agentId, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT * FROM team_announcements WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์เข้าถึงประกาศนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      db.prepare(`
        INSERT OR IGNORE INTO team_announcement_acks (announcement_id, agent_id, acked_at)
        VALUES (?, ?, ?)
      `).run(id, agentId, new Date().toISOString());
      return this.listTeamAnnouncements(existing.workspace_id, { viewerAgentId: agentId }).find((a) => a.id === id) || null;
    },

    deleteTeamAnnouncement(id, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT * FROM team_announcements WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบประกาศนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      db.prepare('DELETE FROM team_announcements WHERE id = ?').run(id);
      return { deleted: true, id };
    },

    listTeamTasks(workspaceId = 'ws_default', { viewerAgentId = null, viewerDepartment = '', isManager = true } = {}) {
      const rows = db.prepare(`
        SELECT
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
        WHERE t.workspace_id = ?
        ORDER BY
          CASE t.status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END,
          CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
          t.created_at DESC
        LIMIT 200
      `).all(workspaceId);

      const agentMap = new Map(
        db.prepare('SELECT id, display_name FROM agents WHERE workspace_id = ?').all(workspaceId).map((a) => [a.id, a.display_name])
      );
      const normDept = String(viewerDepartment || '').trim().toLowerCase();

      return rows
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

    createTeamTask({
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
      db.prepare(`
        INSERT INTO team_tasks (
          id, workspace_id, title, description, channel_id, assigned_agent_id, assigned_agent_ids, assigned_department,
          priority, status, due_at, attachments_json, created_by_agent_id, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?)
      `).run(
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
        nowIso
      );
      return this.listTeamTasks(workspaceId, { isManager: true }).find((t) => t.id === id) || null;
    },

    updateTeamTask(
      id,
      { title, description, channelId, assignedAgentId, assignedAgentIds, assignedDepartment, priority, status, dueAt, actorAgentId = null, actorDepartment = '', isManager = true },
      { workspaceId = null } = {}
    ) {
      const existing = db.prepare('SELECT * FROM team_tasks WHERE id = ?').get(id);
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
          db.prepare('UPDATE team_tasks SET title = ? WHERE id = ?').run(title.trim().slice(0, 200), id);
        }
        if (typeof description === 'string') {
          db.prepare('UPDATE team_tasks SET description = ? WHERE id = ?').run(description.trim(), id);
        }
        if (channelId !== undefined) {
          db.prepare('UPDATE team_tasks SET channel_id = ? WHERE id = ?').run(channelId || null, id);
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
          db.prepare('UPDATE team_tasks SET assigned_agent_id = ?, assigned_agent_ids = ?, assigned_department = ? WHERE id = ?').run(
            cleanIds[0] || null,
            JSON.stringify(cleanIds),
            cleanDept,
            id
          );
        }
        if (priority && ['low', 'normal', 'high'].includes(priority)) {
          db.prepare('UPDATE team_tasks SET priority = ? WHERE id = ?').run(priority, id);
        }
        if (dueAt !== undefined) {
          db.prepare('UPDATE team_tasks SET due_at = ? WHERE id = ?').run(dueAt ? String(dueAt).trim() : null, id);
        }
      }

      if (status && ['todo', 'in_progress', 'done'].includes(status)) {
        if (status === 'done') {
          db.prepare('UPDATE team_tasks SET status = ?, completed_by_agent_id = ?, completed_at = ?, updated_at = ? WHERE id = ?').run(
            'done',
            actorAgentId,
            nowIso,
            nowIso,
            id
          );
        } else {
          db.prepare('UPDATE team_tasks SET status = ?, completed_by_agent_id = NULL, completed_at = NULL, updated_at = ? WHERE id = ?').run(
            status,
            nowIso,
            id
          );
        }
      } else {
        db.prepare('UPDATE team_tasks SET updated_at = ? WHERE id = ?').run(nowIso, id);
      }

      return this.listTeamTasks(existing.workspace_id, { isManager: true }).find((t) => t.id === id) || null;
    },

    deleteTeamTask(id, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT * FROM team_tasks WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบงานนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      db.prepare('DELETE FROM team_tasks WHERE id = ?').run(id);
      return { deleted: true, id };
    },

    // =========================================================================
    // CUSTOM WORKSPACE DEPARTMENTS & PERMISSION PROFILES (Tier 2+)
    // =========================================================================
    listDepartments(workspaceId = 'ws_default') {
      const rows = db.prepare(`
        SELECT * FROM workspace_departments
        WHERE workspace_id = ?
        ORDER BY name ASC
      `).all(workspaceId);
      const agents = db.prepare('SELECT id, display_name, department FROM agents WHERE workspace_id = ?').all(workspaceId);
      return rows.map((row) => {
        const norm = String(row.name || '').trim().toLowerCase();
        const members = agents.filter((a) => String(a.department || '').trim().toLowerCase() === norm);
        return {
          ...row,
          permissions: sanitizePermissions(safeJsonParse(row.permissions, {})),
          member_count: members.length,
          member_ids: members.map((m) => m.id),
          member_names: members.map((m) => m.display_name),
        };
      });
    },

    createDepartment({ workspaceId = 'ws_default', name, color = '#7c3aed', permissions = {}, memberIds = null }) {
      const cleanName = String(name || '').trim().slice(0, 80);
      if (!cleanName) {
        const err = new Error('กรุณากรอกชื่อฝ่าย / แผนก');
        err.statusCode = 400;
        throw err;
      }
      const dup = db
        .prepare('SELECT id FROM workspace_departments WHERE workspace_id = ? AND LOWER(name) = LOWER(?)')
        .get(workspaceId, cleanName);
      if (dup) {
        const err = new Error(`มีฝ่าย "${cleanName}" อยู่ในองค์กรนี้แล้ว`);
        err.statusCode = 409;
        throw err;
      }
      const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(color || '').trim())
        ? String(color).trim().toLowerCase()
        : '#7c3aed';
      const id = `dept_${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(`
          INSERT INTO workspace_departments (id, workspace_id, name, color, permissions, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, workspaceId, cleanName, cleanColor, JSON.stringify(sanitizePermissions(permissions)), nowIso);
        if (Array.isArray(memberIds) && memberIds.length > 0) {
          const upd = db.prepare('UPDATE agents SET department = ? WHERE id = ? AND workspace_id = ?');
          for (const agId of memberIds) {
            upd.run(cleanName, agId, workspaceId);
          }
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return this.listDepartments(workspaceId).find((d) => d.id === id) || null;
    },

    updateDepartment(id, { name, color, permissions, memberIds }, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT * FROM workspace_departments WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไขฝ่ายนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const targetName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : existing.name;
      if (targetName.toLowerCase() !== String(existing.name).toLowerCase()) {
        const dup = db
          .prepare('SELECT id FROM workspace_departments WHERE workspace_id = ? AND LOWER(name) = LOWER(?) AND id != ?')
          .get(existing.workspace_id, targetName, id);
        if (dup) {
          const err = new Error(`มีฝ่าย "${targetName}" อยู่ในองค์กรนี้แล้ว`);
          err.statusCode = 409;
          throw err;
        }
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        if (targetName !== existing.name) {
          db.prepare('UPDATE workspace_departments SET name = ? WHERE id = ?').run(targetName, id);
          db.prepare('UPDATE agents SET department = ? WHERE workspace_id = ? AND LOWER(department) = LOWER(?)').run(
            targetName,
            existing.workspace_id,
            existing.name
          );
          db.prepare('UPDATE team_tasks SET assigned_department = ? WHERE workspace_id = ? AND LOWER(assigned_department) = LOWER(?)').run(
            targetName,
            existing.workspace_id,
            existing.name
          );
          db.prepare('UPDATE team_announcements SET target_department = ? WHERE workspace_id = ? AND LOWER(target_department) = LOWER(?)').run(
            targetName,
            existing.workspace_id,
            existing.name
          );
        }
        if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
          db.prepare('UPDATE workspace_departments SET color = ? WHERE id = ?').run(color.trim().toLowerCase(), id);
        }
        if (permissions && typeof permissions === 'object') {
          db.prepare('UPDATE workspace_departments SET permissions = ? WHERE id = ?').run(
            JSON.stringify(sanitizePermissions(permissions)),
            id
          );
        }
        if (Array.isArray(memberIds)) {
          // Clear previous members of this department, then assign selected members
          db.prepare("UPDATE agents SET department = '' WHERE workspace_id = ? AND LOWER(department) = LOWER(?)").run(
            existing.workspace_id,
            targetName
          );
          const upd = db.prepare('UPDATE agents SET department = ? WHERE id = ? AND workspace_id = ?');
          for (const agId of memberIds) {
            upd.run(targetName, agId, existing.workspace_id);
          }
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return this.listDepartments(existing.workspace_id).find((d) => d.id === id) || null;
    },

    deleteDepartment(id, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT * FROM workspace_departments WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบฝ่ายนอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare("UPDATE agents SET department = '' WHERE workspace_id = ? AND LOWER(department) = LOWER(?)").run(
          existing.workspace_id,
          existing.name
        );
        db.prepare('DELETE FROM workspace_departments WHERE id = ?').run(id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return { deleted: true, id };
    },

    // =========================================================================
    // CUSTOM WORKSPACE ROLES (Tier 1 & Tier 2 — Create, Rename, Configure Perms)
    // =========================================================================
    listRoles(workspaceId = 'ws_default') {
      ensureWorkspaceDefaultRoles(workspaceId);
      const rows = db.prepare(`
        SELECT * FROM workspace_roles
        WHERE workspace_id = ?
        ORDER BY sort_order ASC, created_at ASC, name ASC
      `).all(workspaceId);
      const agents = db.prepare("SELECT id, display_name, role_id FROM agents WHERE workspace_id = ? AND role != 'super_admin'").all(workspaceId);
      return rows.map((row) => {
        const members = agents.filter((a) => a.role_id === row.id);
        return {
          ...row,
          permissions: sanitizePermissions(safeJsonParse(row.permissions, {})),
          member_count: members.length,
          member_ids: members.map((m) => m.id),
          member_names: members.map((m) => m.display_name),
        };
      });
    },

    createRole({ workspaceId = 'ws_default', name, color = '#475569', permissions = {} }) {
      ensureWorkspaceDefaultRoles(workspaceId);
      const cleanName = String(name || '').trim().slice(0, 60);
      if (!cleanName) {
        const err = new Error('กรุณากรอกชื่อ Role');
        err.statusCode = 400;
        throw err;
      }
      const dup = db
        .prepare('SELECT id FROM workspace_roles WHERE workspace_id = ? AND LOWER(name) = LOWER(?)')
        .get(workspaceId, cleanName);
      if (dup) {
        const err = new Error(`มี Role ชื่อ "${cleanName}" อยู่ในองค์กรนี้แล้ว`);
        err.statusCode = 409;
        throw err;
      }
      const cleanColor = /^#[0-9a-fA-F]{6}$/.test(String(color || '').trim())
        ? String(color).trim().toLowerCase()
        : '#475569';
      const id = `role_${crypto.randomBytes(4).toString('hex')}`;
      const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM workspace_roles WHERE workspace_id = ?').get(workspaceId)?.m || 0;
      db.prepare(`
        INSERT INTO workspace_roles (id, workspace_id, name, color, permissions, sort_order, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, workspaceId, cleanName, cleanColor, JSON.stringify(sanitizePermissions(permissions)), Number(maxOrder) + 1, new Date().toISOString());
      return this.listRoles(workspaceId).find((r) => r.id === id) || null;
    },

    updateRole(id, { name, color, permissions }, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT * FROM workspace_roles WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์แก้ไข Role นอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const targetName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : existing.name;
      if (targetName.toLowerCase() !== String(existing.name).toLowerCase()) {
        const dup = db
          .prepare('SELECT id FROM workspace_roles WHERE workspace_id = ? AND LOWER(name) = LOWER(?) AND id != ?')
          .get(existing.workspace_id, targetName, id);
        if (dup) {
          const err = new Error(`มี Role ชื่อ "${targetName}" อยู่ในองค์กรนี้แล้ว`);
          err.statusCode = 409;
          throw err;
        }
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        if (targetName !== existing.name) {
          db.prepare('UPDATE workspace_roles SET name = ? WHERE id = ?').run(targetName, id);
        }
        if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
          db.prepare('UPDATE workspace_roles SET color = ? WHERE id = ?').run(color.trim().toLowerCase(), id);
        }
        if (permissions && typeof permissions === 'object') {
          const cleanPerms = sanitizePermissions(permissions);
          db.prepare('UPDATE workspace_roles SET permissions = ? WHERE id = ?').run(JSON.stringify(cleanPerms), id);
          const derivedLegacy = deriveLegacyRoleFromPermissions(cleanPerms);
          db.prepare("UPDATE agents SET role = ? WHERE role_id = ? AND role != 'super_admin'").run(derivedLegacy, id);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return this.listRoles(existing.workspace_id).find((r) => r.id === id) || null;
    },

    deleteRole(id, { workspaceId = null } = {}) {
      const existing = db.prepare('SELECT * FROM workspace_roles WHERE id = ?').get(id);
      if (!existing) return null;
      if (workspaceId && existing.workspace_id !== workspaceId) {
        const err = new Error('คุณไม่มีสิทธิ์ลบ Role นอกองค์กร');
        err.statusCode = 403;
        throw err;
      }
      const totalRoles = db.prepare('SELECT COUNT(*) AS cnt FROM workspace_roles WHERE workspace_id = ?').get(existing.workspace_id)?.cnt || 0;
      if (Number(totalRoles) <= 1) {
        const err = new Error('ต้องมี Role อย่างน้อย 1 รายการในองค์กร');
        err.statusCode = 400;
        throw err;
      }
      const inUse = db.prepare("SELECT COUNT(*) AS cnt FROM agents WHERE role_id = ? AND role != 'super_admin'").get(id)?.cnt || 0;
      if (Number(inUse) > 0) {
        const err = new Error(`ไม่สามารถลบ Role "${existing.name}" ได้ เนื่องจากยังมีพนักงานใช้งานอยู่ ${inUse} คน กรุณาเปลี่ยน Role ให้พนักงานก่อน`);
        err.statusCode = 409;
        throw err;
      }
      db.prepare('DELETE FROM workspace_roles WHERE id = ?').run(id);
      return { deleted: true, id };
    },

    // ---- Slip Verification Queue & Anti-Fraud Duplicate Detection ----
    findDuplicateSlipCheck({ workspaceId = 'ws_default', bankCode = '', transRef = '', imageSha256 = '', excludeId = null } = {}) {
      const cleanRef = String(transRef || '').trim();
      const cleanBank = String(bankCode || '').trim();
      const cleanSha = String(imageSha256 || '').trim();

      if (cleanRef) {
        const row = db.prepare(`
          SELECT s.*, ch.shop_code AS channel_shop_code, ch.name AS channel_name, ch.platform AS channel_platform
          FROM slip_checks s
          LEFT JOIN channels ch ON ch.id = s.channel_id
          WHERE s.workspace_id = ?
            AND s.trans_ref = ?
            AND (? = '' OR s.bank_code = ?)
            AND (? IS NULL OR s.id != ?)
          ORDER BY s.created_at ASC
          LIMIT 1
        `).get(workspaceId, cleanRef, cleanBank, cleanBank, excludeId, excludeId);
        if (row) return { matchType: 'qr_trans_ref', existing: row };
      }

      if (cleanSha) {
        const row = db.prepare(`
          SELECT s.*, ch.shop_code AS channel_shop_code, ch.name AS channel_name, ch.platform AS channel_platform
          FROM slip_checks s
          LEFT JOIN channels ch ON ch.id = s.channel_id
          WHERE s.workspace_id = ?
            AND s.image_sha256 = ?
            AND (? IS NULL OR s.id != ?)
          ORDER BY s.created_at ASC
          LIMIT 1
        `).get(workspaceId, cleanSha, excludeId, excludeId);
        if (row) return { matchType: 'image_sha256', existing: row };
      }

      return null;
    },

    createSlipCheck({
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
      db.prepare(`
        INSERT INTO slip_checks (
          id, workspace_id, conversation_id, channel_id, customer_id,
          customer_name, customer_username, image_url, image_sha256,
          qr_raw, bank_code, bank_name, trans_ref, claimed_amount,
          admin_note, duplicate_of_id, duplicate_reason, status,
          submitted_by_agent_id, submitted_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
      `).run(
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
        nowIso
      );
      return this.getSlipCheckById(id);
    },

    getSlipCheckById(id) {
      return db.prepare(`
        SELECT s.*, ch.shop_code AS channel_shop_code, ch.name AS channel_name,
               ch.platform AS channel_platform, ch.theme_color AS channel_theme_color
        FROM slip_checks s
        LEFT JOIN channels ch ON ch.id = s.channel_id
        WHERE s.id = ?
      `).get(id) || null;
    },

    listSlipChecks({ workspaceId = 'ws_default', status = 'all', q = '', limit = 100 } = {}) {
      const clauses = ['s.workspace_id = ?'];
      const params = [workspaceId];
      if (status && ['pending', 'approved', 'rejected'].includes(status)) {
        clauses.push('s.status = ?');
        params.push(status);
      }
      const cleanQ = String(q || '').trim().toLowerCase();
      if (cleanQ) {
        const like = `%${cleanQ}%`;
        clauses.push(`(
          LOWER(s.customer_name) LIKE ?
          OR LOWER(s.customer_username) LIKE ?
          OR LOWER(s.trans_ref) LIKE ?
          OR LOWER(s.bank_name) LIKE ?
          OR LOWER(s.admin_note) LIKE ?
          OR LOWER(s.submitted_by_name) LIKE ?
        )`);
        params.push(like, like, like, like, like, like);
      }
      params.push(Math.min(200, Math.max(10, Number(limit) || 100)));
      return db.prepare(`
        SELECT s.*, ch.shop_code AS channel_shop_code, ch.name AS channel_name,
               ch.platform AS channel_platform, ch.theme_color AS channel_theme_color
        FROM slip_checks s
        LEFT JOIN channels ch ON ch.id = s.channel_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY CASE s.status WHEN 'pending' THEN 0 ELSE 1 END, s.created_at DESC
        LIMIT ?
      `).all(...params);
    },

    countPendingSlipChecks(workspaceId = 'ws_default') {
      const row = db.prepare(`
        SELECT COUNT(*) AS cnt FROM slip_checks WHERE workspace_id = ? AND status = 'pending'
      `).get(workspaceId);
      return Number(row?.cnt || 0);
    },

    reviewSlipCheck({ id, workspaceId = 'ws_default', status, reviewNote = '', reviewerId = null, reviewerName = '' }) {
      const existing = this.getSlipCheckById(id);
      if (!existing || existing.workspace_id !== workspaceId) return null;
      if (!['approved', 'rejected', 'pending'].includes(status)) {
        const err = new Error('สถานะไม่ถูกต้อง');
        err.statusCode = 400;
        throw err;
      }
      const nowIso = status === 'pending' ? null : new Date().toISOString();
      db.prepare(`
        UPDATE slip_checks
        SET status = ?,
            review_note = ?,
            reviewed_by_agent_id = ?,
            reviewed_by_name = ?,
            reviewed_at = ?
        WHERE id = ? AND workspace_id = ?
      `).run(
        status,
        String(reviewNote || '').trim().slice(0, 500),
        status === 'pending' ? null : reviewerId,
        status === 'pending' ? '' : String(reviewerName || '').trim().slice(0, 120),
        nowIso,
        id,
        workspaceId
      );
      return this.getSlipCheckById(id);
    },

    deleteSlipCheck(id, workspaceId = 'ws_default') {
      const existing = this.getSlipCheckById(id);
      if (!existing || existing.workspace_id !== workspaceId) return null;
      db.prepare('DELETE FROM slip_checks WHERE id = ? AND workspace_id = ?').run(id, workspaceId);
      return { deleted: true, id };
    },

    upsertServerHeartbeat({ serverLabel, status = 'ok', lastSeenAt = new Date().toISOString(), details = {} }) {
      const label = String(serverLabel || 'primary').trim().slice(0, 80);
      db.prepare(`
        INSERT INTO server_heartbeats (server_label, status, last_seen_at, details)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(server_label) DO UPDATE SET
          status = excluded.status,
          last_seen_at = excluded.last_seen_at,
          details = excluded.details
      `).run(label, String(status || 'ok').slice(0, 32), lastSeenAt, JSON.stringify(details || {}));
      return { server_label: label, status, last_seen_at: lastSeenAt, details };
    },

    listServerHeartbeats() {
      const rows = db.prepare('SELECT server_label, status, last_seen_at, details FROM server_heartbeats ORDER BY last_seen_at DESC').all();
      return rows.map((r) => ({
        server_label: r.server_label,
        status: r.status,
        last_seen_at: r.last_seen_at,
        details: safeJsonParse(r.details, {}),
      }));
    },

    pauseWorkspaceChannels(workspaceId = 'ws_default', { reason = '' } = {}) {
      const ws = this.getWorkspaceById(workspaceId);
      if (!ws) return null;
      const activeRows = db.prepare('SELECT id FROM channels WHERE workspace_id = ? AND is_active = 1').all(workspaceId);
      const activeIds = activeRows.map((r) => r.id);
      const prevSaved = Array.isArray(ws.auto_paused_channel_ids) ? ws.auto_paused_channel_ids : [];
      const mergedIds = Array.from(new Set([...prevSaved, ...activeIds]));
      const nowIso = new Date().toISOString();
      db.exec('BEGIN');
      try {
        if (activeIds.length > 0) {
          db.prepare('UPDATE channels SET is_active = 0 WHERE workspace_id = ? AND is_active = 1').run(workspaceId);
        }
        db.prepare(`
          UPDATE workspaces
          SET auto_paused_at = ?, auto_paused_reason = ?, auto_paused_channel_ids = ?
          WHERE id = ?
        `).run(nowIso, String(reason || '').trim().slice(0, 300), JSON.stringify(mergedIds), workspaceId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return {
        pausedCount: activeIds.length,
        pausedChannelIds: mergedIds,
        pausedAt: nowIso,
        reason: String(reason || '').trim().slice(0, 300),
      };
    },

    resumeWorkspaceChannels(workspaceId = 'ws_default', { restoreAll = false } = {}) {
      const ws = this.getWorkspaceById(workspaceId);
      if (!ws) return null;
      const savedIds = Array.isArray(ws.auto_paused_channel_ids) ? ws.auto_paused_channel_ids : [];
      let resumedCount = 0;
      db.exec('BEGIN');
      try {
        if (!restoreAll && savedIds.length > 0) {
          const stmt = db.prepare('UPDATE channels SET is_active = 1 WHERE workspace_id = ? AND id = ? AND is_active = 0');
          for (const cid of savedIds) {
            const info = stmt.run(workspaceId, cid);
            resumedCount += Number(info.changes || 0);
          }
        } else {
          const info = db.prepare('UPDATE channels SET is_active = 1 WHERE workspace_id = ? AND is_active = 0').run(workspaceId);
          resumedCount = Number(info.changes || 0);
        }
        db.prepare(`
          UPDATE workspaces
          SET auto_paused_at = NULL, auto_paused_reason = '', auto_paused_channel_ids = '[]'
          WHERE id = ?
        `).run(workspaceId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return { resumedCount, restoredFromSaved: !restoreAll && savedIds.length > 0 };
    },

    ping() {
      db.prepare('SELECT 1').get();
      return true;
    },
  };
}

export function formatSubmission(row) {
  return {
    id: row.id,
    campaign_id: row.campaign_id,
    campaign_name: row.campaign_name,
    min_confidence: Number(row.min_confidence || 90),
    conversation_id: row.conversation_id,
    customer_id: row.customer_id,
    channel_id: row.channel_id,
    image_urls: safeJsonParse(row.image_urls, []),
    image_hashes: safeJsonParse(row.image_hashes, []),
    extracted_fb_name: row.extracted_fb_name || null,
    ai_confidence: Number(row.ai_confidence || 0),
    ai_verdict: row.ai_verdict,
    ai_provider: row.ai_provider,
    ai_summary: row.ai_summary || '',
    ai_checklist: safeJsonParse(row.ai_checklist, []),
    fraud_flags: safeJsonParse(row.fraud_flags, []),
    status: row.status,
    voucher_id: row.voucher_id || null,
    voucher_code: row.voucher_code || null,
    reviewed_by_agent_id: row.reviewed_by_agent_id || null,
    reviewed_by_agent_name: row.reviewed_by_agent_name || null,
    created_at: row.created_at,
    reviewed_at: row.reviewed_at || null,
  };
}

export function normalizeCustomer(row) {
  return {
    ...row,
    tags: safeJsonParse(row.tags, []),
  };
}

export function formatConversationSummary(row) {
  const now = Date.now();
  const replyExpiresMs = row.line_reply_expires_at ? Date.parse(row.line_reply_expires_at) : 0;
  const lineReplyRemainingSec = row.line_reply_token && replyExpiresMs > now
    ? Math.max(0, Math.floor((replyExpiresMs - now) / 1000))
    : 0;

  const lastCustMs = row.last_customer_msg_at ? Date.parse(row.last_customer_msg_at) : 0;
  const hoursSinceCustomerMsg = lastCustMs ? (now - lastCustMs) / 3_600_000 : null;

  let policyHint = null;
  if (row.platform === 'line') {
    policyHint = lineReplyRemainingSec > 0
      ? { mode: 'line_reply', free: true, remainingSec: lineReplyRemainingSec, label: `LINE Reply ฟรี (${lineReplyRemainingSec}s)` }
      : { mode: 'line_push', free: false, remainingSec: 0, label: 'LINE Push (นับโควตา)' };
  } else if (row.platform === 'facebook') {
    if (hoursSinceCustomerMsg === null || hoursSinceCustomerMsg <= 24) {
      const hoursLeft = hoursSinceCustomerMsg === null ? 24 : Math.max(0, 24 - hoursSinceCustomerMsg);
      policyHint = { mode: 'fb_standard', free: true, hoursLeft: Number(hoursLeft.toFixed(1)), label: `FB 24h Window (เหลือ ${hoursLeft.toFixed(1)} ชม.)` };
    } else if (hoursSinceCustomerMsg <= 168) {
      policyHint = { mode: 'fb_human_agent', free: true, hoursLeft: 0, label: 'FB เกิน 24 ชม. (ใช้ Human Agent Tag)' };
    } else {
      policyHint = { mode: 'fb_expired', free: false, hoursLeft: 0, label: 'FB เกิน 7 วัน (ไม่สามารถส่งข้อความได้)' };
    }
  }

  return {
    id: row.id,
    workspace_id: row.workspace_id || 'ws_default',
    channel_id: row.channel_id,
    shop_code: row.shop_code,
    channel_name: row.channel_name,
    platform: row.platform,
    channel_theme_color: row.channel_theme_color || null,
    external_channel_id: row.external_channel_id,
    customer_id: row.customer_id,
    customer_name: row.customer_name,
    customer_external_id: row.customer_external_id,
    customer_username: row.customer_username || '',
    customer_phone: row.customer_phone || '',
    customer_bank: row.customer_bank || '',
    customer_tier: row.customer_tier || 'normal',
    customer_tags: safeJsonParse(row.customer_tags, []),
    customer_notes: row.customer_notes || '',
    status: row.status,
    is_replied: Boolean(row.is_replied),
    last_replied_at: row.last_replied_at || null,
    last_read_by_agent_id: row.last_read_by_agent_id || null,
    last_read_by_agent_name: row.last_read_by_agent_name || null,
    last_read_at: row.last_read_at || null,
    assigned_agent_id: row.assigned_agent_id,
    assigned_agent_name: row.assigned_agent_name || null,
    assigned_agent_color: row.assigned_agent_color || null,
    unread_count: row.unread_count,
    last_message_preview: row.last_message_preview,
    last_message_at: row.last_message_at,
    last_customer_msg_at: row.last_customer_msg_at,
    line_reply_token: row.line_reply_token,
    line_reply_expires_at: row.line_reply_expires_at,
    policy: policyHint,
  };
}

export function safeJsonParse(val, fallback) {
  if (val !== null && typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}
