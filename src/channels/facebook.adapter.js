import crypto from 'node:crypto';
import { timingSafeEqualStr } from '../services/crypto.service.js';

export function signFacebookPayload(rawBodyBuffer, appSecret) {
  const digest = crypto.createHmac('sha256', appSecret).update(rawBodyBuffer).digest('hex');
  return `sha256=${digest}`;
}

export function verifyFacebookSignature(rawBodyBuffer, signatureHeader, appSecret) {
  if (!signatureHeader || !appSecret) return false;
  const expected = signFacebookPayload(rawBodyBuffer, appSecret);
  return timingSafeEqualStr(signatureHeader, expected);
}

/**
 * Normalizes Facebook Page Messenger webhook events into internal message payloads.
 * Supports multiple pages (b1-b5) via entry.id (Page ID).
 */
export function parseFacebookWebhookEvents(payload) {
  if (payload?.object !== 'page') return [];
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const normalized = [];

  for (const entry of entries) {
    const pageId = String(entry.id || '');
    const messagingList = Array.isArray(entry.messaging) ? entry.messaging : [];

    for (const ev of messagingList) {
      if (!ev.message || ev.message.is_echo || !ev.sender?.id) continue;

      const msg = ev.message;
      let messageType = 'text';
      let contentText = msg.text || '';
      let mediaUrl = null;

      if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
        const firstAtt = msg.attachments[0];
        const isFbSticker = Boolean(firstAtt.payload?.sticker_id);
        mediaUrl = firstAtt.payload?.url || null;
        const isVideoAtt = firstAtt.type === 'video' || /\.(mp4|mov|m4v|webm)(\?|$)/i.test(String(mediaUrl || ''));
        messageType = isFbSticker ? 'sticker' : isVideoAtt ? 'video' : (firstAtt.type || 'file');
        if (!contentText) {
          contentText = isFbSticker
            ? '[สติกเกอร์]'
            : messageType === 'image'
              ? '[รูปภาพจากลูกค้า]'
              : messageType === 'video'
                ? '[วิดีโอจากลูกค้า]'
                : `[ไฟล์แนบ: ${messageType}]`;
        }
      }

      const timestampMs = ev.timestamp || Date.now();
      normalized.push({
        platform: 'facebook',
        externalChannelId: pageId,
        externalUserId: String(ev.sender.id),
        displayName: ev.mockSenderName || null,
        platformMessageId: msg.mid || `fb_${timestampMs}_${Math.random().toString(36).slice(2, 7)}`,
        messageType,
        contentText,
        mediaUrl,
        timestampIso: new Date(timestampMs).toISOString(),
        raw: ev,
      });
    }
  }

  return normalized;
}

/**
 * Extracts Facebook Messenger read receipt events (`message_reads` webhook: `ev.read.watermark`).
 */
export function parseFacebookReadEvents(payload) {
  if (payload?.object !== 'page') return [];
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const reads = [];

  for (const entry of entries) {
    const pageId = String(entry.id || '');
    const messagingList = Array.isArray(entry.messaging) ? entry.messaging : [];
    for (const ev of messagingList) {
      if (!ev.read?.watermark || !ev.sender?.id) continue;
      reads.push({
        externalChannelId: pageId,
        externalUserId: String(ev.sender.id),
        watermarkIso: new Date(Number(ev.read.watermark)).toISOString(),
      });
    }
  }
  return reads;
}

/**
 * Fetches real customer name & avatar from Facebook Graph API.
 */
export async function fetchFacebookUserProfile({ accessToken, psid, fetchImpl = fetch }) {
  if (!accessToken || accessToken.startsWith('mock_') || !psid) return null;
  try {
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(psid)}?fields=first_name,last_name,name,profile_pic&access_token=${encodeURIComponent(accessToken)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json();
    const displayName =
      data.name ||
      [data.first_name, data.last_name].filter(Boolean).join(' ').trim() ||
      null;
    return {
      displayName,
      avatarUrl: data.profile_pic || null,
    };
  } catch {
    return null;
  }
}

/**
 * Mirrors an expiring Facebook attachment image URL into local uploads storage
 * so it never expires, can be hashed for Anti-Fraud, and can be read by Gemini Vision.
 */
export async function downloadFacebookMedia({ url, messageType = 'image', fileName = '', uploadService, fetchImpl = fetch }) {
  if (!url || !String(url).startsWith('https://') || !uploadService) return null;
  const isVideo = messageType === 'video' || /\.(mp4|mov|m4v|webm)(\?|$)/i.test(String(url));
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(isVideo ? 30_000 : 10_000) });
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
 * Sends a message to a Facebook Messenger user (PSID) enforcing Meta's 24h & 7d Human Agent policies.
 */
export async function sendFacebookMessage({
  accessToken,
  recipientId,
  text,
  messageType = 'text',
  mediaUrl = null,
  quickReplyButtons = null,
  lastCustomerMsgAt,
  liveDeliveryEnabled,
  fetchImpl = fetch,
}) {
  const now = Date.now();
  const hoursSince = lastCustomerMsgAt ? (now - Date.parse(lastCustomerMsgAt)) / 3_600_000 : 0;

  let deliveryMethod = 'fb_standard';
  const messagePayload = messageType === 'image' && mediaUrl
    ? { attachment: { type: 'image', payload: { url: mediaUrl, is_reusable: true } } }
    : { text };

  const cleanFbQr = (Array.isArray(quickReplyButtons) ? quickReplyButtons : [])
    .map((item) => {
      const label = (typeof item === 'string' ? item : String(item?.label || item?.text || '')).trim();
      if (!label) return null;
      return { content_type: 'text', title: label.slice(0, 20), payload: label.slice(0, 100) };
    })
    .filter(Boolean)
    .slice(0, 13);
  if (cleanFbQr.length > 0) {
    messagePayload.quick_replies = cleanFbQr;
  }

  const payload = {
    recipient: { id: recipientId },
    messaging_type: 'RESPONSE',
    message: messagePayload,
  };

  if (hoursSince > 168) {
    const err = new Error('ไม่สามารถส่งข้อความ Facebook ได้ เนื่องจากลูกค้าไม่ได้ทักมาเกิน 7 วัน (เกินสิทธิ์ Human Agent Window)');
    err.statusCode = 422;
    throw err;
  } else if (hoursSince > 24) {
    deliveryMethod = 'fb_human_agent';
    payload.messaging_type = 'MESSAGE_TAG';
    payload.tag = 'HUMAN_AGENT';
  }

  const isMockToken = !accessToken || accessToken.startsWith('mock_');
  if (!liveDeliveryEnabled || isMockToken) {
    return {
      ok: true,
      simulated: true,
      deliveryMethod,
      platformMessageId: `sim_fb_out_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    };
  }

  const url = `https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(accessToken)}`;
  let res;
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12_000),
      });
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
    }
  }
  if (lastErr) {
    const code = lastErr?.cause?.code || lastErr?.cause?.name || lastErr?.message || 'network';
    const wrapped = new Error(`เชื่อมต่อ Facebook API ไม่สำเร็จหลังลองซ้ำ 3 ครั้ง (${code}) กรุณากดส่งใหม่อีกครั้ง`);
    wrapped.statusCode = 502;
    wrapped.cause = lastErr;
    throw wrapped;
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Facebook Send API error (${res.status}): ${errText}`);
  }

  const data = await res.json().catch(() => ({}));
  return {
    ok: true,
    simulated: false,
    deliveryMethod,
    platformMessageId: data?.message_id || `fb_out_${Date.now()}`,
  };
}
