import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { getOTPAuthPerLineFromOPTAuthMigration } from "../src/models/migration";
import {
  dedupeImportEntries,
  parseAnyBackupContent,
  parseSingleOtpAuthUri,
} from "../src/models/importers";

function ensureWebCrypto() {
  if (!globalThis.crypto) {
    (globalThis as Record<string, unknown>).crypto = crypto.webcrypto;
  }
}

function encodeVarint(n: number): number[] {
  const out: number[] = [];
  let v = n >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

function encodeLengthField(fieldNum: number, bytes: Uint8Array): number[] {
  const tag = encodeVarint((fieldNum << 3) | 2);
  const len = encodeVarint(bytes.length);
  return [...tag, ...len, ...Array.from(bytes)];
}

function encodeVarintField(fieldNum: number, val: number): number[] {
  return [...encodeVarint((fieldNum << 3) | 0), ...encodeVarint(val)];
}

test("Google Authenticator Protobuf decoder handles >127-byte varints, UTF-8, HOTP, URL-safe base64, and bad URIs", async () => {
  ensureWebCrypto();

  const utf8 = new TextEncoder();
  const longIssuer = "München Cloud Identity Platform — " + "X".repeat(100);
  const entry1Bytes = new Uint8Array([
    ...encodeLengthField(1, utf8.encode("12345678901234567890")),
    ...encodeLengthField(2, utf8.encode("josé@café.example")),
    ...encodeLengthField(3, utf8.encode(longIssuer)),
    ...encodeVarintField(4, 2), // SHA256
    ...encodeVarintField(5, 2), // 8 digits
    ...encodeVarintField(6, 2), // TOTP
  ]);
  const entry2Bytes = new Uint8Array([
    ...encodeLengthField(1, Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])),
    ...encodeLengthField(2, utf8.encode("hardware-token")),
    ...encodeLengthField(3, utf8.encode("VPN")),
    ...encodeVarintField(4, 1), // SHA1
    ...encodeVarintField(5, 1), // 6 digits
    ...encodeVarintField(6, 1), // HOTP
    ...encodeVarintField(7, 42), // counter = 42
  ]);

  const payload = new Uint8Array([
    ...encodeLengthField(1, entry1Bytes),
    ...encodeLengthField(1, entry2Bytes),
  ]);

  const urlSafeB64 = Buffer.from(payload)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  const uri = `otpauth-migration://offline?data=${urlSafeB64}`;

  const uris = getOTPAuthPerLineFromOPTAuthMigration(uri);
  assert.equal(uris.length, 2);
  assert.ok(uris[0].startsWith("otpauth://totp/"));
  assert.ok(uris[1].startsWith("otpauth://hotp/"));

  const analysis = await parseAnyBackupContent(uri);
  assert.equal(analysis.status, "ready");
  assert.equal(analysis.formatLabel, "Google Authenticator Migration");
  const list = Object.values(analysis.exportData);
  assert.equal(list.length, 2);
  assert.equal(list[0].issuer, longIssuer);
  assert.equal(list[0].account, "josé@café.example");
  assert.equal(list[0].algorithm, "SHA256");
  assert.equal(list[0].digits, 8);
  assert.equal(list[1].type, "hotp");
  assert.equal(list[1].counter, 42);

  // Corrupted/malformed migration URI never throws
  assert.deepEqual(
    getOTPAuthPerLineFromOPTAuthMigration("otpauth-migration://offline?data=!!!not_b64"),
    []
  );
  const badAnalysis = await parseAnyBackupContent("otpauth-migration://offline?data=!!!");
  assert.equal(badAnalysis.status, "error");
});

test("Aegis Android Encrypted JSON round-trip decryption (scrypt + AES-256-GCM)", async () => {
  ensureWebCrypto();

  const password = "AegisStrongBackupPassword!2026";
  const salt = crypto.randomBytes(32);
  const n = 1024;
  const r = 8;
  const p = 1;
  const slotDerivedKey = crypto.scryptSync(password.normalize("NFKC"), salt, 32, {
    N: n,
    r,
    p,
  });

  const masterKey = crypto.randomBytes(32);
  const slotNonce = crypto.randomBytes(12);
  const slotCipher = crypto.createCipheriv("aes-256-gcm", slotDerivedKey, slotNonce);
  const encryptedMasterKey = Buffer.concat([
    slotCipher.update(masterKey),
    slotCipher.final(),
  ]);
  const slotTag = slotCipher.getAuthTag();

  const plainDb = JSON.stringify({
    entries: [
      {
        type: "totp",
        name: "android@pixel.dev",
        issuer: "GitHub",
        group: "Work",
        info: { secret: "JBSWY3DPEHPK3PXP", algo: "SHA1", digits: 6, period: 30 },
      },
      {
        type: "steam",
        name: "steam_user",
        issuer: "Steam",
        group: "Gaming",
        info: { secret: "NB2W45DFOIZA====", algo: "SHA1", digits: 5, period: 30 },
      },
    ],
  });

  const dbNonce = crypto.randomBytes(12);
  const dbCipher = crypto.createCipheriv("aes-256-gcm", masterKey, dbNonce);
  const encryptedDb = Buffer.concat([
    dbCipher.update(Buffer.from(plainDb, "utf8")),
    dbCipher.final(),
  ]);
  const dbTag = dbCipher.getAuthTag();

  const aegisFile = JSON.stringify({
    version: 1,
    header: {
      slots: [
        {
          type: 1,
          uuid: crypto.randomUUID(),
          key: encryptedMasterKey.toString("hex"),
          key_params: {
            nonce: slotNonce.toString("hex"),
            tag: slotTag.toString("hex"),
          },
          n,
          r,
          p,
          salt: salt.toString("hex"),
        },
      ],
      params: {
        nonce: dbNonce.toString("hex"),
        tag: dbTag.toString("hex"),
      },
    },
    db: encryptedDb.toString("base64"),
  });

  const promptNeeded = await parseAnyBackupContent(aegisFile);
  assert.equal(promptNeeded.status, "needs_passphrase");
  assert.equal(promptNeeded.format, "aegis_encrypted");

  const wrongPwd = await parseAnyBackupContent(aegisFile, "WrongPass123");
  assert.equal(wrongPwd.status, "wrong_passphrase");
  assert.match(wrongPwd.errorMessage || "", /Incorrect Aegis/i);

  const decrypted = await parseAnyBackupContent(aegisFile, password);
  assert.equal(decrypted.status, "ready");
  assert.equal(decrypted.format, "aegis_encrypted");
  const entries = Object.values(decrypted.exportData);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].issuer, "GitHub");
  assert.equal(entries[0].folder, "Work");
  assert.equal(entries[1].type, "steam");
  assert.equal(entries[1].digits, 5);
  assert.equal(entries[1].folder, "Gaming");
});

test("2FAS Encrypted .2fas backup round-trip decryption (PBKDF2-SHA256 + AES-256-GCM)", async () => {
  ensureWebCrypto();

  const password = "2FASBackupPass!42";
  const salt = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(password, salt, 10000, 32, "sha256");

  const servicesJson = JSON.stringify([
    {
      name: "AWS SSO",
      secret: "MFRGGZDFMZTWQ2LK",
      groupId: "grp-cloud",
      otp: { account: "admin@aws", tokenType: "TOTP", digits: 6, period: 30, algorithm: "SHA256" },
    },
  ]);

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(servicesJson, "utf8")),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const twofasEncryptedFile = JSON.stringify({
    schemaVersion: 4,
    groups: [{ id: "grp-cloud", name: "CloudOps" }],
    servicesEncrypted: `${ciphertext.toString("base64")}:${salt.toString("base64")}:${iv.toString("base64")}`,
  });

  const needPwd = await parseAnyBackupContent(twofasEncryptedFile);
  assert.equal(needPwd.status, "needs_passphrase");
  assert.equal(needPwd.format, "2fas_encrypted");

  const wrong = await parseAnyBackupContent(twofasEncryptedFile, "BadPassword");
  assert.equal(wrong.status, "wrong_passphrase");

  const ok = await parseAnyBackupContent(twofasEncryptedFile, password);
  assert.equal(ok.status, "ready");
  assert.equal(ok.format, "2fas_encrypted");
  const list = Object.values(ok.exportData);
  assert.equal(list.length, 1);
  assert.equal(list[0].issuer, "AWS SSO");
  assert.equal(list[0].folder, "CloudOps");
  assert.equal(list[0].algorithm, "SHA256");
});

test("Cross-platform Android/Desktop formats (andOTP, Stratum, FreeOTP+, Proton, LastPass, CSV) & error cases", async () => {
  ensureWebCrypto();

  // andOTP array
  const andOtp = await parseAnyBackupContent(
    JSON.stringify([
      {
        secret: "JBSWY3DPEHPK3PXP",
        issuer: "DigitalOcean",
        label: "infra@do",
        digits: 6,
        type: "TOTP",
        algorithm: "SHA1",
        period: 30,
        tags: ["Servers"],
      },
    ])
  );
  assert.equal(andOtp.format, "andotp");
  assert.equal(Object.values(andOtp.exportData)[0].folder, "Servers");

  // FreeOTP+ signed int8 byte secret array
  const rawBytes = Buffer.from("HelloWorldSecret", "ascii");
  const signedBytes = Array.from(rawBytes).map((b) => (b > 127 ? b - 256 : b));
  const freeOtp = await parseAnyBackupContent(
    JSON.stringify({
      tokens: [
        {
          algo: "SHA1",
          counter: 0,
          digits: 6,
          issuerExt: "FreeOTPTest",
          label: "user@freeotp",
          period: 30,
          secret: signedBytes,
          type: "TOTP",
        },
      ],
    })
  );
  assert.equal(freeOtp.format, "freeotp");
  assert.equal(freeOtp.succeededCount, 1);
  assert.match(Object.values(freeOtp.exportData)[0].secret, /^[A-Z2-7]+=*$/);

  // Proton Authenticator JSON
  const proton = await parseAnyBackupContent(
    JSON.stringify({
      version: 1,
      entries: [
        {
          content: {
            name: "Proton Mail",
            uri: "otpauth://totp/alice@proton.me?secret=JBSWY3DPEHPK3PXP&issuer=Proton&digits=6&period=30",
            entry_type: "Totp",
          },
        },
      ],
    })
  );
  assert.equal(proton.format, "proton");
  assert.equal(Object.values(proton.exportData)[0].issuer, "Proton");

  // LastPass Authenticator JSON
  const lastpass = await parseAnyBackupContent(
    JSON.stringify({
      accounts: [
        {
          issuerName: "Stripe",
          userName: "finance@corp",
          secret: "NB2W45DFOIZA====",
          timeStep: 30,
          digits: 6,
        },
      ],
    })
  );
  assert.equal(lastpass.format, "lastpass");
  assert.equal(lastpass.succeededCount, 1);

  // Quoted CSV (Bitwarden / generic)
  const csv = [
    'folder,name,login_username,login_totp',
    '"Finance, Payroll","Gusto Payroll",payroll@corp.io,"otpauth://totp/Gusto:payroll@corp.io?secret=JBSWY3DPEHPK3PXP&issuer=Gusto"',
    'Personal,Reddit,u_alex,MFRGGZDFMZTWQ2LK',
  ].join("\n");
  const csvRes = await parseAnyBackupContent(csv);
  assert.equal(csvRes.format, "csv");
  assert.equal(csvRes.succeededCount, 2);
  assert.equal(Object.values(csvRes.exportData)[0].folder, "Finance, Payroll");

  // Encrypted Bitwarden, PGP, Binary, Empty, Invalid JSON error checks
  const bwEnc = await parseAnyBackupContent(
    JSON.stringify({ encrypted: true, encKeyValidation_DO_NOT_EDIT: "xyz", items: [] })
  );
  assert.equal(bwEnc.status, "unsupported_binary");
  assert.match(bwEnc.errorMessage || "", /Unencrypted/i);

  const pgpRes = await parseAnyBackupContent("-----BEGIN PGP MESSAGE-----\nabc\n-----END PGP MESSAGE-----");
  assert.equal(pgpRes.status, "unsupported_binary");

  const binaryRes = await parseAnyBackupContent("PK\u0003\u0004\u0000\u0000\u0000binary");
  assert.equal(binaryRes.status, "unsupported_binary");

  const emptyRes = await parseAnyBackupContent("   ");
  assert.equal(emptyRes.status, "empty");

  const badJsonRes = await parseAnyBackupContent("{ invalid json ");
  assert.equal(badJsonRes.status, "error");
});

test("Duplicate detection & single otpauth:// URI parsing for manual add", () => {
  ensureWebCrypto();

  const parsedUri = parseSingleOtpAuthUri(
    "otpauth://totp/GitHub:alice%40corp.com?secret=jbsw-y3dp-ehpk-3pxp&issuer=GitHub&algorithm=SHA256&digits=8&period=60&folder=DevOps"
  );
  assert.ok(parsedUri);
  assert.equal(parsedUri.issuer, "GitHub");
  assert.equal(parsedUri.account, "alice@corp.com");
  assert.equal(parsedUri.secret, "JBSWY3DPEHPK3PXP");
  assert.equal(parsedUri.digits, 8);
  assert.equal(parsedUri.period, 60);
  assert.equal(parsedUri.algorithm, "SHA256");
  assert.equal(parsedUri.folder, "DevOps");

  const steamUri = parseSingleOtpAuthUri(
    "otpauth://totp/Steam:gamer?secret=NB2W45DFOIZA====&encoder=steam"
  );
  assert.equal(steamUri?.type, "steam");
  assert.equal(steamUri?.digits, 5);

  const incoming: { [hash: string]: RawOTPStorage } = {
    h1: {
      hash: "h1",
      issuer: "GitHub",
      account: "alice",
      secret: "JBSWY3DPEHPK3PXP",
      type: "totp",
      encrypted: false,
      index: 0,
      counter: 0,
      pinned: false,
    },
    h2: {
      hash: "h2",
      issuer: "AWS",
      account: "ops",
      secret: "NB2W45DFOIZA====",
      type: "totp",
      encrypted: false,
      index: 1,
      counter: 0,
      pinned: false,
    },
  };

  const deduped = dedupeImportEntries(incoming, [
    { issuer: "GitHub", secret: "jbswy3dpehpk3pxp" },
  ]);
  assert.equal(deduped.duplicateCount, 1);
  assert.equal(Object.keys(deduped.unique).length, 1);
  assert.equal(deduped.unique.h2.issuer, "AWS");
});
