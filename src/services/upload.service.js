import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ALLOWED_MIME_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const ALLOWED_VIDEO_MIME_EXT = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/webm': '.webm',
};

const EXT_TO_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.txt': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
};

const ALLOWED_ATTACHMENT_EXTS = new Set(Object.keys(EXT_TO_MIME));
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

/**
 * Pure-Node AWS Signature V4 PUT uploader for Cloudflare R2 (S3-compatible API).
 * Zero external dependencies — handles 500K+ messages/month with zero egress fees.
 */
async function putObjectToR2({ accountId, accessKeyId, secretAccessKey, bucket, key, buffer, contentType, fetchImpl }) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${bucket}/${key}`;
  const url = `https://${host}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ''); // YYYYMMDDTHHMMSSZ
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const payloadHash = sha256Hex(buffer);

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetchImpl(url, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body: buffer,
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Cloudflare R2 upload failed (${res.status}): ${errText}`);
  }
}

export function createUploadService(uploadsDir, { r2Config = null, fetchImpl = fetch } = {}) {
  const r2Enabled = Boolean(
    r2Config?.accountId &&
    r2Config?.accessKeyId &&
    r2Config?.secretAccessKey &&
    r2Config?.bucket &&
    r2Config?.publicUrl
  );

  if (!r2Enabled) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  return {
    isCloudStorage: r2Enabled,
    storageProvider: r2Enabled ? 'cloudflare-r2' : 'local-disk',

    async saveBase64Image({ dataUrl, mimeType, dataBase64 }) {
      let resolvedMime = mimeType;
      let rawBase64 = dataBase64;

      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
        const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (!match) {
          const err = new Error('Invalid image data URL');
          err.statusCode = 400;
          throw err;
        }
        resolvedMime = match[1].toLowerCase();
        rawBase64 = match[2];
      }

      if (!rawBase64) {
        const err = new Error('Image payload is empty');
        err.statusCode = 400;
        throw err;
      }

      const buf = Buffer.from(rawBase64, 'base64');
      return this.saveBinaryImage({ buffer: buf, mimeType: resolvedMime });
    },

    async saveBinaryImage({ buffer, mimeType }) {
      const normalizedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
      const ext = ALLOWED_MIME_EXT[normalizedMime];
      if (!ext) {
        const err = new Error('รองรับเฉพาะไฟล์รูปภาพ PNG, JPG, WEBP หรือ GIF เท่านั้น');
        err.statusCode = 400;
        throw err;
      }

      const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
      if (buf.length === 0 || buf.length > MAX_BYTES) {
        const err = new Error('ขนาดรูปภาพต้องไม่เกิน 5 MB');
        err.statusCode = 413;
        throw err;
      }

      const filename = `img_${Date.now()}_${crypto.randomBytes(5).toString('hex')}${ext}`;

      if (r2Enabled) {
        const objectKey = `uploads/${filename}`;
        await putObjectToR2({
          accountId: r2Config.accountId,
          accessKeyId: r2Config.accessKeyId,
          secretAccessKey: r2Config.secretAccessKey,
          bucket: r2Config.bucket,
          key: objectKey,
          buffer: buf,
          contentType: normalizedMime,
          fetchImpl,
        });
        const publicBase = r2Config.publicUrl.replace(/\/+$/, '');
        return {
          filename,
          url: `${publicBase}/${objectKey}`,
          mimeType: normalizedMime,
          size: buf.length,
          storage: 'cloudflare-r2',
        };
      }

      fs.mkdirSync(uploadsDir, { recursive: true });
      const fullPath = path.join(uploadsDir, filename);
      fs.writeFileSync(fullPath, buf);

      return {
        filename,
        url: `/uploads/${filename}`,
        mimeType: normalizedMime,
        size: buf.length,
        storage: 'local-disk',
      };
    },

    async saveBinaryVideo({ buffer, mimeType = '', fileName = '' }) {
      const normalizedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
      const rawExt = path.extname(String(fileName || '')).toLowerCase();
      let ext = ALLOWED_VIDEO_MIME_EXT[normalizedMime] || (VIDEO_EXTS.has(rawExt) ? rawExt : '');
      if (!ext && (normalizedMime === '' || normalizedMime === 'application/octet-stream')) {
        ext = '.mp4';
      }
      if (!ext || !VIDEO_EXTS.has(ext)) {
        const err = new Error('รองรับเฉพาะไฟล์วิดีโอ MP4, MOV, M4V หรือ WEBM เท่านั้น');
        err.statusCode = 400;
        throw err;
      }

      const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
      if (buf.length === 0 || buf.length > MAX_VIDEO_BYTES) {
        const err = new Error('ขนาดวิดีโอต้องไม่เกิน 50 MB');
        err.statusCode = 413;
        throw err;
      }

      const finalMime = EXT_TO_MIME[ext] || 'video/mp4';
      const filename = `vid_${Date.now()}_${crypto.randomBytes(5).toString('hex')}${ext}`;

      if (r2Enabled) {
        const objectKey = `uploads/${filename}`;
        await putObjectToR2({
          accountId: r2Config.accountId,
          accessKeyId: r2Config.accessKeyId,
          secretAccessKey: r2Config.secretAccessKey,
          bucket: r2Config.bucket,
          key: objectKey,
          buffer: buf,
          contentType: finalMime,
          fetchImpl,
        });
        const publicBase = r2Config.publicUrl.replace(/\/+$/, '');
        return {
          filename,
          url: `${publicBase}/${objectKey}`,
          mimeType: finalMime,
          size: buf.length,
          storage: 'cloudflare-r2',
        };
      }

      fs.mkdirSync(uploadsDir, { recursive: true });
      const fullPath = path.join(uploadsDir, filename);
      fs.writeFileSync(fullPath, buf);

      return {
        filename,
        url: `/uploads/${filename}`,
        mimeType: finalMime,
        size: buf.length,
        storage: 'local-disk',
      };
    },

    async saveBase64Attachment({ dataUrl, mimeType, dataBase64, filename = '' }) {
      let resolvedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
      let rawBase64 = dataBase64;

      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) {
          const err = new Error('Invalid file data URL');
          err.statusCode = 400;
          throw err;
        }
        const header = dataUrl.slice(5, commaIdx);
        const mimePart = header.split(';')[0].trim().toLowerCase();
        if (mimePart) resolvedMime = mimePart;
        rawBase64 = dataUrl.slice(commaIdx + 1);
      }

      if (!rawBase64) {
        const err = new Error('ไม่พบข้อมูลไฟล์ที่อัปโหลด');
        err.statusCode = 400;
        throw err;
      }

      const rawExt = path.extname(String(filename || '')).toLowerCase();
      let ext = ALLOWED_ATTACHMENT_EXTS.has(rawExt) ? rawExt : (ALLOWED_MIME_EXT[resolvedMime] || '');
      if (!ext && resolvedMime === 'application/pdf') ext = '.pdf';
      if (!ext && resolvedMime === 'text/csv') ext = '.csv';
      if (!ext && resolvedMime === 'text/plain') ext = '.txt';
      if (!ext && resolvedMime === 'application/zip') ext = '.zip';
      if (!ext && resolvedMime.includes('spreadsheetml')) ext = '.xlsx';
      if (!ext && resolvedMime === 'application/vnd.ms-excel') ext = '.xls';
      if (!ext && resolvedMime.includes('wordprocessingml')) ext = '.docx';
      if (!ext && resolvedMime === 'application/msword') ext = '.doc';

      if (!ext || !ALLOWED_ATTACHMENT_EXTS.has(ext)) {
        const err = new Error('รองรับเฉพาะไฟล์รูปภาพ (PNG/JPG/WEBP/GIF) และเอกสาร (PDF/Excel/Word/CSV/TXT/ZIP) เท่านั้น');
        err.statusCode = 400;
        throw err;
      }

      const buf = Buffer.from(rawBase64, 'base64');
      if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) {
        const err = new Error('ขนาดไฟล์ต้องไม่เกิน 10 MB');
        err.statusCode = 413;
        throw err;
      }

      const finalMime = (EXT_TO_MIME[ext] || resolvedMime || 'application/octet-stream').split(';')[0];
      const safeOrigName = path.basename(String(filename || `file${ext}`)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || `file${ext}`;
      const storedName = `att_${Date.now()}_${crypto.randomBytes(5).toString('hex')}${ext}`;
      const isImage = IMAGE_EXTS.has(ext);

      if (r2Enabled) {
        const objectKey = `uploads/${storedName}`;
        await putObjectToR2({
          accountId: r2Config.accountId,
          accessKeyId: r2Config.accessKeyId,
          secretAccessKey: r2Config.secretAccessKey,
          bucket: r2Config.bucket,
          key: objectKey,
          buffer: buf,
          contentType: finalMime,
          fetchImpl,
        });
        const publicBase = r2Config.publicUrl.replace(/\/+$/, '');
        return {
          filename: storedName,
          name: safeOrigName,
          url: `${publicBase}/${objectKey}`,
          mimeType: finalMime,
          size: buf.length,
          isImage,
          storage: 'cloudflare-r2',
        };
      }

      fs.mkdirSync(uploadsDir, { recursive: true });
      const fullPath = path.join(uploadsDir, storedName);
      fs.writeFileSync(fullPath, buf);
      return {
        filename: storedName,
        name: safeOrigName,
        url: `/uploads/${storedName}`,
        mimeType: finalMime,
        size: buf.length,
        isImage,
        storage: 'local-disk',
      };
    },

    resolveUpload(filename) {
      if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
      const baseDir = path.resolve(uploadsDir);
      const resolved = path.resolve(baseDir, filename);
      if (!resolved.startsWith(`${baseDir}${path.sep}`)) return null;
      if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) return null;
      const ext = path.extname(resolved).toLowerCase();
      return {
        fullPath: resolved,
        mimeType: EXT_TO_MIME[ext] || 'application/octet-stream',
      };
    },
  };
}
