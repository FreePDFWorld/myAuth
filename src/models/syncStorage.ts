import { importVaultKey } from "./vaultCrypto";

export const MYAUTH_ACCOUNT_KEY = "myauthAccount";
export const MYAUTH_SESSION_VAULT_KEY = "myauthSessionVaultKey";
export const MYAUTH_SYNC_META_KEY = "myauthSyncMeta";
export const MYAUTH_USAGE_STATS_KEY = "myauthUsageStats";
export const MYAUTH_LOCAL_RECOVERY_KEY = "myauthLocalRecovery";
export const SESSION_VAULT_JWK_KEY = "cachedVaultKeyJwk";

export const RESERVED_STORAGE_KEYS = new Set<string>([
  "key",
  "LocalStorage",
  "UserSettings",
  MYAUTH_ACCOUNT_KEY,
  MYAUTH_SESSION_VAULT_KEY,
  MYAUTH_SYNC_META_KEY,
  MYAUTH_USAGE_STATS_KEY,
  MYAUTH_LOCAL_RECOVERY_KEY,
  "myauthPendingRecoveryKit",
]);

export type SyncProviderType = "google_drive";
export type GoogleAuthMethod = "getAuthToken" | "webAuthFlow";

export type SyncStatus =
  | "local"
  | "synced"
  | "syncing"
  | "offline"
  | "error"
  | "session_expired"
  | "locked";

export interface WrappedKeyBlob {
  ciphertext: string;
  iv: string;
}

export interface LocalRecoveryData {
  keyId: string;
  salt: string;
  iterations: number;
  wrapped: WrappedKeyBlob;
}

export interface AccountSessionData {
  provider: SyncProviderType;
  authMethod?: GoogleAuthMethod;
  driveFileId?: string;
  user: SyncUserProfile;
  accessToken: string;
  tokenExpiresAt?: number;
  lastSyncRevision: number;
  lastSyncAt: number;
  sessionExpired?: boolean;
  locked?: boolean;
  vaultCheckCiphertext?: string;
  vaultCheckIv?: string;
  recoverySalt?: string;
  wrappedByPassphrase?: WrappedKeyBlob;
  wrappedByRecovery?: WrappedKeyBlob;
  vaultHeaderDirty?: boolean;
  lastError?: string;
}

export interface SyncEntryMeta {
  updatedAt: number;
  dirty: boolean;
  deleted?: boolean;
  deletedAt?: number | null;
}

export type SyncMetaMap = Record<string, SyncEntryMeta>;
export type UsageStatsMap = Record<string, number>;

export async function getAccountSession(): Promise<AccountSessionData | null> {
  const data = await chrome.storage.local.get(MYAUTH_ACCOUNT_KEY);
  const account = data?.[MYAUTH_ACCOUNT_KEY] as
    | (AccountSessionData & { provider?: string })
    | undefined;
  if (!account || !account.user) {
    return null;
  }
  if (account.provider && account.provider !== "google_drive") {
    return null;
  }
  account.provider = "google_drive";
  return account;
}

export async function saveAccountSession(
  account: AccountSessionData
): Promise<void> {
  await chrome.storage.local.set({ [MYAUTH_ACCOUNT_KEY]: account });
}

export async function clearAccountSession(
  options: { keepUsageStats?: boolean } = {}
): Promise<void> {
  const localKeys = [
    MYAUTH_ACCOUNT_KEY,
    MYAUTH_SESSION_VAULT_KEY,
    MYAUTH_SYNC_META_KEY,
  ];
  if (!options.keepUsageStats) {
    localKeys.push(MYAUTH_USAGE_STATS_KEY);
  }
  await chrome.storage.local.remove(localKeys);
  if (chrome.storage.session) {
    await chrome.storage.session.remove([
      SESSION_VAULT_JWK_KEY,
      "cachedPassphrase",
      "cachedKeyId",
    ]);
  }
}

export async function getActiveVaultKeyJwk(): Promise<JsonWebKey | null> {
  const account = await getAccountSession();
  if (!account || account.locked) {
    return null;
  }

  let jwk: JsonWebKey | undefined;

  if (chrome.storage.session) {
    const sessionData = await chrome.storage.session.get(SESSION_VAULT_JWK_KEY);
    jwk = sessionData?.[SESSION_VAULT_JWK_KEY] as JsonWebKey | undefined;
  }

  if (!jwk) {
    const localData = await chrome.storage.local.get(MYAUTH_SESSION_VAULT_KEY);
    jwk = localData?.[MYAUTH_SESSION_VAULT_KEY] as JsonWebKey | undefined;
    if (jwk && chrome.storage.session) {
      await chrome.storage.session.set({ [SESSION_VAULT_JWK_KEY]: jwk });
    }
  }

  return jwk || null;
}

export async function getActiveVaultKey(): Promise<CryptoKey | null> {
  const jwk = await getActiveVaultKeyJwk();
  if (!jwk) {
    return null;
  }

  try {
    return await importVaultKey(jwk);
  } catch {
    return null;
  }
}

export async function getLocalRecoveryData(): Promise<LocalRecoveryData | null> {
  const data = await chrome.storage.local.get(MYAUTH_LOCAL_RECOVERY_KEY);
  const rec = data?.[MYAUTH_LOCAL_RECOVERY_KEY] as
    | LocalRecoveryData
    | undefined;
  if (!rec || !rec.wrapped?.ciphertext || !rec.salt) {
    return null;
  }
  return rec;
}

export async function saveLocalRecoveryData(
  rec: LocalRecoveryData
): Promise<void> {
  await chrome.storage.local.set({ [MYAUTH_LOCAL_RECOVERY_KEY]: rec });
}

export async function clearLocalRecoveryData(): Promise<void> {
  await chrome.storage.local.remove(MYAUTH_LOCAL_RECOVERY_KEY);
}

export async function storeActiveVaultKeyJwk(
  jwk: JsonWebKey,
  persistAcrossRestarts = true
): Promise<void> {
  if (chrome.storage.session) {
    await chrome.storage.session.set({ [SESSION_VAULT_JWK_KEY]: jwk });
  }
  if (persistAcrossRestarts) {
    await chrome.storage.local.set({ [MYAUTH_SESSION_VAULT_KEY]: jwk });
  } else {
    await chrome.storage.local.remove(MYAUTH_SESSION_VAULT_KEY);
  }
}

export async function clearActiveVaultKeyJwk(): Promise<void> {
  await chrome.storage.local.remove(MYAUTH_SESSION_VAULT_KEY);
  if (chrome.storage.session) {
    await chrome.storage.session.remove(SESSION_VAULT_JWK_KEY);
  }
}

export async function getSyncMeta(): Promise<SyncMetaMap> {
  const data = await chrome.storage.local.get(MYAUTH_SYNC_META_KEY);
  return (data?.[MYAUTH_SYNC_META_KEY] as SyncMetaMap) || {};
}

export async function saveSyncMeta(meta: SyncMetaMap): Promise<void> {
  await chrome.storage.local.set({ [MYAUTH_SYNC_META_KEY]: meta });
}

export async function getUsageStats(): Promise<UsageStatsMap> {
  const data = await chrome.storage.local.get(MYAUTH_USAGE_STATS_KEY);
  return (data?.[MYAUTH_USAGE_STATS_KEY] as UsageStatsMap) || {};
}

export async function recordEntryUsed(hash: string): Promise<void> {
  const stats = await getUsageStats();
  stats[hash] = Date.now();
  await chrome.storage.local.set({ [MYAUTH_USAGE_STATS_KEY]: stats });
}

export async function markEntryDirty(hash: string): Promise<void> {
  const account = await getAccountSession();
  if (!account) {
    return;
  }
  const meta = await getSyncMeta();
  meta[hash] = {
    updatedAt: Date.now(),
    dirty: true,
    deleted: false,
    deletedAt: null,
  };
  await saveSyncMeta(meta);
}

export async function markEntriesDirty(hashes: string[]): Promise<void> {
  if (hashes.length === 0) {
    return;
  }
  const account = await getAccountSession();
  if (!account) {
    return;
  }
  const meta = await getSyncMeta();
  const now = Date.now();
  for (const hash of hashes) {
    meta[hash] = {
      updatedAt: now,
      dirty: true,
      deleted: false,
      deletedAt: null,
    };
  }
  await saveSyncMeta(meta);
}

export async function markEntryDeleted(hash: string): Promise<void> {
  const account = await getAccountSession();
  if (!account) {
    return;
  }
  const meta = await getSyncMeta();
  const now = Date.now();
  meta[hash] = {
    updatedAt: now,
    dirty: true,
    deleted: true,
    deletedAt: now,
  };
  await saveSyncMeta(meta);
}
