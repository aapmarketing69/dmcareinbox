import crypto from 'node:crypto';
import { timingSafeEqualStr } from '../services/crypto.service.js';

export function signLinePayload(rawBodyBuffer, channelSecret) {
  return crypto.createHmac('sha256', channelSecret).update(rawBodyBuffer).digest('base64');
}

export function verifyLineSignature(rawBodyBuffer, signatureHeader, channelSecret) {
  if (!signatureHeader || !channelSecret) return false;
  const expected = signLinePayload(rawBodyBuffer, channelSecret);
  return timingSafeEqualStr(signatureHeader, expected);
}

/**
 * Normalizes LINE Messaging API webhook events into internal message payloads.
 */
export function parseLineWebhookEvents(payload) {
  const events = Array.isArray(payload?.events) ? payload.events : [];
  const normalized = [];

  for (const ev of events) {
    if (ev.type !== 'message' || !ev.source?.userId) continue;

    const msg = ev.message || {};
    let messageType = msg.type || 'text';
    let contentText = '';
    const fileName = String(msg.fileName || '').trim();
    const isVideoFile = messageType === 'file' && /\.(mp4|mov|m4v|webm)$/i.test(fileName);

    if (messageType === 'text') {
      contentText = msg.text || '';
    } else if (messageType === 'image') {
      contentText = '[รูปภาพจากลูกค้า]';
    } else if (messageType === 'video' || isVideoFile) {
      messageType = 'video';
      contentText = fileName ? `[วิดีโอ: ${fileName}]` : '[วิดีโอจากลูกค้า]';
    } else if (messageType === 'sticker') {
      contentText = '[สติกเกอร์]';
    } else if (messageType === 'file') {
      contentText = `[ไฟล์แนบ: ${fileName || 'document'}]`;
    } else {
      contentText = `[ข้อความประเภท ${messageType}]`;
    }

    const timestampMs = ev.timestamp || Date.now();
    // LINE replyToken stays valid for ~15-20 min; try free Reply API for up to 15 min
    // (sendLineMessage automatically falls back to Push API if LINE returns 400 expired token)
    const replyToken = ev.replyToken || null;
    const replyExpiresAt = replyToken ? new Date(Date.now() + 15 * 60_000).toISOString() : null;
    const stickerMediaUrl =
      messageType === 'sticker' && msg.stickerId
        ? `https://stickershop.line-scdn.net/stickershop/v1/sticker/${encodeURIComponent(msg.stickerId)}/android/sticker.png`
        : null;

    normalized.push({
      platform: 'line',
      externalUserId: ev.source.userId,
      displayName: ev.mockSenderName || null,
      platformMessageId: msg.id || `line_${timestampMs}_${Math.random().toString(36).slice(2, 7)}`,
      messageType,
      fileName: fileName || null,
      contentText,
      mediaUrl: stickerMediaUrl || msg.contentProvider?.originalContentUrl || null,
      replyToken,
      replyExpiresAt,
      timestampIso: new Date(timestampMs).toISOString(),
      raw: ev,
    });
  }

  return normalized;
}

/**
 * Extracts LINE follow (new add / unblock) and unfollow (block) relationship events.
 */
export function parseLineRelationshipEvents(payload) {
  const events = Array.isArray(payload?.events) ? payload.events : [];
  const out = [];
  for (const ev of events) {
    if (!ev?.source?.userId) continue;
    const timestampMs = ev.timestamp || Date.now();
    if (ev.type === 'unfollow') {
      out.push({
        platform: 'line',
        externalUserId: String(ev.source.userId),
        eventType: 'unfollow',
        timestampIso: new Date(timestampMs).toISOString(),
      });
    } else if (ev.type === 'follow') {
      out.push({
        platform: 'line',
        externalUserId: String(ev.source.userId),
        eventType: ev.follow?.isUnblocked ? 'unblock' : 'follow',
        timestampIso: new Date(timestampMs).toISOString(),
      });
    }
  }
  return out;
}

/**
 * Fetches real customer display name & avatar from LINE Profile API.
 */
export async function fetchLineUserProfile({ accessToken, externalUserId, fetchImpl = fetch }) {
  if (!accessToken || accessToken.startsWith('mock_') || !externalUserId) return null;
  try {
    const res = await fetchImpl(
      `https://api.line.me/v2/bot/profile/${encodeURIComponent(externalUserId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return {
      displayName: data.displayName || null,
      avatarUrl: data.pictureUrl || null,
    };
  } catch {
    return null;
  }
}

/**
 * Downloads real binary image or video content sent by a LINE user via LINE Content API
 * and saves it into uploads/R2 storage so UI can display images and play MP4 videos inline.
 */
export async function downloadLineMessageContent({
  accessToken,
  messageId,
  messageType = 'image',
  fileName = '',
  uploadService,
  fetchImpl = fetch,
}) {
  if (!accessToken || accessToken.startsWith('mock_') || !messageId || !uploadService) return null;
  const isVideo = messageType === 'video' || /\.(mp4|mov|m4v|webm)$/i.test(String(fileName || ''));
  try {
    const res = await fetchImpl(
      `https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(isVideo ? 30_000 : 10_000),
      }
    );
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg');
    const arrayBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (isVideo || String(contentType).toLowerCase().startsWith('video/')) {
      const saved = await uploadService.saveBinaryVideo({
        buffer,
        mimeType: contentType,
        fileName,
      });
      return saved.url;
    }
    const saved = await uploadService.saveBinaryImage({
      buffer,
      mimeType: contentType,
    });
    return saved.url;
  } catch {
    return null;
  }
}

/**
 * Sends a message to a LINE user.
 * Automatically prefers Reply API (FREE) when a valid replyToken is available,
 * and falls back to Push API (counted against LINE OA quota) otherwise.
 */
export async function sendLineMessage({
  accessToken,
  externalUserId,
  replyToken,
  replyExpiresAt,
  text,
  messageType = 'text',
  mediaUrl = null,
  stickerPackageId = null,
  stickerId = null,
  messagesOverride = null,
  quickReplyButtons = null,
  liveDeliveryEnabled,
  fetchImpl = fetch,
}) {
  const canUseReply = Boolean(
    replyToken && replyExpiresAt && Date.parse(replyExpiresAt) > Date.now()
  );
  const deliveryMethod = canUseReply ? 'line_reply' : 'line_push';
  const isMockToken = !accessToken || accessToken.startsWith('mock_');

  if (!liveDeliveryEnabled || isMockToken) {
    return {
      ok: true,
      simulated: true,
      deliveryMethod,
      usedReplyToken: canUseReply,
      platformMessageId: `sim_line_out_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    };
  }

  const endpoint = canUseReply
    ? 'https://api.line.me/v2/bot/message/reply'
    : 'https://api.line.me/v2/bot/message/push';

  const messages = Array.isArray(messagesOverride) && messagesOverride.length > 0
    ? messagesOverride.slice(0, 5).map((m) => ({ ...m }))
    : [];

  if (messages.length === 0) {
    if (messageType === 'sticker' && stickerPackageId && stickerId) {
      messages.push({
        type: 'sticker',
        packageId: String(stickerPackageId),
        stickerId: String(stickerId),
      });
    } else if (messageType === 'image' && mediaUrl) {
      messages.push({
        type: 'image',
        originalContentUrl: mediaUrl,
        previewImageUrl: mediaUrl,
      });
    }
    if (text && messageType !== 'sticker') {
      messages.push({ type: 'text', text });
    }
  }

  // Attach LINE Quick Reply buttons to the LAST bubble (max 13 buttons, label <= 20 chars)
  const cleanQrItems = (Array.isArray(quickReplyButtons) ? quickReplyButtons : [])
    .map((item) => {
      const rawText = typeof item === 'string' ? item.trim() : String(item?.text || item?.label || '').trim();
      const rawLabel = typeof item === 'string' ? rawText : String(item?.label || rawText).trim();
      if (!rawLabel || !rawText) return null;
      return {
        type: 'action',
        action: {
          type: 'message',
          label: rawLabel.slice(0, 20),
          text: rawText.slice(0, 300),
        },
      };
    })
    .filter(Boolean)
    .slice(0, 13);

  if (cleanQrItems.length > 0 && messages.length > 0) {
    messages[messages.length - 1].quickReply = { items: cleanQrItems };
  }

  const body = canUseReply
    ? { replyToken, messages }
    : { to: externalUserId, messages };

function isTransientNetworkError(err) {
  const code = String(err?.cause?.code || err?.code || '').toUpperCase();
  const name = String(err?.cause?.name || err?.name || '');
  const msg = String(err?.message || '').toLowerCase();
  if (['EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ENOTFOUND', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET'].includes(code)) {
    return true;
  }
  if (name === 'ConnectTimeoutError' || name === 'AbortError' || name === 'TimeoutError') return true;
  return msg.includes('fetch failed') || msg.includes('timeout') || msg.includes('eai_again') || msg.includes('socket');
}

async function fetchLineWithRetry(fetchImpl, endpoint, init, { maxAttempts = 3, baseDelayMs = 350 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetchImpl(endpoint, {
        ...init,
        signal: AbortSignal.timeout(12_000),
      });
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isTransientNetworkError(err)) {
        await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
        continue;
      }
      break;
    }
  }
  const causeCode = lastErr?.cause?.code || lastErr?.cause?.name || lastErr?.code || lastErr?.message || 'network';
  const wrapped = new Error(`เชื่อมต่อเซิร์ฟเวอร์ LINE ไม่สำเร็จหลังลองซ้ำ ${maxAttempts} ครั้ง (${causeCode}) กรุณากดส่งใหม่อีกครั้ง`);
  wrapped.statusCode = 502;
  wrapped.cause = lastErr;
  throw wrapped;
}

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };
  if (!canUseReply) {
    // Official LINE Push API idempotency key — guarantees zero duplicate messages across retries
    headers['X-Line-Retry-Key'] = crypto.randomUUID();
  }

  const res = await fetchLineWithRetry(fetchImpl, endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    // If replyToken unexpectedly expired on LINE's side, automatically retry via Push API
    if (canUseReply && res.status === 400) {
      return sendLineMessage({
        accessToken,
        externalUserId,
        replyToken: null,
        replyExpiresAt: null,
        text,
        messageType,
        mediaUrl,
        stickerPackageId,
        stickerId,
        messagesOverride,
        quickReplyButtons,
        liveDeliveryEnabled,
        fetchImpl,
      });
    }
    if (res.status === 429) {
      const err = new Error(`โควตา LINE Push รายเดือนของร้านนี้เต็มแล้ว (429): ${errText}`);
      err.statusCode = 429;
      throw err;
    }
    if (res.status === 401) {
      const err = new Error(`LINE Channel Access Token ของร้านนี้ไม่ถูกต้องหรือหมดอายุ (401): ${errText}`);
      err.statusCode = 502;
      throw err;
    }
    throw new Error(`LINE API error (${res.status}): ${errText}`);
  }

  const data = await res.json().catch(() => ({}));
  return {
    ok: true,
    simulated: false,
    deliveryMethod,
    usedReplyToken: canUseReply,
    platformMessageId: data?.sentMessages?.[0]?.id || `line_out_${Date.now()}`,
  };
}
