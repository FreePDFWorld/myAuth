export const DEFAULT_KDF_ITERATIONS = 310000;

const RECOVERY_KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function getSubtle(): SubtleCrypto {
  if (typeof globalThis !== "undefined" && globalThis.crypto?.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error("WebCrypto SubtleCrypto is unavailable in this environment.");
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export function generateSaltBase64(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64(bytes);
}

export function normalizeRecoveryKey(raw: string): string {
  return (raw || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

export function generateRecoveryKey(): string {
  // 24 characters from 32-char unambiguous alphabet = 120 bits of entropy
  const chars: string[] = [];
  const random = new Uint8Array(24);
  globalThis.crypto.getRandomValues(random);
  for (let i = 0; i < 24; i++) {
    chars.push(RECOVERY_KEY_ALPHABET[random[i] & 31]);
  }
  return chars.join("").match(/.{1,4}/g)!.join("-");
}

async function deriveAesGcmKey(
  secret: string,
  kdfSalt: string,
  hkdfInfo: string,
  iterations = DEFAULT_KDF_ITERATIONS
): Promise<{
  key: CryptoKey;
  jwk: JsonWebKey;
}> {
  const subtle = getSubtle();
  const encoder = new TextEncoder();

  let saltBytes: Uint8Array;
  try {
    saltBytes = base64ToBytes(kdfSalt);
  } catch {
    saltBytes = encoder.encode(kdfSalt);
  }

  const passwordKey = await subtle.importKey(
    "raw",
    encoder.encode(secret),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const masterBits = await subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: toArrayBuffer(saltBytes),
      iterations,
    },
    passwordKey,
    256
  );

  const masterHkdfKey = await subtle.importKey(
    "raw",
    masterBits,
    "HKDF",
    false,
    ["deriveKey"]
  );

  const key = await subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new ArrayBuffer(0),
      info: toArrayBuffer(encoder.encode(hkdfInfo)),
    },
    masterHkdfKey,
    {
      name: "AES-GCM",
      length: 256,
    },
    true,
    ["encrypt", "decrypt"]
  );

  const jwk = await subtle.exportKey("jwk", key);

  return { key, jwk };
}

export async function deriveAccountKeys(
  password: string,
  kdfSalt: string,
  iterations = DEFAULT_KDF_ITERATIONS
): Promise<{
  vaultKey: CryptoKey;
  vaultKeyJwk: JsonWebKey;
}> {
  const { key, jwk } = await deriveAesGcmKey(
    password,
    kdfSalt,
    "myauth-vault-aes-gcm-v1",
    iterations
  );
  return { vaultKey: key, vaultKeyJwk: jwk };
}

export async function derivePassphraseWrapKey(
  passphrase: string,
  kdfSalt: string,
  iterations = DEFAULT_KDF_ITERATIONS
): Promise<CryptoKey> {
  const { key } = await deriveAesGcmKey(
    passphrase,
    kdfSalt,
    "myauth-passphrase-wrap-v1",
    iterations
  );
  return key;
}

export async function deriveRecoveryWrapKey(
  recoveryKey: string,
  recoverySalt: string,
  iterations = DEFAULT_KDF_ITERATIONS
): Promise<CryptoKey> {
  const { key } = await deriveAesGcmKey(
    normalizeRecoveryKey(recoveryKey),
    recoverySalt,
    "myauth-recovery-wrap-v1",
    iterations
  );
  return key;
}

export async function generateMasterVaultKey(): Promise<{
  vaultKey: CryptoKey;
  vaultKeyJwk: JsonWebKey;
}> {
  const subtle = getSubtle();
  const vaultKey = (await subtle.generateKey(
    {
      name: "AES-GCM",
      length: 256,
    },
    true,
    ["encrypt", "decrypt"]
  )) as CryptoKey;
  const vaultKeyJwk = await subtle.exportKey("jwk", vaultKey);
  return { vaultKey, vaultKeyJwk };
}

export async function wrapVaultKeyJwk(
  wrappingKey: CryptoKey,
  vaultKeyJwk: JsonWebKey
): Promise<{ ciphertext: string; iv: string }> {
  return encryptVaultPayload(wrappingKey, vaultKeyJwk);
}

export async function unwrapVaultKeyJwk(
  wrappingKey: CryptoKey,
  wrapped: { ciphertext: string; iv: string }
): Promise<{ vaultKey: CryptoKey; vaultKeyJwk: JsonWebKey }> {
  const vaultKeyJwk = await decryptVaultPayload<JsonWebKey>(
    wrappingKey,
    wrapped.ciphertext,
    wrapped.iv
  );
  const vaultKey = await importVaultKey(vaultKeyJwk);
  return { vaultKey, vaultKeyJwk };
}

export async function importVaultKey(jwk: JsonWebKey): Promise<CryptoKey> {
  const subtle = getSubtle();
  return subtle.importKey(
    "jwk",
    jwk,
    {
      name: "AES-GCM",
      length: 256,
    },
    true,
    ["encrypt", "decrypt"]
  );
}

export async function encryptVaultPayload(
  vaultKey: CryptoKey,
  data: unknown
): Promise<{ ciphertext: string; iv: string }> {
  const subtle = getSubtle();
  const encoder = new TextEncoder();
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);

  const plaintext = encoder.encode(JSON.stringify(data));
  const encrypted = await subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
    },
    vaultKey,
    toArrayBuffer(plaintext)
  );

  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptVaultPayload<T>(
  vaultKey: CryptoKey,
  ciphertext: string,
  iv: string
): Promise<T> {
  const subtle = getSubtle();
  const decoder = new TextDecoder();
  const decrypted = await subtle.decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(base64ToBytes(iv)),
    },
    vaultKey,
    toArrayBuffer(base64ToBytes(ciphertext))
  );

  return JSON.parse(decoder.decode(decrypted)) as T;
}
