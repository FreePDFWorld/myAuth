import { getOTPAuthPerLineFromOPTAuthMigration } from "./migration";
import { deriveScryptKey } from "./scrypt";

export type ImportFormat =
  | "myauth"
  | "myauth_encrypted"
  | "aegis"
  | "aegis_encrypted"
  | "2fas"
  | "2fas_encrypted"
  | "andotp"
  | "freeotp"
  | "proton"
  | "lastpass"
  | "bitwarden"
  | "csv"
  | "otpauth"
  | "unknown";

export interface ParsedImportResult {
  format: ImportFormat;
  formatLabel?: string;
  exportData: { [hash: string]: RawOTPStorage };
  failedCount: number;
  succeededCount: number;
}

export interface ImportAnalysis {
  status:
    | "ready"
    | "needs_passphrase"
    | "wrong_passphrase"
    | "unsupported_binary"
    | "empty"
    | "error";
  format: ImportFormat;
  formatLabel: string;
  exportData: { [hash: string]: RawOTPStorage };
  legacyEncryptedData?: Record<string, unknown>;
  legacyEncKey?: { enc: string } | null;
  failedCount: number;
  succeededCount: number;
  errorMessage?: string;
  warningMessage?: string;
}

export interface ParsedSingleUri {
  type: "totp" | "hotp" | "steam" | "battle" | "hex" | "hhex";
  issuer: string;
  account: string;
  folder: string;
  secret: string;
  period: number;
  digits: number;
  algorithm: string;
  counter: number;
}

const VALID_ALGORITHMS = new Set([
  "SHA1",
  "SHA256",
  "SHA512",
  "GOST3411_2012_256",
  "GOST3411_2012_512",
]);

function normalizeSecret(secret: string): string {
  return secret.replace(/[\s-]+/g, "").toUpperCase();
}

function isValidOtpSecret(secret: string): boolean {
  return /^[0-9a-f]+$/i.test(secret) || /^[2-7a-z]+=*$/i.test(secret);
}

function normalizeAlgorithm(raw?: unknown): string {
  const cleaned = String(raw || "SHA1")
    .trim()
    .toUpperCase()
    .replace(/HMAC-?/g, "")
    .replace(/SHA-?(\d+)/, "SHA$1");
  return VALID_ALGORITHMS.has(cleaned) ? cleaned : "SHA1";
}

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

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0) {
    throw new Error("Invalid hex byte string.");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error("Invalid hex character.");
    }
    out[i] = byte;
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = cleaned.padEnd(cleaned.length + ((4 - (cleaned.length % 4)) % 4), "=");
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function createRecordFromByteSecret(
  rawSecret: unknown,
  fallbackType: string
): { secret: string; type: string } {
  if (Array.isArray(rawSecret)) {
    const unsigned = new Uint8Array(
      rawSecret.map((v) => ((Number(v) % 256) + 256) % 256)
    );
    return {
      secret: bytesToBase32(unsigned),
      type: fallbackType,
    };
  }
  return {
    secret: String(rawSecret || ""),
    type: fallbackType,
  };
}

function buildEntryRecord(params: {
  account?: string;
  issuer?: string;
  folder?: string;
  secret: string;
  type?: string;
  period?: number;
  digits?: number;
  algorithm?: string;
  counter?: number;
}): RawOTPStorage | null {
  const rawSecret = (params.secret || "").trim();
  const secret = normalizeSecret(rawSecret);
  let type = (params.type || "totp").trim().toLowerCase();

  if (type === "steam") {
    // Preserve Steam type cleanly
  } else if (type === "battle" || type === "battlenet") {
    type = "battle";
  } else if (type !== "hotp" && type !== "hex" && type !== "hhex") {
    type = "totp";
  }

  if (!secret || !isValidOtpSecret(secret)) {
    return null;
  }

  if (
    type !== "steam" &&
    type !== "battle" &&
    !/^[2-7a-z]+=*$/i.test(secret) &&
    /^[0-9a-f]+$/i.test(secret)
  ) {
    type = type === "hotp" || type === "hhex" ? "hhex" : "hex";
  }

  const hash = crypto.randomUUID();
  const digits =
    type === "steam"
      ? 5
      : params.digits && params.digits >= 4 && params.digits <= 10
      ? params.digits
      : 6;
  const period =
    params.period && params.period > 0 && params.period <= 120
      ? params.period
      : 30;

  const item: RawOTPStorage = {
    account: (params.account || "").trim(),
    issuer: (params.issuer || "").trim(),
    folder: (params.folder || "").trim(),
    hash,
    secret,
    type,
    encrypted: false,
    index: 0,
    counter:
      typeof params.counter === "number" && params.counter >= 0
        ? Math.floor(params.counter)
        : 0,
    pinned: false,
    digits,
    period,
    algorithm: normalizeAlgorithm(params.algorithm),
  };

  return item;
}

export function parseSingleOtpAuthUri(rawUri: string): ParsedSingleUri | null {
  const item = (rawUri || "").trim();
  if (!/^otpauth:\/\//i.test(item)) {
    return null;
  }

  const body = item.slice("otpauth://".length);
  const slashIdx = body.indexOf("/");
  const qIdx = body.indexOf("?");
  if (slashIdx === -1 || qIdx === -1 || qIdx < slashIdx) {
    return null;
  }

  const rawSchemeType = body.slice(0, slashIdx).toLowerCase();
  let label = body.slice(slashIdx + 1, qIdx);
  const query = body.slice(qIdx + 1);

  try {
    label = decodeURIComponent(label);
  } catch {
    // Keep raw label if percent encoding is malformed
  }

  let issuer = "";
  let account = "";
  if (label.includes(":")) {
    const idx = label.indexOf(":");
    issuer = label.slice(0, idx).trim();
    account = label.slice(idx + 1).trim();
  } else {
    account = label.trim();
  }

  let secret = "";
  let algorithm = "SHA1";
  let period = 30;
  let digits = rawSchemeType === "steam" ? 5 : 6;
  let counter = 0;
  let folder = "";
  let encoder = "";

  for (const pair of query.split("&")) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const k = pair.slice(0, eqIdx).toLowerCase();
    const v = pair.slice(eqIdx + 1);
    const decodeParam = (raw: string) => {
      try {
        return decodeURIComponent(raw).replace(/\+/g, " ").trim();
      } catch {
        return raw.replace(/\+/g, " ").trim();
      }
    };

    if (k === "secret") {
      secret = decodeParam(v);
    } else if (k === "issuer") {
      issuer = decodeParam(v);
    } else if (k === "period") {
      const num = Number(v);
      if (!Number.isNaN(num) && num > 0 && num <= 120) {
        period = num;
      }
    } else if (k === "digits") {
      const num = Number(v);
      if (!Number.isNaN(num) && num >= 4 && num <= 10) {
        digits = num;
      }
    } else if (k === "algorithm") {
      algorithm = normalizeAlgorithm(v);
    } else if (k === "counter") {
      const num = Number(v);
      if (!Number.isNaN(num) && num >= 0) {
        counter = Math.floor(num);
      }
    } else if (k === "folder" || k === "group") {
      folder = decodeParam(v);
    } else if (k === "encoder") {
      encoder = v.trim().toLowerCase();
    }
  }

  const normalizedSecret = normalizeSecret(secret);
  if (!normalizedSecret || !isValidOtpSecret(normalizedSecret)) {
    return null;
  }

  let type: ParsedSingleUri["type"] = "totp";
  if (rawSchemeType === "hotp") {
    type = "hotp";
  } else if (rawSchemeType === "steam" || encoder === "steam" || issuer.toLowerCase() === "steam") {
    type = "steam";
    digits = 5;
  } else if (rawSchemeType === "battle") {
    type = "battle";
  }

  if (
    type === "totp" &&
    !/^[2-7a-z]+=*$/i.test(normalizedSecret) &&
    /^[0-9a-f]+$/i.test(normalizedSecret)
  ) {
    type = "hex";
  } else if (
    type === "hotp" &&
    !/^[2-7a-z]+=*$/i.test(normalizedSecret) &&
    /^[0-9a-f]+$/i.test(normalizedSecret)
  ) {
    type = "hhex";
  }

  return {
    type,
    issuer,
    account,
    folder,
    secret: normalizedSecret,
    period,
    digits,
    algorithm,
    counter,
  };
}

export function parseOtpAuthLines(rawText: string): {
  exportData: { [hash: string]: RawOTPStorage };
  failedCount: number;
  succeededCount: number;
} {
  const lines = rawText.split(/\r?\n/);
  const exportData: { [hash: string]: RawOTPStorage } = {};
  let failedCount = 0;
  let succeededCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const item = lines[i].trim();
    if (!item) continue;

    if (/^otpauth-migration:/i.test(item)) {
      const migrationData = getOTPAuthPerLineFromOPTAuthMigration(item);
      if (migrationData.length === 0) {
        failedCount++;
      } else {
        for (const line of migrationData) {
          lines.push(line);
        }
      }
      continue;
    }

    if (!/^otpauth:\/\//i.test(item)) {
      continue;
    }

    const parsed = parseSingleOtpAuthUri(item);
    if (!parsed) {
      failedCount++;
      continue;
    }

    const record = buildEntryRecord(parsed);
    if (!record) {
      failedCount++;
      continue;
    }

    exportData[record.hash] = record;
    succeededCount++;
  }

  return { exportData, failedCount, succeededCount };
}

function parseAegisEntries(
  entries: Array<Record<string, unknown>>
): ParsedImportResult {
  const exportData: { [hash: string]: RawOTPStorage } = {};
  let succeededCount = 0;
  let failedCount = 0;

  for (const entry of entries) {
    const info = (entry.info || {}) as Record<string, unknown>;
    const record = buildEntryRecord({
      issuer: String(entry.issuer || ""),
      account: String(entry.name || ""),
      folder: String(entry.group || ""),
      secret: String(info.secret || ""),
      type: String(entry.type || "totp"),
      period: Number(info.period) || 30,
      digits: Number(info.digits) || 6,
      algorithm: String(info.algo || "SHA1"),
      counter: Number(info.counter) || 0,
    });
    if (record) {
      exportData[record.hash] = record;
      succeededCount++;
    } else {
      failedCount++;
    }
  }

  return {
    format: "aegis",
    formatLabel: "Aegis Authenticator (Android)",
    exportData,
    failedCount,
    succeededCount,
  };
}

function parse2fasServices(
  services: Array<Record<string, unknown>>,
  groups: Array<Record<string, unknown>> = []
): ParsedImportResult {
  const groupMap = new Map<string, string>();
  for (const grp of groups) {
    if (typeof grp.id === "string" && typeof grp.name === "string") {
      groupMap.set(grp.id, grp.name);
    }
  }

  const exportData: { [hash: string]: RawOTPStorage } = {};
  let succeededCount = 0;
  let failedCount = 0;

  for (const svc of services) {
    const otp = (svc.otp || {}) as Record<string, unknown>;
    const groupId = typeof svc.groupId === "string" ? svc.groupId : "";
    const record = buildEntryRecord({
      issuer: String(otp.issuer || svc.name || ""),
      account: String(otp.account || otp.label || ""),
      folder: groupMap.get(groupId) || "",
      secret: String(svc.secret || ""),
      type: String(otp.tokenType || "totp"),
      period: Number(otp.period) || 30,
      digits: Number(otp.digits) || 6,
      algorithm: String(otp.algorithm || "SHA1"),
      counter: Number(otp.counter) || 0,
    });
    if (record) {
      exportData[record.hash] = record;
      succeededCount++;
    } else {
      failedCount++;
    }
  }

  return {
    format: "2fas",
    formatLabel: "2FAS Authenticator",
    exportData,
    failedCount,
    succeededCount,
  };
}

function parseAndOtpEntries(
  items: Array<Record<string, unknown>>
): ParsedImportResult {
  const exportData: { [hash: string]: RawOTPStorage } = {};
  let succeededCount = 0;
  let failedCount = 0;

  const stratumTypeMap: Record<number, string> = {
    1: "hotp",
    2: "totp",
    3: "totp",
    4: "steam",
  };
  const stratumAlgoMap: Record<number, string> = {
    0: "SHA1",
    1: "SHA256",
    2: "SHA512",
  };

  for (const item of items) {
    const tags = Array.isArray(item.tags) ? item.tags : [];
    const folder =
      typeof tags[0] === "string"
        ? tags[0]
        : typeof item.group === "string"
        ? item.group
        : "";

    const rawType = item.type ?? item.Type;
    const mappedType =
      typeof rawType === "number"
        ? stratumTypeMap[rawType] || "totp"
        : String(rawType || "totp");

    const rawAlgo = item.algorithm ?? item.Algorithm;
    const mappedAlgo =
      typeof rawAlgo === "number"
        ? stratumAlgoMap[rawAlgo] || "SHA1"
        : String(rawAlgo || "SHA1");

    const labelStr = String(item.label || item.Username || "");
    let issuer = String(item.issuer || item.Issuer || "");
    let account = labelStr;
    if (!issuer && labelStr.includes(":")) {
      const idx = labelStr.indexOf(":");
      issuer = labelStr.slice(0, idx).trim();
      account = labelStr.slice(idx + 1).trim();
    }

    const record = buildEntryRecord({
      issuer,
      account,
      folder,
      secret: String(item.secret ?? item.Secret ?? ""),
      type: mappedType,
      period: Number(item.period ?? item.Period) || 30,
      digits: Number(item.digits ?? item.Digits) || 6,
      algorithm: mappedAlgo,
      counter: Number(item.counter ?? item.Counter) || 0,
    });
    if (record) {
      exportData[record.hash] = record;
      succeededCount++;
    } else {
      failedCount++;
    }
  }

  return {
    format: "andotp",
    formatLabel: "andOTP / Stratum",
    exportData,
    failedCount,
    succeededCount,
  };
}

export function parseExternalAuthenticatorJson(
  parsedInput: unknown
): ParsedImportResult | null {
  // Root array -> andOTP plain JSON export
  if (Array.isArray(parsedInput)) {
    if (
      parsedInput.length > 0 &&
      typeof parsedInput[0] === "object" &&
      parsedInput[0] !== null &&
      ("secret" in parsedInput[0] || "Secret" in parsedInput[0])
    ) {
      return parseAndOtpEntries(parsedInput as Array<Record<string, unknown>>);
    }
    return null;
  }

  if (!parsedInput || typeof parsedInput !== "object") {
    return null;
  }
  const parsed = parsedInput as Record<string, unknown>;

  // 1. Aegis JSON format: { db: { entries: [...] } }
  if (
    parsed.db &&
    typeof parsed.db === "object" &&
    Array.isArray((parsed.db as { entries?: unknown[] }).entries)
  ) {
    const entries = (parsed.db as { entries: Array<Record<string, unknown>> })
      .entries;
    return parseAegisEntries(entries);
  }

  // 2. 2FAS JSON format: { services: [...] }
  if (Array.isArray(parsed.services)) {
    const groups = Array.isArray(parsed.groups)
      ? (parsed.groups as Array<Record<string, unknown>>)
      : [];
    return parse2fasServices(
      parsed.services as Array<Record<string, unknown>>,
      groups
    );
  }

  // 3. Stratum / modern andOTP object: { Authenticators: [...] }
  if (Array.isArray(parsed.Authenticators)) {
    return parseAndOtpEntries(
      parsed.Authenticators as Array<Record<string, unknown>>
    );
  }

  // 4. FreeOTP / FreeOTP+ JSON: { tokens: [...] }
  if (Array.isArray(parsed.tokens)) {
    const exportData: { [hash: string]: RawOTPStorage } = {};
    let succeededCount = 0;
    let failedCount = 0;

    for (const token of parsed.tokens as Array<Record<string, unknown>>) {
      const converted = createRecordFromByteSecret(
        token.secret,
        String(token.type || "totp")
      );
      const record = buildEntryRecord({
        issuer: String(token.issuerExt || token.issuerInt || token.issuer || ""),
        account: String(token.label || ""),
        secret: converted.secret,
        type: converted.type,
        period: Number(token.period) || 30,
        digits: Number(token.digits) || 6,
        algorithm: String(token.algo || token.algorithm || "SHA1"),
        counter: Number(token.counter) || 0,
      });
      if (record) {
        exportData[record.hash] = record;
        succeededCount++;
      } else {
        failedCount++;
      }
    }

    return {
      format: "freeotp",
      formatLabel: "FreeOTP / FreeOTP+ (Android)",
      exportData,
      failedCount,
      succeededCount,
    };
  }

  // 5. Proton Authenticator JSON: { entries: [{ content: { uri, name } }] }
  if (Array.isArray(parsed.entries)) {
    const maybeProton = parsed.entries as Array<Record<string, unknown>>;
    const hasContentObj = maybeProton.some(
      (e) => e && typeof e.content === "object" && e.content !== null
    );
    if (hasContentObj) {
      const exportData: { [hash: string]: RawOTPStorage } = {};
      let succeededCount = 0;
      let failedCount = 0;

      for (const entry of maybeProton) {
        const content = (entry.content || {}) as Record<string, unknown>;
        const uri = typeof content.uri === "string" ? content.uri.trim() : "";
        if (uri.toLowerCase().startsWith("otpauth://")) {
          const single = parseSingleOtpAuthUri(uri);
          if (single) {
            if (!single.issuer && typeof content.name === "string") {
              single.issuer = content.name;
            }
            const record = buildEntryRecord(single);
            if (record) {
              exportData[record.hash] = record;
              succeededCount++;
              continue;
            }
          }
          failedCount++;
        } else if (typeof content.secret === "string") {
          const record = buildEntryRecord({
            issuer: String(content.name || ""),
            secret: content.secret,
            type: String(content.entry_type || "totp"),
          });
          if (record) {
            exportData[record.hash] = record;
            succeededCount++;
          } else {
            failedCount++;
          }
        }
      }

      return {
        format: "proton",
        formatLabel: "Proton Authenticator",
        exportData,
        failedCount,
        succeededCount,
      };
    }
  }

  // 6. LastPass Authenticator JSON: { accounts: [...] }
  if (Array.isArray(parsed.accounts)) {
    const exportData: { [hash: string]: RawOTPStorage } = {};
    let succeededCount = 0;
    let failedCount = 0;

    for (const acc of parsed.accounts as Array<Record<string, unknown>>) {
      const record = buildEntryRecord({
        issuer: String(acc.issuerName || acc.lmiUserId || ""),
        account: String(acc.userName || ""),
        folder: String(acc.folderName || ""),
        secret: String(acc.secret || ""),
        type: "totp",
        period: Number(acc.timeStep) || 30,
        digits: Number(acc.digits) || 6,
        algorithm: String(acc.algorithm || "SHA1"),
      });
      if (record) {
        exportData[record.hash] = record;
        succeededCount++;
      } else {
        failedCount++;
      }
    }

    return {
      format: "lastpass",
      formatLabel: "LastPass Authenticator",
      exportData,
      failedCount,
      succeededCount,
    };
  }

  // 7. Bitwarden JSON export: { items: [...], folders?: [...] }
  if (Array.isArray(parsed.items)) {
    const folderMap = new Map<string, string>();
    if (Array.isArray(parsed.folders)) {
      for (const f of parsed.folders as Array<Record<string, unknown>>) {
        if (typeof f.id === "string" && typeof f.name === "string") {
          folderMap.set(f.id, f.name);
        }
      }
    }

    const exportData: { [hash: string]: RawOTPStorage } = {};
    let succeededCount = 0;
    let failedCount = 0;

    for (const item of parsed.items as Array<Record<string, unknown>>) {
      const login = item.login as Record<string, unknown> | undefined;
      const totp = login?.totp;
      if (typeof totp !== "string" || !totp.trim()) {
        continue;
      }

      const folderName =
        typeof item.folderId === "string"
          ? folderMap.get(item.folderId) || ""
          : "";

      if (/^otpauth:\/\//i.test(totp.trim())) {
        const res = parseOtpAuthLines(totp.trim());
        for (const [h, rec] of Object.entries(res.exportData)) {
          if (!rec.issuer && typeof item.name === "string") {
            rec.issuer = item.name;
          }
          if (!rec.account && typeof login?.username === "string") {
            rec.account = login.username;
          }
          if (!rec.folder && folderName) {
            rec.folder = folderName;
          }
          exportData[h] = rec;
          succeededCount++;
        }
        failedCount += res.failedCount;
      } else {
        const record = buildEntryRecord({
          issuer: String(item.name || ""),
          account: String(login?.username || ""),
          folder: folderName,
          secret: totp.trim(),
          type: "totp",
        });
        if (record) {
          exportData[record.hash] = record;
          succeededCount++;
        } else {
          failedCount++;
        }
      }
    }
    return {
      format: "bitwarden",
      formatLabel: "Bitwarden Export",
      exportData,
      failedCount,
      succeededCount,
    };
  }

  return null;
}

async function decryptAegisEncryptedJson(
  parsed: Record<string, unknown>,
  passphrase: string
): Promise<ParsedImportResult> {
  const header = (parsed.header || {}) as {
    slots?: Array<Record<string, unknown>>;
    params?: { nonce?: string; tag?: string };
  };
  const dbB64 = parsed.db;
  if (
    typeof dbB64 !== "string" ||
    !Array.isArray(header.slots) ||
    !header.params?.nonce ||
    !header.params?.tag
  ) {
    throw new Error("Malformed Aegis encrypted backup header.");
  }

  let masterKeyBytes: Uint8Array | null = null;
  for (const slot of header.slots) {
    if (Number(slot.type) !== 1) continue;
    const keyParams = slot.key_params as
      | { nonce?: string; tag?: string }
      | undefined;
    if (
      typeof slot.key !== "string" ||
      typeof slot.salt !== "string" ||
      !keyParams?.nonce ||
      !keyParams?.tag
    ) {
      continue;
    }

    const n = Number(slot.n) || 32768;
    const r = Number(slot.r) || 8;
    const p = Number(slot.p) || 1;
    const derivedBytes = await deriveScryptKey(
      passphrase,
      hexToBytes(slot.salt),
      n,
      r,
      p,
      32
    );

    try {
      const slotKey = await crypto.subtle.importKey(
        "raw",
        derivedBytes as BufferSource,
        "AES-GCM",
        false,
        ["decrypt"]
      );
      const cipherBytes = hexToBytes(slot.key);
      const tagBytes = hexToBytes(keyParams.tag);
      const combined = new Uint8Array(cipherBytes.length + tagBytes.length);
      combined.set(cipherBytes, 0);
      combined.set(tagBytes, cipherBytes.length);

      const unwrapped = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: hexToBytes(keyParams.nonce) as BufferSource },
        slotKey,
        combined as BufferSource
      );
      masterKeyBytes = new Uint8Array(unwrapped);
      break;
    } catch {
      // Try next password slot if multiple exist
    }
  }

  if (!masterKeyBytes) {
    throw new Error("WRONG_PASSPHRASE");
  }

  const dbKey = await crypto.subtle.importKey(
    "raw",
    masterKeyBytes as BufferSource,
    "AES-GCM",
    false,
    ["decrypt"]
  );
  const dbCipher = base64ToBytes(dbB64);
  const dbTag = hexToBytes(header.params.tag);
  const dbCombined = new Uint8Array(dbCipher.length + dbTag.length);
  dbCombined.set(dbCipher, 0);
  dbCombined.set(dbTag, dbCipher.length);

  const decryptedDb = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: hexToBytes(header.params.nonce) as BufferSource },
    dbKey,
    dbCombined as BufferSource
  );
  const decodedJson = JSON.parse(new TextDecoder().decode(decryptedDb)) as {
    entries?: Array<Record<string, unknown>>;
  };
  const parsedRes = parseAegisEntries(decodedJson.entries || []);
  return {
    ...parsedRes,
    format: "aegis_encrypted",
    formatLabel: "Aegis Encrypted Backup (Android)",
  };
}

async function decrypt2fasEncryptedJson(
  parsed: Record<string, unknown>,
  passphrase: string
): Promise<ParsedImportResult> {
  const payload = String(parsed.servicesEncrypted || "");
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed 2FAS encrypted payload.");
  }
  const [cipherAndTagB64, saltB64, ivB64] = parts;
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase) as BufferSource,
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  const aesKey = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: base64ToBytes(saltB64) as BufferSource,
      iterations: 10000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  let decryptedBytes: ArrayBuffer;
  try {
    decryptedBytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(ivB64) as BufferSource },
      aesKey,
      base64ToBytes(cipherAndTagB64) as BufferSource
    );
  } catch {
    throw new Error("WRONG_PASSPHRASE");
  }

  const services = JSON.parse(
    new TextDecoder().decode(decryptedBytes)
  ) as Array<Record<string, unknown>>;
  const groups = Array.isArray(parsed.groups)
    ? (parsed.groups as Array<Record<string, unknown>>)
    : [];
  const res = parse2fasServices(services, groups);
  return {
    ...res,
    format: "2fas_encrypted",
    formatLabel: "2FAS Encrypted Backup",
  };
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
      row.push(field);
      if (row.some((c) => c.trim() !== "")) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) {
    rows.push(row);
  }
  return rows;
}

function tryParseCsvImport(rawText: string): ParsedImportResult | null {
  const rows = parseCsvRows(rawText.trim());
  if (rows.length < 2) {
    return null;
  }
  const headers = rows[0].map((h) =>
    h.trim().toLowerCase().replace(/[^a-z0-9]/g, "_")
  );
  const secretIdx = headers.findIndex((h) =>
    ["secret", "totp", "login_totp", "otp", "otpauth", "seed", "key"].includes(h)
  );
  if (secretIdx === -1) {
    return null;
  }

  const issuerIdx = headers.findIndex((h) =>
    ["issuer", "name", "service", "title", "site"].includes(h)
  );
  const accountIdx = headers.findIndex((h) =>
    ["account", "username", "login_username", "user", "label", "email"].includes(
      h
    )
  );
  const folderIdx = headers.findIndex((h) =>
    ["folder", "group", "category"].includes(h)
  );
  const typeIdx = headers.findIndex((h) => ["type", "otp_type"].includes(h));
  const digitsIdx = headers.findIndex((h) => h === "digits");
  const periodIdx = headers.findIndex((h) => h === "period" || h === "interval");
  const algoIdx = headers.findIndex((h) => h === "algorithm" || h === "algo");

  const exportData: { [hash: string]: RawOTPStorage } = {};
  let succeededCount = 0;
  let failedCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const cell = (idx: number) => (idx >= 0 && idx < r.length ? r[idx].trim() : "");
    const rawSecret = cell(secretIdx);
    if (!rawSecret) continue;

    if (/^otpauth:\/\//i.test(rawSecret)) {
      const uriParsed = parseSingleOtpAuthUri(rawSecret);
      if (uriParsed) {
        if (!uriParsed.issuer && issuerIdx !== -1) uriParsed.issuer = cell(issuerIdx);
        if (!uriParsed.account && accountIdx !== -1) uriParsed.account = cell(accountIdx);
        if (!uriParsed.folder && folderIdx !== -1) uriParsed.folder = cell(folderIdx);
        const rec = buildEntryRecord(uriParsed);
        if (rec) {
          exportData[rec.hash] = rec;
          succeededCount++;
          continue;
        }
      }
      failedCount++;
      continue;
    }

    const rec = buildEntryRecord({
      issuer: cell(issuerIdx),
      account: cell(accountIdx),
      folder: cell(folderIdx),
      secret: rawSecret,
      type: cell(typeIdx) || "totp",
      digits: digitsIdx !== -1 ? Number(cell(digitsIdx)) || 6 : 6,
      period: periodIdx !== -1 ? Number(cell(periodIdx)) || 30 : 30,
      algorithm: algoIdx !== -1 ? cell(algoIdx) || "SHA1" : "SHA1",
    });
    if (rec) {
      exportData[rec.hash] = rec;
      succeededCount++;
    } else {
      failedCount++;
    }
  }

  if (succeededCount === 0 && failedCount === 0) {
    return null;
  }

  return {
    format: "csv",
    formatLabel: "CSV Export",
    exportData,
    failedCount,
    succeededCount,
  };
}

function isLikelyBinaryContent(text: string): boolean {
  if (!text) return false;
  if (text.startsWith("PK\u0003\u0004")) return true;
  let controlCount = 0;
  const sampleLen = Math.min(text.length, 512);
  for (let i = 0; i < sampleLen; i++) {
    const code = text.charCodeAt(i);
    if (code === 0 || code === 65533) {
      controlCount++;
    }
  }
  return controlCount > 4;
}

export async function parseAnyBackupContent(
  rawText: string,
  passphrase?: string
): Promise<ImportAnalysis> {
  const trimmed = (rawText || "").trim();
  if (!trimmed) {
    return {
      status: "empty",
      format: "unknown",
      formatLabel: "Empty File",
      exportData: {},
      failedCount: 0,
      succeededCount: 0,
      errorMessage: "The selected file or text is empty.",
    };
  }

  if (trimmed.includes("-----BEGIN PGP MESSAGE-----")) {
    return {
      status: "unsupported_binary",
      format: "proton",
      formatLabel: "PGP Encrypted File",
      exportData: {},
      failedCount: 0,
      succeededCount: 0,
      errorMessage:
        "PGP-encrypted backups (such as Proton PGP exports) cannot be decrypted here. Export an unencrypted JSON or password-protected Aegis/2FAS/myAuth backup instead.",
    };
  }

  if (isLikelyBinaryContent(rawText)) {
    return {
      status: "unsupported_binary",
      format: "unknown",
      formatLabel: "Binary / Compressed File",
      exportData: {},
      failedCount: 0,
      succeededCount: 0,
      errorMessage:
        "This appears to be a binary or ZIP/AES archive (such as legacy andOTP .json.aes). Extract or export as JSON, .2fas, CSV, or otpauth:// text.",
    };
  }

  // Try JSON formats first
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;

      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed)
      ) {
        const obj = parsed as Record<string, unknown>;

        // Encrypted Bitwarden JSON check
        if (obj.encrypted === true && typeof obj.encKeyValidation_DO_NOT_EDIT === "string") {
          return {
            status: "unsupported_binary",
            format: "bitwarden",
            formatLabel: "Bitwarden Encrypted JSON",
            exportData: {},
            failedCount: 0,
            succeededCount: 0,
            errorMessage:
              "Encrypted Bitwarden JSON cannot be unlocked offline. Export Unencrypted .json or .csv from Bitwarden Vault and re-import.",
          };
        }

        // Aegis Encrypted JSON
        if (
          typeof obj.db === "string" &&
          obj.header &&
          typeof obj.header === "object"
        ) {
          if (!passphrase) {
            return {
              status: "needs_passphrase",
              format: "aegis_encrypted",
              formatLabel: "Aegis Encrypted Backup (Android)",
              exportData: {},
              failedCount: 0,
              succeededCount: 0,
            };
          }
          try {
            const res = await decryptAegisEncryptedJson(obj, passphrase);
            return {
              status: "ready",
              format: res.format,
              formatLabel: res.formatLabel || "Aegis Encrypted Backup (Android)",
              exportData: res.exportData,
              failedCount: res.failedCount,
              succeededCount: res.succeededCount,
            };
          } catch (err) {
            if (err instanceof Error && err.message === "WRONG_PASSPHRASE") {
              return {
                status: "wrong_passphrase",
                format: "aegis_encrypted",
                formatLabel: "Aegis Encrypted Backup (Android)",
                exportData: {},
                failedCount: 0,
                succeededCount: 0,
                errorMessage: "Incorrect Aegis backup password. Please try again.",
              };
            }
            return {
              status: "error",
              format: "aegis_encrypted",
              formatLabel: "Aegis Encrypted Backup (Android)",
              exportData: {},
              failedCount: 0,
              succeededCount: 0,
              errorMessage:
                err instanceof Error ? err.message : "Failed to decrypt Aegis backup.",
            };
          }
        }

        // 2FAS Encrypted JSON
        if (
          typeof obj.servicesEncrypted === "string" &&
          !Array.isArray(obj.services)
        ) {
          if (!passphrase) {
            return {
              status: "needs_passphrase",
              format: "2fas_encrypted",
              formatLabel: "2FAS Encrypted Backup",
              exportData: {},
              failedCount: 0,
              succeededCount: 0,
            };
          }
          try {
            const res = await decrypt2fasEncryptedJson(obj, passphrase);
            return {
              status: "ready",
              format: res.format,
              formatLabel: res.formatLabel || "2FAS Encrypted Backup",
              exportData: res.exportData,
              failedCount: res.failedCount,
              succeededCount: res.succeededCount,
            };
          } catch (err) {
            if (err instanceof Error && err.message === "WRONG_PASSPHRASE") {
              return {
                status: "wrong_passphrase",
                format: "2fas_encrypted",
                formatLabel: "2FAS Encrypted Backup",
                exportData: {},
                failedCount: 0,
                succeededCount: 0,
                errorMessage: "Incorrect 2FAS backup password. Please try again.",
              };
            }
            return {
              status: "error",
              format: "2fas_encrypted",
              formatLabel: "2FAS Encrypted Backup",
              exportData: {},
              failedCount: 0,
              succeededCount: 0,
              errorMessage:
                err instanceof Error ? err.message : "Failed to decrypt 2FAS backup.",
            };
          }
        }
      }

      // External plain JSON formats (Aegis, 2FAS, andOTP, FreeOTP+, Proton, LastPass, Bitwarden)
      const extResult = parseExternalAuthenticatorJson(parsed);
      if (extResult) {
        return {
          status: extResult.succeededCount > 0 ? "ready" : "error",
          format: extResult.format,
          formatLabel: extResult.formatLabel || "Authenticator JSON",
          exportData: extResult.exportData,
          failedCount: extResult.failedCount,
          succeededCount: extResult.succeededCount,
          errorMessage:
            extResult.succeededCount === 0
              ? `Detected ${extResult.formatLabel}, but no valid OTP entries were found inside.`
              : undefined,
        };
      }

      // Native myAuth / Authenticator JSON (plain or legacy encrypted)
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const mapObj = { ...(parsed as Record<string, unknown>) };
        let encKey: { enc: string } | null = null;
        if (mapObj.key && typeof mapObj.key === "object") {
          encKey = mapObj.key as { enc: string };
          delete mapObj.key;
        } else if (typeof mapObj.enc === "string" && typeof mapObj.hash === "string") {
          encKey = { enc: mapObj.enc };
          delete mapObj.enc;
          delete mapObj.hash;
        }

        const plainEntries: { [hash: string]: RawOTPStorage } = {};
        let hasEncryptedEntries = false;
        let plainCount = 0;

        for (const [k, v] of Object.entries(mapObj)) {
          if (!v || typeof v !== "object") continue;
          const rec = v as Record<string, unknown>;
          if (rec.dataType === "Key" || rec.dataType === "MyAuthVaultEntry") continue;
          if (rec.keyId || rec.encrypted || rec.dataType === "EncOTPStorage") {
            hasEncryptedEntries = true;
          } else if (typeof rec.secret === "string") {
            plainEntries[k] = rec as unknown as RawOTPStorage;
            plainCount++;
          }
        }

        if (hasEncryptedEntries) {
          return {
            status: "needs_passphrase",
            format: "myauth_encrypted",
            formatLabel: "myAuth Encrypted Backup",
            exportData: {},
            legacyEncryptedData: mapObj,
            legacyEncKey: encKey,
            failedCount: 0,
            succeededCount: 0,
          };
        }

        if (plainCount > 0) {
          return {
            status: "ready",
            format: "myauth",
            formatLabel: "myAuth JSON Backup",
            exportData: plainEntries,
            failedCount: 0,
            succeededCount: plainCount,
          };
        }
      }
    } catch {
      return {
        status: "error",
        format: "unknown",
        formatLabel: "Invalid JSON",
        exportData: {},
        failedCount: 0,
        succeededCount: 0,
        errorMessage: "Could not parse JSON file — the file appears malformed or truncated.",
      };
    }
  }

  // Try otpauth:// or otpauth-migration:// lines
  if (/otpauth(?:-migration)?:\/\//i.test(trimmed)) {
    const uriRes = parseOtpAuthLines(trimmed);
    const hasMigration = /otpauth-migration:\/\//i.test(trimmed);
    if (uriRes.succeededCount > 0) {
      return {
        status: "ready",
        format: "otpauth",
        formatLabel: hasMigration
          ? "Google Authenticator Migration"
          : "otpauth:// URI List",
        exportData: uriRes.exportData,
        failedCount: uriRes.failedCount,
        succeededCount: uriRes.succeededCount,
      };
    }
  }

  // Try CSV format (Bitwarden CSV / 1Password / Generic)
  const csvRes = tryParseCsvImport(trimmed);
  if (csvRes) {
    return {
      status: csvRes.succeededCount > 0 ? "ready" : "error",
      format: "csv",
      formatLabel: csvRes.formatLabel || "CSV Export",
      exportData: csvRes.exportData,
      failedCount: csvRes.failedCount,
      succeededCount: csvRes.succeededCount,
      errorMessage:
        csvRes.succeededCount === 0
          ? "CSV headers detected, but no valid secret/TOTP values were found."
          : undefined,
    };
  }

  return {
    status: "error",
    format: "unknown",
    formatLabel: "Unrecognized Format",
    exportData: {},
    failedCount: 0,
    succeededCount: 0,
    errorMessage:
      "Unsupported backup format. Export JSON, .2fas, CSV, QR screenshots, or otpauth:// links from your authenticator app.",
  };
}

export function dedupeImportEntries(
  incoming: { [hash: string]: RawOTPStorage },
  existingEntries: Array<{ secret?: string | null; issuer?: string; account?: string }>
): {
  unique: { [hash: string]: RawOTPStorage };
  duplicateCount: number;
} {
  const normalizeKeySecret = (s: string) =>
    normalizeSecret(s).replace(/=+$/g, "");

  const seenFingerprints = new Set<string>();
  for (const existing of existingEntries) {
    if (!existing.secret) continue;
    seenFingerprints.add(
      `${normalizeKeySecret(existing.secret)}::${(existing.issuer || "").trim().toLowerCase()}`
    );
    seenFingerprints.add(normalizeKeySecret(existing.secret));
  }

  const unique: { [hash: string]: RawOTPStorage } = {};
  let duplicateCount = 0;

  for (const [hash, entry] of Object.entries(incoming)) {
    const cleanSecret = normalizeKeySecret(entry.secret || "");
    if (!cleanSecret) continue;
    const fp = `${cleanSecret}::${(entry.issuer || "").trim().toLowerCase()}`;
    if (seenFingerprints.has(cleanSecret) || seenFingerprints.has(fp)) {
      duplicateCount++;
      continue;
    }
    seenFingerprints.add(cleanSecret);
    seenFingerprints.add(fp);
    unique[hash] = entry;
  }

  return { unique, duplicateCount };
}
