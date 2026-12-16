const BANGKOK_OFFSET_MS = 7 * 3_600_000;

function toBangkokParts(dateMs) {
  const shifted = new Date(dateMs + BANGKOK_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    ymd: `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`,
  };
}

function parseYmdBangkokStartMs(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || '').trim())) return null;
  const [y, m, d] = String(ymd).trim().split('-').map(Number);
  return Date.UTC(y, m - 1, d, 0, 0, 0) - BANGKOK_OFFSET_MS;
}

/**
 * Shared analytics & multi-tenant helpers used identically by both SQLite and PostgreSQL repositories.
 */
export function resolveDashboardRange(range = '30d', { startDate = '', endDate = '' } = {}) {
  const nowMs = Date.now();
  const bkkNow = toBangkokParts(nowMs);
  const monthStartMs = Date.UTC(bkkNow.year, bkkNow.month - 1, 1, 0, 0, 0) - BANGKOK_OFFSET_MS;
  const todayStartMs = Date.UTC(bkkNow.year, bkkNow.month - 1, bkkNow.day, 0, 0, 0) - BANGKOK_OFFSET_MS;

  let startMs;
  let endMs = nowMs;

  if (range === 'day') {
    const parsedDay = parseYmdBangkokStartMs(startDate);
    if (parsedDay !== null) {
      startMs = parsedDay;
      endMs = parsedDay + 86_400_000 - 1;
    } else {
      startMs = todayStartMs;
      endMs = todayStartMs + 86_400_000 - 1;
    }
  } else if (range === 'yesterday') {
    startMs = todayStartMs - 86_400_000;
    endMs = todayStartMs - 1;
  } else if (range === 'custom') {
    const parsedStart = parseYmdBangkokStartMs(startDate);
    const parsedEndStart = parseYmdBangkokStartMs(endDate);
    if (parsedStart !== null) {
      startMs = parsedStart;
      endMs = parsedEndStart !== null ? parsedEndStart + 86_400_000 - 1 : nowMs;
      if (endMs < startMs) endMs = startMs + 86_400_000 - 1;
    } else {
      range = '30d';
      startMs = todayStartMs - 29 * 86_400_000;
    }
  } else if (range === 'today') {
    startMs = todayStartMs;
  } else if (range === '7d') {
    startMs = todayStartMs - 6 * 86_400_000;
  } else if (range === 'month') {
    startMs = monthStartMs;
  } else {
    range = '30d';
    startMs = todayStartMs - 29 * 86_400_000;
  }

  return {
    range,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    startDate: toBangkokParts(startMs).ymd,
    endDate: toBangkokParts(endMs).ymd,
    monthStartIso: new Date(monthStartMs).toISOString(),
  };
}

/**
 * Computes average customer->agent response time (minutes), on-time SLA rate, and breached counts
 * overall and per agent. Expects messages sorted by (conversation_id, created_at ASC).
 */
export function computeResponseMetrics(messages = [], { slaTargetMin = 3 } = {}) {
  const target = Math.max(1, Math.min(60, Number(slaTargetMin) || 3));
  const lastUnansweredCustomerTs = new Map();
  let totalMin = 0;
  let totalPairs = 0;
  let onTimeTotal = 0;
  let breachedTotal = 0;
  const agentTotals = new Map(); // agentId -> { sumMin, count, onTime, breached }

  for (const m of messages) {
    const ts = Date.parse(m.created_at);
    if (!Number.isFinite(ts)) continue;

    if (m.sender_type === 'customer') {
      if (!lastUnansweredCustomerTs.has(m.conversation_id)) {
        lastUnansweredCustomerTs.set(m.conversation_id, ts);
      }
    } else if (m.sender_type === 'agent') {
      const custTs = lastUnansweredCustomerTs.get(m.conversation_id);
      if (custTs !== undefined && ts >= custTs) {
        const diffMin = (ts - custTs) / 60_000;
        // Cap extreme outliers (>24h) to keep averages realistic
        if (diffMin <= 1440) {
          const isOnTime = diffMin <= target;
          totalMin += diffMin;
          totalPairs += 1;
          if (isOnTime) onTimeTotal += 1;
          else breachedTotal += 1;

          if (m.sender_agent_id) {
            const cur = agentTotals.get(m.sender_agent_id) || { sumMin: 0, count: 0, onTime: 0, breached: 0 };
            cur.sumMin += diffMin;
            cur.count += 1;
            if (isOnTime) cur.onTime += 1;
            else cur.breached += 1;
            agentTotals.set(m.sender_agent_id, cur);
          }
        }
        lastUnansweredCustomerTs.delete(m.conversation_id);
      }
    }
  }

  const byAgent = new Map();
  const byAgentDetailed = new Map();
  for (const [agentId, stat] of agentTotals.entries()) {
    const avg = Number((stat.sumMin / stat.count).toFixed(1));
    const slaPct = Math.round((stat.onTime / stat.count) * 100);
    byAgent.set(agentId, avg);
    byAgentDetailed.set(agentId, {
      avgResponseMinutes: avg,
      replyTurns: stat.count,
      onTimeReplies: stat.onTime,
      slaBreachedReplies: stat.breached,
      slaRatePct: slaPct,
    });
  }

  return {
    slaTargetMin: target,
    avgResponseMinutes: totalPairs > 0 ? Number((totalMin / totalPairs).toFixed(1)) : null,
    measuredReplies: totalPairs,
    onTimeReplies: onTimeTotal,
    slaBreachedReplies: breachedTotal,
    slaRatePct: totalPairs > 0 ? Math.round((onTimeTotal / totalPairs) * 100) : null,
    byAgent,
    byAgentDetailed,
  };
}

/**
 * Aggregates all 24 hours (00:00–23:59, Bangkok UTC+7) to identify Peak Hours for shift staffing.
 */
export function computePeakHours(messages = []) {
  const buckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    rangeLabel: `${String(hour).padStart(2, '0')}:00–${String(hour).padStart(2, '0')}:59`,
    inbound: 0,
    outbound: 0,
  }));

  for (const m of messages) {
    const ts = Date.parse(m.created_at);
    if (!Number.isFinite(ts)) continue;
    const { hour } = toBangkokParts(ts);
    if (m.sender_type === 'customer') buckets[hour].inbound += 1;
    else if (m.sender_type === 'agent') buckets[hour].outbound += 1;
  }

  let peak = buckets[0];
  for (const b of buckets) {
    if (b.inbound > peak.inbound) peak = b;
  }
  return {
    hours: buckets,
    peakHour: peak.inbound > 0 ? peak : null,
  };
}

/**
 * Aggregates daily trends (Bangkok UTC+7) for inbound messages, outbound replies, follows, and blocks.
 */
export function computeDailyTrends(messages = [], channelEvents = [], { startIso, endIso } = {}) {
  const startMs = Date.parse(startIso || '') || Date.now() - 29 * 86_400_000;
  const endMs = Date.parse(endIso || '') || Date.now();
  const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  const startYmd = toBangkokParts(startMs).ymd;
  const endYmd = toBangkokParts(endMs).ymd;
  const map = new Map();

  let cursorMs = parseYmdBangkokStartMs(startYmd);
  const lastDayMs = parseYmdBangkokStartMs(endYmd);
  let guard = 0;
  while (cursorMs !== null && lastDayMs !== null && cursorMs <= lastDayMs && guard < 95) {
    const p = toBangkokParts(cursorMs);
    map.set(p.ymd, {
      date: p.ymd,
      label: `${p.day} ${thaiMonths[p.month - 1] || ''}`,
      inbound: 0,
      outbound: 0,
      follows: 0,
      unblocks: 0,
      blocks: 0,
    });
    cursorMs += 86_400_000;
    guard += 1;
  }

  for (const m of messages) {
    const ts = Date.parse(m.created_at);
    if (!Number.isFinite(ts)) continue;
    const { ymd } = toBangkokParts(ts);
    const bucket = map.get(ymd);
    if (!bucket) continue;
    if (m.sender_type === 'customer') bucket.inbound += 1;
    else if (m.sender_type === 'agent') bucket.outbound += 1;
  }

  for (const ev of channelEvents) {
    const ts = Date.parse(ev.created_at);
    if (!Number.isFinite(ts)) continue;
    const { ymd } = toBangkokParts(ts);
    const bucket = map.get(ymd);
    if (!bucket) continue;
    if (ev.event_type === 'unfollow') bucket.blocks += 1;
    else if (ev.event_type === 'unblock') bucket.unblocks += 1;
    else if (ev.event_type === 'follow') bucket.follows += 1;
  }

  return Array.from(map.values());
}

/**
 * Fair KPI grade for each staff member based on SLA compliance & activity.
 */
export function computeAgentKpiGrade({ messagesSent = 0, replyTurns = 0, slaRatePct = null, tasksCompleted = 0 } = {}) {
  if (messagesSent === 0 && tasksCompleted === 0) {
    return { code: 'inactive', label: 'ยังไม่มีข้อมูล' };
  }
  if (replyTurns === 0) {
    return { code: 'good', label: 'ทำงานปกติ' };
  }
  if (slaRatePct >= 90) {
    return { code: 'excellent', label: 'ดีเยี่ยม' };
  }
  if (slaRatePct >= 75) {
    return { code: 'good', label: 'ผ่านเกณฑ์' };
  }
  return { code: 'needs_improvement', label: 'ต้องปรับปรุง' };
}

export function normalizeWorkspace(row) {
  if (!row) return null;
  const isActive = Boolean(row.is_active);
  const expiresAt = row.expires_at || null;
  const isExpired = Boolean(expiresAt && Date.parse(expiresAt) < Date.now());
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    plan_code: row.plan_code || 'starter',
    max_channels: Number(row.max_channels ?? 5),
    max_agents: Number(row.max_agents ?? 5),
    ai_enabled: Boolean(row.ai_enabled),
    session_ttl_hours: Math.max(1, Math.min(72, Number(row.session_ttl_hours ?? 15) || 15)),
    require_2fa_onboarding: row.require_2fa_onboarding === undefined || row.require_2fa_onboarding === null ? true : Boolean(row.require_2fa_onboarding),
    bundle_enter_enabled: Boolean(row.bundle_enter_enabled),
    bundle_delay_sec: Math.max(0, Math.min(30, Number(row.bundle_delay_sec || 0) || 0)),
    auto_pause_webhooks_enabled:
      row.auto_pause_webhooks_enabled === undefined || row.auto_pause_webhooks_enabled === null
        ? true
        : Boolean(row.auto_pause_webhooks_enabled),
    auto_pause_threshold_min: Math.max(1, Math.min(30, Number(row.auto_pause_threshold_min ?? 3) || 3)),
    auto_pause_on_primary_down: Boolean(row.auto_pause_on_primary_down),
    auto_paused_at: row.auto_paused_at || null,
    auto_paused_reason: row.auto_paused_reason || '',
    auto_paused_channel_ids: (() => {
      if (Array.isArray(row.auto_paused_channel_ids)) return row.auto_paused_channel_ids;
      try {
        const parsed = JSON.parse(row.auto_paused_channel_ids || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })(),
    is_active: isActive,
    is_expired: isExpired,
    expires_at: expiresAt,
    contact_notes: row.contact_notes || '',
    created_at: row.created_at,
  };
}

export function isWorkspaceAccessible(ws) {
  if (!ws) return false;
  if (!ws.is_active) return false;
  if (ws.expires_at && Date.parse(ws.expires_at) < Date.now()) return false;
  return true;
}

export const LINE_REPLY_FREE_QUOTA = 25_000;
