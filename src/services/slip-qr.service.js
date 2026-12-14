/**
 * Thai Bank Slip BOT MiniQR (EMVCo TLV) Parser & Bank Code Lookup.
 * Zero external dependencies — parses standard Thai e-Slip QR strings to extract
 * Sending Bank Code + globally unique Transaction Reference (TransRef) for
 * 100% accurate cross-shop duplicate slip detection.
 */

export const THAI_BANKS = {
  '002': 'ธนาคารกรุงเทพ (BBL)',
  '004': 'ธนาคารกสิกรไทย (KBANK)',
  '006': 'ธนาคารกรุงไทย (KTB)',
  '011': 'ธนาคารทหารไทยธนชาต (ttb)',
  '014': 'ธนาคารไทยพาณิชย์ (SCB)',
  '017': 'ซิตี้แบงก์ (CITI)',
  '020': 'สแตนดาร์ดชาร์เตอร์ด (SCBT)',
  '022': 'ธนาคารซีไอเอ็มบี ไทย (CIMB)',
  '024': 'ธนาคารยูโอบี (UOB)',
  '025': 'ธนาคารกรุงศรีอยุธยา (BAY)',
  '030': 'ธนาคารออมสิน (GSB)',
  '033': 'ธนาคารอาคารสงเคราะห์ (GHB)',
  '034': 'ธ.ก.ส. (BAAC)',
  '066': 'ธนาคารอิสลามแห่งประเทศไทย (IBANK)',
  '067': 'ธนาคารทิสโก้ (TISCO)',
  '069': 'ธนาคารเกียรตินาคินภัทร (KKP)',
  '070': 'ธนาคารไอซีบีซี (ไทย) (ICBC)',
  '071': 'ธนาคารไทยเครดิต (TCRB)',
  '073': 'ธนาคารแลนด์ แอนด์ เฮ้าส์ (LHB)',
  '098': 'SME Bank',
};

function parseTlvMap(raw) {
  const str = String(raw || '').trim();
  const out = {};
  let pos = 0;
  let guard = 0;
  while (pos + 4 <= str.length && guard < 40) {
    guard += 1;
    const tag = str.slice(pos, pos + 2);
    const lenStr = str.slice(pos + 2, pos + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) break;
    const len = Number(lenStr);
    const valStart = pos + 4;
    const valEnd = valStart + len;
    if (valEnd > str.length) break;
    out[tag] = str.slice(valStart, valEnd);
    pos = valEnd;
  }
  return out;
}

export function crc16CcittFalse(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i += 1) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Parses a raw QR code string from a Thai bank transfer slip (BOT MiniQR).
 * Example format: 0041000600000101030040220014250123456789012345102TH9104XXXX
 */
export function parseThaiSlipQr(qrRaw) {
  const raw = String(qrRaw || '').trim();
  if (!raw || raw.length < 20) {
    return { valid: false, bankCode: '', bankName: '', transRef: '', crcValid: false, raw };
  }

  const root = parseTlvMap(raw);
  const tag00 = root['00'];
  if (!tag00) {
    return { valid: false, bankCode: '', bankName: '', transRef: '', crcValid: false, raw };
  }

  const sub = parseTlvMap(tag00);
  const apiId = sub['00'] || '';
  const bankCode = String(sub['01'] || '').trim();
  const transRef = String(sub['02'] || '').trim();

  // BOT Slip Verification MiniQR uses API ID '000001' + 3-digit bank code + non-empty transRef
  if (!bankCode || !transRef || transRef.length < 6) {
    return { valid: false, bankCode: '', bankName: '', transRef: '', crcValid: false, raw };
  }

  const expectedCrc = root['91'] || '';
  let crcValid = false;
  if (expectedCrc.length === 4 && raw.endsWith(`9104${expectedCrc}`)) {
    const computed = crc16CcittFalse(raw.slice(0, -4));
    crcValid = computed === expectedCrc.toUpperCase();
  }

  const bankName = THAI_BANKS[bankCode] || `ธนาคารรหัส ${bankCode}`;
  return {
    valid: true,
    isBotSlip: apiId === '000001',
    bankCode,
    bankName,
    transRef,
    countryCode: root['51'] || 'TH',
    crcValid,
    raw,
  };
}
