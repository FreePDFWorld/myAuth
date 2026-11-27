function bytesToBase32(bytes: Uint8Array): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let result = "";
  let buffer = 0;
  let bitsLeft = 0;

  for (let i = 0; i < bytes.length; i++) {
    buffer = (buffer << 8) | bytes[i];
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      result += chars.charAt((buffer >>> (bitsLeft - 5)) & 31);
      bitsLeft -= 5;
    }
  }

  if (bitsLeft > 0) {
    result += chars.charAt((buffer << (5 - bitsLeft)) & 31);
  }

  while (result.length % 8 !== 0) {
    result += "=";
  }

  return result;
}

function decodeBase64Flexible(raw: string): Uint8Array | null {
  try {
    let cleaned = raw.trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    while (cleaned.length % 4 !== 0) {
      cleaned += "=";
    }
    const bin = atob(cleaned);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function readVarint(
  data: Uint8Array,
  offset: number
): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let idx = offset;

  while (idx < data.length) {
    const byte = data[idx++];
    result += (byte & 0x7f) * Math.pow(2, shift);
    if ((byte & 0x80) === 0) {
      return { value: result, next: idx };
    }
    shift += 7;
    if (shift > 56) {
      return null;
    }
  }
  return null;
}

function skipWireValue(
  data: Uint8Array,
  offset: number,
  wireType: number
): number {
  switch (wireType) {
    case 0: {
      const v = readVarint(data, offset);
      return v ? v.next : data.length;
    }
    case 1:
      return offset + 8;
    case 2: {
      const len = readVarint(data, offset);
      return len ? len.next + len.value : data.length;
    }
    case 5:
      return offset + 4;
    default:
      return data.length;
  }
}

function decodeOtpParametersMessage(
  msgBytes: Uint8Array,
  utf8: TextDecoder
): string | null {
  let secretBytes: Uint8Array | null = null;
  let name = "";
  let issuer = "";
  let algorithmEnum = 1;
  let digitsEnum = 1;
  let typeEnum = 2;
  let counter = 0;

  let offset = 0;
  while (offset < msgBytes.length) {
    const tag = readVarint(msgBytes, offset);
    if (!tag) break;
    offset = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 0x07;

    if (wireType === 2) {
      const len = readVarint(msgBytes, offset);
      if (!len || len.next + len.value > msgBytes.length) break;
      const slice = msgBytes.subarray(len.next, len.next + len.value);
      offset = len.next + len.value;

      if (fieldNumber === 1) {
        secretBytes = slice;
      } else if (fieldNumber === 2) {
        name = utf8.decode(slice);
      } else if (fieldNumber === 3) {
        issuer = utf8.decode(slice);
      }
    } else if (wireType === 0) {
      const v = readVarint(msgBytes, offset);
      if (!v) break;
      offset = v.next;

      if (fieldNumber === 4) {
        algorithmEnum = v.value;
      } else if (fieldNumber === 5) {
        digitsEnum = v.value;
      } else if (fieldNumber === 6) {
        typeEnum = v.value;
      } else if (fieldNumber === 7) {
        counter = v.value;
      }
    } else {
      offset = skipWireValue(msgBytes, offset, wireType);
    }
  }

  if (!secretBytes || secretBytes.length === 0) {
    return null;
  }

  const secret = bytesToBase32(secretBytes);
  const algoMap = ["SHA1", "SHA1", "SHA256", "SHA512", "MD5"];
  const algorithm = algoMap[algorithmEnum] || "SHA1";
  const digits = digitsEnum === 2 ? 8 : 6;
  const type = typeEnum === 1 ? "hotp" : "totp";

  const params = new URLSearchParams();
  params.set("secret", secret);
  if (issuer) {
    params.set("issuer", issuer);
  }
  params.set("algorithm", algorithm);
  params.set("digits", String(digits));
  if (type === "hotp") {
    params.set("counter", String(counter));
  }

  const label = encodeURIComponent(name || issuer || "Account");
  return `otpauth://${type}/${label}?${params.toString()}`;
}

export function getOTPAuthPerLineFromOPTAuthMigration(
  migrationUri: string
): string[] {
  const trimmed = (migrationUri || "").trim();
  if (!trimmed.toLowerCase().startsWith("otpauth-migration:")) {
    return [];
  }

  let dataParam: string | null = null;
  try {
    const queryIndex = trimmed.indexOf("?");
    if (queryIndex !== -1) {
      const params = new URLSearchParams(trimmed.slice(queryIndex + 1));
      dataParam = params.get("data");
    }
  } catch {
    // fallback below
  }

  if (!dataParam) {
    const match = trimmed.match(/[?&]data=([^&\s]+)/i);
    if (match?.[1]) {
      try {
        dataParam = decodeURIComponent(match[1]);
      } catch {
        dataParam = match[1];
      }
    }
  }

  if (!dataParam) {
    return [];
  }

  const byteData = decodeBase64Flexible(dataParam);
  if (!byteData || byteData.length === 0) {
    return [];
  }

  const utf8 = new TextDecoder("utf-8", { fatal: false });
  const lines: string[] = [];
  let offset = 0;

  while (offset < byteData.length) {
    const tag = readVarint(byteData, offset);
    if (!tag) break;
    offset = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 0x07;

    if (fieldNumber === 1 && wireType === 2) {
      const len = readVarint(byteData, offset);
      if (!len || len.next + len.value > byteData.length) break;
      const msgSlice = byteData.subarray(len.next, len.next + len.value);
      offset = len.next + len.value;

      const otpUri = decodeOtpParametersMessage(msgSlice, utf8);
      if (otpUri) {
        lines.push(otpUri);
      }
    } else {
      offset = skipWireValue(byteData, offset, wireType);
    }
  }

  return lines;
}
