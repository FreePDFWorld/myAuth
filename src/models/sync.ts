import {
  DriveVaultFile,
  GoogleDriveError,
  GoogleDriveSync,
} from "./googleDriveSync";
import { OTPEntry } from "./otp";
import { UserSettings } from "./settings";
import { BrowserStorage, EntryStorage } from "./storage";
import {
  AccountSessionData,
  GoogleAuthMethod,
  SyncMetaMap,
  SyncStatus,
  clearAccountSession,
  clearActiveVaultKeyJwk,
  getAccountSession,
  getActiveVaultKey,
  getSyncMeta,
  saveAccountSession,
  saveSyncMeta,
  storeActiveVaultKeyJwk,
} from "./syncStorage";
import {
  DEFAULT_KDF_ITERATIONS,
  decryptVaultPayload,
  deriveAccountKeys,
  encryptVaultPayload,
  generateSaltBase64,
} from "./vaultCrypto";

export interface SyncOutcome {
  synced: boolean;
  status: SyncStatus;
  pushedCount: number;
  restoredCount: number;
  error?: string;
}

export class SyncService {
  private static inFlightSync: Promise<SyncOutcome> | null = null;

  static async getSyncMode(): Promise<"auto" | "manual"> {
    await UserSettings.updateItems();
    return UserSettings.items.syncMode === "manual" ? "manual" : "auto";
  }

  static async setSyncMode(mode: "auto" | "manual"): Promise<"auto" | "manual"> {
    await UserSettings.updateItems();
    UserSettings.items.syncMode = mode;
    await UserSettings.commitItems();
    return mode;
  }

  static async autoSyncIfEnabled(): Promise<SyncOutcome | null> {
    const mode = await this.getSyncMode();
    if (mode !== "auto") {
      return null;
    }
    return this.syncNow();
  }

  static async loginWithGoogleDrive(params: {
    vaultPassphrase: string;
    localEntries?: OTPEntry[];
    tokenOverride?: string;
    profileOverride?: { sub: string; email: string; name?: string };
  }): Promise<{ account: AccountSessionData; outcome: SyncOutcome }> {
    if (!params.vaultPassphrase || params.vaultPassphrase.length < 8) {
      throw new Error(
        "Enter a Vault Encryption Passphrase (minimum 8 characters)."
      );
    }

    const authResult = params.tokenOverride
      ? {
          token: params.tokenOverride,
          authMethod: "getAuthToken" as GoogleAuthMethod,
          tokenExpiresAt: undefined,
        }
      : await GoogleDriveSync.getAuthSessionToken(true);

    let token = authResult.token;
    let tokenExpiresAt = authResult.tokenExpiresAt;
    const authMethod = authResult.authMethod;

    let profile = params.profileOverride;
    if (!profile) {
      const res = await GoogleDriveSync.fetchUserProfile(token, authMethod);
      profile = res.profile;
      token = res.token;
      if (res.tokenExpiresAt) {
        tokenExpiresAt = res.tokenExpiresAt;
      }
    }

    const found = await GoogleDriveSync.findVaultFileId(token, authMethod);
    token = found.token;
    if (found.tokenExpiresAt) {
      tokenExpiresAt = found.tokenExpiresAt;
    }

    const unsyncedLocalEntries =
      params.localEntries || (await EntryStorage.get());

    let driveVault: DriveVaultFile | null = null;
    let fileId = found.fileId;

    if (fileId) {
      const dl = await GoogleDriveSync.downloadVaultFile(
        token,
        fileId,
        authMethod
      );
      driveVault = dl.vault;
      token = dl.token;
      if (dl.tokenExpiresAt) {
        tokenExpiresAt = dl.tokenExpiresAt;
      }
    }

    let vaultKey: CryptoKey;
    let vaultKeyJwk: JsonWebKey;
    let kdfSalt: string;
    let kdfIterations: number;

    if (driveVault && driveVault.kdfSalt) {
      kdfSalt = driveVault.kdfSalt;
      kdfIterations = driveVault.kdfIterations || DEFAULT_KDF_ITERATIONS;
      const derived = await deriveAccountKeys(
        params.vaultPassphrase,
        kdfSalt,
        kdfIterations
      );
      vaultKey = derived.vaultKey;
      vaultKeyJwk = derived.vaultKeyJwk;

      if (driveVault.vaultCheck?.ciphertext) {
        try {
          const verified = await decryptVaultPayload<{ check: string }>(
            vaultKey,
            driveVault.vaultCheck.ciphertext,
            driveVault.vaultCheck.iv
          );
          if (verified.check !== "myauth-vault-ok") {
            throw new Error("Vault check mismatch.");
          }
        } catch {
          throw new Error(
            "Incorrect Vault Passphrase for your existing Google Drive vault."
          );
        }
      }
    } else {
      kdfSalt = generateSaltBase64(16);
      kdfIterations = DEFAULT_KDF_ITERATIONS;
      const derived = await deriveAccountKeys(
        params.vaultPassphrase,
        kdfSalt,
        kdfIterations
      );
      vaultKey = derived.vaultKey;
      vaultKeyJwk = derived.vaultKeyJwk;
      const vaultCheck = await encryptVaultPayload(vaultKey, {
        check: "myauth-vault-ok",
        userId: profile.sub || profile.email,
      });
      driveVault = {
        format: "myauth-e2ee-vault",
        version: 1,
        kdfSalt,
        kdfIterations,
        vaultCheck,
        revision: 0,
        updatedAt: Date.now(),
        items: {},
      };
    }

    const mergedByHash = new Map<
      string,
      { entry: OTPEntry; ciphertext: string; iv: string; updatedAt: number }
    >();
    const remoteFingerprints = new Set<string>();
    let restoredCount = 0;

    for (const remoteItem of Object.values(driveVault.items || {})) {
      if (remoteItem.deleted) {
        continue;
      }
      try {
        const raw = await decryptVaultPayload<RawOTPStorage>(
          vaultKey,
          remoteItem.ciphertext,
          remoteItem.iv
        );
        const entry = EntryStorage.buildEntryFromRaw(raw, remoteItem.id);
        mergedByHash.set(entry.hash, {
          entry,
          ciphertext: remoteItem.ciphertext,
          iv: remoteItem.iv,
          updatedAt: remoteItem.updatedAt,
        });
        remoteFingerprints.add(this.fingerprintEntry(entry));
        restoredCount += 1;
      } catch (err) {
        console.warn("Failed to decrypt Google Drive entry", remoteItem.id, err);
      }
    }

    let pushedCount = 0;
    const now = Date.now();
    let maxIndex = Array.from(mergedByHash.values()).reduce(
      (max, item) => Math.max(max, item.entry.index),
      -1
    );

    for (const localEntry of unsyncedLocalEntries) {
      if (!localEntry.secret) continue;
      if (mergedByHash.has(localEntry.hash)) continue;
      if (remoteFingerprints.has(this.fingerprintEntry(localEntry))) continue;

      maxIndex += 1;
      localEntry.index = maxIndex;
      const rawPayload = EntryStorage.serializeRawPayload(localEntry);
      const encrypted = await encryptVaultPayload(vaultKey, rawPayload);
      const updatedAt = now + maxIndex;

      mergedByHash.set(localEntry.hash, {
        entry: localEntry,
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        updatedAt,
      });

      driveVault.revision += 1;
      driveVault.items[localEntry.hash] = {
        id: localEntry.hash,
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        updatedAt,
        deleted: false,
        deletedAt: null,
        revision: driveVault.revision,
      };
      pushedCount += 1;
    }

    if (!fileId || pushedCount > 0) {
      driveVault.updatedAt = Date.now();
      const uploaded = await GoogleDriveSync.uploadVaultFile(
        token,
        fileId,
        driveVault,
        authMethod
      );
      fileId = uploaded.fileId;
      token = uploaded.token;
      if (uploaded.tokenExpiresAt) {
        tokenExpiresAt = uploaded.tokenExpiresAt;
      }
    }

    const allMerged = Array.from(mergedByHash.values());
    await EntryStorage.replaceAllWithVaultEntries(allMerged);

    const nextMeta: SyncMetaMap = {};
    for (const item of allMerged) {
      nextMeta[item.entry.hash] = {
        updatedAt: item.updatedAt,
        dirty: false,
        deleted: false,
        deletedAt: null,
      };
    }
    await saveSyncMeta(nextMeta);

    const account: AccountSessionData = {
      provider: "google_drive",
      authMethod,
      driveFileId: fileId || undefined,
      user: {
        id: profile.sub || profile.email,
        email: profile.email,
        displayName: profile.name || profile.email.split("@")[0],
        kdfSalt,
        kdfIterations,
        vaultRevision: driveVault.revision,
        createdAt: Date.now(),
      },
      accessToken: token,
      tokenExpiresAt,
      lastSyncRevision: driveVault.revision,
      lastSyncAt: Date.now(),
      locked: false,
      sessionExpired: false,
      vaultCheckCiphertext: driveVault.vaultCheck.ciphertext,
      vaultCheckIv: driveVault.vaultCheck.iv,
    };

    await saveAccountSession(account);
    await storeActiveVaultKeyJwk(vaultKeyJwk, true);
    this.notifyVaultUpdated();

    return {
      account,
      outcome: {
        synced: true,
        status: "synced",
        pushedCount,
        restoredCount,
      },
    };
  }

  static async reauthorizeGoogleDrive(): Promise<SyncOutcome> {
    const account = await getAccountSession();
    if (!account) {
      throw new Error("Not signed into Google Drive.");
    }
    const auth = await GoogleDriveSync.getAuthSessionToken(
      true,
      account.authMethod
    );
    account.authMethod = auth.authMethod;
    account.accessToken = auth.token;
    account.tokenExpiresAt = auth.tokenExpiresAt;
    account.sessionExpired = false;
    account.lastError = undefined;
    await saveAccountSession(account);
    return this.syncNow();
  }

  static async syncNow(): Promise<SyncOutcome> {
    if (this.inFlightSync) {
      return this.inFlightSync;
    }

    this.inFlightSync = this.performSync();
    try {
      return await this.inFlightSync;
    } finally {
      this.inFlightSync = null;
    }
  }

  private static async performSync(): Promise<SyncOutcome> {
    const account = await getAccountSession();
    if (!account) {
      return {
        synced: false,
        status: "local",
        pushedCount: 0,
        restoredCount: 0,
      };
    }

    if (account.locked) {
      return {
        synced: false,
        status: "locked",
        pushedCount: 0,
        restoredCount: 0,
      };
    }

    if (account.sessionExpired) {
      return {
        synced: false,
        status: "session_expired",
        pushedCount: 0,
        restoredCount: 0,
        error: account.lastError,
      };
    }

    const vaultKey = await getActiveVaultKey();
    if (!vaultKey) {
      return {
        synced: false,
        status: "locked",
        pushedCount: 0,
        restoredCount: 0,
      };
    }

    return this.performGoogleDriveSync(account, vaultKey);
  }

  private static async performGoogleDriveSync(
    account: AccountSessionData,
    vaultKey: CryptoKey
  ): Promise<SyncOutcome> {
    try {
      const authMethod = account.authMethod;
      let token = account.accessToken;
      let tokenExpiresAt = account.tokenExpiresAt;

      const isExpiringWebToken =
        authMethod === "webAuthFlow" &&
        typeof tokenExpiresAt === "number" &&
        Date.now() >= tokenExpiresAt - 60_000;

      if (!token || isExpiringWebToken) {
        const refreshed = await GoogleDriveSync.getAuthSessionToken(
          false,
          authMethod
        );
        token = refreshed.token;
        tokenExpiresAt = refreshed.tokenExpiresAt;
      }

      let fileId = account.driveFileId || null;
      if (!fileId) {
        const found = await GoogleDriveSync.findVaultFileId(token, authMethod);
        fileId = found.fileId;
        token = found.token;
        if (found.tokenExpiresAt) {
          tokenExpiresAt = found.tokenExpiresAt;
        }
      }

      let remoteVault: DriveVaultFile;
      if (fileId) {
        const dl = await GoogleDriveSync.downloadVaultFile(
          token,
          fileId,
          authMethod
        );
        remoteVault = dl.vault;
        token = dl.token;
        if (dl.tokenExpiresAt) {
          tokenExpiresAt = dl.tokenExpiresAt;
        }
      } else {
        remoteVault = {
          format: "myauth-e2ee-vault",
          version: 1,
          kdfSalt: account.user.kdfSalt,
          kdfIterations: account.user.kdfIterations,
          vaultCheck: {
            ciphertext: account.vaultCheckCiphertext || "",
            iv: account.vaultCheckIv || "",
          },
          revision: 0,
          updatedAt: Date.now(),
          items: {},
        };
      }

      const meta = await getSyncMeta();
      const rawStorage = await BrowserStorage.get();

      let pushedCount = 0;
      let restoredCount = 0;
      const toSet: Record<string, MyAuthVaultEntry> = {};
      const toRemove: string[] = [];

      // 1. Push dirty local items / tombstones into Drive vault map
      for (const [hash, entryMeta] of Object.entries(meta)) {
        if (!entryMeta.dirty) continue;

        const existingRemote = remoteVault.items[hash];
        if (existingRemote && existingRemote.updatedAt > entryMeta.updatedAt) {
          continue;
        }

        if (entryMeta.deleted) {
          remoteVault.revision += 1;
          remoteVault.items[hash] = {
            id: hash,
            ciphertext: "",
            iv: "",
            updatedAt: entryMeta.updatedAt,
            deleted: true,
            deletedAt: entryMeta.deletedAt || entryMeta.updatedAt,
            revision: remoteVault.revision,
          };
          delete meta[hash];
          pushedCount += 1;
          continue;
        }

        const stored = rawStorage[hash];
        if (!stored) continue;

        let ciphertext = "";
        let iv = "";
        if (stored.dataType === "MyAuthVaultEntry") {
          ciphertext = stored.ciphertext;
          iv = stored.iv;
        } else if (stored.dataType !== "EncOTPStorage" && stored.secret) {
          const encrypted = await encryptVaultPayload(vaultKey, stored);
          ciphertext = encrypted.ciphertext;
          iv = encrypted.iv;
        } else {
          continue;
        }

        remoteVault.revision += 1;
        remoteVault.items[hash] = {
          id: hash,
          ciphertext,
          iv,
          updatedAt: entryMeta.updatedAt,
          deleted: false,
          deletedAt: null,
          revision: remoteVault.revision,
        };
        meta[hash].dirty = false;
        pushedCount += 1;
      }

      // 2. Pull any remote updates newer than lastSyncRevision
      for (const remote of Object.values(remoteVault.items)) {
        if (remote.revision <= account.lastSyncRevision) {
          continue;
        }
        if (
          meta[remote.id] &&
          !meta[remote.id].dirty &&
          meta[remote.id].updatedAt === remote.updatedAt
        ) {
          continue;
        }

        if (remote.deleted) {
          if (
            !meta[remote.id]?.dirty ||
            (remote.deletedAt || remote.updatedAt) >= meta[remote.id].updatedAt
          ) {
            toRemove.push(remote.id);
            delete meta[remote.id];
            restoredCount += 1;
          }
          continue;
        }

        try {
          const decrypted = await decryptVaultPayload<RawOTPStorage>(
            vaultKey,
            remote.ciphertext,
            remote.iv
          );
          toSet[remote.id] = {
            dataType: "MyAuthVaultEntry",
            hash: remote.id,
            ciphertext: remote.ciphertext,
            iv: remote.iv,
            index: decrypted.index ?? 0,
            updatedAt: remote.updatedAt,
          };
          meta[remote.id] = {
            updatedAt: remote.updatedAt,
            dirty: false,
            deleted: false,
            deletedAt: null,
          };
          restoredCount += 1;
        } catch (err) {
          console.warn(
            "Skipping Google Drive entry failing decrypt",
            remote.id,
            err
          );
        }
      }

      if (pushedCount > 0 || !fileId) {
        remoteVault.updatedAt = Date.now();
        const uploaded = await GoogleDriveSync.uploadVaultFile(
          token,
          fileId,
          remoteVault,
          authMethod
        );
        fileId = uploaded.fileId;
        token = uploaded.token;
        if (uploaded.tokenExpiresAt) {
          tokenExpiresAt = uploaded.tokenExpiresAt;
        }
      }

      if (toRemove.length > 0) {
        await BrowserStorage.remove(toRemove);
      }
      if (Object.keys(toSet).length > 0) {
        await BrowserStorage.set(toSet);
      }
      if (toRemove.length > 0 || Object.keys(toSet).length > 0) {
        const allItems = await BrowserStorage.get();
        await BrowserStorage.set(EntryStorage.ensureUniqueIndex(allItems));
      }

      await saveSyncMeta(meta);

      const updated: AccountSessionData = {
        ...account,
        accessToken: token,
        tokenExpiresAt,
        driveFileId: fileId || undefined,
        lastSyncRevision: remoteVault.revision,
        lastSyncAt: Date.now(),
        sessionExpired: false,
        lastError: undefined,
      };
      await saveAccountSession(updated);

      if (pushedCount > 0 || restoredCount > 0) {
        this.notifyVaultUpdated();
      }

      return {
        synced: true,
        status: "synced",
        pushedCount,
        restoredCount,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isAuthErr =
        error instanceof GoogleDriveError && error.status === 401;
      const isOffline =
        error instanceof TypeError ||
        /fetch|network|failed to fetch/i.test(message);

      account.sessionExpired = isAuthErr;
      account.lastError = message;
      await saveAccountSession(account);

      return {
        synced: false,
        status: isAuthErr ? "session_expired" : isOffline ? "offline" : "error",
        pushedCount: 0,
        restoredCount: 0,
        error: message,
      };
    }
  }

  static async lockAccountVault(): Promise<void> {
    const account = await getAccountSession();
    if (!account) {
      return;
    }
    account.locked = true;
    await saveAccountSession(account);
    await clearActiveVaultKeyJwk();
    this.notifyVaultUpdated();
  }

  static async unlockAccountVault(password: string): Promise<boolean> {
    const account = await getAccountSession();
    if (!account) {
      return false;
    }

    const { vaultKey, vaultKeyJwk } = await deriveAccountKeys(
      password,
      account.user.kdfSalt,
      account.user.kdfIterations
    );

    if (account.vaultCheckCiphertext && account.vaultCheckIv) {
      try {
        const check = await decryptVaultPayload<{
          check: string;
          userId: string;
        }>(vaultKey, account.vaultCheckCiphertext, account.vaultCheckIv);
        if (check.check !== "myauth-vault-ok") {
          return false;
        }
      } catch {
        return false;
      }
    }

    account.locked = false;
    await saveAccountSession(account);
    await storeActiveVaultKeyJwk(vaultKeyJwk, true);
    void this.autoSyncIfEnabled();
    return true;
  }

  static async getPendingCount(): Promise<number> {
    const meta = await getSyncMeta();
    return Object.values(meta).filter((item) => item.dirty).length;
  }

  static async logout(
    options: { forceWipe?: boolean } = {}
  ): Promise<{ wiped: boolean; hasUnsynced: boolean; error?: string }> {
    const account = await getAccountSession();
    if (!account) {
      await this.wipeAllLocalSecrets();
      return { wiped: true, hasUnsynced: false };
    }

    const pendingBefore = await this.getPendingCount();
    if (pendingBefore > 0 && !account.locked && !account.sessionExpired) {
      const outcome = await this.syncNow();
      const pendingAfter = await this.getPendingCount();
      if (pendingAfter > 0 && !options.forceWipe) {
        return {
          wiped: false,
          hasUnsynced: true,
          error: outcome.error,
        };
      }
    } else if (pendingBefore > 0 && !options.forceWipe) {
      return {
        wiped: false,
        hasUnsynced: true,
        error: "Pending changes have not been synced.",
      };
    }

    await GoogleDriveSync.revokeToken(account.accessToken);
    await this.wipeAllLocalSecrets();
    this.notifyVaultUpdated();
    return { wiped: true, hasUnsynced: false };
  }

  static async wipeAllLocalSecrets(): Promise<void> {
    const localData = await chrome.storage.local.get();
    const keysToRemove = Object.keys(localData).filter(
      (k) => k !== "UserSettings"
    );

    if (keysToRemove.length > 0) {
      await chrome.storage.local.remove(keysToRemove);
    }

    await clearAccountSession();

    await UserSettings.updateItems();
    if (UserSettings.items.encodedPhrase) {
      UserSettings.items.encodedPhrase = undefined;
      await UserSettings.commitItems();
    }

    if (chrome.storage.sync) {
      try {
        await chrome.storage.sync.clear();
      } catch {
        // Ignore if sync storage is unavailable in test mocks
      }
    }
  }

  private static fingerprintEntry(entry: OTPEntry): string {
    return [
      entry.type,
      (entry.secret || "").toUpperCase(),
      entry.issuer.trim().toLowerCase(),
      entry.account.trim().toLowerCase(),
    ].join("|");
  }

  static notifyVaultUpdated(): void {
    try {
      chrome.runtime?.sendMessage?.({ action: "vaultUpdated" }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // Ignore outside extension runtime
    }
  }
}
