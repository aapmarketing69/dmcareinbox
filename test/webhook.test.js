import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { signLinePayload } from '../src/channels/line.adapter.js';
import { signFacebookPayload } from '../src/channels/facebook.adapter.js';
import { decryptSecret } from '../src/services/crypto.service.js';
import { generateTotpCode, generateQrSvg } from '../src/services/totp.service.js';

let app;
let tmpUploadsDir;
let supervisorCookie = '';

async function loginAs(email, password) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email, password },
  });
  const setCookie = res.headers['Set-Cookie'] || res.headers['set-cookie'] || '';
  const cookiePair = String(setCookie).split(';')[0];
  return { res, cookie: cookiePair };
}

async function completeOnboarding(cookie, currentPassword, newPassword, customInject = null) {
  const injectFn = customInject || app.rawInject || app.inject;
  if (newPassword) {
    const pwRes = await injectFn({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { currentPassword, newPassword },
    });
    assert.equal(pwRes.status, 200);
  }
  const setupRes = await injectFn({
    method: 'POST',
    url: '/api/auth/2fa/setup',
    headers: { Cookie: cookie },
  });
  assert.equal(setupRes.status, 200);
  const { setupToken, secret } = setupRes.json();
  const code = generateTotpCode(secret);
  const enableRes = await injectFn({
    method: 'POST',
    url: '/api/auth/2fa/enable',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: { setupToken, code },
  });
  assert.equal(enableRes.status, 200);
  return { secret, recoveryCodes: enableRes.json().recoveryCodes, user: enableRes.json().user };
}

test.before(async () => {
  tmpUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmcare-uploads-'));
  app = await createApp({
    dbPath: ':memory:',
    uploadsDir: tmpUploadsDir,
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      r2AccountId: '',
      fbVerifyToken: 'test_verify_token',
      fbAppSecret: 'test_fb_secret',
      encryptionKey: 'test_encryption_key',
      liveDeliveryEnabled: false,
      geminiApiKey: '',
    },
  });

  // Wrap app.inject with a helper for authenticated supervisor calls when cookie not explicitly overridden
  const rawInject = app.inject;
  app.rawInject = rawInject;
  const loginRes = await loginAs('may@shop.local', 'admin1234');
  assert.equal(loginRes.res.status, 200);
  supervisorCookie = loginRes.cookie;

  app.inject = (opts) => {
    const hdrs = { ...(opts.headers || {}) };
    if (!('Cookie' in hdrs) && !('cookie' in hdrs) && !opts.unauthenticated) {
      hdrs.Cookie = supervisorCookie;
    }
    return rawInject({ ...opts, headers: hdrs });
  };
});

test.after(async () => {
  await app.close();
  fs.rmSync(tmpUploadsDir, { recursive: true, force: true });
});

test('Auth & Per-Shop RBAC enforce login, HttpOnly cookies, channel isolation, and agent management', async () => {
  // 1. Unauthenticated API request -> 401
  const unauthRes = await app.rawInject({ method: 'GET', url: '/api/channels' });
  assert.equal(unauthRes.status, 401);

  // 2. Wrong password -> 401
  const badLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'may@shop.local', password: 'wrongpassword' },
  });
  assert.equal(badLogin.status, 401);

  // 3. Regular Agent (ton@shop.local) only sees a1-a3, b1-b3 (6 shops) and cannot access a4 or /api/agents
  const tonLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'ton@shop.local', password: 'agent1234' },
  });
  assert.equal(tonLogin.status, 200);
  const tonSetCookie = String(tonLogin.headers['Set-Cookie'] || '');
  assert.ok(tonSetCookie.includes('HttpOnly'));
  const tonCookie = tonSetCookie.split(';')[0];

  const tonChannels = (await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: tonCookie },
  })).json();
  assert.equal(tonChannels.channels.length, 6);
  assert.ok(!tonChannels.channels.some((c) => c.shop_code === 'a4'));

  // Blocked from restricted channel a4 (403)
  const tonForbiddenChan = await app.rawInject({
    method: 'GET',
    url: '/api/conversations?channelId=ch_line_a4',
    headers: { Cookie: tonCookie },
  });
  assert.equal(tonForbiddenChan.status, 403);

  // Blocked from manager-only /api/agents (403)
  const tonForbiddenMgr = await app.rawInject({
    method: 'GET',
    url: '/api/agents',
    headers: { Cookie: tonCookie },
  });
  assert.equal(tonForbiddenMgr.status, 403);

  // 4. Supervisor creates a new agent with access to b5 only -> new agent logs in and changes password
  const createAg = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'แอดมินใหม่',
      email: 'newbie@shop.local',
      password: 'initpassword',
      role: 'agent',
      channelIds: ['ch_fb_b5'],
    },
  });
  assert.equal(createAg.status, 201);

  const newbieLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'newbie@shop.local', password: 'initpassword' },
  });
  assert.equal(newbieLogin.status, 200);
  assert.equal(newbieLogin.json().user.must_change_password, true);
  assert.equal(newbieLogin.json().user.must_setup_2fa, true);
  const newbieCookie = String(newbieLogin.headers['Set-Cookie']).split(';')[0];

  // Blocked from /api/channels until Step 1 (password) + Step 2 (2FA) are completed
  const blockedStep1 = await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: newbieCookie },
  });
  assert.equal(blockedStep1.status, 403);
  assert.equal(blockedStep1.json().code, 'MUST_CHANGE_PASSWORD');

  // Step 1: Change own password -> still blocked until Step 2 (2FA)
  const pwChange = await app.rawInject({
    method: 'POST',
    url: '/api/auth/change-password',
    headers: { 'Content-Type': 'application/json', Cookie: newbieCookie },
    body: { currentPassword: 'initpassword', newPassword: 'newpassword99' },
  });
  assert.equal(pwChange.status, 200);
  assert.equal(pwChange.json().user.must_change_password, false);
  assert.equal(pwChange.json().user.must_setup_2fa, true);

  const blockedStep2 = await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: newbieCookie },
  });
  assert.equal(blockedStep2.status, 403);
  assert.equal(blockedStep2.json().code, 'MUST_SETUP_2FA');

  // Step 2: Mandatory 2FA enrollment -> unlocks workspace!
  const onboard2fa = await completeOnboarding(newbieCookie, null, null);
  assert.equal(onboard2fa.user.totp_enabled, true);
  assert.equal(onboard2fa.user.must_setup_2fa, false);

  const newbieChannels = (await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: newbieCookie },
  })).json();
  assert.deepEqual(newbieChannels.channels.map((c) => c.shop_code), ['b5']);

  // Next login with new password prompts for 2FA (requiresTotp: true)
  const reloginNewPw = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'newbie@shop.local', password: 'newpassword99' },
  });
  assert.equal(reloginNewPw.status, 200);
  assert.equal(reloginNewPw.json().requiresTotp, true);
});

test('GET /api/channels returns all 10 seeded shops (LINE a1-a5 & FB b1-b5)', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/channels' });
  assert.equal(res.status, 200);
  const data = res.json();
  assert.equal(data.channels.length, 10);

  const lineCodes = data.channels.filter((c) => c.platform === 'line').map((c) => c.shop_code).sort();
  const fbCodes = data.channels.filter((c) => c.platform === 'facebook').map((c) => c.shop_code).sort();
  assert.deepEqual(lineCodes, ['a1', 'a2', 'a3', 'a4', 'a5']);
  assert.deepEqual(fbCodes, ['b1', 'b2', 'b3', 'b4', 'b5']);
});

test('LINE webhook enforces X-Line-Signature, deduplicates messages, and switches reply -> push', async () => {
  const payload = {
    destination: '2000000003',
    events: [
      {
        type: 'message',
        replyToken: 'valid_reply_token_a3',
        timestamp: Date.now(),
        source: { type: 'user', userId: 'U_test_customer_a3' },
        message: { id: 'line_unique_msg_999', type: 'text', text: 'ถามราคาสินค้าจากร้าน a3 ครับ' },
      },
    ],
  };
  const raw = Buffer.from(JSON.stringify(payload), 'utf8');

  // 1. Invalid signature -> 401
  const badRes = await app.inject({
    method: 'POST',
    url: '/webhooks/line/a3',
    headers: { 'Content-Type': 'application/json', 'X-Line-Signature': 'bad-sig' },
    body: raw,
  });
  assert.equal(badRes.status, 401);

  // 2. Valid signature -> 200
  const sig = signLinePayload(raw, 'mock_line_secret_a3');
  const okRes = await app.inject({
    method: 'POST',
    url: '/webhooks/line/a3',
    headers: { 'Content-Type': 'application/json', 'X-Line-Signature': sig },
    body: raw,
  });
  assert.equal(okRes.status, 200);
  const okData = okRes.json();
  assert.equal(okData.received, 1);
  assert.equal(okData.results[0].duplicate, false);

  const convId = okData.results[0].conversation.id;
  assert.equal(okData.results[0].conversation.shop_code, 'a3');

  // 3. Duplicate delivery -> idempotent (duplicate: true)
  const dupRes = await app.inject({
    method: 'POST',
    url: '/webhooks/line/a3',
    headers: { 'Content-Type': 'application/json', 'X-Line-Signature': sig },
    body: raw,
  });
  assert.equal(dupRes.json().results[0].duplicate, true);

  // 4. First agent reply uses FREE line_reply
  const reply1 = await app.inject({
    method: 'POST',
    url: `/api/conversations/${convId}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'สวัสดีครับ ใบละ 990 บาทครับ', agentId: 'agent_1' },
  });
  assert.equal(reply1.status, 201);
  assert.equal(reply1.json().delivery.deliveryMethod, 'line_reply');

  // 5. Second agent reply falls back to line_push (replyToken consumed)
  const reply2 = await app.inject({
    method: 'POST',
    url: `/api/conversations/${convId}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'ส่งฟรี EMS ด้วยนะครับ', agentId: 'agent_1' },
  });
  assert.equal(reply2.status, 201);
  assert.equal(reply2.json().delivery.deliveryMethod, 'line_push');
});

test('Facebook webhook handles verification challenge, signature check, multi-page routing (b4), and 24h/7d rules', async () => {
  // 1. Challenge verification
  const badVerify = await app.inject({
    method: 'GET',
    url: '/webhooks/facebook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345',
  });
  assert.equal(badVerify.status, 403);

  const okVerify = await app.inject({
    method: 'GET',
    url: '/webhooks/facebook?hub.mode=subscribe&hub.verify_token=test_verify_token&hub.challenge=CHALLENGE_OK',
  });
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.text(), 'CHALLENGE_OK');

  // 2. Signed Page b4 event (with one echo message that should be ignored)
  const payload = {
    object: 'page',
    entry: [
      {
        id: '100000000004', // Page b4
        time: Date.now(),
        messaging: [
          {
            sender: { id: '100000000004' },
            recipient: { id: 'PSID_fb_user_b4' },
            timestamp: Date.now(),
            message: { mid: 'm_echo_1', is_echo: true, text: 'echo ignored' },
          },
          {
            sender: { id: 'PSID_fb_user_b4' },
            recipient: { id: '100000000004' },
            timestamp: Date.now(),
            message: { mid: 'm_fb_b4_001', text: 'ครีมกันแดดเพจ b4 พร้อมส่งไหมคะ' },
          },
        ],
      },
    ],
  };
  const raw = Buffer.from(JSON.stringify(payload), 'utf8');

  const badSigRes = await app.inject({
    method: 'POST',
    url: '/webhooks/facebook',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=invalid' },
    body: raw,
  });
  assert.equal(badSigRes.status, 401);

  const sig = signFacebookPayload(raw, 'test_fb_secret');
  const okRes = await app.inject({
    method: 'POST',
    url: '/webhooks/facebook',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig },
    body: raw,
  });
  assert.equal(okRes.status, 200);
  const okData = okRes.json();
  assert.equal(okData.received, 1);
  const conv = okData.results[0].conversation;
  assert.equal(conv.shop_code, 'b4');

  // Standard 24h reply
  const replyRes = await app.inject({
    method: 'POST',
    url: `/api/conversations/${conv.id}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'พร้อมส่งค่ะ', agentId: 'agent_2' },
  });
  assert.equal(replyRes.status, 201);
  assert.equal(replyRes.json().delivery.deliveryMethod, 'fb_standard');

  // Seeded conv_4 is >24h old -> should use fb_human_agent
  const humanAgentRes = await app.inject({
    method: 'POST',
    url: '/api/conversations/conv_4/messages',
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'ติดตามผลหลังรับสินค้าครับ', agentId: 'agent_1' },
  });
  assert.equal(humanAgentRes.status, 201);
  assert.equal(humanAgentRes.json().delivery.deliveryMethod, 'fb_human_agent');
});

test('Simulator, Add Channel encryption, and Inbox HTML serving work cleanly', async () => {
  // Simulator
  const simRes = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a5',
      customerName: 'คุณกานต์ ทดสอบ',
      text: 'สั่งโคมไฟร้าน a5 ครับ',
    },
  });
  assert.equal(simRes.status, 201);
  assert.equal(simRes.json().results[0].conversation.shop_code, 'a5');

  // Add new channel a6 and verify access token is encrypted at rest
  const chRes = await app.inject({
    method: 'POST',
    url: '/api/channels',
    headers: { 'Content-Type': 'application/json' },
    body: {
      shopCode: 'a6',
      name: 'ร้าน a6 (ใหม่)',
      platform: 'line',
      externalChannelId: '2000000006',
      accessToken: 'super_secret_token_a6',
      channelSecret: 'super_secret_key_a6',
    },
  });
  assert.equal(chRes.status, 201);
  const created = chRes.json().channel;
  const rawRow = await app.repo.getChannelById(created.id);
  assert.notEqual(rawRow.access_token_enc, 'super_secret_token_a6');
  assert.equal(decryptSecret(rawRow.access_token_enc, 'test_encryption_key'), 'super_secret_token_a6');

  // Static UI
  const uiRes = await app.inject({ method: 'GET', url: '/' });
  assert.equal(uiRes.status, 200);
  assert.ok(uiRes.text().includes('DmCare'));
});

test('Replied conversations move into box=replied and return to box=unreplied when customer replies again', async () => {
  // 1. Simulate inbound message on LINE a4 -> appears in box=unreplied
  const sim1 = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a4',
      externalUserId: 'U_reply_box_flow_01',
      customerName: 'คุณทดสอบกล่องตอบแล้ว',
      text: 'สอบถามลิปสติกร้าน a4 ค่ะ',
    },
  });
  assert.equal(sim1.status, 201);
  const convId = sim1.json().results[0].conversation.id;

  const unrepliedBefore = (await app.inject({ method: 'GET', url: '/api/conversations?box=unreplied' })).json();
  assert.ok(unrepliedBefore.conversations.some((c) => c.id === convId));

  // 2. Admin replies -> conversation moves to box=replied
  const reply = await app.inject({
    method: 'POST',
    url: `/api/conversations/${convId}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'มีพร้อมส่งทุกสีเลยครับ', agentId: 'agent_1' },
  });
  assert.equal(reply.status, 201);
  assert.equal(reply.json().conversation.is_replied, true);

  const unrepliedAfter = (await app.inject({ method: 'GET', url: '/api/conversations?box=unreplied' })).json();
  assert.ok(!unrepliedAfter.conversations.some((c) => c.id === convId));

  const repliedAfter = (await app.inject({ method: 'GET', url: '/api/conversations?box=replied' })).json();
  assert.ok(repliedAfter.conversations.some((c) => c.id === convId));

  // 3. Customer sends a follow-up -> conversation returns to box=unreplied automatically
  const sim2 = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a4',
      externalUserId: 'U_reply_box_flow_01',
      text: 'ขอรับสีแดง 2 แท่งค่ะ',
    },
  });
  assert.equal(sim2.status, 201);
  assert.equal(sim2.json().results[0].conversation.is_replied, false);

  const unrepliedReturned = (await app.inject({ method: 'GET', url: '/api/conversations?box=unreplied' })).json();
  assert.ok(unrepliedReturned.conversations.some((c) => c.id === convId));

  // 4. Admin escalates to "ต้องดำเนินการ" (status = pending) -> moves to box=pending and leaves box=unreplied
  const escalateRes = await app.inject({
    method: 'PATCH',
    url: `/api/conversations/${convId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { status: 'pending' },
  });
  assert.equal(escalateRes.status, 200);
  assert.equal(escalateRes.json().conversation.status, 'pending');

  const pendingList = (await app.inject({ method: 'GET', url: '/api/conversations?box=pending' })).json();
  assert.ok(pendingList.conversations.some((c) => c.id === convId));
  assert.equal(pendingList.counts.pending, 1);

  const unrepliedAfterEscalate = (await app.inject({ method: 'GET', url: '/api/conversations?box=unreplied' })).json();
  assert.ok(!unrepliedAfterEscalate.conversations.some((c) => c.id === convId));
});

test('Per-shop Quick Replies, Image Upload/Reply, and Collision Presence APIs work cleanly', async () => {
  // 1. Per-shop Quick Replies filtering (a1 sees global + a1, not b1)
  const qrA1 = (await app.inject({ method: 'GET', url: '/api/quick-replies?channelId=ch_line_a1' })).json();
  assert.ok(qrA1.quickReplies.some((q) => q.shortcut === '/size' && q.channel_id === 'ch_line_a1'));
  assert.ok(qrA1.quickReplies.some((q) => q.shortcut === '/hello' && q.channel_id === null));
  assert.ok(!qrA1.quickReplies.some((q) => q.channel_id === 'ch_fb_b1'));

  const createdQr = await app.inject({
    method: 'POST',
    url: '/api/quick-replies',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a1',
      shortcut: 'vip_a1',
      title: 'ส่วนลด VIP a1',
      contentText: 'ลูกค้า VIP ร้าน a1 ลดเพิ่ม 15% ครับ',
      mediaUrl: '/uploads/sample_qr.png',
    },
  });
  assert.equal(createdQr.status, 201);
  const createdQrData = createdQr.json().quickReply;
  assert.equal(createdQrData.shortcut, '/vip_a1');
  assert.equal(createdQrData.media_url, '/uploads/sample_qr.png');

  // Edit Quick Reply (PATCH)
  const updatedQr = await app.inject({
    method: 'PATCH',
    url: `/api/quick-replies/${createdQrData.id}`,
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a1',
      shortcut: '/vip20',
      title: 'ส่วนลด VIP 20%',
      contentText: 'ลดพิเศษ 20% สำหรับลูกค้า VIP ร้าน a1',
      mediaUrl: null,
    },
  });
  assert.equal(updatedQr.status, 200);
  assert.equal(updatedQr.json().quickReply.shortcut, '/vip20');
  assert.equal(updatedQr.json().quickReply.media_url, null);

  // Delete Quick Reply (DELETE)
  const deletedQr = await app.inject({
    method: 'DELETE',
    url: `/api/quick-replies/${createdQrData.id}`,
  });
  assert.equal(deletedQr.status, 200);
  const afterDeleteList = (await app.inject({ method: 'GET', url: '/api/quick-replies?channelId=ch_line_a1' })).json();
  assert.ok(!afterDeleteList.quickReplies.some((q) => q.id === createdQrData.id));

  // 2. Image Upload (1x1 transparent PNG) + Serving + Send Image Message
  const tinyPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const badUpload = await app.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: { 'Content-Type': 'application/json' },
    body: { dataUrl: `data:text/plain;base64,${tinyPngBase64}` },
  });
  assert.equal(badUpload.status, 400);

  const okUpload = await app.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: { 'Content-Type': 'application/json' },
    body: { dataUrl: `data:image/png;base64,${tinyPngBase64}` },
  });
  assert.equal(okUpload.status, 201);
  const uploadData = okUpload.json();
  assert.ok(uploadData.url.startsWith('/uploads/img_'));

  const fetchedImg = await app.inject({ method: 'GET', url: uploadData.url });
  assert.equal(fetchedImg.status, 200);
  assert.equal(fetchedImg.headers['Content-Type'], 'image/png');

  const imgReply = await app.inject({
    method: 'POST',
    url: '/api/conversations/conv_1/messages',
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'ส่งรูปสินค้าครับ', agentId: 'agent_1', messageType: 'image', mediaUrl: uploadData.url },
  });
  assert.equal(imgReply.status, 201);
  const imgReplyData = imgReply.json();
  assert.equal(imgReplyData.messages.length, 2);
  assert.equal(imgReplyData.messages[0].message_type, 'image');
  assert.equal(imgReplyData.messages[0].media_url, uploadData.url);
  assert.equal(imgReplyData.messages[0].content_text, '');
  assert.equal(imgReplyData.messages[1].message_type, 'text');
  assert.equal(imgReplyData.messages[1].content_text, 'ส่งรูปสินค้าครับ');
  assert.equal(imgReplyData.messages[1].media_url, null);

  // 3. Collision Detection / Presence
  const p1 = await app.inject({
    method: 'POST',
    url: '/api/presence',
    headers: { 'Content-Type': 'application/json' },
    body: { clientId: 'tab_a', agentId: 'agent_1', conversationId: 'conv_2', isTyping: true },
  });
  assert.equal(p1.status, 200);
  assert.equal(p1.json().presence.conv_2.length, 1);
  assert.equal(p1.json().presence.conv_2[0].isTyping, true);

  const p2 = await app.inject({
    method: 'POST',
    url: '/api/presence',
    headers: { 'Content-Type': 'application/json' },
    body: { clientId: 'tab_a', agentId: 'agent_1', conversationId: null, isTyping: false },
  });
  assert.equal(p2.status, 200);
  assert.equal(p2.json().presence.conv_2, undefined);
});

test('Campaign .xls Import/Export, Multi-image AI >=90% gate, Anti-Fraud duplicate image, and Atomic 1-code/1-time claim', async () => {
  // 1. Download sample .xls and import it into default campaign
  const sampleRes = await app.inject({ method: 'GET', url: '/api/campaigns/sample-vouchers.xls' });
  assert.equal(sampleRes.status, 200);
  assert.ok(sampleRes.text().includes('<Workbook'));

  const campId = 'camp_like_share_1212';
  const importRes = await app.inject({
    method: 'POST',
    url: `/api/campaigns/${campId}/vouchers/import`,
    headers: { 'Content-Type': 'application/json' },
    body: {
      filename: 'sample-gift-vouchers.xls',
      fileBase64: Buffer.from(sampleRes.text(), 'utf8').toString('base64'),
    },
  });
  assert.equal(importRes.status, 201);
  assert.equal(importRes.json().format, 'xls-xml');
  assert.equal(importRes.json().inserted, 10);

  // Re-importing same .xls skips all duplicates
  const dupImportRes = await app.inject({
    method: 'POST',
    url: `/api/campaigns/${campId}/vouchers/import`,
    headers: { 'Content-Type': 'application/json' },
    body: {
      filename: 'sample-gift-vouchers.xls',
      fileBase64: Buffer.from(sampleRes.text(), 'utf8').toString('base64'),
    },
  });
  assert.equal(dupImportRes.json().inserted, 0);
  assert.equal(dupImportRes.json().skipped, 10);

  // 2. Upload 2 distinct PNG evidence images for Customer A
  const pngA = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pngB = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const up1 = (await app.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: { 'Content-Type': 'application/json' },
    body: { dataUrl: `data:image/png;base64,${pngA}` },
  })).json();
  const up2 = (await app.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: { 'Content-Type': 'application/json' },
    body: { dataUrl: `data:image/png;base64,${pngB}` },
  })).json();

  // Customer A sends both evidence images bundled together on FB b1
  const simA = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_fb_b1',
      externalUserId: 'PSID_voucher_cust_A',
      customerName: 'คุณเอ ร่วมกิจกรรม',
      text: 'ส่งหลักฐานครบ 2 รูปแล้วครับ',
      mediaUrls: [up1.url, up2.url],
    },
  });
  assert.equal(simA.status, 201);
  const convAId = simA.json().results[0].conversation.id;

  // 3. Verifying only 1 image yields <90% (needs_review) and blocks approve
  const lowVerify = await app.inject({
    method: 'POST',
    url: `/api/conversations/${convAId}/verify-evidence`,
    headers: { 'Content-Type': 'application/json' },
    body: { campaignId: campId, imageUrls: [up1.url] },
  });
  assert.equal(lowVerify.status, 201);
  assert.equal(lowVerify.json().submission.ai_verdict, 'needs_review');
  assert.ok(lowVerify.json().submission.ai_confidence < 90);

  const blockedApprove = await app.inject({
    method: 'POST',
    url: `/api/submissions/${lowVerify.json().submission.id}/approve`,
    headers: { 'Content-Type': 'application/json' },
    body: { agentId: 'agent_1' },
  });
  assert.equal(blockedApprove.status, 422);

  // 4. Verifying both images together yields >=90% pass -> Admin approves -> 1 code / 1 time issued!
  const passVerify = await app.inject({
    method: 'POST',
    url: `/api/conversations/${convAId}/verify-evidence`,
    headers: { 'Content-Type': 'application/json' },
    body: { campaignId: campId, imageUrls: [up1.url, up2.url] },
  });
  assert.equal(passVerify.status, 201);
  assert.equal(passVerify.json().submission.ai_verdict, 'pass');
  assert.ok(passVerify.json().submission.ai_confidence >= 90);

  const approveA = await app.inject({
    method: 'POST',
    url: `/api/submissions/${passVerify.json().submission.id}/approve`,
    headers: { 'Content-Type': 'application/json' },
    body: { agentId: 'agent_1' },
  });
  assert.equal(approveA.status, 200);
  const issuedCode = approveA.json().voucher.code;
  assert.ok(issuedCode.startsWith('GV1212-'));

  // Re-approving same submission is blocked (409)
  const doubleApprove = await app.inject({
    method: 'POST',
    url: `/api/submissions/${passVerify.json().submission.id}/approve`,
    headers: { 'Content-Type': 'application/json' },
    body: { agentId: 'agent_1' },
  });
  assert.equal(doubleApprove.status, 409);

  // 5. Fraud test: Customer B reuses Customer A's exact evidence image -> flagged as FRAUD and blocked!
  const simB = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a2',
      externalUserId: 'U_voucher_cust_B',
      customerName: 'คุณบี ส่งรูปซ้ำ',
      text: 'ขอรับโค้ดด้วยครับ',
      mediaUrls: [up1.url, up2.url],
    },
  });
  const convBId = simB.json().results[0].conversation.id;

  const fraudVerify = await app.inject({
    method: 'POST',
    url: `/api/conversations/${convBId}/verify-evidence`,
    headers: { 'Content-Type': 'application/json' },
    body: { campaignId: campId, imageUrls: [up1.url, up2.url] },
  });
  assert.equal(fraudVerify.status, 201);
  assert.equal(fraudVerify.json().submission.ai_verdict, 'fraud');
  assert.ok(fraudVerify.json().submission.fraud_flags.some((f) => f.code === 'DUPLICATE_IMAGE'));

  const blockedFraudApprove = await app.inject({
    method: 'POST',
    url: `/api/submissions/${fraudVerify.json().submission.id}/approve`,
    headers: { 'Content-Type': 'application/json' },
    body: { agentId: 'agent_1' },
  });
  assert.equal(blockedFraudApprove.status, 422);

  // 6. Export .xls report includes the issued code and customer name
  const exportRes = await app.inject({
    method: 'GET',
    url: `/api/campaigns/${campId}/vouchers/export.xls`,
  });
  assert.equal(exportRes.status, 200);
  assert.ok(exportRes.text().includes(issuedCode));
  assert.ok(exportRes.text().includes('คุณเอ ร่วมกิจกรรม'));
});

test('Live Mode: LINE Content API download, FB media mirror, Profile fetch, and PUBLIC_BASE_URL outbound check', async () => {
  const samplePngBuf = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  const outboundCalls = [];

  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    // LINE Profile API
    if (u.startsWith('https://api.line.me/v2/bot/profile/')) {
      return new Response(JSON.stringify({ displayName: 'คุณลูกค้าตัวจริง LINE', pictureUrl: 'https://profile.line/pic.jpg' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    // LINE Content API (binary image)
    if (u.startsWith('https://api-data.line.me/v2/bot/message/')) {
      return new Response(samplePngBuf, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }
    // Facebook Graph Profile API
    if (u.startsWith('https://graph.facebook.com/v21.0/PSID_live_fb_01')) {
      return new Response(JSON.stringify({ name: 'Nida RealFB', profile_pic: 'https://fb.pic/nida.jpg' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    // Facebook CDN image mirror
    if (u === 'https://scontent.fbcdn.net/proof.png') {
      return new Response(samplePngBuf, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }
    // Outbound LINE / FB send calls
    outboundCalls.push({ url: u, body: JSON.parse(opts.body || '{}') });
    return new Response(JSON.stringify({ sentMessages: [{ id: 'live_out_1' }], message_id: 'live_fb_out_1' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const liveTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmcare-live-'));
  const liveApp = await createApp({
    dbPath: ':memory:',
    uploadsDir: liveTmpDir,
    fetchImpl: mockFetch,
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      r2AccountId: '',
      fbVerifyToken: 'live_verify',
      fbAppSecret: 'live_fb_secret',
      encryptionKey: 'live_enc_key',
      liveDeliveryEnabled: true,
      publicBaseUrl: 'https://chat.myshop.example',
      geminiApiKey: '',
    },
  });

  try {
    // Login as supervisor
    const loginRes = await liveApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'may@shop.local', password: 'admin1234' },
    });
    const cookie = String(loginRes.headers['Set-Cookie']).split(';')[0];

    // Configure real (non-mock) credentials on LINE a1 and FB b1 via PATCH /api/channels/:id
    await liveApp.inject({
      method: 'PATCH',
      url: '/api/channels/ch_line_a1',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { accessToken: 'real_line_token_a1', channelSecret: 'real_line_secret_a1' },
    });
    await liveApp.inject({
      method: 'PATCH',
      url: '/api/channels/ch_fb_b1',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { accessToken: 'real_fb_token_b1' },
    });

    // 1. Live LINE inbound image -> fetches real profile + downloads binary image to /uploads/
    const lineBody = {
      destination: '2000000001',
      events: [
        {
          type: 'message',
          replyToken: 'live_reply_tok_1',
          timestamp: Date.now(),
          source: { type: 'user', userId: 'U_live_line_01' },
          message: { id: '555111222', type: 'image' },
        },
      ],
    };
    const rawLine = Buffer.from(JSON.stringify(lineBody), 'utf8');
    const lineRes = await liveApp.inject({
      method: 'POST',
      url: '/webhooks/line/a1',
      headers: {
        'Content-Type': 'application/json',
        'X-Line-Signature': signLinePayload(rawLine, 'real_line_secret_a1'),
      },
      body: rawLine,
    });
    assert.equal(lineRes.status, 200);
    const lineResult = lineRes.json().results[0];
    assert.equal(lineResult.conversation.customer_name, 'คุณลูกค้าตัวจริง LINE');
    assert.ok(lineResult.message.media_url.startsWith('/uploads/img_'));

    // 2. Live Facebook inbound image -> fetches real FB profile + mirrors CDN image to /uploads/
    const fbBody = {
      object: 'page',
      entry: [
        {
          id: '100000000001',
          time: Date.now(),
          messaging: [
            {
              sender: { id: 'PSID_live_fb_01' },
              recipient: { id: '100000000001' },
              timestamp: Date.now(),
              message: {
                mid: 'm_live_fb_img_1',
                attachments: [{ type: 'image', payload: { url: 'https://scontent.fbcdn.net/proof.png' } }],
              },
            },
          ],
        },
      ],
    };
    const rawFb = Buffer.from(JSON.stringify(fbBody), 'utf8');
    const fbRes = await liveApp.inject({
      method: 'POST',
      url: '/webhooks/facebook',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signFacebookPayload(rawFb, 'live_fb_secret'),
      },
      body: rawFb,
    });
    assert.equal(fbRes.status, 200);
    const fbResult = fbRes.json().results[0];
    assert.equal(fbResult.conversation.customer_name, 'Nida RealFB');
    assert.ok(fbResult.message.media_url.startsWith('/uploads/img_'));

    // 3. Outbound image reply converts /uploads/... -> https://chat.myshop.example/uploads/...
    const outRes = await liveApp.inject({
      method: 'POST',
      url: `/api/conversations/${lineResult.conversation.id}/messages`,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { text: 'ได้รับรูปแล้วครับ', messageType: 'image', mediaUrl: lineResult.message.media_url },
    });
    assert.equal(outRes.status, 201);
    assert.equal(outboundCalls.length, 1);
    assert.equal(
      outboundCalls[0].body.messages[0].originalContentUrl,
      `https://chat.myshop.example${lineResult.message.media_url}`
    );
  } finally {
    await liveApp.close();
    fs.rmSync(liveTmpDir, { recursive: true, force: true });
  }
});

test('Cloudflare R2 SigV4 upload & remote HTTPS image fingerprint anti-fraud detection work cleanly', async () => {
  const pngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  const r2Store = new Map();
  const putRequests = [];

  const mockR2Fetch = async (url, opts = {}) => {
    const u = String(url);
    if (opts.method === 'PUT' && u.startsWith('https://acc123.r2.cloudflarestorage.com/dmcare-media/')) {
      putRequests.push({ url: u, headers: opts.headers, body: opts.body });
      const key = u.replace('https://acc123.r2.cloudflarestorage.com/dmcare-media/', '');
      r2Store.set(`https://media.dmcare.app/${key}`, {
        body: Buffer.from(opts.body),
        contentType: opts.headers['Content-Type'],
      });
      return new Response('', { status: 200 });
    }
    if (r2Store.has(u)) {
      const obj = r2Store.get(u);
      return new Response(obj.body, { status: 200, headers: { 'Content-Type': obj.contentType } });
    }
    return new Response('Not Found', { status: 404 });
  };

  const r2App = await createApp({
    dbPath: ':memory:',
    fetchImpl: mockR2Fetch,
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      encryptionKey: 'r2_test_key',
      geminiApiKey: '',
      r2AccountId: 'acc123',
      r2AccessKeyId: 'AKIA_TEST_KEY',
      r2SecretAccessKey: 'SECRET_TEST_KEY',
      r2Bucket: 'dmcare-media',
      r2PublicUrl: 'https://media.dmcare.app',
    },
  });

  try {
    const health = (await r2App.inject({ method: 'GET', url: '/health' })).json();
    assert.equal(health.storageProvider, 'cloudflare-r2');
    assert.equal(health.brandName, 'DmCare');

    const loginRes = await r2App.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'may@shop.local', password: 'admin1234' },
    });
    const cookie = String(loginRes.headers['Set-Cookie']).split(';')[0];

    const up = await r2App.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { dataUrl: `data:image/png;base64,${pngBytes.toString('base64')}` },
    });
    assert.equal(up.status, 201);
    const upData = up.json();
    assert.equal(upData.storage, 'cloudflare-r2');
    assert.ok(upData.url.startsWith('https://media.dmcare.app/uploads/img_'));
    assert.equal(putRequests.length, 1);
    assert.ok(String(putRequests[0].headers.Authorization).startsWith('AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY/'));

    // Verify remote R2 image fingerprint works for Anti-Fraud duplicate detection across two customers
    const sim1 = (await r2App.inject({
      method: 'POST',
      url: '/api/simulator/inbound',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: {
        channelId: 'ch_line_a1',
        externalUserId: 'U_r2_cust_1',
        customerName: 'ลูกค้า R2 คนที่ 1',
        mediaUrls: [upData.url],
      },
    })).json();
    const conv1Id = sim1.results[0].conversation.id;

    const v1 = await r2App.inject({
      method: 'POST',
      url: `/api/conversations/${conv1Id}/verify-evidence`,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { campaignId: 'camp_like_share_1212', imageUrls: [upData.url], manualFallback: true },
    });
    assert.equal(v1.status, 201);
    assert.equal(v1.json().submission.fraud_flags.length, 0);

    // Upload identical PNG bytes again (different R2 filename/URL, same SHA-256 content) for Customer 2
    const up2 = (await r2App.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { dataUrl: `data:image/png;base64,${pngBytes.toString('base64')}` },
    })).json();
    assert.notEqual(up2.url, upData.url);

    const sim2 = (await r2App.inject({
      method: 'POST',
      url: '/api/simulator/inbound',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: {
        channelId: 'ch_fb_b1',
        externalUserId: 'PSID_r2_cust_2',
        customerName: 'ลูกค้า R2 คนที่ 2',
        mediaUrls: [up2.url],
      },
    })).json();
    const conv2Id = sim2.results[0].conversation.id;

    const v2 = await r2App.inject({
      method: 'POST',
      url: `/api/conversations/${conv2Id}/verify-evidence`,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { campaignId: 'camp_like_share_1212', imageUrls: [up2.url], manualFallback: true },
    });
    assert.equal(v2.status, 201);
    assert.equal(v2.json().submission.ai_verdict, 'fraud');
    assert.ok(v2.json().submission.fraud_flags.some((f) => f.code === 'DUPLICATE_IMAGE'));
  } finally {
    await r2App.close();
  }
});

test('Production Guardrails disable Simulator, seed clean custom Owner account, and support Supervisor Manual Override', async () => {
  const prodTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmcare-prod-'));
  const prodApp = await createApp({
    dbPath: ':memory:',
    uploadsDir: prodTmpDir,
    configOverride: {
      isProduction: true,
      brandName: 'DmCare',
      databaseUrl: '',
      r2AccountId: '',
      encryptionKey: 'prod_enc_key_123456',
      adminEmail: 'owner@dmcare.app',
      adminPassword: 'StrongProdPassword99',
      adminName: 'เจ้าของร้าน DmCare',
      liveDeliveryEnabled: false,
      geminiApiKey: '',
    },
  });

  try {
    // 1. /api/auth/me exposes isProduction=true & brandName='DmCare'
    const meBefore = (await prodApp.inject({ method: 'GET', url: '/api/auth/me' })).json();
    assert.equal(meBefore.isProduction, true);
    assert.equal(meBefore.brandName, 'DmCare');

    // 2. Demo accounts do not exist in fresh production seed
    const demoFail = await prodApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'ton@shop.local', password: 'agent1234' },
    });
    assert.equal(demoFail.status, 401);

    // 3. Custom Owner account works and sets dmcare_session cookie
    const ownerLogin = await prodApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'owner@dmcare.app', password: 'StrongProdPassword99' },
    });
    assert.equal(ownerLogin.status, 200);
    const setCookie = String(ownerLogin.headers['Set-Cookie'] || '');
    assert.ok(setCookie.startsWith('dmcare_session='));
    const cookie = setCookie.split(';')[0];

    // 4. Simulator route is blocked (403) in Production
    const simBlocked = await prodApp.inject({
      method: 'POST',
      url: '/api/simulator/inbound',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { channelId: 'ch_line_a1', text: 'test' },
    });
    assert.equal(simBlocked.status, 403);

    // 5. Real signed LINE webhook still works in Production + Supervisor Manual Fallback & Override
    const linePayload = {
      destination: '2000000001',
      events: [
        {
          type: 'message',
          replyToken: 'prod_reply_tok_1',
          timestamp: Date.now(),
          source: { type: 'user', userId: 'U_prod_customer_1' },
          message: {
            id: 'prod_line_img_1',
            type: 'image',
            contentProvider: { type: 'external', originalContentUrl: 'https://example.com/prod-proof.png' },
          },
        },
      ],
    };
    const rawLine = Buffer.from(JSON.stringify(linePayload), 'utf8');
    const whRes = await prodApp.inject({
      method: 'POST',
      url: '/webhooks/line/a1',
      headers: {
        'Content-Type': 'application/json',
        'X-Line-Signature': signLinePayload(rawLine, 'mock_line_secret_a1'),
      },
      body: rawLine,
    });
    assert.equal(whRes.status, 200);
    const convId = whRes.json().results[0].conversation.id;

    // Supervisor creates manual fallback submission and approves with allowOverride=true
    const manualSub = await prodApp.inject({
      method: 'POST',
      url: `/api/conversations/${convId}/verify-evidence`,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: {
        campaignId: 'camp_like_share_1212',
        imageUrls: ['https://example.com/prod-proof.png'],
        manualFallback: true,
      },
    });
    assert.equal(manualSub.status, 201);
    assert.equal(manualSub.json().submission.ai_provider, 'manual-supervisor');

    const manualApprove = await prodApp.inject({
      method: 'POST',
      url: `/api/submissions/${manualSub.json().submission.id}/approve`,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { allowOverride: true },
    });
    assert.equal(manualApprove.status, 200);
    assert.ok(manualApprove.json().voucher.code.startsWith('GV1212-'));
  } finally {
    await prodApp.close();
    fs.rmSync(prodTmpDir, { recursive: true, force: true });
  }
});

test('PostgreSQL repository executes schema init, parameterized $1 queries, and FOR UPDATE SKIP LOCKED atomic voucher claim', async () => {
  const { initPgDb, createPgRepository } = await import('../src/db/postgres.js');
  const executedQueries = [];

  const mockQuery = async (sql, params = []) => {
    const cleanSql = sql.replace(/\s+/g, ' ').trim();
    executedQueries.push({ sql: cleanSql, params });

    if (cleanSql.startsWith('SELECT COUNT(*)::int AS cnt FROM channels')) {
      return { rows: [{ cnt: 1 }], rowCount: 1 };
    }
    if (cleanSql.startsWith("SELECT value FROM app_meta WHERE key = 'campaign_seeded'")) {
      return { rows: [{ value: '1' }], rowCount: 1 };
    }
    if (cleanSql.includes('FROM campaign_submissions s') && cleanSql.includes('FOR UPDATE OF s')) {
      return {
        rows: [
          {
            id: 'sub_pg_1',
            campaign_id: 'camp_1',
            conversation_id: 'conv_pg_1',
            customer_id: 'cust_pg_1',
            channel_id: 'ch_line_a1',
            status: 'pending',
            ai_verdict: 'pass',
            ai_confidence: 96,
            min_confidence: 90,
            fraud_flags: '[]',
            reply_template: 'Code: {{code}}',
          },
        ],
        rowCount: 1,
      };
    }
    if (cleanSql.includes('FROM vouchers') && cleanSql.includes('claimed_by_customer_id = $2')) {
      return { rows: [], rowCount: 0 };
    }
    if (cleanSql.includes('FOR UPDATE SKIP LOCKED')) {
      return {
        rows: [{ id: 'vch_pg_1', code: 'DMCARE-PG-001', reward_value: '100 บาท', expires_at: '2026-12-31' }],
        rowCount: 1,
      };
    }
    if (cleanSql.startsWith("UPDATE vouchers SET status = 'claimed'")) {
      return { rows: [], rowCount: 1 };
    }
    if (cleanSql.startsWith('SELECT tags FROM customers WHERE id = $1')) {
      return { rows: [{ tags: '["VIP"]' }], rowCount: 1 };
    }
    if (cleanSql.includes('FROM campaign_submissions s') && cleanSql.includes('WHERE s.id = $1')) {
      return {
        rows: [
          {
            id: 'sub_pg_1',
            campaign_id: 'camp_1',
            campaign_name: 'Campaign 1',
            min_confidence: 90,
            conversation_id: 'conv_pg_1',
            customer_id: 'cust_pg_1',
            channel_id: 'ch_line_a1',
            image_urls: '[]',
            image_hashes: '[]',
            ai_confidence: 96,
            ai_verdict: 'pass',
            ai_provider: 'gemini',
            ai_summary: 'ok',
            ai_checklist: '[]',
            fraud_flags: '[]',
            status: 'approved',
            voucher_id: 'vch_pg_1',
            voucher_code: 'DMCARE-PG-001',
            created_at: new Date().toISOString(),
          },
        ],
        rowCount: 1,
      };
    }
    if (cleanSql.startsWith('DELETE FROM webhook_events WHERE received_at < $1')) {
      return { rows: [], rowCount: 42 };
    }
    return { rows: [], rowCount: 0 };
  };

  let released = false;
  const mockPool = {
    query: mockQuery,
    connect: async () => ({
      query: mockQuery,
      release: () => {
        released = true;
      },
    }),
  };

  await initPgDb(mockPool, { encryptionKey: 'pg_test_key', isProduction: true });
  assert.ok(executedQueries.some((q) => q.sql.includes('CREATE TABLE IF NOT EXISTS conversations')));

  const pgRepo = createPgRepository(mockPool, 'pg_test_key');
  const claimed = await pgRepo.claimVoucherAtomic({ submissionId: 'sub_pg_1', agentId: 'agent_1' });
  assert.equal(claimed.voucher.code, 'DMCARE-PG-001');
  assert.equal(released, true);
  assert.ok(executedQueries.some((q) => q.sql === 'BEGIN'));
  assert.ok(executedQueries.some((q) => q.sql.includes('FOR UPDATE SKIP LOCKED')));
  assert.ok(executedQueries.some((q) => q.sql === 'COMMIT'));

  const cleaned = await pgRepo.cleanupOldWebhookEvents(14);
  assert.equal(cleaned, 42);
});

test('v1.1 Add, Pause/Resume, and Delete Channel work cleanly', async () => {
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/channels',
    headers: { 'Content-Type': 'application/json' },
    body: {
      shopCode: 'temp99',
      name: 'ร้านชั่วคราว temp99',
      platform: 'line',
      externalChannelId: '2999999999',
      accessToken: 'mock_line_token_temp99',
      channelSecret: 'mock_line_secret_temp99',
    },
  });
  assert.equal(createRes.status, 201);
  const chId = createRes.json().channel.id;

  // Pause channel
  const pauseRes = await app.inject({
    method: 'PATCH',
    url: `/api/channels/${chId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { isActive: false },
  });
  assert.equal(pauseRes.status, 200);
  assert.equal(pauseRes.json().channel.is_active, false);

  // Inbound webhook to paused channel must return 200 OK (ignored) and NOT create a message
  const pausedLineBody = Buffer.from(
    JSON.stringify({
      events: [
        {
          type: 'message',
          replyToken: 'rt_paused_1',
          timestamp: Date.now(),
          source: { type: 'user', userId: 'U_paused_cust_01' },
          message: { id: 'msg_paused_01', type: 'text', text: 'ข้อความตอนร้านพักอยู่' },
        },
      ],
    }),
    'utf8'
  );
  const pausedWh = await app.inject({
    method: 'POST',
    url: '/webhooks/line/temp99',
    headers: {
      'Content-Type': 'application/json',
      'X-Line-Signature': signLinePayload(pausedLineBody, 'mock_line_secret_temp99'),
    },
    body: pausedLineBody,
  });
  assert.equal(pausedWh.status, 200);
  assert.equal(pausedWh.json().paused, true);
  assert.equal(pausedWh.json().results.length, 0);

  // Resume channel -> inbound webhook works again
  const resumeRes = await app.inject({
    method: 'PATCH',
    url: `/api/channels/${chId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { isActive: true },
  });
  assert.equal(resumeRes.status, 200);
  const resumedWh = await app.inject({
    method: 'POST',
    url: '/webhooks/line/temp99',
    headers: {
      'Content-Type': 'application/json',
      'X-Line-Signature': signLinePayload(pausedLineBody, 'mock_line_secret_temp99'),
    },
    body: pausedLineBody,
  });
  assert.equal(resumedWh.status, 200);
  assert.equal(resumedWh.json().results.length, 1);
  const tempConvId = resumedWh.json().results[0].conversation.id;

  // Pause again -> outbound reply is blocked with 400
  await app.inject({
    method: 'PATCH',
    url: `/api/channels/${chId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { isActive: false },
  });
  const blockedReply = await app.inject({
    method: 'POST',
    url: `/api/conversations/${tempConvId}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'ตอบตอนร้านพัก' },
  });
  assert.equal(blockedReply.status, 400);

  // Delete channel
  const delRes = await app.inject({
    method: 'DELETE',
    url: `/api/channels/${chId}`,
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.json().deleted, true);

  const listAfter = (await app.inject({ method: 'GET', url: '/api/channels' })).json();
  assert.ok(!listAfter.channels.some((c) => c.id === chId));
});

test('v1.1 Multi-Tenant 3-Tier SaaS Isolation, Quotas, AI Subscription Gate, Suspension, and Dashboards', async () => {
  // 1. Tier 1 Super Admin creates a clean Starter client workspace (max 2 channels, max 2 agents, AI OFF)
  const wsRes = await app.inject({
    method: 'POST',
    url: '/api/admin/workspaces',
    headers: { 'Content-Type': 'application/json' },
    body: {
      name: 'ร้านแฟชั่นคุณแนน',
      planCode: 'starter',
      maxChannels: 2,
      maxAgents: 2,
      aiEnabled: false,
      ownerName: 'คุณแนน (Owner)',
      ownerEmail: 'nan@client-a.local',
      ownerPassword: 'ownerpassword123',
    },
  });
  assert.equal(wsRes.status, 201);
  const clientWsId = wsRes.json().workspace.id;
  assert.equal(wsRes.json().workspace.ai_enabled, false);
  assert.equal(wsRes.json().owner.role, 'owner');

  // 2. Tier 2 Client Owner logs in with 1-time initial password -> MUST change password first!
  const ownerLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'nan@client-a.local', password: 'ownerpassword123' },
  });
  assert.equal(ownerLogin.status, 200);
  assert.equal(ownerLogin.json().user.must_change_password, true);
  const ownerCookie = String(ownerLogin.headers['Set-Cookie']).split(';')[0];

  // Blocked from workspace APIs until 1-time password is changed (403 MUST_CHANGE_PASSWORD)
  const blockedBeforeChange = await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: ownerCookie },
  });
  assert.equal(blockedBeforeChange.status, 403);
  assert.equal(blockedBeforeChange.json().code, 'MUST_CHANGE_PASSWORD');

  // Owner changes password (Step 1) -> still blocked until 2FA setup (Step 2) -> then unlocks workspace!
  const firstPwChange = await app.rawInject({
    method: 'POST',
    url: '/api/auth/change-password',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: { currentPassword: 'ownerpassword123', newPassword: 'MyPrivateOwnerPass99!' },
  });
  assert.equal(firstPwChange.status, 200);
  assert.equal(firstPwChange.json().user.must_change_password, false);
  assert.equal(firstPwChange.json().user.must_setup_2fa, true);

  const blockedBefore2fa = await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: ownerCookie },
  });
  assert.equal(blockedBefore2fa.status, 403);
  assert.equal(blockedBefore2fa.json().code, 'MUST_SETUP_2FA');

  const ownerOnboard = await completeOnboarding(ownerCookie, null, null);

  const ownerChannels0 = (await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: ownerCookie },
  })).json();
  assert.equal(ownerChannels0.channels.length, 0);

  const ownerForbiddenAdmin = await app.rawInject({
    method: 'GET',
    url: '/api/admin/overview',
    headers: { Cookie: ownerCookie },
  });
  assert.equal(ownerForbiddenAdmin.status, 403);

  // 3. Client Owner adds 2 shops (s1, s2) -> 3rd shop blocked by maxChannels=2 quota!
  const ch1Res = await app.rawInject({
    method: 'POST',
    url: '/api/channels',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: {
      shopCode: 'a1', // Same shopCode as ws_default -> must get unique webhook_path_key without collision!
      name: 'ร้านแนน LINE 1',
      platform: 'line',
      externalChannelId: '3000000001',
      channelSecret: 'client_secret_1',
    },
  });
  assert.equal(ch1Res.status, 201);
  const ch1 = ch1Res.json().channel;
  assert.notEqual(ch1.webhook_path_key, 'a1'); // Auto-disambiguated!

  const ch2Res = await app.rawInject({
    method: 'POST',
    url: '/api/channels',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: {
      shopCode: 'fb1',
      name: 'เพจแนน FB 1',
      platform: 'facebook',
      externalChannelId: '4000000001',
    },
  });
  assert.equal(ch2Res.status, 201);

  const ch3QuotaBlocked = await app.rawInject({
    method: 'POST',
    url: '/api/channels',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: {
      shopCode: 'fb2',
      name: 'เพจแนน FB 2',
      platform: 'facebook',
      externalChannelId: '4000000002',
    },
  });
  assert.equal(ch3QuotaBlocked.status, 403);

  // 4. Client Owner creates 1 Agent (total 2/2 agents) -> 2nd agent blocked by maxAgents=2 quota!
  const staffRes = await app.rawInject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: {
      displayName: 'น้องพลอย (Agent)',
      email: 'ploy@client-a.local',
      password: 'staffpassword123',
      role: 'agent',
      channelIds: [ch1.id],
    },
  });
  assert.equal(staffRes.status, 201);

  const extraStaffBlocked = await app.rawInject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: {
      displayName: 'คนที่เกินโควตา',
      email: 'extra@client-a.local',
      password: 'staffpassword123',
      role: 'agent',
      channelIds: [ch1.id],
    },
  });
  assert.equal(extraStaffBlocked.status, 403);

  // 5. Tier 3 Agent logs in -> sees ONLY ch1, blocked from Dashboard (403) & Delete Channel (403)
  const staffLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'ploy@client-a.local', password: 'staffpassword123' },
  });
  assert.equal(staffLogin.status, 200);
  const staffCookie = String(staffLogin.headers['Set-Cookie']).split(';')[0];
  await completeOnboarding(staffCookie, 'staffpassword123', 'StaffPrivatePass99!');

  const staffChs = (await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: staffCookie },
  })).json();
  assert.deepEqual(staffChs.channels.map((c) => c.id), [ch1.id]);

  const staffNoDash = await app.rawInject({
    method: 'GET',
    url: '/api/dashboard',
    headers: { Cookie: staffCookie },
  });
  assert.equal(staffNoDash.status, 403);

  const staffNoDel = await app.rawInject({
    method: 'DELETE',
    url: `/api/channels/${ch1.id}`,
    headers: { Cookie: staffCookie },
  });
  assert.equal(staffNoDel.status, 403);

  // 6. Simulate inbound chat + Agent reply in Client Workspace -> test AI Pro Subscription Gate & Tier 2 Dashboard
  const simClient = await app.rawInject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: {
      channelId: ch1.id,
      customerName: 'ลูกค้าคุณแนน',
      text: 'ส่งหลักฐานค่ะ',
      mediaUrls: ['https://example.com/a.png', 'https://example.com/b.png'],
    },
  });
  assert.equal(simClient.status, 201);
  const clientConvId = simClient.json().results[0].conversation.id;

  // Agent replies (generates line_reply count for Dashboard)
  const replyRes = await app.rawInject({
    method: 'POST',
    url: `/api/conversations/${clientConvId}/messages`,
    headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
    body: { text: 'รับทราบค่ะ' },
  });
  assert.equal(replyRes.status, 201);

  // AI verify blocked while aiEnabled=false (403)
  const clientCamps = (await app.rawInject({
    method: 'GET',
    url: '/api/campaigns',
    headers: { Cookie: ownerCookie },
  })).json().campaigns;
  assert.equal(clientCamps.length, 1);

  const aiBlocked = await app.rawInject({
    method: 'POST',
    url: `/api/conversations/${clientConvId}/verify-evidence`,
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: { campaignId: clientCamps[0].id },
  });
  assert.equal(aiBlocked.status, 403);

  // Super Admin enables AI Pro -> AI verify now succeeds (201)
  const upgradeWs = await app.inject({
    method: 'PATCH',
    url: `/api/admin/workspaces/${clientWsId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { planCode: 'pro', aiEnabled: true },
  });
  assert.equal(upgradeWs.status, 200);
  assert.equal(upgradeWs.json().workspace.ai_enabled, true);

  const aiPassed = await app.rawInject({
    method: 'POST',
    url: `/api/conversations/${clientConvId}/verify-evidence`,
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: { campaignId: clientCamps[0].id },
  });
  assert.equal(aiPassed.status, 201);

  // 7. Tier 2 Owner Dashboard returns accurate LINE Reply quota & Agent KPI
  const ownerDashRes = await app.rawInject({
    method: 'GET',
    url: '/api/dashboard?range=30d',
    headers: { Cookie: ownerCookie },
  });
  assert.equal(ownerDashRes.status, 200);
  const dash = ownerDashRes.json();
  assert.equal(dash.workspace.id, clientWsId);
  assert.equal(dash.channels.length, 2);
  const lineStat = dash.channels.find((c) => c.id === ch1.id);
  assert.equal(lineStat.line_reply_month, 1);
  assert.equal(lineStat.line_reply_quota, 25000);
  assert.ok(dash.agents.some((a) => a.email === 'ploy@client-a.local' && a.messages_sent === 1));

  // 8. Tier 1 Super Admin Overview sees all workspaces & suspending client blocks Owner login (403)
  const adminOverview = (await app.inject({ method: 'GET', url: '/api/admin/overview' })).json();
  assert.ok(adminOverview.summary.totalWorkspaces >= 2);

  const suspendRes = await app.inject({
    method: 'PATCH',
    url: `/api/admin/workspaces/${clientWsId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { isActive: false },
  });
  assert.equal(suspendRes.status, 200);

  const suspendedLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'nan@client-a.local', password: 'MyPrivateOwnerPass99!' },
  });
  assert.equal(suspendedLogin.status, 403);

  // 9. Super Admin quick-renews (+30d), updates org settings (name, ownerName, sessionTtlHours, require2faOnboarding, contactNotes), resets Owner password, and deletes workspace
  const renewRes = await app.inject({
    method: 'PATCH',
    url: `/api/admin/workspaces/${clientWsId}`,
    headers: { 'Content-Type': 'application/json' },
    body: {
      name: 'ร้านแฟชั่นคุณแนน (VIP)',
      ownerName: 'คุณแนน เจ้าของร้าน',
      sessionTtlHours: 12,
      require2faOnboarding: false,
      extendDays: 30,
      contactNotes: 'คุณแนน 081-000-0000',
    },
  });
  assert.equal(renewRes.status, 200);
  assert.equal(renewRes.json().workspace.name, 'ร้านแฟชั่นคุณแนน (VIP)');
  assert.equal(renewRes.json().workspace.owner_name, 'คุณแนน เจ้าของร้าน');
  assert.equal(renewRes.json().workspace.session_ttl_hours, 12);
  assert.equal(renewRes.json().workspace.require_2fa_onboarding, false);
  assert.equal(renewRes.json().workspace.is_active, true);
  assert.equal(renewRes.json().workspace.contact_notes, 'คุณแนน 081-000-0000');
  assert.ok(renewRes.json().workspace.expires_at);

  const resetRes = await app.inject({
    method: 'POST',
    url: `/api/admin/workspaces/${clientWsId}/reset-owner-password`,
    headers: { 'Content-Type': 'application/json' },
    body: {},
  });
  assert.equal(resetRes.status, 200);
  const tempPw = resetRes.json().tempPassword;
  assert.ok(tempPw && tempPw.length >= 8);

  const resetLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'nan@client-a.local', password: tempPw },
  });
  assert.equal(resetLogin.status, 200);
  assert.equal(resetLogin.json().requiresTotp, true);
  const reset2faVerify = await app.rawInject({
    method: 'POST',
    url: '/api/auth/verify-2fa',
    headers: { 'Content-Type': 'application/json' },
    body: { challengeToken: resetLogin.json().challengeToken, code: generateTotpCode(ownerOnboard.secret) },
  });
  assert.equal(reset2faVerify.status, 200);
  assert.equal(reset2faVerify.json().user.must_change_password, true);
  assert.ok(String(reset2faVerify.headers['Set-Cookie'] || '').includes('Max-Age=43200'));

  // Delete workspace requires exact confirmName match (using updated name!)
  const badDel = await app.inject({
    method: 'DELETE',
    url: `/api/admin/workspaces/${clientWsId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { confirmName: 'wrong name' },
  });
  assert.equal(badDel.status, 400);

  const okDel = await app.inject({
    method: 'DELETE',
    url: `/api/admin/workspaces/${clientWsId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { confirmName: 'ร้านแฟชั่นคุณแนน (VIP)' },
  });
  assert.equal(okDel.status, 200);
  assert.equal(okDel.json().deleted, true);

  // Default workspace cannot be deleted
  const delDefault = await app.inject({
    method: 'DELETE',
    url: '/api/admin/workspaces/ws_default',
    headers: { 'Content-Type': 'application/json' },
    body: { confirmName: 'DmCare Main' },
  });
  assert.equal(delDefault.status, 400);
});

test('Read Receipts track FB message_reads watermark, LINE customer follow-up read, and Admin read-by attribution', async () => {
  // 1. Facebook inbound -> Admin replies (status = 'sent') -> FB read watermark webhook updates to 'read'
  const simFb = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_fb_b2',
      externalUserId: 'PSID_read_receipt_01',
      customerName: 'คุณอ่านแล้ว FB',
      text: 'สอบถามรองเท้าครับ',
    },
  });
  assert.equal(simFb.status, 201);
  const fbConvId = simFb.json().results[0].conversation.id;

  // Admin opens and marks conversation read -> records last_read_by_agent_name & last_read_at
  const readRes = await app.inject({
    method: 'POST',
    url: `/api/conversations/${fbConvId}/read`,
  });
  assert.equal(readRes.status, 200);
  assert.equal(readRes.json().conversation.unread_count, 0);
  assert.equal(readRes.json().conversation.last_read_by_agent_name, 'แอดมินเมย์');
  assert.ok(readRes.json().conversation.last_read_at);

  // Admin replies -> starts as delivery_status = 'sent'
  const fbReply = await app.inject({
    method: 'POST',
    url: `/api/conversations/${fbConvId}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'มีไซซ์ 42 พร้อมส่งครับ' },
  });
  assert.equal(fbReply.status, 201);
  assert.equal(fbReply.json().message.delivery_status, 'sent');

  // Customer reads message on Facebook -> Meta sends read.watermark webhook
  const readPayload = {
    object: 'page',
    entry: [
      {
        id: '100000000002', // Page b2
        time: Date.now() + 5000,
        messaging: [
          {
            sender: { id: 'PSID_read_receipt_01' },
            recipient: { id: '100000000002' },
            timestamp: Date.now() + 5000,
            read: { watermark: Date.now() + 5000 },
          },
        ],
      },
    ],
  };
  const rawRead = Buffer.from(JSON.stringify(readPayload), 'utf8');
  const fbReadRes = await app.inject({
    method: 'POST',
    url: '/webhooks/facebook',
    headers: {
      'Content-Type': 'application/json',
      'X-Hub-Signature-256': signFacebookPayload(rawRead, 'test_fb_secret'),
    },
    body: rawRead,
  });
  assert.equal(fbReadRes.status, 200);
  assert.equal(fbReadRes.json().readUpdates, 1);

  const msgsAfterFbRead = (await app.inject({
    method: 'GET',
    url: `/api/conversations/${fbConvId}/messages`,
  })).json().messages;
  const agentMsg = msgsAfterFbRead.find((m) => m.sender_type === 'agent');
  assert.equal(agentMsg.delivery_status, 'read');

  // 2. LINE: customer replies back after agent message -> marks prior agent message as 'read'
  const simLine1 = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a2',
      externalUserId: 'U_line_read_01',
      customerName: 'คุณอ่านแล้ว LINE',
      text: 'ถามราคาครับ',
    },
  });
  const lineConvId = simLine1.json().results[0].conversation.id;

  await app.inject({
    method: 'POST',
    url: `/api/conversations/${lineConvId}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'คู่ละ 1,290 บาทครับ' },
  });

  // Customer replies back -> prior agent message becomes 'read'
  await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a2',
      externalUserId: 'U_line_read_01',
      text: 'โอเคครับ สั่ง 1 คู่',
    },
  });

  const lineMsgs = (await app.inject({
    method: 'GET',
    url: `/api/conversations/${lineConvId}/messages`,
  })).json().messages;
  const lineAgentMsg = lineMsgs.find((m) => m.sender_type === 'agent');
  assert.equal(lineAgentMsg.delivery_status, 'read');

  // 3. Mark conversation as "ไม่ต้องตอบ / อ่านแล้ว" (isReplied=true) without sending a reply
  const markNoReply = await app.inject({
    method: 'PATCH',
    url: `/api/conversations/${lineConvId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { isReplied: true },
  });
  assert.equal(markNoReply.status, 200);
  assert.equal(markNoReply.json().conversation.is_replied, true);
  assert.equal(markNoReply.json().conversation.unread_count, 0);

  // 4. Outbound LINE official sticker reply stores sticker mediaUrl & messageType='sticker'
  const stickerReply = await app.inject({
    method: 'POST',
    url: `/api/conversations/${lineConvId}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { messageType: 'sticker', stickerPackageId: '11537', stickerId: '52002736' },
  });
  assert.equal(stickerReply.status, 201);
  assert.equal(stickerReply.json().message.message_type, 'sticker');
  assert.ok(stickerReply.json().message.media_url.includes('52002736'));

  // 5. Inbound Facebook sticker (with sticker_id) & Workspace Custom Sticker CRUD + FB outbound sticker
  const fbStickerPayload = {
    object: 'page',
    entry: [
      {
        id: '100000000002',
        time: Date.now() + 8000,
        messaging: [
          {
            sender: { id: 'PSID_read_receipt_01' },
            recipient: { id: '100000000002' },
            timestamp: Date.now() + 8000,
            message: {
              mid: 'm_fb_sticker_01',
              attachments: [
                {
                  type: 'image',
                  payload: { url: 'https://scontent.fbcdn.net/like-thumb.png', sticker_id: 369239263222822 },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const rawFbStk = Buffer.from(JSON.stringify(fbStickerPayload), 'utf8');
  const fbStkIn = await app.inject({
    method: 'POST',
    url: '/webhooks/facebook',
    headers: {
      'Content-Type': 'application/json',
      'X-Hub-Signature-256': signFacebookPayload(rawFbStk, 'test_fb_secret'),
    },
    body: rawFbStk,
  });
  assert.equal(fbStkIn.status, 200);
  assert.equal(fbStkIn.json().results[0].message.message_type, 'sticker');

  const createStk = await app.inject({
    method: 'POST',
    url: '/api/stickers',
    headers: { 'Content-Type': 'application/json' },
    body: { label: 'โลโก้ร้าน', mediaUrl: '/uploads/shop_sticker.png' },
  });
  assert.equal(createStk.status, 201);
  const stkId = createStk.json().sticker.id;

  const fbStkOut = await app.inject({
    method: 'POST',
    url: `/api/conversations/${fbConvId}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { messageType: 'sticker', mediaUrl: '/uploads/shop_sticker.png' },
  });
  assert.equal(fbStkOut.status, 201);
  assert.equal(fbStkOut.json().message.message_type, 'sticker');

  const delStk = await app.inject({ method: 'DELETE', url: `/api/stickers/${stkId}` });
  assert.equal(delStk.status, 200);
});

test('v1.1 TOTP 2FA (RFC 6238, offline QR SVG, 2-step login, 1-time recovery codes, Manager unlock) & Customer Rename', async () => {
  // 1. Verify official RFC 6238 SHA-1 test vector ("12345678901234567890" -> Base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ)
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(generateTotpCode(rfcSecret, { timestampMs: 59 * 1000, digits: 8 }), '94287082');
  assert.equal(generateTotpCode(rfcSecret, { timestampMs: 59 * 1000, digits: 6 }), '287082');

  // 2. Verify offline QR SVG generator builds crisp SVG with finder pattern & dimensions
  const sampleSvg = generateQrSvg('otpauth://totp/DmCare:owner%40dmcare.app?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=DmCare');
  assert.ok(sampleSvg.startsWith('<svg '));
  assert.ok(sampleSvg.includes('viewBox="0 0 '));
  assert.ok(sampleSvg.endsWith('</svg>'));

  // 3. Setup & enable 2FA on agent_2 (ton@shop.local)
  const { cookie: tonCookie } = await loginAs('ton@shop.local', 'agent1234');
  const setupRes = await app.inject({
    method: 'POST',
    url: '/api/auth/2fa/setup',
    headers: { Cookie: tonCookie },
  });
  assert.equal(setupRes.status, 200);
  const setup = setupRes.json();
  assert.ok(setup.setupToken);
  assert.ok(setup.secret && setup.secret.length >= 16);
  assert.ok(setup.qrSvg.startsWith('<svg '));

  // Wrong code must fail
  const badEnable = await app.inject({
    method: 'POST',
    url: '/api/auth/2fa/enable',
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { setupToken: setup.setupToken, currentPassword: 'agent1234', code: '000000' },
  });
  assert.equal(badEnable.status, 400);

  // Valid TOTP code enables 2FA and returns 8 one-time recovery codes
  const validCode = generateTotpCode(setup.secret);
  const okEnable = await app.inject({
    method: 'POST',
    url: '/api/auth/2fa/enable',
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { setupToken: setup.setupToken, currentPassword: 'agent1234', code: validCode },
  });
  assert.equal(okEnable.status, 200);
  const enabledData = okEnable.json();
  assert.equal(enabledData.user.totp_enabled, true);
  assert.equal(enabledData.recoveryCodes.length, 8);

  // 4. Next login must require 2FA and NOT set session cookie yet
  const step1 = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'ton@shop.local', password: 'agent1234' },
  });
  assert.equal(step1.status, 200);
  assert.equal(step1.json().requiresTotp, true);
  assert.ok(step1.json().challengeToken);
  assert.equal(step1.headers['Set-Cookie'], undefined);

  // Bad 2FA code rejected
  const badStep2 = await app.inject({
    method: 'POST',
    url: '/api/auth/verify-2fa',
    headers: { 'Content-Type': 'application/json' },
    body: { challengeToken: step1.json().challengeToken, code: '999999' },
  });
  assert.equal(badStep2.status, 401);

  // Valid 6-digit TOTP code succeeds and sets dmcare_session cookie
  const okStep2 = await app.inject({
    method: 'POST',
    url: '/api/auth/verify-2fa',
    headers: { 'Content-Type': 'application/json' },
    body: { challengeToken: step1.json().challengeToken, code: generateTotpCode(setup.secret) },
  });
  assert.equal(okStep2.status, 200);
  assert.equal(okStep2.json().authenticated, true);
  assert.ok(String(okStep2.headers['Set-Cookie'] || '').startsWith('dmcare_session='));

  // Replaying an already-used challengeToken must be rejected (single-use)
  const replayBurnedChallenge = await app.inject({
    method: 'POST',
    url: '/api/auth/verify-2fa',
    headers: { 'Content-Type': 'application/json' },
    body: { challengeToken: step1.json().challengeToken, code: generateTotpCode(setup.secret) },
  });
  assert.equal(replayBurnedChallenge.status, 401);

  // 5. Recovery code works ONCE (with a fresh login challengeToken) and cannot be reused
  const recStep1 = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'ton@shop.local', password: 'agent1234' },
  });
  assert.equal(recStep1.status, 200);
  const recCode = enabledData.recoveryCodes[0];
  const recLogin1 = await app.inject({
    method: 'POST',
    url: '/api/auth/verify-2fa',
    headers: { 'Content-Type': 'application/json' },
    body: { challengeToken: recStep1.json().challengeToken, code: recCode },
  });
  assert.equal(recLogin1.status, 200);
  assert.equal(recLogin1.json().usedRecoveryCode, true);
  assert.equal(recLogin1.json().remainingRecoveryCodes, 7);

  const recStep2 = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'ton@shop.local', password: 'agent1234' },
  });
  assert.equal(recStep2.status, 200);
  const recLoginReplay = await app.inject({
    method: 'POST',
    url: '/api/auth/verify-2fa',
    headers: { 'Content-Type': 'application/json' },
    body: { challengeToken: recStep2.json().challengeToken, code: recCode },
  });
  assert.equal(recLoginReplay.status, 401);

  // 5b. 2FA brute-force rate limit: 5 failed attempts on same challengeToken -> 5th triggers 429 lock
  for (let i = 0; i < 3; i += 1) {
    const bf = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-2fa',
      headers: { 'Content-Type': 'application/json' },
      body: { challengeToken: recStep2.json().challengeToken, code: '000000' },
    });
    assert.equal(bf.status, 401);
  }
  const bfLocked = await app.inject({
    method: 'POST',
    url: '/api/auth/verify-2fa',
    headers: { 'Content-Type': 'application/json' },
    body: { challengeToken: recStep2.json().challengeToken, code: '000000' },
  });
  assert.equal(bfLocked.status, 429);

  // 6. Manager can unlock (reset) a team member's 2FA via PATCH /api/agents/:id (requires re-enrolling 2FA)
  const unlockRes = await app.inject({
    method: 'PATCH',
    url: '/api/agents/agent_2',
    headers: { 'Content-Type': 'application/json' },
    body: { resetTotp: true },
  });
  assert.equal(unlockRes.status, 200);
  assert.equal(unlockRes.json().agent.totp_enabled, false);
  assert.equal(unlockRes.json().agent.must_setup_2fa, true);

  // Ton logs in after manager unlock -> forced to re-setup 2FA (then disables voluntarily so subsequent tests can log in with password)
  const { cookie: tonReEnrollCookie } = await loginAs('ton@shop.local', 'agent1234');
  const tonBlocked2fa = await app.rawInject({
    method: 'GET',
    url: '/api/channels',
    headers: { Cookie: tonReEnrollCookie },
  });
  assert.equal(tonBlocked2fa.status, 403);
  assert.equal(tonBlocked2fa.json().code, 'MUST_SETUP_2FA');
  const tonReEnrolled = await completeOnboarding(tonReEnrollCookie, null, null);
  await app.rawInject({
    method: 'POST',
    url: '/api/auth/2fa/disable',
    headers: { 'Content-Type': 'application/json', Cookie: tonReEnrollCookie },
    body: { currentPassword: 'agent1234', code: generateTotpCode(tonReEnrolled.secret) },
  });

  // 7. Customer inline rename persists via PATCH /api/conversations/:id
  const convList = (await app.inject({ method: 'GET', url: '/api/conversations?box=all' })).json().conversations;
  const targetConv = convList[0];
  const renameRes = await app.inject({
    method: 'PATCH',
    url: `/api/conversations/${targetConv.id}`,
    headers: { 'Content-Type': 'application/json' },
    body: { customerName: 'คุณลูกค้า VIP (แก้ไขชื่อแล้ว)' },
  });
  assert.equal(renameRes.status, 200);
  assert.equal(renameRes.json().conversation.customer_name, 'คุณลูกค้า VIP (แก้ไขชื่อแล้ว)');

  // 8. Per-shop custom theme_color persists via PATCH /api/channels/:id and appears on conversations
  const colorPatch = await app.inject({
    method: 'PATCH',
    url: `/api/channels/${targetConv.channel_id}`,
    headers: { 'Content-Type': 'application/json' },
    body: { themeColor: '#8b5cf6' },
  });
  assert.equal(colorPatch.status, 200);
  assert.equal(colorPatch.json().channel.theme_color, '#8b5cf6');
  const convAfterColor = (await app.inject({ method: 'GET', url: '/api/conversations?box=all' })).json().conversations;
  const matchedConv = convAfterColor.find((c) => c.id === targetConv.id);
  assert.equal(matchedConv.channel_theme_color, '#8b5cf6');

  // 9. Staff (agent) session enforces 15-hour Max-Age & instant force-logout via session_version
  const staffLogin = await loginAs('ton@shop.local', 'agent1234');
  assert.equal(staffLogin.res.status, 200);
  const staffSetCookie = String(staffLogin.res.headers['Set-Cookie'] || '');
  assert.ok(staffSetCookie.includes('Max-Age=54000'), `Expected 15h Max-Age=54000, got: ${staffSetCookie}`);
  assert.ok(staffLogin.res.json().sessionExpiresAt);

  // Staff cookie works before force-logout
  const staffMeBefore = await app.inject({
    method: 'GET',
    url: '/api/auth/me',
    headers: { Cookie: staffLogin.cookie },
  });
  assert.equal(staffMeBefore.json().authenticated, true);

  // Manager kicks staff out (forceLogout: true) -> staff session immediately invalidated!
  const kickRes = await app.inject({
    method: 'PATCH',
    url: '/api/agents/agent_2',
    headers: { 'Content-Type': 'application/json' },
    body: { forceLogout: true },
  });
  assert.equal(kickRes.status, 200);
  const staffMeAfter = await app.inject({
    method: 'GET',
    url: '/api/auth/me',
    headers: { Cookie: staffLogin.cookie },
  });
  assert.equal(staffMeAfter.json().authenticated, false);
});

test('v1.2 Team Board: Manager assigns To-Do tasks & posts Announcements; Staff updates status & acknowledges', async () => {
  // 1. Manager posts pinned announcement
  const annRes = await app.inject({
    method: 'POST',
    url: '/api/team-board/announcements',
    headers: { 'Content-Type': 'application/json' },
    body: {
      title: 'แจ้งโปรโมชั่นกะดึกวันนี้',
      body: 'ใช้ข้อความด่วน /promo2026 สำหรับลูกค้าใหม่ทุกคน',
      priority: 'urgent',
      isPinned: true,
    },
  });
  assert.equal(annRes.status, 201);
  const annId = annRes.json().announcement.id;
  assert.equal(annRes.json().announcement.is_pinned, true);

  // 2. Manager creates & assigns task to agent_2 (ton@shop.local)
  const taskRes = await app.inject({
    method: 'POST',
    url: '/api/team-board/tasks',
    headers: { 'Content-Type': 'application/json' },
    body: {
      title: 'ตามลูกค้าค้างโอนรอบบ่าย',
      description: 'เช็กแท็ก รอโอน ของร้าน a1',
      assignedAgentId: 'agent_2',
      channelId: 'ch_line_a1',
      priority: 'high',
      dueAt: 'วันนี้ 18:00',
    },
  });
  assert.equal(taskRes.status, 201);
  const taskId = taskRes.json().task.id;

  // 3. Staff (agent_2) logs in -> cannot post announcement or create task (403)
  const { cookie: tonCookie } = await loginAs('ton@shop.local', 'agent1234');
  const staffCreateTask = await app.inject({
    method: 'POST',
    url: '/api/team-board/tasks',
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { title: 'แอบสร้างงาน' },
  });
  assert.equal(staffCreateTask.status, 403);

  const staffCreateAnn = await app.inject({
    method: 'POST',
    url: '/api/team-board/announcements',
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { title: 'แอบประกาศ' },
  });
  assert.equal(staffCreateAnn.status, 403);

  // 4. Staff views board -> sees unread announcement + assigned task
  const boardRes = await app.inject({
    method: 'GET',
    url: '/api/team-board',
    headers: { Cookie: tonCookie },
  });
  assert.equal(boardRes.status, 200);
  const board = boardRes.json();
  const seenAnn = board.announcements.find((a) => a.id === annId);
  assert.ok(seenAnn);
  assert.equal(seenAnn.acked_by_me, false);
  assert.ok(board.tasks.some((t) => t.id === taskId));

  // 5. Staff acknowledges announcement & marks task done
  const ackRes = await app.inject({
    method: 'POST',
    url: `/api/team-board/announcements/${annId}/ack`,
    headers: { Cookie: tonCookie },
  });
  assert.equal(ackRes.status, 200);
  assert.equal(ackRes.json().announcement.acked_by_me, true);
  assert.ok(ackRes.json().announcement.ack_count >= 2);

  const doneRes = await app.inject({
    method: 'PATCH',
    url: `/api/team-board/tasks/${taskId}`,
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { status: 'done' },
  });
  assert.equal(doneRes.status, 200);
  assert.equal(doneRes.json().task.status, 'done');
  assert.equal(doneRes.json().task.completed_by_agent_id, 'agent_2');

  // 5b. Manager edits announcement text, priority, targetDepartment & attachments; Staff blocked (403)
  const staffEditAnn = await app.inject({
    method: 'PATCH',
    url: `/api/team-board/announcements/${annId}`,
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { title: 'แอบแก้', body: 'ไม่ควรได้' },
  });
  assert.equal(staffEditAnn.status, 403);

  const mgrEditAnn = await app.inject({
    method: 'PATCH',
    url: `/api/team-board/announcements/${annId}`,
    headers: { 'Content-Type': 'application/json' },
    body: {
      title: 'แจ้งเปลี่ยนเลขบัญชี (อัปเดตล่าสุด)',
      body: 'ใช้บัญชีใหม่ธนาคารกสิกรไทยแทนครับ',
      priority: 'urgent',
      targetDepartment: 'กะดึก',
      isPinned: false,
      attachments: [{ url: '/uploads/updated_notice.png', name: 'updated_notice.png', mimeType: 'image/png', size: 1234, isImage: true }],
    },
  });
  assert.equal(mgrEditAnn.status, 200);
  assert.equal(mgrEditAnn.json().announcement.title, 'แจ้งเปลี่ยนเลขบัญชี (อัปเดตล่าสุด)');
  assert.equal(mgrEditAnn.json().announcement.body, 'ใช้บัญชีใหม่ธนาคารกสิกรไทยแทนครับ');
  assert.equal(mgrEditAnn.json().announcement.priority, 'urgent');
  assert.equal(mgrEditAnn.json().announcement.target_department, 'กะดึก');
  assert.equal(mgrEditAnn.json().announcement.is_pinned, false);
  assert.equal(mgrEditAnn.json().announcement.attachments.length, 1);

  // 6. Staff cannot delete task (403); Manager deletes task & announcement cleanly
  const staffDel = await app.inject({
    method: 'DELETE',
    url: `/api/team-board/tasks/${taskId}`,
    headers: { Cookie: tonCookie },
  });
  assert.equal(staffDel.status, 403);

  const mgrDelTask = await app.inject({ method: 'DELETE', url: `/api/team-board/tasks/${taskId}` });
  assert.equal(mgrDelTask.status, 200);
  const mgrDelAnn = await app.inject({ method: 'DELETE', url: `/api/team-board/announcements/${annId}` });
  assert.equal(mgrDelAnn.status, 200);

  // 7. Department & Multi-person task assignment + Department visibility scoping
  await app.inject({
    method: 'PATCH',
    url: '/api/agents/agent_2',
    headers: { 'Content-Type': 'application/json' },
    body: { department: 'กะดึก' },
  });
  await app.inject({
    method: 'PATCH',
    url: '/api/agents/agent_3',
    headers: { 'Content-Type': 'application/json' },
    body: { department: 'กะเช้า' },
  });

  const deptTask = await app.inject({
    method: 'POST',
    url: '/api/team-board/tasks',
    headers: { 'Content-Type': 'application/json' },
    body: { title: 'สรุปยอดกะดึก', assignedDepartment: 'กะดึก', priority: 'high' },
  });
  assert.equal(deptTask.status, 201);
  const deptTaskId = deptTask.json().task.id;

  const multiTask = await app.inject({
    method: 'POST',
    url: '/api/team-board/tasks',
    headers: { 'Content-Type': 'application/json' },
    body: { title: 'เช็กสต็อกร่วมกัน', assignedAgentIds: ['agent_2', 'agent_3'] },
  });
  assert.equal(multiTask.status, 201);
  assert.equal(multiTask.json().task.assigned_agent_ids.length, 2);
  const multiTaskId = multiTask.json().task.id;

  const { cookie: ton2Cookie } = await loginAs('ton@shop.local', 'agent1234');
  const { cookie: fahCookie } = await loginAs('fah@shop.local', 'agent1234');
  const tonBoard = (await app.inject({ method: 'GET', url: '/api/team-board', headers: { Cookie: ton2Cookie } })).json();
  const fahBoard = (await app.inject({ method: 'GET', url: '/api/team-board', headers: { Cookie: fahCookie } })).json();

  // agent_2 (กะดึก) sees deptTask & multiTask; agent_3 (กะเช้า) sees multiTask but NOT กะดึก task
  assert.ok(tonBoard.tasks.some((t) => t.id === deptTaskId));
  assert.ok(tonBoard.tasks.some((t) => t.id === multiTaskId));
  assert.ok(!fahBoard.tasks.some((t) => t.id === deptTaskId));
  assert.ok(fahBoard.tasks.some((t) => t.id === multiTaskId));

  // Clean up
  await app.inject({ method: 'DELETE', url: `/api/team-board/tasks/${deptTaskId}` });
  await app.inject({ method: 'DELETE', url: `/api/team-board/tasks/${multiTaskId}` });
});

test('v1.2 Tier 2 Custom Departments, Rename Cascade, Member Assignment & Granular Permissions', async () => {
  // 1. Create a custom-named department with specific permissions & assign agent_2 to it
  const deptRes = await app.inject({
    method: 'POST',
    url: '/api/departments',
    headers: { 'Content-Type': 'application/json' },
    body: {
      name: 'หัวหน้ากะดึก',
      color: '#f97316',
      permissions: { can_manage_team_board: true, can_view_dashboard: true },
      memberIds: ['agent_2'],
    },
  });
  assert.equal(deptRes.status, 201);
  const dept = deptRes.json().department;
  assert.equal(dept.name, 'หัวหน้ากะดึก');
  assert.equal(dept.member_count, 1);

  // 2. agent_2 inherits can_manage_team_board & can_view_dashboard from department,
  //    but STILL cannot manage channels (403)
  const { cookie: tonCookie } = await loginAs('ton@shop.local', 'agent1234');
  const tonDash = await app.inject({
    method: 'GET',
    url: '/api/dashboard?range=30d',
    headers: { Cookie: tonCookie },
  });
  assert.equal(tonDash.status, 200);

  const tonPostTask = await app.inject({
    method: 'POST',
    url: '/api/team-board/tasks',
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { title: 'งานที่หัวหน้ากะดึกแจก', assignedDepartment: 'หัวหน้ากะดึก' },
  });
  assert.equal(tonPostTask.status, 201);
  const createdTaskId = tonPostTask.json().task.id;

  const tonCreateChBlocked = await app.inject({
    method: 'POST',
    url: '/api/channels',
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { shopCode: 'x9', name: 'ห้ามสร้าง', platform: 'line', externalChannelId: '99999' },
  });
  assert.equal(tonCreateChBlocked.status, 403);

  // 3. Renaming department cascades to agents & tasks cleanly
  const renameDept = await app.inject({
    method: 'PATCH',
    url: `/api/departments/${dept.id}`,
    headers: { 'Content-Type': 'application/json' },
    body: { name: 'ฝ่ายคุมกะดึก VIP' },
  });
  assert.equal(renameDept.status, 200);
  assert.equal(renameDept.json().department.name, 'ฝ่ายคุมกะดึก VIP');

  const tonMe = (await app.inject({ method: 'GET', url: '/api/auth/me', headers: { Cookie: tonCookie } })).json();
  assert.equal(tonMe.user.department, 'ฝ่ายคุมกะดึก VIP');

  // 4. Deleting department removes inherited permissions cleanly
  await app.inject({ method: 'DELETE', url: `/api/team-board/tasks/${createdTaskId}` });
  const delDept = await app.inject({ method: 'DELETE', url: `/api/departments/${dept.id}` });
  assert.equal(delDept.status, 200);

  const tonDashAfter = await app.inject({
    method: 'GET',
    url: '/api/dashboard?range=30d',
    headers: { Cookie: tonCookie },
  });
  assert.equal(tonDashAfter.status, 403);

  // 5. Setting custom jobTitle + department on agent persists cleanly
  const jtRes = await app.inject({
    method: 'PATCH',
    url: '/api/agents/agent_2',
    headers: { 'Content-Type': 'application/json' },
    body: { jobTitle: 'พนักงานเติมเครดิตอาวุโส', department: 'ฝ่ายการเงิน' },
  });
  assert.equal(jtRes.status, 200);
  assert.equal(jtRes.json().agent.job_title, 'พนักงานเติมเครดิตอาวุโส');
  assert.equal(jtRes.json().agent.department, 'ฝ่ายการเงิน');
});

test('v1.3 Custom Workspace Roles: default Thai roles (เจ้าของ/หัวหน้าทีม/แอดมิน), create/rename/permissions & 15h policy', async () => {
  // 1. Default workspace auto-seeds 3 Thai roles: เจ้าของ, หัวหน้าทีม, แอดมิน
  const rolesRes = await app.inject({ method: 'GET', url: '/api/roles' });
  assert.equal(rolesRes.status, 200);
  const roleNames = rolesRes.json().roles.map((r) => r.name);
  assert.ok(roleNames.includes('เจ้าของ'));
  assert.ok(roleNames.includes('หัวหน้าทีม'));
  assert.ok(roleNames.includes('แอดมิน'));

  // 2. Create a brand new Custom Role ("ฝ่ายเติมเครดิต") with dashboard + team board ON, channels OFF
  const createRoleRes = await app.inject({
    method: 'POST',
    url: '/api/roles',
    headers: { 'Content-Type': 'application/json' },
    body: {
      name: 'ฝ่ายเติมเครดิต',
      color: '#10b981',
      permissions: {
        can_see_all_channels: true,
        can_view_dashboard: true,
        can_manage_team_board: true,
        can_manage_campaigns: true,
        can_manage_channels: false,
        can_manage_agents: false,
      },
    },
  });
  assert.equal(createRoleRes.status, 201);
  const customRoleId = createRoleRes.json().role.id;

  // 3. Assign agent_2 to this Custom Role -> gets dashboard & mandatory 15h cookie (Max-Age=54000), blocked from channel edits (403)
  const assignRes = await app.inject({
    method: 'PATCH',
    url: '/api/agents/agent_2',
    headers: { 'Content-Type': 'application/json' },
    body: { roleId: customRoleId },
  });
  assert.equal(assignRes.status, 200);
  assert.equal(assignRes.json().agent.role_name, 'ฝ่ายเติมเครดิต');

  const tonLogin = await loginAs('ton@shop.local', 'agent1234');
  assert.equal(tonLogin.res.status, 200);
  assert.ok(String(tonLogin.res.headers['Set-Cookie'] || '').includes('Max-Age=54000'));

  const tonDash = await app.inject({ method: 'GET', url: '/api/dashboard?range=30d', headers: { Cookie: tonLogin.cookie } });
  assert.equal(tonDash.status, 200);

  const tonChEdit = await app.inject({
    method: 'POST',
    url: '/api/channels',
    headers: { 'Content-Type': 'application/json', Cookie: tonLogin.cookie },
    body: { shopCode: 'z9', name: 'ห้ามสร้าง', platform: 'line', externalChannelId: '88888' },
  });
  assert.equal(tonChEdit.status, 403);

  // 4. Cannot delete role while in use (409), rename updates agent.role_name live
  const delBusy = await app.inject({ method: 'DELETE', url: `/api/roles/${customRoleId}` });
  assert.equal(delBusy.status, 409);

  const renameRole = await app.inject({
    method: 'PATCH',
    url: `/api/roles/${customRoleId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { name: 'หัวหน้าเติมเครดิต' },
  });
  assert.equal(renameRole.status, 200);
  const tonMe = (await app.inject({ method: 'GET', url: '/api/auth/me', headers: { Cookie: tonLogin.cookie } })).json();
  assert.equal(tonMe.user.role_name, 'หัวหน้าเติมเครดิต');

  // 5. Reassign agent_2 back to "แอดมิน" -> deletes custom role cleanly & restores 15h logout
  const staffRole = rolesRes.json().roles.find((r) => r.name === 'แอดมิน');
  await app.inject({
    method: 'PATCH',
    url: '/api/agents/agent_2',
    headers: { 'Content-Type': 'application/json' },
    body: { roleId: staffRole.id },
  });
  const delOk = await app.inject({ method: 'DELETE', url: `/api/roles/${customRoleId}` });
  assert.equal(delOk.status, 200);
});

test('Security Hierarchy: Tier 2 (Owner & Team Lead) cannot suspend/kick/edit Tier 1 Super Admin, and Team Lead cannot touch Owner', async () => {
  // 1. Create a Tier 2 Owner and a Tier 2 Supervisor (Team Lead with can_manage_agents) in default workspace
  const ownerRes = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'Tier2 Owner',
      email: 't2owner@shop.local',
      password: 'password123',
      role: 'owner',
    },
  });
  assert.equal(ownerRes.status, 201);
  const ownerId = ownerRes.json().agent.id;

  const leadRes = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'Tier2 Team Lead',
      email: 't2lead@shop.local',
      password: 'password123',
      role: 'supervisor',
      permissions: { can_manage_agents: true },
    },
  });
  assert.equal(leadRes.status, 201);
  const leadId = leadRes.json().agent.id;

  // 2. Tier 2 Owner completes first-login onboarding, then attempts to suspend / forceLogout / resetTotp / edit Tier 1 Super Admin (agent_1) -> MUST BE 403!
  const { cookie: ownerCookie } = await loginAs('t2owner@shop.local', 'password123');
  await completeOnboarding(ownerCookie, 'password123', 'OwnerPrivate99!');
  for (const payload of [
    { isActive: false },
    { forceLogout: true },
    { resetTotp: true },
    { displayName: 'Hacked T1' },
  ]) {
    const blocked = await app.inject({
      method: 'PATCH',
      url: '/api/agents/agent_1',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: payload,
    });
    assert.equal(blocked.status, 403, `Owner must be blocked (403) from patching Tier 1 with ${JSON.stringify(payload)}`);
  }

  // 3. Tier 2 Team Lead (rank 2) completes onboarding, then attempts to suspend Tier 1 (rank 4) OR Owner (rank 3), or elevate someone to Owner -> MUST BE 403!
  const { cookie: leadCookie } = await loginAs('t2lead@shop.local', 'password123');
  await completeOnboarding(leadCookie, 'password123', 'LeadPrivate99!');
  const leadVsT1 = await app.inject({
    method: 'PATCH',
    url: '/api/agents/agent_1',
    headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
    body: { isActive: false },
  });
  assert.equal(leadVsT1.status, 403);

  const leadVsOwner = await app.inject({
    method: 'PATCH',
    url: `/api/agents/${ownerId}`,
    headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
    body: { isActive: false },
  });
  assert.equal(leadVsOwner.status, 403);

  const leadEscalate = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
    body: { displayName: 'Fake Owner', email: 'fakeowner@shop.local', password: 'password123', role: 'owner' },
  });
  assert.equal(leadEscalate.status, 403);

  // 4. Tier 2 Owner CAN still suspend Tier 2 Team Lead (rank 2 <= rank 3)
  const ownerSuspendsLead = await app.inject({
    method: 'PATCH',
    url: `/api/agents/${leadId}`,
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: { isActive: false },
  });
  assert.equal(ownerSuspendsLead.status, 200);
  assert.equal(ownerSuspendsLead.json().agent.is_active, false);

  // 5. Verify Tier 1 Super Admin is still active and untouched
  const t1Me = (await app.inject({ method: 'GET', url: '/api/auth/me' })).json();
  assert.equal(t1Me.user.id, 'agent_1');
  assert.equal(t1Me.user.is_active, true);
});

test('Personal Profile Privacy: Self-edit full_name & birth_date, visible ONLY to self & Tier 1 Super Admin (hidden from Tier 2 & Tier 3)', async () => {
  // 1. Staff (agent_2 / ton) updates their own full_name & birth_date via PATCH /api/auth/profile
  const { cookie: tonCookie } = await loginAs('ton@shop.local', 'agent1234');
  const saveRes = await app.rawInject({
    method: 'PATCH',
    url: '/api/auth/profile',
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { fullName: 'นายต้นกล้า ใจดี', birthDate: '1997-12-13' },
  });
  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.json().user.full_name, 'นายต้นกล้า ใจดี');
  assert.equal(saveRes.json().user.birth_date, '1997-12-13');

  // 2. Tier 1 sets their own personal info too
  const t1Prof = await app.inject({
    method: 'PATCH',
    url: '/api/auth/profile',
    headers: { 'Content-Type': 'application/json' },
    body: { fullName: 'นางสาวเมย์ ผู้บริหาร', birthDate: '1992-05-20' },
  });
  assert.equal(t1Prof.status, 200);

  // 3. Staff (ton) calling /api/bootstrap sees ONLY their OWN personal info — Tier 1's personal info is strictly redacted!
  const tonBoot = (await app.rawInject({ method: 'GET', url: '/api/bootstrap', headers: { Cookie: tonCookie } })).json();
  const tonSelfInBoot = tonBoot.agents.find((a) => a.id === 'agent_2');
  const t1InTonBoot = tonBoot.agents.find((a) => a.id === 'agent_1');
  assert.equal(tonSelfInBoot.full_name, 'นายต้นกล้า ใจดี');
  assert.equal(tonSelfInBoot.birth_date, '1997-12-13');
  assert.equal(t1InTonBoot.full_name, undefined);
  assert.equal(t1InTonBoot.birth_date, undefined);

  // 4. Tier 2 Owner calling /api/agents & /api/bootstrap STILL cannot see staff's full_name or birth_date (Tier 1 ONLY!)
  const { res: ownerStep1 } = await loginAs('t2owner@shop.local', 'OwnerPrivate99!');
  assert.equal(ownerStep1.status, 200);
  // Create a fresh Tier 2 manager in default workspace without 2FA complexity? No, verify via /api/agents using an owner or just check Tier 1 directly + fresh Tier 2 manager:
  const mgrCreate = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'Tier2 Privacy Check',
      email: 't2priv@shop.local',
      password: 'initpassword1',
      role: 'owner',
    },
  });
  assert.equal(mgrCreate.status, 201);
  const { cookie: t2Cookie } = await loginAs('t2priv@shop.local', 'initpassword1');
  await completeOnboarding(t2Cookie, 'initpassword1', 'T2PrivPass99!');

  const t2Agents = (await app.rawInject({ method: 'GET', url: '/api/agents', headers: { Cookie: t2Cookie } })).json().agents;
  const tonInT2 = t2Agents.find((a) => a.id === 'agent_2');
  const t1InT2 = t2Agents.find((a) => a.id === 'agent_1');
  assert.equal(tonInT2.full_name, undefined);
  assert.equal(tonInT2.birth_date, undefined);
  assert.equal(t1InT2.full_name, undefined);
  assert.equal(t1InT2.birth_date, undefined);

  // 5. Tier 1 Super Admin CAN see everyone's full_name & birth_date for Happy Birthday!
  const t1Agents = (await app.inject({ method: 'GET', url: '/api/agents' })).json().agents;
  const tonInT1 = t1Agents.find((a) => a.id === 'agent_2');
  assert.equal(tonInT1.full_name, 'นายต้นกล้า ใจดี');
  assert.equal(tonInT1.birth_date, '1997-12-13');
});

test('v1.3 CRM Customer Directory & Audit Log RBAC (Tier 0/1/2 allowed, Tier 3 แอดมิน blocked 403)', async () => {
  // 1. Update CRM fields (username, phone, bank, tier=vip) on a conversation
  const convs = (await app.inject({ method: 'GET', url: '/api/conversations?box=all' })).json().conversations;
  const target = convs[0];
  const crmPatch = await app.inject({
    method: 'PATCH',
    url: `/api/conversations/${target.id}`,
    headers: { 'Content-Type': 'application/json' },
    body: {
      customerUsername: 'APPG0806356042',
      customerPhone: '0806356042',
      customerBank: 'กรุงเทพ 5894189801',
      customerTier: 'vip',
    },
  });
  assert.equal(crmPatch.status, 200);
  assert.equal(crmPatch.json().conversation.customer_username, 'APPG0806356042');
  assert.equal(crmPatch.json().conversation.customer_phone, '0806356042');
  assert.equal(crmPatch.json().conversation.customer_bank, 'กรุงเทพ 5894189801');
  assert.equal(crmPatch.json().conversation.customer_tier, 'vip');

  // 2. Search across chats by bank number and phone via /api/conversations?q=...
  const searchByBank = (await app.inject({ method: 'GET', url: '/api/conversations?box=all&q=5894189801' })).json().conversations;
  assert.ok(searchByBank.some((c) => c.id === target.id));

  // 3. Search via dedicated CRM Directory (/api/crm/customers) by tier=vip & username
  const crmRes = await app.inject({ method: 'GET', url: '/api/crm/customers?tier=vip&q=APPG0806356042' });
  assert.equal(crmRes.status, 200);
  const crmList = crmRes.json().customers;
  assert.equal(crmList.length, 1);
  assert.equal(crmList[0].conversation_id, target.id);
  assert.equal(crmList[0].customer_bank, 'กรุงเทพ 5894189801');

  // 4. Audit Log records the CRM update and is accessible to Tier 0 (Super Admin) & Tier 2 (หัวหน้าทีม)
  const logsT0 = await app.inject({ method: 'GET', url: '/api/audit-logs?category=chat_crm' });
  assert.equal(logsT0.status, 200);
  assert.ok(logsT0.json().logs.some((l) => l.target_id === target.id && l.summary.includes('CRM')));

  // Create a Tier 2 Supervisor ("หัวหน้าทีม") -> CAN view Audit Logs (200)!
  const roles = (await app.inject({ method: 'GET', url: '/api/roles' })).json().roles;
  const supRole = roles.find((r) => r.name === 'หัวหน้าทีม');
  const supCreate = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'หัวหน้ากะเช้า',
      email: 'sup_audit@shop.local',
      password: 'initpassword1',
      roleId: supRole.id,
    },
  });
  assert.equal(supCreate.status, 201);
  const { cookie: supCookie } = await loginAs('sup_audit@shop.local', 'initpassword1');
  await completeOnboarding(supCookie, 'initpassword1', 'SupAuditPass99!');
  const logsT2 = await app.rawInject({ method: 'GET', url: '/api/audit-logs', headers: { Cookie: supCookie } });
  assert.equal(logsT2.status, 200);
  assert.ok(logsT2.json().logs.length > 0);

  // 5. Tier 3 Chat Admin ("แอดมิน") created without channel restriction sees ALL shops automatically,
  //    AND is blocked (403) from Audit Logs!
  const adminRole = roles.find((r) => r.name === 'แอดมิน');
  const chatAdminCreate = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'แอดมินบอย (ทุกร้าน)',
      email: 'boy_all@shop.local',
      password: 'initpassword1',
      roleId: adminRole.id,
    },
  });
  assert.equal(chatAdminCreate.status, 201);
  const { cookie: boyCookie } = await loginAs('boy_all@shop.local', 'initpassword1');
  await completeOnboarding(boyCookie, 'initpassword1', 'BoyAllPass99!');

  const boyChannels = (await app.rawInject({ method: 'GET', url: '/api/channels', headers: { Cookie: boyCookie } })).json().channels;
  assert.ok(boyChannels.length >= 10, 'Default แอดมิน without shop restriction sees all workspace channels');

  const boyAuditBlocked = await app.rawInject({ method: 'GET', url: '/api/audit-logs', headers: { Cookie: boyCookie } });
  assert.equal(boyAuditBlocked.status, 403);
});

test('v1.4 Dashboard & Staff KPI: LINE follow/unfollow/unblock stats, 24h Peak Hours, Daily Trends, SLA Target & Unique Chats', async () => {
  // 1. Send signed LINE webhook with follow (new add), unfollow (block), and unblock events on shop a1
  const linePayload = {
    events: [
      { type: 'follow', timestamp: Date.now(), source: { type: 'user', userId: 'U_rel_1' } },
      { type: 'unfollow', timestamp: Date.now(), source: { type: 'user', userId: 'U_rel_2' } },
      { type: 'follow', timestamp: Date.now(), source: { type: 'user', userId: 'U_rel_2' }, follow: { isUnblocked: true } },
    ],
  };
  const rawBody = Buffer.from(JSON.stringify(linePayload));
  const sig = signLinePayload(rawBody, 'mock_line_secret_a1');
  const whRes = await app.rawInject({
    method: 'POST',
    url: '/webhooks/line/a1',
    headers: { 'Content-Type': 'application/json', 'x-line-signature': sig },
    body: rawBody,
  });
  assert.equal(whRes.status, 200);
  assert.equal(whRes.json().relationshipEvents, 3);

  // 2. Fetch Dashboard with custom SLA Target (slaTargetMin=5) & check all v1.4 metrics
  const dashRes = await app.inject({ method: 'GET', url: '/api/dashboard?range=7d&slaTargetMin=5' });
  assert.equal(dashRes.status, 200);
  const d = dashRes.json();
  assert.equal(d.slaTargetMin, 5);
  assert.equal(d.summary.followsCount, 1);
  assert.equal(d.summary.blocksCount, 1);
  assert.equal(d.summary.unblocksCount, 1);
  assert.ok(d.summary.blockRatePct > 0);
  assert.equal(d.peakHours.hours.length, 24);
  assert.equal(d.peakHours.hours[0].rangeLabel, '00:00–00:59');
  assert.equal(d.peakHours.hours[23].rangeLabel, '23:00–23:59');
  assert.ok(Array.isArray(d.dailyTrends) && d.dailyTrends.length >= 7);

  const chA1 = d.channels.find((c) => c.shop_code === 'a1');
  assert.equal(chA1.follows_count, 1);
  assert.equal(chA1.blocks_count, 1);
  assert.equal(chA1.unblocks_count, 1);

  // 3. Verify Staff KPI fields (unique_chats, reply_turns, tasks_completed, kpi_grade, real role_name)
  const mayKpi = d.agents.find((a) => a.id === 'agent_1');
  assert.ok(mayKpi);
  assert.equal(typeof mayKpi.unique_chats, 'number');
  assert.equal(typeof mayKpi.reply_turns, 'number');
  assert.equal(typeof mayKpi.tasks_completed, 'number');
  assert.ok(mayKpi.kpi_grade && typeof mayKpi.kpi_grade.label === 'string');
  assert.equal(mayKpi.role_name, 'เจ้าของระบบ');

  // 4. Verify custom date range query works cleanly
  const todayYmd = d.endDate;
  const customRes = await app.inject({
    method: 'GET',
    url: `/api/dashboard?range=custom&startDate=${todayYmd}&endDate=${todayYmd}&slaTargetMin=3`,
  });
  assert.equal(customRes.status, 200);
  assert.equal(customRes.json().range, 'custom');
  assert.equal(customRes.json().dailyTrends.length, 1);
});

test('Team Board Image & File Attachments: upload PNG/PDF, reject HTML, persist on Tasks & Announcements', async () => {
  // 1. Upload a valid 1x1 PNG image via /api/uploads/file
  const tinyPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const imgUpRes = await app.inject({
    method: 'POST',
    url: '/api/uploads/file',
    headers: { 'Content-Type': 'application/json' },
    body: {
      dataUrl: `data:image/png;base64,${tinyPngBase64}`,
      filename: 'promo-banner.png',
      mimeType: 'image/png',
    },
  });
  assert.equal(imgUpRes.status, 201);
  const imgAtt = imgUpRes.json();
  assert.equal(imgAtt.isImage, true);
  assert.equal(imgAtt.name, 'promo-banner.png');
  assert.ok(imgAtt.url.startsWith('/uploads/att_') && imgAtt.url.endsWith('.png'));

  // 2. Upload a valid PDF document via /api/uploads/file
  const pdfBase64 = Buffer.from('%PDF-1.4\n% DmCare test guide\n').toString('base64');
  const pdfUpRes = await app.inject({
    method: 'POST',
    url: '/api/uploads/file',
    headers: { 'Content-Type': 'application/json' },
    body: {
      dataUrl: `data:application/pdf;base64,${pdfBase64}`,
      filename: 'คู่มือแจกสอยดาว.pdf',
      mimeType: 'application/pdf',
    },
  });
  assert.equal(pdfUpRes.status, 201);
  const pdfAtt = pdfUpRes.json();
  assert.equal(pdfAtt.isImage, false);
  assert.equal(pdfAtt.name, 'คู่มือแจกสอยดาว.pdf');
  assert.ok(pdfAtt.url.startsWith('/uploads/att_') && pdfAtt.url.endsWith('.pdf'));

  // Verify uploaded PDF is served with proper Content-Type and nosniff header
  const dlRes = await app.rawInject({ method: 'GET', url: pdfAtt.url });
  assert.equal(dlRes.status, 200);
  const dlHeaders = Object.fromEntries(Object.entries(dlRes.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  assert.equal(dlHeaders['content-type'], 'application/pdf');
  assert.equal(dlHeaders['x-content-type-options'], 'nosniff');

  // 3. Reject unsafe HTML file upload
  const htmlUpRes = await app.inject({
    method: 'POST',
    url: '/api/uploads/file',
    headers: { 'Content-Type': 'application/json' },
    body: {
      dataUrl: `data:text/html;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`,
      filename: 'evil.html',
      mimeType: 'text/html',
    },
  });
  assert.equal(htmlUpRes.status, 400);

  // 4. Create Team Task & Announcement with both attachments
  const attachments = [
    { url: imgAtt.url, name: imgAtt.name, mimeType: imgAtt.mimeType, size: imgAtt.size, isImage: true },
    { url: pdfAtt.url, name: pdfAtt.name, mimeType: pdfAtt.mimeType, size: pdfAtt.size, isImage: false },
  ];

  const taskRes = await app.inject({
    method: 'POST',
    url: '/api/team-board/tasks',
    headers: { 'Content-Type': 'application/json' },
    body: {
      title: 'ระบบแจก สอยดาว',
      description: 'ดูคู่มือและรูปโปรโมตในไฟล์แนบได้เลย',
      priority: 'high',
      attachments,
    },
  });
  assert.equal(taskRes.status, 201);

  const annRes = await app.inject({
    method: 'POST',
    url: '/api/team-board/announcements',
    headers: { 'Content-Type': 'application/json' },
    body: {
      title: 'ประกาศกิจกรรมสอยดาวใหม่',
      body: 'รายละเอียดอยู่ในไฟล์แนบครับ',
      priority: 'important',
      isPinned: true,
      attachments,
    },
  });
  assert.equal(annRes.status, 201);

  // 5. Fetch Team Board and confirm attachments persist cleanly on both Task & Announcement
  const boardRes = await app.inject({ method: 'GET', url: '/api/team-board' });
  assert.equal(boardRes.status, 200);
  const board = boardRes.json();

  const savedTask = board.tasks.find((t) => t.title === 'ระบบแจก สอยดาว');
  assert.ok(savedTask);
  assert.equal(savedTask.attachments.length, 2);
  assert.equal(savedTask.attachments[0].isImage, true);
  assert.equal(savedTask.attachments[1].name, 'คู่มือแจกสอยดาว.pdf');

  const savedAnn = board.announcements.find((a) => a.title === 'ประกาศกิจกรรมสอยดาวใหม่');
  assert.ok(savedAnn);
  assert.equal(savedAnn.attachments.length, 2);
  assert.equal(savedAnn.attachments[0].url, imgAtt.url);
  assert.equal(savedAnn.attachments[1].url, pdfAtt.url);
});

test('Soi Dao Bridge API: Lookup/Lock/Pay/Reconcile, Real Actor Attribution, Tier 3 Void 403 & Audit Logs', async () => {
  const capturedCalls = [];
  const mockSoidaoFetch = async (urlStr, opts = {}) => {
    const parsed = new URL(urlStr);
    const bodyObj = opts.body ? JSON.parse(opts.body) : null;
    capturedCalls.push({ path: parsed.pathname, search: parsed.search, method: opts.method || 'GET', headers: opts.headers || {}, body: bodyObj });

    const makeRes = (status, jsonObj) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => jsonObj,
    });

    if (parsed.pathname === '/api/admin/dashboard') {
      return makeRes(200, { activeWeek: { week_code: 'D09' }, stats: { pendingCount: 3, pendingCredit: 300, lockedCount: 1, lockedCredit: 100, paidCount: 5, paidCredit: 500 } });
    }
    if (parsed.pathname === '/api/admin/claims/lookup') {
      return makeRes(200, {
        mode: 'EXACT_CODE',
        found: true,
        claim: { claimCode: 'SD-D09-ABC123', status: 'PENDING', creditAmount: 100, memberName: 'APPG0899991111', phone: '0899991111' },
      });
    }
    if (parsed.pathname === '/api/admin/claims/lock') {
      return makeRes(200, { lockedClaims: [{ claimCode: bodyObj.claimCode, status: 'LOCKED' }], totalCredit: 100 });
    }
    if (parsed.pathname === '/api/admin/claims/pay') {
      return makeRes(200, { paidClaims: [{ claimCode: bodyObj.claimCode, status: 'PAID' }], totalCredit: 100 });
    }
    if (parsed.pathname === '/api/admin/claims/void') {
      return makeRes(200, { claim: { claimCode: bodyObj.claimCode, status: 'VOIDED' } });
    }
    if (parsed.pathname === '/api/admin/reconciliation') {
      return makeRes(200, { byAdmin: [{ paid_date_bkk: '2026-12-14', paid_by: 'แอดมินเมย์', claim_count: 1, total_credit: 100 }], byWeek: [] });
    }
    return makeRes(404, { error: 'Not found' });
  };

  const bridgeApp = await createApp({
    dbPath: ':memory:',
    uploadsDir: tmpUploadsDir,
    fetchImpl: mockSoidaoFetch,
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      r2AccountId: '',
      encryptionKey: 'test_soidao_key',
      soidaoBaseUrl: 'https://apollosoidao.apl-pgtech.io',
      soidaoBridgeSecret: 'dmcare_super_secret_bridge_2026_ok',
    },
  });

  try {
    // Login as Tier 0/Supervisor
    const supLogin = await bridgeApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'may@shop.local', password: 'admin1234' },
    });
    assert.equal(supLogin.status, 200);
    const supCookie = String(supLogin.headers['Set-Cookie'] || supLogin.headers['set-cookie'] || '').split(';')[0];

    // 1. Bootstrap reports soidaoEnabled = true
    const bootRes = await bridgeApp.inject({ method: 'GET', url: '/api/bootstrap', headers: { Cookie: supCookie } });
    assert.equal(bootRes.status, 200);
    assert.equal(bootRes.json().soidaoEnabled, true);
    assert.equal(bootRes.json().soidaoBaseUrl, 'https://apollosoidao.apl-pgtech.io');

    // 2. Lookup + Lock + Pay + Void + Reconciliation as Supervisor
    const sumRes = await bridgeApp.inject({ method: 'GET', url: '/api/soidao/summary', headers: { Cookie: supCookie } });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.json().activeWeek.week_code, 'D09');
    assert.equal(sumRes.json().canVoid, true);

    const lookupRes = await bridgeApp.inject({ method: 'GET', url: '/api/soidao/lookup?code=SD-D09-ABC123', headers: { Cookie: supCookie } });
    assert.equal(lookupRes.status, 200);
    assert.equal(lookupRes.json().claim.claimCode, 'SD-D09-ABC123');

    const payRes = await bridgeApp.inject({
      method: 'POST',
      url: '/api/soidao/pay',
      headers: { 'Content-Type': 'application/json', Cookie: supCookie },
      body: { claimCode: 'SD-D09-ABC123', confirmUsername: 'APPG0899991111', payoutRef: 'REF01' },
    });
    assert.equal(payRes.status, 200);
    const lastPayCall = capturedCalls.find((c) => c.path === '/api/admin/claims/pay');
    assert.equal(lastPayCall.headers['X-DmCare-Bridge-Key'], 'dmcare_super_secret_bridge_2026_ok');
    assert.equal(lastPayCall.headers['X-DmCare-Role'], 'SUPER_ADMIN');
    assert.equal(decodeURIComponent(lastPayCall.headers['X-DmCare-Actor']), 'แอดมินเมย์');

    const voidRes = await bridgeApp.inject({
      method: 'POST',
      url: '/api/soidao/void',
      headers: { 'Content-Type': 'application/json', Cookie: supCookie },
      body: { claimCode: 'SD-D09-ABC123', reason: 'ซ้ำ' },
    });
    assert.equal(voidRes.status, 200);

    // 3. Tier 3 แอดมิน can lookup & pay (as STAFF) but is BLOCKED 403 on void
    const createStaff = await bridgeApp.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { 'Content-Type': 'application/json', Cookie: supCookie },
      body: { displayName: 'AP111 - อุ้ม', email: 'aum_sd@shop.local', password: 'initpassword1', role: 'agent' },
    });
    assert.equal(createStaff.status, 201);
    const staffLogin = await bridgeApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'aum_sd@shop.local', password: 'initpassword1' },
    });
    const staffCookie = String(staffLogin.headers['Set-Cookie'] || staffLogin.headers['set-cookie'] || '').split(';')[0];
    await completeOnboarding(staffCookie, 'initpassword1', 'AumSoidao99!', bridgeApp.inject);

    const staffLookup = await bridgeApp.inject({ method: 'GET', url: '/api/soidao/lookup?code=SD-D09-ABC123', headers: { Cookie: staffCookie } });
    assert.equal(staffLookup.status, 200);
    assert.equal(staffLookup.json().canVoid, false);
    const staffCall = capturedCalls[capturedCalls.length - 1];
    assert.equal(staffCall.headers['X-DmCare-Role'], 'STAFF');
    assert.equal(decodeURIComponent(staffCall.headers['X-DmCare-Actor']), 'AP111 - อุ้ม');

    const staffVoid = await bridgeApp.inject({
      method: 'POST',
      url: '/api/soidao/void',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: { claimCode: 'SD-D09-ABC123', reason: 'test' },
    });
    assert.equal(staffVoid.status, 403);

    // 4. Confirm DmCare recorded Soidao pay/void into its own Audit Log
    const auditRes = await bridgeApp.inject({ method: 'GET', url: '/api/audit-logs', headers: { Cookie: supCookie } });
    const actions = auditRes.json().logs.map((l) => l.action);
    assert.ok(actions.includes('soidao_claim_paid'));
    assert.ok(actions.includes('soidao_claim_voided'));
  } finally {
    await bridgeApp.close();
  }
});

test('Media Download Proxy (SSRF-safe) + Slip Verification Queue + BOT MiniQR & SHA-256 Duplicate Anti-Fraud', async () => {
  // 1. Upload two distinct PNG slips
  const pngA = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const pngB = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const upA = (await app.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: { 'Content-Type': 'application/json' },
    body: { dataUrl: `data:image/png;base64,${pngA}` },
  })).json();
  const upB = (await app.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: { 'Content-Type': 'application/json' },
    body: { dataUrl: `data:image/png;base64,${pngB}` },
  })).json();

  // 2. Verify /api/media/download forces attachment download, supports inline=1, and blocks SSRF URLs
  const dlRes = await app.inject({
    method: 'GET',
    url: `/api/media/download?url=${encodeURIComponent(upA.url)}&name=slip_kbank.png`,
  });
  assert.equal(dlRes.status, 200);
  const dlHdrs = Object.fromEntries(Object.entries(dlRes.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  assert.match(dlHdrs['content-disposition'] || '', /attachment; filename="slip_kbank\.png"/);
  assert.equal(dlHdrs['x-content-type-options'], 'nosniff');

  const inlineRes = await app.inject({
    method: 'GET',
    url: `/api/media/download?url=${encodeURIComponent(upA.url)}&inline=1`,
  });
  assert.equal(inlineRes.status, 200);
  const inlineHdrs = Object.fromEntries(Object.entries(inlineRes.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  assert.equal(inlineHdrs['content-disposition'], undefined);

  const ssrfRes = await app.inject({
    method: 'GET',
    url: `/api/media/download?url=${encodeURIComponent('https://evil.example.com/steal.png')}`,
  });
  assert.equal(ssrfRes.status, 400);

  // 3. Build a real BOT MiniQR payload for KBANK (004) + TransRef
  const transRef = '0151214221500ABC99988';
  const innerTlv = `0006000001010300402${String(transRef.length).padStart(2, '0')}${transRef}`;
  const qrPayload = `00${String(innerTlv.length).padStart(2, '0')}${innerTlv}5102TH9104FFFF`;

  // Precheck first time -> valid KBANK QR, NOT duplicate
  const pre1 = await app.inject({
    method: 'POST',
    url: '/api/slip-checks/precheck',
    headers: { 'Content-Type': 'application/json' },
    body: { imageUrl: upA.url, qrRaw: qrPayload },
  });
  assert.equal(pre1.status, 200);
  assert.equal(pre1.json().qrInfo.valid, true);
  assert.equal(pre1.json().qrInfo.bankCode, '004');
  assert.equal(pre1.json().qrInfo.transRef, transRef);
  assert.equal(pre1.json().duplicate, null);

  // 4. Submit first slip to queue
  const sub1 = await app.inject({
    method: 'POST',
    url: '/api/slip-checks',
    headers: { 'Content-Type': 'application/json' },
    body: {
      imageUrl: upA.url,
      qrRaw: qrPayload,
      customerName: 'คุณสมชาย',
      customerUsername: 'APPG0811112222',
      claimedAmount: 500,
      adminNote: 'ฝากเช็คกสิกร 22:10 ครับ',
    },
  });
  assert.equal(sub1.status, 201);
  const slip1 = sub1.json().slip;
  assert.equal(slip1.status, 'pending');
  assert.equal(slip1.bank_code, '004');
  assert.equal(slip1.duplicate_of_id, null);

  // 5. Re-submit DIFFERENT image (upB) with SAME QR TransRef -> MUST flag QR duplicate!
  const subDupQr = await app.inject({
    method: 'POST',
    url: '/api/slip-checks',
    headers: { 'Content-Type': 'application/json' },
    body: {
      imageUrl: upB.url,
      qrRaw: qrPayload,
      customerName: 'ลูกค้าแอบอ้าง',
      claimedAmount: 500,
    },
  });
  assert.equal(subDupQr.status, 201);
  assert.equal(subDupQr.json().slip.duplicate_of_id, slip1.id);
  assert.match(subDupQr.json().slip.duplicate_reason, /QR Ref/);

  // 6. Re-submit SAME image (upA) WITHOUT QR -> MUST flag SHA-256 duplicate!
  const subDupSha = await app.inject({
    method: 'POST',
    url: '/api/slip-checks',
    headers: { 'Content-Type': 'application/json' },
    body: {
      imageUrl: upA.url,
      qrRaw: '',
      customerName: 'ลูกค้าส่งซ้ำไม่มี QR',
      claimedAmount: 500,
    },
  });
  assert.equal(subDupSha.status, 201);
  assert.equal(subDupSha.json().slip.duplicate_of_id, slip1.id);

  // 7. Tier 3 แอดมิน is BLOCKED 403 from approving slips; Supervisor approves cleanly
  const createT3 = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: { displayName: 'แอดมินตรวจสลิป', email: 'slip_agent@shop.local', password: 'initpassword1', role: 'agent' },
  });
  assert.equal(createT3.status, 201);
  const { cookie: t3Cookie } = await loginAs('slip_agent@shop.local', 'initpassword1');
  await completeOnboarding(t3Cookie, 'initpassword1', 'SlipPass99!');

  const t3Approve = await app.rawInject({
    method: 'PATCH',
    url: `/api/slip-checks/${slip1.id}`,
    headers: { 'Content-Type': 'application/json', Cookie: t3Cookie },
    body: { status: 'approved', reviewNote: 'แอบอนุมัติเอง' },
  });
  assert.equal(t3Approve.status, 403);

  const supApprove = await app.inject({
    method: 'PATCH',
    url: `/api/slip-checks/${slip1.id}`,
    headers: { 'Content-Type': 'application/json' },
    body: { status: 'approved', reviewNote: 'เช็ค Statement กสิกรแล้ว เข้า 500 ตรงเวลา' },
  });
  assert.equal(supApprove.status, 200);
  assert.equal(supApprove.json().slip.status, 'approved');
  assert.equal(supApprove.json().slip.review_note, 'เช็ค Statement กสิกรแล้ว เข้า 500 ตรงเวลา');
});

test('LINE Auto-Retry recovers from EAI_AGAIN & ConnectTimeoutError with stable X-Line-Retry-Key', async () => {
  const { sendLineMessage } = await import('../src/channels/line.adapter.js');
  const retryKeys = [];
  let calls = 0;

  const flakyFetch = async (url, opts = {}) => {
    calls += 1;
    retryKeys.push(opts.headers?.['X-Line-Retry-Key']);
    if (calls === 1) {
      const dnsErr = new Error('getaddrinfo EAI_AGAIN api.line.me');
      dnsErr.code = 'EAI_AGAIN';
      const e = new TypeError('fetch failed');
      e.cause = dnsErr;
      throw e;
    }
    if (calls === 2) {
      const tErr = new Error('Connect Timeout Error');
      tErr.name = 'ConnectTimeoutError';
      const e = new TypeError('fetch failed');
      e.cause = tErr;
      throw e;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ sentMessages: [{ id: 'line_msg_recovered_1' }] }),
    };
  };

  const result = await sendLineMessage({
    accessToken: 'real_line_token_xyz',
    externalUserId: 'U_retry_test_1',
    replyToken: null,
    replyExpiresAt: null,
    text: 'ทดสอบส่งซ้ำอัตโนมัติ',
    liveDeliveryEnabled: true,
    fetchImpl: flakyFetch,
  });

  assert.equal(calls, 3);
  assert.equal(result.ok, true);
  assert.equal(result.platformMessageId, 'line_msg_recovered_1');
  assert.ok(retryKeys[0] && retryKeys[0] === retryKeys[1] && retryKeys[1] === retryKeys[2], 'Same X-Line-Retry-Key must be reused across retries');
});

test('Bulk Multi-Select: POST /api/conversations/bulk-replied clears multiple unreplied chats & logs audit summary', async () => {
  const c1 = (await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: { channelId: 'ch_line_a1', customerName: 'Bulk Cust 1', externalUserId: 'U_bulk_1', text: 'ทักตอน OA ล่ม 1' },
  })).json().results[0].conversation;
  const c2 = (await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: { channelId: 'ch_line_a1', customerName: 'Bulk Cust 2', externalUserId: 'U_bulk_2', text: 'ทักตอน OA ล่ม 2' },
  })).json().results[0].conversation;
  assert.equal(c1.is_replied, false);
  assert.equal(c2.is_replied, false);

  const bulkRes = await app.inject({
    method: 'POST',
    url: '/api/conversations/bulk-replied',
    headers: { 'Content-Type': 'application/json' },
    body: { conversationIds: [c1.id, c2.id], isReplied: true },
  });
  assert.equal(bulkRes.status, 200);
  assert.equal(bulkRes.json().updatedCount, 2);

  const check1 = (await app.inject({ method: 'GET', url: `/api/conversations/${c1.id}/messages` })).json().conversation;
  const check2 = (await app.inject({ method: 'GET', url: `/api/conversations/${c2.id}/messages` })).json().conversation;
  assert.equal(check1.is_replied, true);
  assert.equal(check1.unread_count, 0);
  assert.equal(check2.is_replied, true);
  assert.equal(check2.unread_count, 0);

  const auditRes = await app.inject({ method: 'GET', url: '/api/audit-logs' });
  assert.ok(auditRes.json().logs.some((l) => l.action === 'bulk_mark_replied'));
});

test('Multi-Bubble 1-Coupon Reply (up to 5 bubbles) & LINE Quick Reply Buttons send in 1 single Reply API call', async () => {
  // 1. Create & persist a Quick Reply template with extraBubbles + lineQuickReplies
  const qrRes = await app.inject({
    method: 'POST',
    url: '/api/quick-replies',
    headers: { 'Content-Type': 'application/json' },
    body: {
      shortcut: '/promo_bundle',
      title: 'ชุดเครดิตฟรี 3 บอลลูน',
      contentText: 'สวัสดีค่ะ ยินดีให้บริการ',
      extraBubbles: [
        { text: 'เครดิตฟรีเลือกได้ 2 ทาง (20 / 50)', mediaUrl: 'https://media.dmcare.app/uploads/promo.png' },
      ],
      lineQuickReplies: ['🎁 รับ 20 เครดิต', '🔥 รับ 50 เครดิต'],
    },
  });
  assert.equal(qrRes.status, 201);
  const createdQr = qrRes.json().quickReply;
  assert.equal(createdQr.extra_bubbles.length, 1);
  assert.deepEqual(createdQr.line_quick_replies, ['🎁 รับ 20 เครดิต', '🔥 รับ 50 เครดิต']);

  // 2. Verify live LINE delivery packs 3 bubbles + 2 Quick Reply buttons into ONE single /message/reply call (0 Push!)
  const sentPayloads = [];
  const mockLineFetch = async (urlStr, opts = {}) => {
    sentPayloads.push({ url: urlStr, body: JSON.parse(opts.body || '{}') });
    return {
      ok: true,
      status: 200,
      json: async () => ({ sentMessages: [{ id: 'line_bundle_1' }, { id: 'line_bundle_2' }, { id: 'line_bundle_3' }] }),
    };
  };

  const liveApp = await createApp({
    dbPath: ':memory:',
    uploadsDir: tmpUploadsDir,
    fetchImpl: mockLineFetch,
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      r2AccountId: '',
      encryptionKey: 'test_bundle_key',
      publicBaseUrl: 'https://app.dmcare.app',
      liveDeliveryEnabled: true,
    },
  });

  try {
    const loginRes = await liveApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'may@shop.local', password: 'admin1234' },
    });
    const cookie = String(loginRes.headers['Set-Cookie'] || loginRes.headers['set-cookie'] || '').split(';')[0];

    // Add a live LINE channel with a real-looking token
    const chRes = await liveApp.inject({
      method: 'POST',
      url: '/api/channels',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: {
        shopCode: 'live_mb',
        name: 'ร้านทดสอบ Multi-Bubble',
        platform: 'line',
        externalChannelId: '2009998888',
        accessToken: 'real_token_live_mb_12345',
        channelSecret: 'secret_live_mb_12345',
      },
    });
    assert.equal(chRes.status, 201);

    // Customer sends a message via signed webhook -> generates a fresh free replyToken
    const whPayload = Buffer.from(JSON.stringify({
      events: [{
        type: 'message',
        replyToken: 'rt_free_bundle_999',
        timestamp: Date.now(),
        source: { type: 'user', userId: 'U_mb_cust_1' },
        message: { id: 'msg_mb_in_1', type: 'text', text: 'ขอรับเครดิตฟรีครับ' },
      }],
    }));
    const whRes = await liveApp.inject({
      method: 'POST',
      url: '/webhooks/line/live_mb',
      headers: {
        'Content-Type': 'application/json',
        'x-line-signature': signLinePayload(whPayload, 'secret_live_mb_12345'),
      },
      body: whPayload,
    });
    assert.equal(whRes.status, 200);
    const convId = whRes.json().results[0].conversation.id;

    // Clear any profile fetch calls so we inspect only the outbound send call
    sentPayloads.length = 0;

    // Admin sends 3 bubbles (1 image + 2 texts) + 2 Quick Reply buttons in ONE request
    const sendRes = await liveApp.inject({
      method: 'POST',
      url: `/api/conversations/${convId}/messages`,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: {
        bubbles: [
          { text: 'สวัสดีค่ะ 4KING PG ยินดีให้บริการ', mediaUrl: null },
          { text: 'เลือกโปรเครดิตฟรีด้านล่างได้เลยค่ะ', mediaUrl: 'https://media.dmcare.app/uploads/promo.png' },
        ],
        quickReplyButtons: ['🎁 รับ 20 เครดิต', '🔥 รับ 50 เครดิต'],
      },
    });
    assert.equal(sendRes.status, 201);

    assert.equal(sentPayloads.length, 1, 'Must send ALL bubbles + Quick Reply buttons in ONE single LINE API call');
    assert.equal(sentPayloads[0].url, 'https://api.line.me/v2/bot/message/reply');
    assert.equal(sentPayloads[0].body.replyToken, 'rt_free_bundle_999');
    assert.equal(sentPayloads[0].body.messages.length, 3);
    assert.equal(sentPayloads[0].body.messages[0].type, 'text');
    assert.equal(sentPayloads[0].body.messages[1].type, 'image');
    assert.equal(sentPayloads[0].body.messages[2].type, 'text');
    assert.equal(sentPayloads[0].body.messages[2].quickReply.items.length, 2);
    assert.equal(sentPayloads[0].body.messages[2].quickReply.items[0].action.label, '🎁 รับ 20 เครดิต');
    assert.equal(sentPayloads[0].body.messages[2].quickReply.items[1].action.text, '🔥 รับ 50 เครดิต');

    // Verify all 3 saved outbound messages record delivery_method = line_reply
    const msgsRes = await liveApp.inject({ method: 'GET', url: `/api/conversations/${convId}/messages`, headers: { Cookie: cookie } });
    const agentMsgs = msgsRes.json().messages.filter((m) => m.sender_type === 'agent');
    assert.equal(agentMsgs.length, 3);
    assert.ok(agentMsgs.every((m) => m.delivery_method === 'line_reply'));

    // 3. Verify per-organization Smart Auto-Batch (10s) feature toggle persists on workspace
    const toggleOnRes = await liveApp.inject({
      method: 'PATCH',
      url: '/api/admin/workspaces/ws_default',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { bundleEnterEnabled: true, bundleDelaySec: 10 },
    });
    assert.equal(toggleOnRes.status, 200);
    assert.equal(toggleOnRes.json().workspace.bundle_enter_enabled, true);
    assert.equal(toggleOnRes.json().workspace.bundle_delay_sec, 10);

    const bootAfter = await liveApp.inject({ method: 'GET', url: '/api/bootstrap', headers: { Cookie: cookie } });
    assert.equal(bootAfter.json().workspace.bundle_enter_enabled, true);
    assert.equal(bootAfter.json().workspace.bundle_delay_sec, 10);
  } finally {
    await liveApp.close();
  }
});

test('30. Failover Health Check (/health/failover): verifies DB + LINE API reachability and returns 503 on outage', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnichat-failover-'));
  let lineMode = 'ok';
  let probeCalls = 0;

  const mockFetch = async (url) => {
    if (String(url).startsWith('https://api.line.me/')) {
      probeCalls += 1;
      if (lineMode === 'ok') {
        return { ok: false, status: 401, text: async () => '{"message":"Authentication failed"}' };
      }
      if (lineMode === '502') {
        return { ok: false, status: 502, text: async () => 'Bad Gateway' };
      }
      const err = new Error('fetch failed');
      err.cause = { code: 'EAI_AGAIN' };
      throw err;
    }
    return { ok: true, status: 200, text: async () => '{}' };
  };

  const foApp = await createApp({
    dbPath: path.join(dir, 'test.db'),
    uploadsDir: path.join(dir, 'uploads'),
    fetchImpl: mockFetch,
    configOverride: {
      liveDeliveryEnabled: true,
      serverLabel: 'vps-sgp1',
    },
  });

  try {
    // 1. /health reports serverLabel and Cache-Control: no-store
    const hRes = await foApp.inject({ method: 'GET', url: '/health' });
    assert.equal(hRes.status, 200);
    assert.equal(hRes.json().serverLabel, 'vps-sgp1');
    assert.equal(hRes.headers['cache-control'] || hRes.headers['Cache-Control'], 'no-store');

    // 2. /health/failover returns 200 when DB + api.line.me (HTTP 401) both succeed
    const okRes = await foApp.inject({ method: 'GET', url: '/health/failover' });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.json().status, 'ok');
    assert.equal(okRes.json().serverLabel, 'vps-sgp1');
    assert.equal(okRes.json().checks.db.ok, true);
    assert.equal(okRes.json().checks.lineApi.ok, true);
    assert.equal(okRes.json().checks.lineApi.statusCode, 401);
    assert.equal(probeCalls, 1);

    // 3. Cached probe does not spam api.line.me on immediate repeat call
    const cachedRes = await foApp.inject({ method: 'GET', url: '/health/failover' });
    assert.equal(cachedRes.status, 200);
    assert.equal(cachedRes.json().checks.lineApi.cached, true);
    assert.equal(probeCalls, 1);

    // 4. Outbound DNS/network failure (EAI_AGAIN) triggers HTTP 503 so Cloudflare Load Balancer fails over!
    lineMode = 'network_down';
    const failRes = await foApp.inject({ method: 'GET', url: '/health/failover?nocache=1' });
    assert.equal(failRes.status, 503);
    assert.equal(failRes.json().status, 'degraded');
    assert.equal(failRes.json().checks.db.ok, true);
    assert.equal(failRes.json().checks.lineApi.ok, false);
    assert.match(failRes.json().checks.lineApi.error, /EAI_AGAIN/);

    // 5. LINE upstream 502 also triggers 503
    lineMode = '502';
    const badGwRes = await foApp.inject({ method: 'GET', url: '/health/failover?nocache=1' });
    assert.equal(badGwRes.status, 503);
    assert.equal(badGwRes.json().checks.lineApi.ok, false);
  } finally {
    await foApp.close();
  }
});

test('31. Delete Unused User (DELETE /api/agents/:id) & Tier 0-2 Shop Roster Assignment (PATCH /api/agents/:id/shops)', async () => {
  // Create a Tier 2 supervisor (without can_manage_agents) and a Tier 2 officer (with can_see_all_channels role) + unused user
  const roles = (await app.inject({ method: 'GET', url: '/api/roles' })).json().roles;
  const staffRole = roles.find((r) => !r.permissions?.can_manage_agents) || roles[roles.length - 1];

  const supCreate = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'หัวหน้ากะเช้า',
      email: 'shift_lead@shop.local',
      password: 'password123',
      role: 'supervisor',
      permissions: { can_manage_team_board: true, can_see_all_channels: true, can_manage_agents: false },
    },
  });
  assert.equal(supCreate.status, 201);
  const supId = supCreate.json().agent.id;

  const officerCreate = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'AP201 - TestOfficer',
      email: 'ap201@shop.local',
      password: 'password123',
      role: 'supervisor',
      permissions: { can_see_all_channels: true },
    },
  });
  assert.equal(officerCreate.status, 201);
  const officerId = officerCreate.json().agent.id;

  const unusedCreate = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'AP999 - Unused',
      email: 'ap999@shop.local',
      password: 'password123',
      roleId: staffRole.id,
    },
  });
  assert.equal(unusedCreate.status, 201);
  const unusedId = unusedCreate.json().agent.id;

  // Clear onboarding flags for test login
  app.db.prepare('UPDATE agents SET must_change_password = 0, must_setup_2fa = 0 WHERE id IN (?, ?)').run(supId, officerId);

  const supLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'shift_lead@shop.local', password: 'password123' },
  });
  const supCookie = (supLogin.headers['set-cookie'] || supLogin.headers['Set-Cookie']).split(';')[0];

  const offLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'ap201@shop.local', password: 'password123' },
  });
  const offCookie = (offLogin.headers['set-cookie'] || offLogin.headers['Set-Cookie']).split(';')[0];

  const tonLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'ton@shop.local', password: 'agent1234' },
  });
  const tonCookie = (tonLogin.headers['set-cookie'] || tonLogin.headers['Set-Cookie']).split(';')[0];

  // 1. Tier 2 supervisor can view /api/agents (with workspaceChannels) and assign specific shops to AP201 today
  const t2AgentsRes = await app.rawInject({ method: 'GET', url: '/api/agents', headers: { Cookie: supCookie } });
  assert.equal(t2AgentsRes.status, 200);
  assert.ok(Array.isArray(t2AgentsRes.json().workspaceChannels) && t2AgentsRes.json().workspaceChannels.length >= 2);

  const assignRes = await app.rawInject({
    method: 'PATCH',
    url: `/api/agents/${officerId}/shops`,
    headers: { 'Content-Type': 'application/json', Cookie: supCookie },
    body: { shopScope: 'selected', channelIds: ['ch_line_a1', 'ch_fb_b1'] },
  });
  assert.equal(assignRes.status, 200);
  assert.equal(assignRes.json().agent.permissions.can_see_all_channels, false);
  assert.deepEqual(assignRes.json().agent.channel_ids.sort(), ['ch_fb_b1', 'ch_line_a1']);

  // Verify AP201 now ONLY sees those 2 assigned shops
  const offChannelsRes = await app.rawInject({ method: 'GET', url: '/api/channels', headers: { Cookie: offCookie } });
  assert.equal(offChannelsRes.status, 200);
  assert.deepEqual(offChannelsRes.json().channels.map((c) => c.id).sort(), ['ch_fb_b1', 'ch_line_a1']);

  // 2. Tier 2 supervisor switches AP201 back to "all shops"
  const backAllRes = await app.rawInject({
    method: 'PATCH',
    url: `/api/agents/${officerId}/shops`,
    headers: { 'Content-Type': 'application/json', Cookie: supCookie },
    body: { shopScope: 'all' },
  });
  assert.equal(backAllRes.status, 200);
  assert.equal(backAllRes.json().agent.permissions.can_see_all_channels, true);

  // 3. Tier 3 regular admin is blocked (403) from assigning shops; Tier 2 blocked from restricting Tier 0 Super Admin
  const t3Assign = await app.rawInject({
    method: 'PATCH',
    url: `/api/agents/${officerId}/shops`,
    headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
    body: { shopScope: 'selected', channelIds: ['ch_line_a1'] },
  });
  assert.equal(t3Assign.status, 403);

  const restrictSuper = await app.rawInject({
    method: 'PATCH',
    url: '/api/agents/agent_1/shops',
    headers: { 'Content-Type': 'application/json', Cookie: supCookie },
    body: { shopScope: 'selected', channelIds: ['ch_line_a1'] },
  });
  assert.equal(restrictSuper.status, 403);

  // 4. Delete unused user: cannot delete self (400), Tier 3 blocked (403), Super Admin deletes unused user cleanly (200)
  const delSelf = await app.inject({ method: 'DELETE', url: '/api/agents/agent_1' });
  assert.equal(delSelf.status, 400);

  const t3Del = await app.rawInject({ method: 'DELETE', url: `/api/agents/${unusedId}`, headers: { Cookie: tonCookie } });
  assert.equal(t3Del.status, 403);

  const delUnused = await app.inject({ method: 'DELETE', url: `/api/agents/${unusedId}` });
  assert.equal(delUnused.status, 200);
  assert.equal(delUnused.json().deleted, true);

  const listAfter = (await app.inject({ method: 'GET', url: '/api/agents' })).json().agents;
  assert.equal(listAfter.some((a) => a.id === unusedId), false);

  // Clean up test accounts
  await app.inject({ method: 'DELETE', url: `/api/agents/${supId}` });
  await app.inject({ method: 'DELETE', url: `/api/agents/${officerId}` });
});

test('32. Live Online Agent Presence (onlineAgentIds) & All Area (ALL_AREA) Cross-Team Visibility', async () => {
  // 1. Create a Tier 3 staff member assigned to ALL_AREA
  const allAreaCreate = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'AP300 - AllAreaStaff',
      email: 'allarea@shop.local',
      password: 'password123',
      role: 'agent',
      department: 'ALL_AREA',
    },
  });
  assert.equal(allAreaCreate.status, 201);
  const allAreaId = allAreaCreate.json().agent.id;
  assert.equal(allAreaCreate.json().agent.department, 'ALL_AREA');
  app.db.prepare('UPDATE agents SET must_change_password = 0, must_setup_2fa = 0 WHERE id = ?').run(allAreaId);

  const loginRes = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: { email: 'allarea@shop.local', password: 'password123' },
  });
  const allAreaCookie = (loginRes.headers['set-cookie'] || loginRes.headers['Set-Cookie']).split(';')[0];

  // 2. Post team-specific announcement & task for TEAM AOM and TEAM MAY
  const annA = await app.inject({
    method: 'POST',
    url: '/api/team-board/announcements',
    headers: { 'Content-Type': 'application/json' },
    body: { title: 'ประกาศเฉพาะ TEAM AOM', body: 'รายละเอียด AOM', targetDepartment: 'TEAM AOM' },
  });
  const taskB = await app.inject({
    method: 'POST',
    url: '/api/team-board/tasks',
    headers: { 'Content-Type': 'application/json' },
    body: { title: 'งานเฉพาะ TEAM MAY', assignedDepartment: 'TEAM MAY' },
  });
  assert.equal(annA.status, 201);
  assert.equal(taskB.status, 201);
  const annAId = annA.json().announcement.id;
  const taskBId = taskB.json().task.id;

  // 3. ALL_AREA staff member can see BOTH TEAM AOM announcement and TEAM MAY task
  const boardRes = await app.rawInject({
    method: 'GET',
    url: '/api/team-board',
    headers: { Cookie: allAreaCookie },
  });
  assert.equal(boardRes.status, 200);
  assert.ok(boardRes.json().announcements.some((a) => a.id === annAId), 'ALL_AREA user should see TEAM AOM announcement');
  assert.ok(boardRes.json().tasks.some((t) => t.id === taskBId), 'ALL_AREA user should see TEAM MAY task');

  // 4. GET /api/agents returns onlineAgentIds array
  const agentsRes = await app.inject({ method: 'GET', url: '/api/agents' });
  assert.equal(agentsRes.status, 200);
  assert.ok(Array.isArray(agentsRes.json().onlineAgentIds));

  // Cleanup
  await app.inject({ method: 'DELETE', url: `/api/team-board/announcements/${annAId}` });
  await app.inject({ method: 'DELETE', url: `/api/team-board/tasks/${taskBId}` });
  await app.inject({ method: 'DELETE', url: `/api/agents/${allAreaId}` });
});

test('33. Security Hardening Suite: Rate Limiting, Role Escalation Guard, SSRF Block, Headers, Session Rotation & Slip Scope', async () => {
  // 1. Strict Production Guard refuses default/weak ENCRYPTION_KEY when strictEncryptionKeyGuard is enabled (non-breaking warning by default for existing DBs)
  await assert.rejects(
    () =>
      createApp({
        dbPath: ':memory:',
        configOverride: {
          isProduction: true,
          strictEncryptionKeyGuard: true,
          encryptionKey: 'dev-omnichannel-secret-key-please-change',
        },
      }),
    /ENCRYPTION_KEY/
  );

  // 2. HTTP Security Headers present on HTML & API responses
  const htmlRes = await app.rawInject({ method: 'GET', url: '/' });
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers['X-Frame-Options'], 'DENY');
  assert.equal(htmlRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(htmlRes.headers['Referrer-Policy'], 'strict-origin-when-cross-origin');

  const apiRes = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(apiRes.headers['X-Frame-Options'], 'DENY');
  assert.equal(apiRes.headers['X-Content-Type-Options'], 'nosniff');

  // 3. Login brute-force rate limiter triggers 429 on 11th failed attempt for same IP+email
  for (let i = 0; i < 10; i += 1) {
    const fail = await app.rawInject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.77' },
      body: { email: 'bruteforce_target@shop.local', password: 'wrongpassword' },
    });
    assert.equal(fail.status, 401);
  }
  const rateLimited = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.77' },
    body: { email: 'bruteforce_target@shop.local', password: 'wrongpassword' },
  });
  assert.equal(rateLimited.status, 429);

  // 4. Tier 2 supervisor with can_manage_agents (without can_manage_channels) CANNOT escalate privileges via POST/PATCH /api/roles
  const t2Create = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'Tier2 SecTest',
      email: 't2_sec@shop.local',
      password: 'password123',
      role: 'supervisor',
      permissions: { can_manage_agents: true, can_see_all_channels: true, can_manage_channels: false },
    },
  });
  assert.equal(t2Create.status, 201);
  const t2Id = t2Create.json().agent.id;
  app.db.prepare('UPDATE agents SET must_change_password = 0, must_setup_2fa = 0 WHERE id = ?').run(t2Id);

  const t2Login = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.88' },
    body: { email: 't2_sec@shop.local', password: 'password123' },
  });
  const t2CookieOld = (t2Login.headers['set-cookie'] || t2Login.headers['Set-Cookie']).split(';')[0];

  const escalateRoleCreate = await app.rawInject({
    method: 'POST',
    url: '/api/roles',
    headers: { 'Content-Type': 'application/json', Cookie: t2CookieOld },
    body: {
      name: 'Fake Owner',
      permissions: { can_manage_agents: true, can_manage_channels: true, can_see_all_channels: true },
    },
  });
  assert.equal(escalateRoleCreate.status, 403);

  // 5. Password change rotates session_version -> old cookie from another device is immediately rejected (401), new cookie works!
  const pwChangeRes = await app.rawInject({
    method: 'POST',
    url: '/api/auth/change-password',
    headers: { 'Content-Type': 'application/json', Cookie: t2CookieOld },
    body: { currentPassword: 'password123', newPassword: 'NewStrongPassword99!' },
  });
  assert.equal(pwChangeRes.status, 200);
  const t2CookieNew = (pwChangeRes.headers['set-cookie'] || pwChangeRes.headers['Set-Cookie']).split(';')[0];
  assert.ok(t2CookieNew && t2CookieNew !== t2CookieOld);

  const oldDeviceCheck = await app.rawInject({ method: 'GET', url: '/api/channels', headers: { Cookie: t2CookieOld } });
  assert.equal(oldDeviceCheck.status, 401);
  const newDeviceCheck = await app.rawInject({ method: 'GET', url: '/api/channels', headers: { Cookie: t2CookieNew } });
  assert.equal(newDeviceCheck.status, 200);

  // 6. SSRF Protection on verify-evidence blocks internal metadata / loopback URLs (400)
  const convs = (await app.inject({ method: 'GET', url: '/api/conversations' })).json().conversations;
  const camps = (await app.inject({ method: 'GET', url: '/api/campaigns' })).json().campaigns;
  if (convs.length > 0 && camps.length > 0) {
    const ssrfMeta = await app.inject({
      method: 'POST',
      url: `/api/conversations/${convs[0].id}/verify-evidence`,
      headers: { 'Content-Type': 'application/json' },
      body: { campaignId: camps[0].id, imageUrls: ['http://169.254.169.254/metadata/v1/'] },
    });
    assert.equal(ssrfMeta.status, 400);

    const ssrfLoopback = await app.inject({
      method: 'POST',
      url: `/api/conversations/${convs[0].id}/verify-evidence`,
      headers: { 'Content-Type': 'application/json' },
      body: { campaignId: camps[0].id, imageUrls: ['https://127.0.0.1:8000/api'] },
    });
    assert.equal(ssrfLoopback.status, 400);
  }

  // 7. Slip Queue per-channel isolation: Tier 3 agent restricted to ch_line_a1 does NOT see slips from ch_line_a4
  const slipHidden = await app.inject({
    method: 'POST',
    url: '/api/slip-checks',
    headers: { 'Content-Type': 'application/json' },
    body: { channelId: 'ch_line_a4', customerName: 'Secret Shop A4', imageUrl: '/uploads/secret_a4.png', claimedAmount: 500 },
  });
  assert.equal(slipHidden.status, 201);
  const hiddenSlipId = slipHidden.json().slip.id;

  const tonLogin = await app.rawInject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.99' },
    body: { email: 'ton@shop.local', password: 'agent1234' },
  });
  const tonCookie = (tonLogin.headers['set-cookie'] || tonLogin.headers['Set-Cookie']).split(';')[0];
  const tonSlips = (await app.rawInject({ method: 'GET', url: '/api/slip-checks', headers: { Cookie: tonCookie } })).json().slips;
  assert.equal(tonSlips.some((s) => s.id === hiddenSlipId), false, 'Restricted Tier 3 must not see slips from unauthorized channel a4');

  // Cleanup
  await app.inject({ method: 'DELETE', url: `/api/slip-checks/${hiddenSlipId}` });
  await app.inject({ method: 'DELETE', url: `/api/agents/${t2Id}` });
});

test('34. Server Status Monitor & 3-Minute Outage Auto-Pause Webhooks (+ Exact Channel Restore)', async () => {
  const wdApp = await createApp({
    dbPath: ':memory:',
    uploadsDir: tmpUploadsDir,
    fetchImpl: async () => ({ ok: true, status: 401, json: async () => ({}) }),
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      r2AccountId: '',
      encryptionKey: 'test_watchdog_key_1234',
      serverLabel: 'vps-sgp1-test',
    },
  });

  try {
    const loginRes = await wdApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'may@shop.local', password: 'admin1234' },
    });
    const adminCookie = String(loginRes.headers['Set-Cookie'] || loginRes.headers['set-cookie'] || '').split(';')[0];

    // 1. GET /api/server/status returns default 3-min auto-pause rule and healthy server
    const st1 = await wdApp.inject({
      method: 'GET',
      url: '/api/server/status',
      headers: { Cookie: adminCookie },
    });
    assert.equal(st1.status, 200);
    assert.equal(st1.json().activeServer.label, 'vps-sgp1-test');
    assert.equal(st1.json().autoPause.enabled, true);
    assert.equal(st1.json().autoPause.thresholdMin, 3);
    assert.equal(st1.json().channelsSummary.active, 10);

    // 2. Tier 3 is blocked (403) from viewing/controlling server status
    const tonRes = await wdApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'ton@shop.local', password: 'agent1234' },
    });
    const tonCookie = String(tonRes.headers['Set-Cookie'] || tonRes.headers['set-cookie'] || '').split(';')[0];
    const t3Status = await wdApp.inject({ method: 'GET', url: '/api/server/status', headers: { Cookie: tonCookie } });
    assert.equal(t3Status.status, 403);
    const t3Patch = await wdApp.inject({
      method: 'PATCH',
      url: '/api/server/auto-pause',
      headers: { 'Content-Type': 'application/json', Cookie: tonCookie },
      body: { enabled: false },
    });
    assert.equal(t3Patch.status, 403);

    // 3. Manually pause 1 channel (ch_fb_b5) beforehand so we verify resume restores ONLY the 9 active shops
    await wdApp.inject({
      method: 'PATCH',
      url: '/api/channels/ch_fb_b5',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: { isActive: false },
    });

    // 4. Simulate continuous LINE API outage: t0 -> 2m55s (no pause) -> 3m01s (AUTO-PAUSE triggered!)
    const t0 = Date.now();
    const tick0 = await wdApp.runWatchdogTick({ nowMs: t0, simulatedDbOk: true, simulatedLineOk: false });
    assert.equal(tick0.actions.length, 0);

    const tick2m55 = await wdApp.runWatchdogTick({ nowMs: t0 + 175_000, simulatedDbOk: true, simulatedLineOk: false });
    assert.equal(tick2m55.actions.length, 0);

    const tick3m01 = await wdApp.runWatchdogTick({ nowMs: t0 + 181_000, simulatedDbOk: true, simulatedLineOk: false });
    assert.equal(tick3m01.actions.length, 1);
    assert.equal(tick3m01.actions[0].pausedCount, 9);

    // Verify all 10 channels are now paused (0 active) and status shows autoPaused reason
    const stPaused = await wdApp.inject({ method: 'GET', url: '/api/server/status', headers: { Cookie: adminCookie } });
    assert.equal(stPaused.json().channelsSummary.active, 0);
    assert.equal(stPaused.json().channelsSummary.paused, 10);
    assert.ok(stPaused.json().autoPause.pausedAt);
    assert.match(stPaused.json().autoPause.pausedReason, /3 นาที/);

    // 5. Resume restores EXACTLY the 9 channels that were active before outage (ch_fb_b5 stays paused!)
    const resumeRes = await wdApp.inject({
      method: 'POST',
      url: '/api/server/webhooks/resume-all',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: {},
    });
    assert.equal(resumeRes.status, 200);
    assert.equal(resumeRes.json().resumedCount, 9);
    assert.equal(resumeRes.json().restoredFromSaved, true);

    const stResumed = await wdApp.inject({ method: 'GET', url: '/api/server/status', headers: { Cookie: adminCookie } });
    assert.equal(stResumed.json().channelsSummary.active, 9);
    assert.equal(stResumed.json().channelsSummary.paused, 1);
    assert.equal(stResumed.json().autoPause.pausedAt, null);

    // 6. Cold-boot downtime gap check (> 3 min gap in server_heartbeats) auto-pauses on recovery
    const bootApp = await createApp({
      dbPath: ':memory:',
      uploadsDir: tmpUploadsDir,
      fetchImpl: async () => ({ ok: true, status: 401, json: async () => ({}) }),
      configOverride: { isProduction: false, databaseUrl: '', r2AccountId: '', encryptionKey: 'test_boot_gap_1234', serverLabel: 'vps-sgp1' },
    });
    try {
      const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
      bootApp.repo.upsertServerHeartbeat({ serverLabel: 'vps-sgp1', status: 'ok', lastSeenAt: fiveMinAgo });
      const bootTick = await bootApp.runWatchdogTick({ nowMs: Date.now(), simulatedDbOk: true, simulatedLineOk: true });
      assert.equal(bootTick.actions.length, 1);
      assert.equal(bootTick.actions[0].pausedCount, 10);
    } finally {
      await bootApp.close();
    }
  } finally {
    await wdApp.close();
  }
});

test('35. Full-Text Chat Message Search: finds older messages (e.g. สอยดาว), filters by customer/agent scope & returns matched snippet', async () => {
  // Customer A asks about สอยดาว -> Agent replies about สอยดาว -> Customer says ขอบคุณครับ (overwriting last_message_preview!)
  const in1 = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a1',
      customerName: 'คุณสอยดาวทดสอบ',
      externalUserId: 'U_search_soidao_1',
      text: 'สอบถามกิจกรรมสอยดาวครับ เล่นยังไง',
    },
  });
  assert.equal(in1.status, 201);
  const convA = in1.json().results[0].conversation;
  await new Promise((r) => setTimeout(r, 5));

  const rep1 = await app.inject({
    method: 'POST',
    url: `/api/conversations/${convA.id}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'กติกาสอยดาวคือยอดเสียทุก 300 บาทรับ 1 ดาวค่ะ' },
  });
  assert.equal(rep1.status, 201);

  // Newer message overwrites last_message_preview so ONLY full-text message search can find "สอยดาว"
  await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a1',
      customerName: 'คุณสอยดาวทดสอบ',
      externalUserId: 'U_search_soidao_1',
      text: 'ขอบคุณมากครับเข้าใจแล้ว',
    },
  });

  // Customer B only has customer mention of "สอยดาว" (agent did NOT mention "สอยดาว")
  const in2 = await app.inject({
    method: 'POST',
    url: '/api/simulator/inbound',
    headers: { 'Content-Type': 'application/json' },
    body: {
      channelId: 'ch_line_a1',
      customerName: 'คุณลูกค้าบี',
      externalUserId: 'U_search_soidao_2',
      text: 'ขอถามเรื่องสอยดาวหน่อย',
    },
  });
  const convB = in2.json().results[0].conversation;
  await app.inject({
    method: 'POST',
    url: `/api/conversations/${convB.id}/messages`,
    headers: { 'Content-Type': 'application/json' },
    body: { text: 'สักครู่นะคะ กำลังตรวจสอบให้ค่ะ' },
  });

  // 1. Default search (all) finds BOTH convA (even though last_message_preview is "ขอบคุณมากครับเข้าใจแล้ว") and convB
  const allRes = await app.inject({
    method: 'GET',
    url: `/api/conversations?box=all&q=${encodeURIComponent('สอยดาว')}`,
  });
  assert.equal(allRes.status, 200);
  const hitA = allRes.json().conversations.find((c) => c.id === convA.id);
  const hitB = allRes.json().conversations.find((c) => c.id === convB.id);
  assert.ok(hitA, 'Full-text search must find convA even when last_message_preview no longer contains keyword');
  assert.ok(hitB, 'Full-text search must find convB');
  assert.equal(hitA.matched_message_count, 2);
  assert.equal(hitA.matched_message.sender_type, 'agent');
  assert.match(hitA.matched_message.content_text, /กติกาสอยดาว/);

  // 2. searchScope=agent returns ONLY convA (where staff replied with สอยดาว), NOT convB!
  const agentRes = await app.inject({
    method: 'GET',
    url: `/api/conversations?box=all&q=${encodeURIComponent('สอยดาว')}&searchScope=agent`,
  });
  assert.equal(agentRes.status, 200);
  assert.equal(agentRes.json().conversations.some((c) => c.id === convA.id), true);
  assert.equal(agentRes.json().conversations.some((c) => c.id === convB.id), false);

  // 3. searchScope=customer finds both convA and convB with customer matched snippet
  const custRes = await app.inject({
    method: 'GET',
    url: `/api/conversations?box=all&q=${encodeURIComponent('สอยดาว')}&searchScope=customer`,
  });
  assert.equal(custRes.status, 200);
  const custHitA = custRes.json().conversations.find((c) => c.id === convA.id);
  assert.ok(custHitA);
  assert.equal(custHitA.matched_message.sender_type, 'customer');
  assert.match(custHitA.matched_message.content_text, /สอบถามกิจกรรมสอยดาว/);
});

test('36. Inline MP4 Video Support: LINE video & .mp4 file attachment download, Range 206 streaming & legacy fetch-media', async () => {
  const fakeMp4Bytes = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00]);
  const vidApp = await createApp({
    dbPath: ':memory:',
    uploadsDir: tmpUploadsDir,
    fetchImpl: async (urlStr) => {
      if (String(urlStr).includes('api-data.line.me/v2/bot/message/')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'video/mp4' }),
          arrayBuffer: async () => fakeMp4Bytes.buffer.slice(fakeMp4Bytes.byteOffset, fakeMp4Bytes.byteOffset + fakeMp4Bytes.byteLength),
        };
      }
      if (String(urlStr).includes('api.line.me/v2/bot/profile/')) {
        return { ok: true, status: 200, json: async () => ({ displayName: 'ลูกค้าส่งคลิป MP4' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    },
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      r2AccountId: '',
      encryptionKey: 'test_video_mp4_key_1234',
      liveDeliveryEnabled: true,
    },
  });

  try {
    const loginRes = await vidApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'may@shop.local', password: 'admin1234' },
    });
    const cookie = String(loginRes.headers['Set-Cookie'] || loginRes.headers['set-cookie'] || '').split(';')[0];

    const chRes = await vidApp.inject({
      method: 'POST',
      url: '/api/channels',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: {
        shopCode: 'vid1',
        name: 'ร้านทดสอบวิดีโอ',
        platform: 'line',
        externalChannelId: '2007778888',
        accessToken: 'real_line_video_token_12345',
        channelSecret: 'line_video_secret_12345',
      },
    });
    assert.equal(chRes.status, 201);
    const ch = chRes.json().channel;

    // 1. Send LINE webhook with type="file" & fileName="Messenger_creation_50E544EC.mp4" (exact real-world case!)
    const whBody = JSON.stringify({
      events: [
        {
          type: 'message',
          timestamp: Date.now(),
          replyToken: 'rt_video_file_1',
          source: { type: 'user', userId: 'U_video_cust_1' },
          message: {
            id: 'line_msg_mp4_file_1',
            type: 'file',
            fileName: 'Messenger_creation_50E544EC.mp4',
            fileSize: fakeMp4Bytes.length,
          },
        },
        {
          type: 'message',
          timestamp: Date.now() + 100,
          replyToken: 'rt_video_native_2',
          source: { type: 'user', userId: 'U_video_cust_1' },
          message: {
            id: 'line_msg_mp4_native_2',
            type: 'video',
            duration: 5000,
          },
        },
      ],
    });
    const sig = signLinePayload(Buffer.from(whBody, 'utf8'), 'line_video_secret_12345');
    const whRes = await vidApp.inject({
      method: 'POST',
      url: `/webhooks/line/${ch.shop_code}`,
      headers: { 'Content-Type': 'application/json', 'x-line-signature': sig },
      body: whBody,
    });
    assert.equal(whRes.status, 200);
    const results = whRes.json().results;
    assert.equal(results.length, 2);
    assert.equal(results[0].message.message_type, 'video');
    assert.match(results[0].message.media_url, /^\/uploads\/vid_.*\.mp4$/);
    assert.equal(results[1].message.message_type, 'video');
    assert.match(results[1].message.media_url, /^\/uploads\/vid_.*\.mp4$/);

    // 2. Verify HTTP Range 206 streaming works on /uploads/vid_*.mp4
    const rangeRes = await vidApp.inject({
      method: 'GET',
      url: results[0].message.media_url,
      headers: { Range: 'bytes=0-3' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers['Content-Type'], 'video/mp4');
    assert.equal(rangeRes.headers['Accept-Ranges'], 'bytes');
    assert.equal(rangeRes.headers['Content-Range'], `bytes 0-3/${fakeMp4Bytes.length}`);
    assert.equal(rangeRes.body.length, 4);

    // 3. Verify legacy unfetched .mp4 message can be fetched on-demand via POST /api/messages/:id/fetch-media
    const legacyMsg = vidApp.repo.insertMessage({
      conversationId: results[0].conversation.id,
      channelId: ch.id,
      platformMessageId: 'line_msg_legacy_mp4_3',
      senderType: 'customer',
      messageType: 'file',
      contentText: '[ไฟล์แนบ: legacy_clip.mp4]',
      mediaUrl: null,
      deliveryStatus: 'delivered',
      deliveryMethod: 'line_webhook',
    });
    const fetchRes = await vidApp.inject({
      method: 'POST',
      url: `/api/messages/${legacyMsg.id}/fetch-media`,
      headers: { Cookie: cookie },
    });
    assert.equal(fetchRes.status, 200);
    assert.match(fetchRes.json().mediaUrl, /^\/uploads\/vid_.*\.mp4$/);
    assert.equal(fetchRes.json().message.message_type, 'video');
  } finally {
    await vidApp.close();
  }
});

test('Multi-Site Soi Dao Bridge: APOLLO (APPG/SD) + 4KING (4KG) auto-routing, per-site secret, & safe bootstrap', async () => {
  const { parseSoidaoSitesFromEnv } = await import('../src/config.js');
  const parsedSites = parseSoidaoSitesFromEnv({
    SOIDAO_BASE_URL: 'https://apollosoidao.apl-pgtech.io',
    SOIDAO_BRIDGE_SECRET: 'apollo_shared_bridge_secret_2026',
    SOIDAO_SITE_2_URL: 'https://4kingsoidao.apl-pgtech.io',
    SOIDAO_SITE_2_PREFIX: '4KG',
    SOIDAO_SITE_2_LABEL: '4KING (4KG)',
    SOIDAO_SITE_2_SECRET: 'fourking_distinct_secret_2026_ok',
  });
  assert.equal(parsedSites.length, 2);
  assert.equal(parsedSites[0].prefix, 'APPG');
  assert.ok(parsedSites[0].legacyPrefixes.includes('SD'));
  assert.equal(parsedSites[1].prefix, '4KG');
  assert.equal(parsedSites[1].secret, 'fourking_distinct_secret_2026_ok');

  const calls = [];
  const mockMultiFetch = async (urlStr, opts = {}) => {
    const u = new URL(urlStr);
    const bodyObj = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ host: u.host, path: u.pathname, search: u.search, headers: opts.headers || {}, body: bodyObj });
    const makeRes = (status, jsonObj) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => jsonObj,
    });
    if (u.pathname === '/api/admin/dashboard') {
      return makeRes(200, { activeWeek: { week_code: u.host.includes('4king') ? 'D01' : 'D09' }, stats: { pendingCount: 2, pendingCredit: 200 } });
    }
    if (u.pathname === '/api/admin/claims/lookup') {
      const code = u.searchParams.get('code') || '';
      return makeRes(200, {
        mode: 'EXACT_CODE',
        found: true,
        claim: { claimCode: code, status: 'PENDING', creditAmount: 50, memberName: u.host.includes('4king') ? '4KG0811112222' : 'APPG0899991111' },
      });
    }
    if (u.pathname === '/api/admin/claims/pay') {
      return makeRes(200, { paidClaims: [{ claimCode: bodyObj.claimCode, status: 'PAID' }], totalCredit: 50 });
    }
    if (u.pathname === '/api/admin/imports') {
      return makeRes(200, {
        batches: [{ id: 10, cutoffDate: '2026-12-21', weekCode: 'D02', eligibleMembers: 12, totalDeposit: 36000, totalStarsIssued: 88, importedBy: 'แอดมินเมย์', createdAt: '22/12/2026 00:05' }],
      });
    }
    if (u.pathname === '/api/admin/imports/preview') {
      return makeRes(200, {
        cutoffDate: bodyObj.cutoffDate,
        topupAvailable: false,
        preview: { uniqueMembers: 12, eligibleCount: 10, totalDeposit: 36000, totalStars: 88, items: [] },
      });
    }
    if (u.pathname === '/api/admin/imports/commit') {
      return makeRes(200, {
        batch: { id: 11, cutoff_date: bodyObj.cutoffDate, total_stars_issued: 88 },
        summary: { totalStarsIssued: 88, eligibleMembers: 10 },
        mode: bodyObj.mode || 'NORMAL',
      });
    }
    return makeRes(404, { error: 'Not found' });
  };

  const multiApp = await createApp({
    dbPath: ':memory:',
    uploadsDir: tmpUploadsDir,
    fetchImpl: mockMultiFetch,
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      r2AccountId: '',
      encryptionKey: 'test_multi_soidao_key',
      soidaoBaseUrl: 'https://apollosoidao.apl-pgtech.io',
      soidaoBridgeSecret: 'apollo_shared_bridge_secret_2026',
      soidaoSites: parsedSites,
    },
  });

  try {
    const loginRes = await multiApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'may@shop.local', password: 'admin1234' },
    });
    const cookie = String(loginRes.headers['Set-Cookie'] || loginRes.headers['set-cookie'] || '').split(';')[0];

    // 1. Bootstrap returns both sites without leaking secrets
    const boot = (await multiApp.inject({ method: 'GET', url: '/api/bootstrap', headers: { Cookie: cookie } })).json();
    assert.equal(boot.soidaoEnabled, true);
    assert.equal(boot.soidaoSites.length, 2);
    assert.equal(boot.soidaoSites[0].id, 'appg');
    assert.equal(boot.soidaoSites[1].id, '4kg');
    assert.equal('secret' in boot.soidaoSites[0], false);
    assert.equal('secret' in boot.soidaoSites[1], false);

    // 2. Summary respects explicit ?site=4kg
    const sum4kg = await multiApp.inject({ method: 'GET', url: '/api/soidao/summary?site=4kg', headers: { Cookie: cookie } });
    assert.equal(sum4kg.status, 200);
    assert.equal(sum4kg.json().activeWeek.week_code, 'D01');
    assert.equal(sum4kg.json().site.id, '4kg');
    assert.equal(calls[calls.length - 1].host, '4kingsoidao.apl-pgtech.io');
    assert.equal(calls[calls.length - 1].headers['X-DmCare-Bridge-Key'], 'fourking_distinct_secret_2026_ok');

    // 3. Auto-route 4KG-D01-M-XYZ999 to 4kingsoidao EVEN when ?site=appg is passed!
    const lookup4kg = await multiApp.inject({
      method: 'GET',
      url: '/api/soidao/lookup?site=appg&code=4KG-D01-M-XYZ999',
      headers: { Cookie: cookie },
    });
    assert.equal(lookup4kg.status, 200);
    assert.equal(lookup4kg.json().site.id, '4kg');
    assert.equal(calls[calls.length - 1].host, '4kingsoidao.apl-pgtech.io');

    // 4. Auto-route legacy SD-D09-ABC123 to apollosoidao EVEN when ?site=4kg is passed!
    const lookupLegacy = await multiApp.inject({
      method: 'GET',
      url: '/api/soidao/lookup?site=4kg&code=SD-D09-ABC123',
      headers: { Cookie: cookie },
    });
    assert.equal(lookupLegacy.status, 200);
    assert.equal(lookupLegacy.json().site.id, 'appg');
    assert.equal(calls[calls.length - 1].host, 'apollosoidao.apl-pgtech.io');
    assert.equal(calls[calls.length - 1].headers['X-DmCare-Bridge-Key'], 'apollo_shared_bridge_secret_2026');

    // 5. Pay 4KG code routes to 4kingsoidao and logs [4KING (4KG)] in DmCare Audit Log
    const pay4kg = await multiApp.inject({
      method: 'POST',
      url: '/api/soidao/pay',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { claimCode: '4KG-D01-M-XYZ999', confirmUsername: '4KG0811112222', payoutRef: '4KREF1' },
    });
    assert.equal(pay4kg.status, 200);
    assert.equal(pay4kg.json().site.id, '4kg');
    assert.equal(calls[calls.length - 1].host, '4kingsoidao.apl-pgtech.io');

    const audit = (await multiApp.inject({ method: 'GET', url: '/api/audit-logs', headers: { Cookie: cookie } })).json();
    const payLog = audit.logs.find((l) => l.action === 'soidao_claim_paid' && l.target_id === '4KG-D01-M-XYZ999');
    assert.ok(payLog);
    assert.match(payLog.summary, /\[4KING \(4KG\)\]/);

    // 6. Tier 0-2 CSV Import Preview, Commit & History on 4KING + Audit Log
    assert.equal(boot.soidaoCanImport, true);
    const prevRes = await multiApp.inject({
      method: 'POST',
      url: '/api/soidao/imports/preview',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { siteId: '4kg', cutoffDate: '2026-12-21', rawText: 'username,phone,net_loss\n4KG0811112222,0811112222,1200' },
    });
    assert.equal(prevRes.status, 200);
    assert.equal(prevRes.json().site.id, '4kg');
    assert.equal(calls[calls.length - 1].host, '4kingsoidao.apl-pgtech.io');
    assert.equal(calls[calls.length - 1].headers['X-DmCare-Role'], 'SUPER_ADMIN');

    const commitRes = await multiApp.inject({
      method: 'POST',
      url: '/api/soidao/imports/commit',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { siteId: '4kg', cutoffDate: '2026-12-21', rawText: 'username,phone,net_loss\n4KG0811112222,0811112222,1200', mode: 'NORMAL', fileName: 'export-4KG-22122026.csv' },
    });
    assert.equal(commitRes.status, 200);
    assert.equal(commitRes.json().site.id, '4kg');

    const histRes = await multiApp.inject({
      method: 'GET',
      url: '/api/soidao/imports?site=4kg',
      headers: { Cookie: cookie },
    });
    assert.equal(histRes.status, 200);
    assert.equal(histRes.json().batches.length, 1);

    const auditAfterImport = (await multiApp.inject({ method: 'GET', url: '/api/audit-logs', headers: { Cookie: cookie } })).json();
    const importLog = auditAfterImport.logs.find((l) => l.action === 'soidao_import_committed');
    assert.ok(importLog);
    assert.match(importLog.summary, /\[4KING \(4KG\)\]/);

    // 7. Tier 3 Staff is BLOCKED (403) from CSV import endpoints & gets soidaoCanImport = false
    const createStaff = await multiApp.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: { displayName: 'Staff NoImport', email: 'staff_noimport@shop.local', password: 'initpassword1', role: 'agent' },
    });
    assert.equal(createStaff.status, 201);
    const staffLogin = await multiApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'staff_noimport@shop.local', password: 'initpassword1' },
    });
    const staffCookie = String(staffLogin.headers['Set-Cookie'] || staffLogin.headers['set-cookie'] || '').split(';')[0];
    await completeOnboarding(staffCookie, 'initpassword1', 'StaffNoImp99!', multiApp.inject);

    const staffBoot = (await multiApp.inject({ method: 'GET', url: '/api/bootstrap', headers: { Cookie: staffCookie } })).json();
    assert.equal(staffBoot.soidaoCanImport, false);

    const staffPrev = await multiApp.inject({
      method: 'POST',
      url: '/api/soidao/imports/preview',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: { siteId: '4kg', cutoffDate: '2026-12-21', rawText: 'a,b\n1,2' },
    });
    assert.equal(staffPrev.status, 403);
    const staffCommit = await multiApp.inject({
      method: 'POST',
      url: '/api/soidao/imports/commit',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: { siteId: '4kg', cutoffDate: '2026-12-21', rawText: 'a,b\n1,2' },
    });
    assert.equal(staffCommit.status, 403);
    const staffHist = await multiApp.inject({
      method: 'GET',
      url: '/api/soidao/imports?site=4kg',
      headers: { Cookie: staffCookie },
    });
    assert.equal(staffHist.status, 403);
  } finally {
    await multiApp.close();
  }
});

test('Per-User Granular Soi Dao Permissions (Import / Void): Tier 0-2 individual grant/revoke & anti-escalation', async () => {
  const mockFetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const p = parsed.pathname;
    const makeRes = (status, body) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => 'application/json' },
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    if (p === '/api/admin/claims/lookup') {
      return makeRes(200, { found: true, claim: { claimCode: 'SD-D10-XYZ111', status: 'PENDING', creditAmount: 50 } });
    }
    if (p === '/api/admin/claims/void') {
      return makeRes(200, { ok: true, voided: true });
    }
    if (p === '/api/admin/imports' && (init.method || 'GET') === 'GET') {
      return makeRes(200, { ok: true, batches: [{ id: 1, cutoff_date: '2026-12-26' }] });
    }
    return makeRes(404, { error: 'Not found' });
  };

  const granularApp = await createApp({
    dbPath: ':memory:',
    uploadsDir: tmpUploadsDir,
    fetchImpl: mockFetch,
    configOverride: {
      isProduction: false,
      databaseUrl: '',
      r2AccountId: '',
      encryptionKey: 'test_soidao_granular_key',
      soidaoBaseUrl: 'https://apollosoidao.apl-pgtech.io',
      soidaoBridgeSecret: 'dmcare_granular_secret_2026',
    },
  });

  try {
    const adminLogin = await granularApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'may@shop.local', password: 'admin1234' },
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = String(adminLogin.headers['Set-Cookie'] || adminLogin.headers['set-cookie'] || '').split(';')[0];

    // 1. Create a Tier 3 Officer and a Tier 2 Team Lead
    const createStaff = await granularApp.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: { displayName: 'Officer Soidao', email: 'officer_sd@shop.local', password: 'initpassword1', role: 'agent' },
    });
    assert.equal(createStaff.status, 201);
    const staffId = createStaff.json().agent.id;

    const createLead = await granularApp.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: {
        displayName: 'Lead Soidao',
        email: 'lead_sd@shop.local',
        password: 'initpassword1',
        role: 'supervisor',
        permissions: { can_manage_agents: true, can_use_soidao: true, can_soidao_import: true, can_soidao_void: true },
      },
    });
    assert.equal(createLead.status, 201);
    const leadId = createLead.json().agent.id;

    const staffLogin = await granularApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'officer_sd@shop.local', password: 'initpassword1' },
    });
    const staffCookie = String(staffLogin.headers['Set-Cookie'] || staffLogin.headers['set-cookie'] || '').split(';')[0];
    await completeOnboarding(staffCookie, 'initpassword1', 'OfficerSd99!', granularApp.inject);

    const leadLogin = await granularApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'lead_sd@shop.local', password: 'initpassword1' },
    });
    const leadCookie = String(leadLogin.headers['Set-Cookie'] || leadLogin.headers['set-cookie'] || '').split(';')[0];
    await completeOnboarding(leadCookie, 'initpassword1', 'LeadSd99!', granularApp.inject);

    // 2. Default Tier 3 Officer: blocked on both Import & Void
    const bootDefault = (await granularApp.inject({ method: 'GET', url: '/api/bootstrap', headers: { Cookie: staffCookie } })).json();
    assert.equal(bootDefault.soidaoCanImport, false);
    assert.equal(bootDefault.soidaoCanVoid, false);
    assert.equal((await granularApp.inject({ method: 'GET', url: '/api/soidao/imports', headers: { Cookie: staffCookie } })).status, 403);
    assert.equal(
      (await granularApp.inject({
        method: 'POST',
        url: '/api/soidao/void',
        headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
        body: { claimCode: 'SD-D10-XYZ111', reason: 'test' },
      })).status,
      403
    );

    // 3. Tier 2 Lead grants ONLY can_soidao_import to Tier 3 Officer (without changing Tier)
    const grantImportRes = await granularApp.inject({
      method: 'PATCH',
      url: `/api/agents/${staffId}`,
      headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
      body: { permissionPatch: { can_soidao_import: true, can_soidao_void: false } },
    });
    assert.equal(grantImportRes.status, 200);
    assert.equal(grantImportRes.json().agent.role, 'agent');
    assert.equal(grantImportRes.json().agent.permissions.can_soidao_import, true);
    assert.equal(grantImportRes.json().agent.permissions.can_soidao_void, false);

    // Officer can now Import (200), still blocked on Void (403) & Dashboard (403)
    const bootImportOnly = (await granularApp.inject({ method: 'GET', url: '/api/bootstrap', headers: { Cookie: staffCookie } })).json();
    assert.equal(bootImportOnly.soidaoCanImport, true);
    assert.equal(bootImportOnly.soidaoCanVoid, false);
    assert.equal((await granularApp.inject({ method: 'GET', url: '/api/soidao/imports', headers: { Cookie: staffCookie } })).status, 200);
    assert.equal(
      (await granularApp.inject({
        method: 'POST',
        url: '/api/soidao/void',
        headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
        body: { claimCode: 'SD-D10-XYZ111', reason: 'test' },
      })).status,
      403
    );
    assert.equal((await granularApp.inject({ method: 'GET', url: '/api/dashboard?range=7d', headers: { Cookie: staffCookie } })).status, 403);

    // 4. Tier 2 Lead grants can_soidao_void to Officer -> Officer can now Void (200)
    const grantVoidRes = await granularApp.inject({
      method: 'PATCH',
      url: `/api/agents/${staffId}`,
      headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
      body: { permissionPatch: { can_soidao_void: true } },
    });
    assert.equal(grantVoidRes.status, 200);
    const staffLookupAfter = await granularApp.inject({ method: 'GET', url: '/api/soidao/lookup?code=SD-D10-XYZ111', headers: { Cookie: staffCookie } });
    assert.equal(staffLookupAfter.status, 200);
    assert.equal(staffLookupAfter.json().canVoid, true);
    const staffVoidOk = await granularApp.inject({
      method: 'POST',
      url: '/api/soidao/void',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: { claimCode: 'SD-D10-XYZ111', reason: 'ได้รับสิทธิ์พิเศษ' },
    });
    assert.equal(staffVoidOk.status, 200);

    // 5. Tier 0 Admin revokes can_soidao_void from Tier 2 Lead -> Lead blocked from Void (403), still allowed Import (200)
    const revokeLeadVoid = await granularApp.inject({
      method: 'PATCH',
      url: `/api/agents/${leadId}`,
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: { permissionPatch: { can_soidao_void: false } },
    });
    assert.equal(revokeLeadVoid.status, 200);
    assert.equal(
      (await granularApp.inject({
        method: 'POST',
        url: '/api/soidao/void',
        headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
        body: { claimCode: 'SD-D10-XYZ111', reason: 'should fail' },
      })).status,
      403
    );
    assert.equal((await granularApp.inject({ method: 'GET', url: '/api/soidao/imports', headers: { Cookie: leadCookie } })).status, 200);

    // 6. Anti-escalation: Tier 2 Lead (without Void) CANNOT grant Void to another Officer (403)
    const createStaff2 = await granularApp.inject({
      method: 'POST',
      url: '/api/agents',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: { displayName: 'Officer 2', email: 'officer2_sd@shop.local', password: 'initpassword1', role: 'agent' },
    });
    const staff2Id = createStaff2.json().agent.id;
    const escalatedGrant = await granularApp.inject({
      method: 'PATCH',
      url: `/api/agents/${staff2Id}`,
      headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
      body: { permissionPatch: { can_soidao_void: true } },
    });
    assert.equal(escalatedGrant.status, 403);

    // 7. Verify Audit Log captured the permission update & Officer void
    const audit = (await granularApp.inject({ method: 'GET', url: '/api/audit-logs', headers: { Cookie: adminCookie } })).json();
    assert.ok(audit.logs.some((l) => l.action === 'agent_updated' && /สิทธิ์นำเข้าไฟล์สอยดาว/.test(l.summary)));
    assert.ok(audit.logs.some((l) => l.action === 'soidao_claim_voided' && l.actor_name === 'Officer Soidao'));
  } finally {
    await granularApp.close();
  }
});

test('RBAC Permission Matrix: batch PUT /api/roles/matrix, per-user 3-state override (allow/deny/inherit) & anti-escalation', async () => {
  const rolesBefore = (await app.inject({ method: 'GET', url: '/api/roles' })).json().roles;
  const staffRole = rolesBefore.find((r) => r.name === 'แอดมิน');
  const supRole = rolesBefore.find((r) => r.name === 'หัวหน้าทีม');
  const ownerRole = rolesBefore.find((r) => r.name === 'เจ้าของ');
  assert.ok(staffRole && supRole && ownerRole);

  // 1. Batch save via PUT /api/roles/matrix updates multiple roles in one request & logs Audit Log
  const matrixSave = await app.inject({
    method: 'PUT',
    url: '/api/roles/matrix',
    headers: { 'Content-Type': 'application/json' },
    body: {
      updates: [
        { id: staffRole.id, permissions: { ...staffRole.permissions, can_soidao_import: true } },
        { id: supRole.id, permissions: { ...supRole.permissions, can_view_audit_logs: false } },
      ],
    },
  });
  assert.equal(matrixSave.status, 200);
  assert.equal(matrixSave.json().updatedCount, 2);
  const updatedStaffRole = matrixSave.json().roles.find((r) => r.id === staffRole.id);
  const updatedSupRole = matrixSave.json().roles.find((r) => r.id === supRole.id);
  assert.equal(updatedStaffRole.permissions.can_soidao_import, true);
  assert.equal(updatedSupRole.permissions.can_view_audit_logs, false);

  const auditRes = (await app.inject({ method: 'GET', url: '/api/audit-logs' })).json();
  assert.ok(auditRes.logs.some((l) => l.action === 'roles_matrix_updated' && /Permission Matrix/.test(l.summary)));

  // 2. Per-user 3-state override on Tier 3 agent: force-allow Dashboard (true), force-deny Import (false), then reset to inherit (null)
  const createStaff = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'Matrix Staff',
      email: 'matrix_staff@shop.local',
      password: 'initpassword1',
      roleId: staffRole.id,
    },
  });
  assert.equal(createStaff.status, 201);
  const mStaffId = createStaff.json().agent.id;
  // Inherits can_soidao_import: true from updated Role
  assert.equal(createStaff.json().agent.permissions.can_soidao_import, true);
  assert.equal(createStaff.json().agent.permissions.can_view_dashboard, false);

  // Override: Dashboard=true (allow), Import=false (deny)
  const patchOverride = await app.inject({
    method: 'PATCH',
    url: `/api/agents/${mStaffId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { permissionPatch: { can_view_dashboard: true, can_soidao_import: false } },
  });
  assert.equal(patchOverride.status, 200);
  assert.equal(patchOverride.json().agent.permissions.can_view_dashboard, true);
  assert.equal(patchOverride.json().agent.permissions.can_soidao_import, false);
  assert.equal(patchOverride.json().agent.custom_permissions.can_view_dashboard, true);
  assert.equal(patchOverride.json().agent.custom_permissions.can_soidao_import, false);

  // Reset both to null (inherit from Role again)
  const patchInherit = await app.inject({
    method: 'PATCH',
    url: `/api/agents/${mStaffId}`,
    headers: { 'Content-Type': 'application/json' },
    body: { permissionPatch: { can_view_dashboard: null, can_soidao_import: null } },
  });
  assert.equal(patchInherit.status, 200);
  assert.equal(patchInherit.json().agent.permissions.can_view_dashboard, false);
  assert.equal(patchInherit.json().agent.permissions.can_soidao_import, true);
  assert.equal(patchInherit.json().agent.custom_permissions.can_view_dashboard, undefined);
  assert.equal(patchInherit.json().agent.custom_permissions.can_soidao_import, undefined);

  // 3. Anti-escalation: Tier 2 Supervisor (without can_view_audit_logs) cannot edit Owner Role or grant can_view_audit_logs via Matrix
  const createLead = await app.inject({
    method: 'POST',
    url: '/api/agents',
    headers: { 'Content-Type': 'application/json' },
    body: {
      displayName: 'Matrix Lead',
      email: 'matrix_lead@shop.local',
      password: 'initpassword1',
      roleId: supRole.id,
    },
  });
  assert.equal(createLead.status, 201);
  const { cookie: leadCookie } = await loginAs('matrix_lead@shop.local', 'initpassword1');
  await completeOnboarding(leadCookie, 'initpassword1', 'MatrixLead99!');

  // Blocked from touching Tier 1 Owner role
  const leadTouchOwner = await app.inject({
    method: 'PUT',
    url: '/api/roles/matrix',
    headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
    body: { updates: [{ id: ownerRole.id, permissions: { ...ownerRole.permissions, can_view_dashboard: false } }] },
  });
  assert.equal(leadTouchOwner.status, 403);

  // Blocked from enabling can_view_audit_logs (which Lead does not hold) on Staff role
  const leadEscalateMatrix = await app.inject({
    method: 'PUT',
    url: '/api/roles/matrix',
    headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
    body: { updates: [{ id: staffRole.id, permissions: { ...updatedStaffRole.permissions, can_view_audit_logs: true } }] },
  });
  assert.equal(leadEscalateMatrix.status, 403);

  // Blocked from granting can_view_audit_logs per-user override
  const leadEscalateUser = await app.inject({
    method: 'PATCH',
    url: `/api/agents/${mStaffId}`,
    headers: { 'Content-Type': 'application/json', Cookie: leadCookie },
    body: { permissionPatch: { can_view_audit_logs: true } },
  });
  assert.equal(leadEscalateUser.status, 403);

  // Restore original roles so test workspace stays clean
  await app.inject({
    method: 'PUT',
    url: '/api/roles/matrix',
    headers: { 'Content-Type': 'application/json' },
    body: {
      updates: [
        { id: staffRole.id, permissions: staffRole.permissions },
        { id: supRole.id, permissions: supRole.permissions },
      ],
    },
  });
});
