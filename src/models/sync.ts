import {
  DriveVaultFile,
  GoogleDriveError,
  GoogleDriveSync,
} from "./googleDriveSync";
import { OTPEntry } from "./otp";
import { UserSettings } from "./settings";
import { ACCOUNT_VAULT_KEY_ID, BrowserStorage, EntryStorage } from "./storage";
import {
  AccountSessionData,
  GoogleAuthMethod,
  SyncMetaMap,
  SyncStatus,
  WrappedKeyBlob,
  clearAccountSession,
  clearActiveVaultKeyJwk,
  getAccountSession,
  getActiveVaultKey,
  getActiveVaultKeyJwk,
  getSyncMeta,
  saveAccountSession,
  saveSyncMeta,
  storeActiveVaultKeyJwk,
} from "./syncStorage";
import {
  DEFAULT_KDF_ITERATIONS,
  decryptVaultPayload,
  deriveAccountKeys,
  derivePassphraseWrapKey,
  deriveRecoveryWrapKey,
  encryptVaultPayload,
  generateMasterVaultKey,
  generateRecoveryKey,
  generateSaltBase64,
  unwrapVaultKeyJwk,
  wrapVaultKeyJwk,
} from "./vaultCrypto";

export interface SyncOutcome {
  synced: boolean;
  status: SyncStatus;
  pushedCount: number;
  restoredCount: number;
  error?: string;
}

export interface LogoutOptions {
  keepLocalCopies?: boolean;
  forceWipe?: boolean;
  forceDisconnect?: boolean;
}

export interface LogoutResult {
  disconnected: boolean;
  wiped: boolean;
  keptLocalCount: number;
  hasUnsynced: boolean;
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
    recoveryKey?: string;
    replaceExistingCloudVault?: boolean;
    localEntries?: OTPEntry[];
    tokenOverride?: string;
    profileOverride?: {
      sub: string;
      email: string;
      name?: string;
      picture?: string;
    };
  }): Promise<{
    account: AccountSessionData;
    outcome: SyncOutcome;
    recoveryKey?: string;
  }> {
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

    if (fileId && params.replaceExistingCloudVault) {
      const del = await GoogleDriveSync.deleteVaultFile(
        token,
        fileId,
        authMethod
      );
      token = del.token;
      if (del.tokenExpiresAt) {
        tokenExpiresAt = del.tokenExpiresAt;
      }
      fileId = null;
    }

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
    let recoverySalt: string | undefined;
    let wrappedByPassphrase: WrappedKeyBlob | undefined;
    let wrappedByRecovery: WrappedKeyBlob | undefined;
    let generatedRecoveryKey: string | undefined;
    let headerUpdated = false;

    if (driveVault && driveVault.kdfSalt) {
      kdfSalt = driveVault.kdfSalt;
      kdfIterations = driveVault.kdfIterations || DEFAULT_KDF_ITERATIONS;
      recoverySalt = driveVault.recoverySalt;
      wrappedByPassphrase = driveVault.wrappedByPassphrase;
      wrappedByRecovery = driveVault.wrappedByRecovery;

      if (params.recoveryKey) {
        if (!wrappedByRecovery || !recoverySalt) {
          throw new Error(
            "This Google Drive vault does not have a Recovery Key configured."
          );
        }
        try {
          const recKek = await deriveRecoveryWrapKey(
            params.recoveryKey,
            recoverySalt,
            kdfIterations
          );
          const unwrapped = await unwrapVaultKeyJwk(recKek, wrappedByRecovery);
          vaultKey = unwrapped.vaultKey;
          vaultKeyJwk = unwrapped.vaultKeyJwk;
        } catch {
          throw new Error(
            "Invalid Recovery Key for your existing Google Drive vault."
          );
        }

        if (driveVault.vaultCheck?.ciphertext) {
          const verified = await decryptVaultPayload<{ check: string }>(
            vaultKey,
            driveVault.vaultCheck.ciphertext,
            driveVault.vaultCheck.iv
          );
          if (verified.check !== "myauth-vault-ok") {
            throw new Error("Vault check mismatch.");
          }
        }

        // Rotate passphrase wrapper to the user's new passphrase
        kdfSalt = generateSaltBase64(16);
        const newPassKek = await derivePassphraseWrapKey(
          params.vaultPassphrase,
          kdfSalt,
          kdfIterations
        );
        wrappedByPassphrase = await wrapVaultKeyJwk(newPassKek, vaultKeyJwk);
        driveVault.kdfSalt = kdfSalt;
        driveVault.wrappedByPassphrase = wrappedByPassphrase;
        driveVault.revision += 1;
        headerUpdated = true;
      } else if (wrappedByPassphrase) {
        try {
          const passKek = await derivePassphraseWrapKey(
            params.vaultPassphrase,
            kdfSalt,
            kdfIterations
          );
          const unwrapped = await unwrapVaultKeyJwk(
            passKek,
            wrappedByPassphrase
          );
          vaultKey = unwrapped.vaultKey;
          vaultKeyJwk = unwrapped.vaultKeyJwk;
        } catch {
          throw new Error(
            "Incorrect Vault Passphrase for your existing Google Drive vault."
          );
        }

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
        // Legacy v1 vault without wrapped key wrappers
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
      }
    } else {
      kdfSalt = generateSaltBase64(16);
      kdfIterations = DEFAULT_KDF_ITERATIONS;
      recoverySalt = generateSaltBase64(16);
      generatedRecoveryKey = generateRecoveryKey();

      const master = await generateMasterVaultKey();
      vaultKey = master.vaultKey;
      vaultKeyJwk = master.vaultKeyJwk;

      const passKek = await derivePassphraseWrapKey(
        params.vaultPassphrase,
        kdfSalt,
        kdfIterations
      );
      const recKek = await deriveRecoveryWrapKey(
        generatedRecoveryKey,
        recoverySalt,
        kdfIterations
      );

      wrappedByPassphrase = await wrapVaultKeyJwk(passKek, vaultKeyJwk);
      wrappedByRecovery = await wrapVaultKeyJwk(recKek, vaultKeyJwk);

      const vaultCheck = await encryptVaultPayload(vaultKey, {
        check: "myauth-vault-ok",
        userId: profile.sub || profile.email,
      });
      driveVault = {
        format: "myauth-e2ee-vault",
        version: 1,
        kdfSalt,
        kdfIterations,
        recoverySalt,
        wrappedByPassphrase,
        wrappedByRecovery,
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

    if (!fileId || pushedCount > 0 || headerUpdated) {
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
        avatarUrl: profile.picture,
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
      recoverySalt,
      wrappedByPassphrase,
      wrappedByRecovery,
      vaultHeaderDirty: false,
    };

    await saveAccountSession(account);
    await storeActiveVaultKeyJwk(vaultKeyJwk, true);
    this.notifyAutolockReset();
    this.notifyVaultUpdated();

    return {
      account,
      outcome: {
        synced: true,
        status: "synced",
        pushedCount,
        restoredCount,
      },
      recoveryKey: generatedRecoveryKey,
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

      if (account.vaultHeaderDirty) {
        remoteVault.kdfSalt = account.user.kdfSalt;
        remoteVault.kdfIterations = account.user.kdfIterations;
        if (account.recoverySalt) {
          remoteVault.recoverySalt = account.recoverySalt;
        }
        if (account.wrappedByPassphrase) {
          remoteVault.wrappedByPassphrase = account.wrappedByPassphrase;
        }
        if (account.wrappedByRecovery) {
          remoteVault.wrappedByRecovery = account.wrappedByRecovery;
        }
        if (account.vaultCheckCiphertext && account.vaultCheckIv) {
          remoteVault.vaultCheck = {
            ciphertext: account.vaultCheckCiphertext,
            iv: account.vaultCheckIv,
          };
        }
        remoteVault.revision += 1;
      }

      if (pushedCount > 0 || !fileId || account.vaultHeaderDirty) {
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
        user: {
          ...account.user,
          kdfSalt: remoteVault.kdfSalt || account.user.kdfSalt,
          kdfIterations:
            remoteVault.kdfIterations || account.user.kdfIterations,
          vaultRevision: remoteVault.revision,
        },
        recoverySalt: remoteVault.recoverySalt || account.recoverySalt,
        wrappedByPassphrase:
          remoteVault.wrappedByPassphrase || account.wrappedByPassphrase,
        wrappedByRecovery:
          remoteVault.wrappedByRecovery || account.wrappedByRecovery,
        vaultCheckCiphertext:
          remoteVault.vaultCheck?.ciphertext || account.vaultCheckCiphertext,
        vaultCheckIv: remoteVault.vaultCheck?.iv || account.vaultCheckIv,
        vaultHeaderDirty: false,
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

    let vaultKey: CryptoKey;
    let vaultKeyJwk: JsonWebKey;

    if (account.wrappedByPassphrase) {
      try {
        const passKek = await derivePassphraseWrapKey(
          password,
          account.user.kdfSalt,
          account.user.kdfIterations
        );
        const unwrapped = await unwrapVaultKeyJwk(
          passKek,
          account.wrappedByPassphrase
        );
        vaultKey = unwrapped.vaultKey;
        vaultKeyJwk = unwrapped.vaultKeyJwk;
      } catch {
        return false;
      }
    } else {
      const derived = await deriveAccountKeys(
        password,
        account.user.kdfSalt,
        account.user.kdfIterations
      );
      vaultKey = derived.vaultKey;
      vaultKeyJwk = derived.vaultKeyJwk;
    }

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
    this.notifyAutolockReset();
    void this.autoSyncIfEnabled();
    return true;
  }

  static async unlockAndResetWithRecoveryKey(params: {
    recoveryKey: string;
    newPassphrase: string;
  }): Promise<{ unlocked: boolean; syncedToDrive: boolean; error?: string }> {
    if (!params.newPassphrase || params.newPassphrase.length < 8) {
      return {
        unlocked: false,
        syncedToDrive: false,
        error: "New Vault Passphrase must be at least 8 characters.",
      };
    }
    const account = await getAccountSession();
    if (!account || !account.wrappedByRecovery || !account.recoverySalt) {
      return {
        unlocked: false,
        syncedToDrive: false,
        error: "No Recovery Key is configured for this vault.",
      };
    }

    let vaultKey: CryptoKey;
    let vaultKeyJwk: JsonWebKey;
    try {
      const recKek = await deriveRecoveryWrapKey(
        params.recoveryKey,
        account.recoverySalt,
        account.user.kdfIterations
      );
      const unwrapped = await unwrapVaultKeyJwk(
        recKek,
        account.wrappedByRecovery
      );
      vaultKey = unwrapped.vaultKey;
      vaultKeyJwk = unwrapped.vaultKeyJwk;
    } catch {
      return {
        unlocked: false,
        syncedToDrive: false,
        error: "Recovery Key is invalid.",
      };
    }

    if (account.vaultCheckCiphertext && account.vaultCheckIv) {
      try {
        const check = await decryptVaultPayload<{ check: string }>(
          vaultKey,
          account.vaultCheckCiphertext,
          account.vaultCheckIv
        );
        if (check.check !== "myauth-vault-ok") {
          return {
            unlocked: false,
            syncedToDrive: false,
            error: "Recovery Key verification failed.",
          };
        }
      } catch {
        return {
          unlocked: false,
          syncedToDrive: false,
          error: "Recovery Key verification failed.",
        };
      }
    }

    const nextSalt = generateSaltBase64(16);
    const passKek = await derivePassphraseWrapKey(
      params.newPassphrase,
      nextSalt,
      account.user.kdfIterations
    );
    const nextWrappedByPassphrase = await wrapVaultKeyJwk(
      passKek,
      vaultKeyJwk
    );

    account.user.kdfSalt = nextSalt;
    account.wrappedByPassphrase = nextWrappedByPassphrase;
    account.locked = false;
    account.vaultHeaderDirty = true;
    await saveAccountSession(account);
    await storeActiveVaultKeyJwk(vaultKeyJwk, true);
    this.notifyAutolockReset();

    let syncedToDrive = false;
    if (!account.sessionExpired) {
      const outcome = await this.syncNow();
      syncedToDrive = outcome.synced;
    }
    this.notifyVaultUpdated();
    return { unlocked: true, syncedToDrive };
  }

  static async changeAccountVaultPassphrase(params: {
    currentPassphrase: string;
    newPassphrase: string;
  }): Promise<{ synced: boolean; recoveryKey?: string }> {
    if (!params.newPassphrase || params.newPassphrase.length < 8) {
      throw new Error(
        "New Vault Passphrase must be at least 8 characters."
      );
    }

    const account = await getAccountSession();
    const activeKey = await getActiveVaultKey();
    const activeJwk = await getActiveVaultKeyJwk();
    if (!account || account.locked || !activeKey || !activeJwk) {
      throw new Error("Unlock your vault before changing the passphrase.");
    }

    // Verify current passphrase
    let currentVerifiedKey: CryptoKey;
    if (account.wrappedByPassphrase) {
      try {
        const curPassKek = await derivePassphraseWrapKey(
          params.currentPassphrase,
          account.user.kdfSalt,
          account.user.kdfIterations
        );
        const unwrapped = await unwrapVaultKeyJwk(
          curPassKek,
          account.wrappedByPassphrase
        );
        currentVerifiedKey = unwrapped.vaultKey;
      } catch {
        throw new Error("Current Vault Passphrase is incorrect.");
      }
    } else {
      const derived = await deriveAccountKeys(
        params.currentPassphrase,
        account.user.kdfSalt,
        account.user.kdfIterations
      );
      currentVerifiedKey = derived.vaultKey;
    }

    if (account.vaultCheckCiphertext && account.vaultCheckIv) {
      try {
        const check = await decryptVaultPayload<{ check: string }>(
          currentVerifiedKey,
          account.vaultCheckCiphertext,
          account.vaultCheckIv
        );
        if (check.check !== "myauth-vault-ok") {
          throw new Error("Current Vault Passphrase is incorrect.");
        }
      } catch {
        throw new Error("Current Vault Passphrase is incorrect.");
      }
    }

    if (account.wrappedByPassphrase && account.wrappedByRecovery) {
      // Wrapped-key vault: simply re-wrap existing master key with new passphrase (Recovery Key stays valid!)
      const nextSalt = generateSaltBase64(16);
      const nextPassKek = await derivePassphraseWrapKey(
        params.newPassphrase,
        nextSalt,
        account.user.kdfIterations
      );
      account.user.kdfSalt = nextSalt;
      account.wrappedByPassphrase = await wrapVaultKeyJwk(
        nextPassKek,
        activeJwk
      );
      account.vaultHeaderDirty = true;
      await saveAccountSession(account);

      const outcome = account.sessionExpired
        ? { synced: false }
        : await this.syncNow();
      this.notifyVaultUpdated();
      return { synced: outcome.synced };
    }

    // Legacy v1 vault upgrade: generate new master key + recovery key & re-encrypt entries
    const entries = await EntryStorage.get();
    const nextSalt = generateSaltBase64(16);
    const nextRecoverySalt = generateSaltBase64(16);
    const newRecoveryKey = generateRecoveryKey();
    const master = await generateMasterVaultKey();

    const nextPassKek = await derivePassphraseWrapKey(
      params.newPassphrase,
      nextSalt,
      account.user.kdfIterations
    );
    const nextRecKek = await deriveRecoveryWrapKey(
      newRecoveryKey,
      nextRecoverySalt,
      account.user.kdfIterations
    );

    const nextWrappedByPass = await wrapVaultKeyJwk(
      nextPassKek,
      master.vaultKeyJwk
    );
    const nextWrappedByRec = await wrapVaultKeyJwk(
      nextRecKek,
      master.vaultKeyJwk
    );
    const vaultCheck = await encryptVaultPayload(master.vaultKey, {
      check: "myauth-vault-ok",
      userId: account.user.id,
    });

    const meta = await getSyncMeta();
    const now = Date.now();
    const encryptedEntries: Array<{
      entry: OTPEntry;
      ciphertext: string;
      iv: string;
      updatedAt: number;
    }> = [];

    for (const entry of entries) {
      if (!entry.secret) continue;
      const enc = await encryptVaultPayload(
        master.vaultKey,
        EntryStorage.serializeRawPayload(entry)
      );
      encryptedEntries.push({
        entry,
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        updatedAt: now + entry.index,
      });
      meta[entry.hash] = {
        updatedAt: now + entry.index,
        dirty: true,
        deleted: false,
        deletedAt: null,
      };
    }

    await EntryStorage.replaceAllWithVaultEntries(encryptedEntries);
    await saveSyncMeta(meta);

    account.user.kdfSalt = nextSalt;
    account.recoverySalt = nextRecoverySalt;
    account.wrappedByPassphrase = nextWrappedByPass;
    account.wrappedByRecovery = nextWrappedByRec;
    account.vaultCheckCiphertext = vaultCheck.ciphertext;
    account.vaultCheckIv = vaultCheck.iv;
    account.vaultHeaderDirty = true;
    await saveAccountSession(account);
    await storeActiveVaultKeyJwk(master.vaultKeyJwk, true);

    const outcome = account.sessionExpired
      ? { synced: false }
      : await this.syncNow();
    this.notifyVaultUpdated();
    return { synced: outcome.synced, recoveryKey: newRecoveryKey };
  }

  static async regenerateRecoveryKey(): Promise<{
    recoveryKey: string;
    synced: boolean;
  }> {
    const account = await getAccountSession();
    const activeJwk = await getActiveVaultKeyJwk();
    if (!account || account.locked || !activeJwk) {
      throw new Error("Unlock your vault before regenerating a Recovery Key.");
    }
    if (!account.wrappedByPassphrase) {
      throw new Error(
        "Use Change Passphrase once to upgrade this legacy vault before generating a Recovery Key."
      );
    }

    const nextRecoverySalt = generateSaltBase64(16);
    const nextRecoveryKey = generateRecoveryKey();
    const nextRecKek = await deriveRecoveryWrapKey(
      nextRecoveryKey,
      nextRecoverySalt,
      account.user.kdfIterations
    );
    account.recoverySalt = nextRecoverySalt;
    account.wrappedByRecovery = await wrapVaultKeyJwk(nextRecKek, activeJwk);
    account.vaultHeaderDirty = true;
    await saveAccountSession(account);

    const outcome = account.sessionExpired
      ? { synced: false }
      : await this.syncNow();
    this.notifyVaultUpdated();
    return { recoveryKey: nextRecoveryKey, synced: outcome.synced };
  }

  static async getPendingCount(): Promise<number> {
    const meta = await getSyncMeta();
    return Object.values(meta).filter((item) => item.dirty).length;
  }

  static async logout(options: LogoutOptions = {}): Promise<LogoutResult> {
    const account = await getAccountSession();
    const keepLocalCopies = Boolean(options.keepLocalCopies);
    const force = Boolean(options.forceWipe || options.forceDisconnect);

    if (!account) {
      if (keepLocalCopies) {
        const localEntries = await EntryStorage.get();
        return {
          disconnected: true,
          wiped: false,
          keptLocalCount: localEntries.length,
          hasUnsynced: false,
        };
      }
      await this.wipeAllLocalSecrets();
      return {
        disconnected: true,
        wiped: true,
        keptLocalCount: 0,
        hasUnsynced: false,
      };
    }

    if (keepLocalCopies) {
      const vaultKey = await getActiveVaultKey();
      if (account.locked || !vaultKey) {
        return {
          disconnected: false,
          wiped: false,
          keptLocalCount: 0,
          hasUnsynced: false,
          error:
            "Unlock your vault before disconnecting so local copies can be preserved.",
        };
      }
    }

    const pendingBefore = await this.getPendingCount();
    if (pendingBefore > 0 && !account.locked && !account.sessionExpired) {
      const outcome = await this.syncNow();
      const pendingAfter = await this.getPendingCount();
      if (pendingAfter > 0 && !force) {
        return {
          disconnected: false,
          wiped: false,
          keptLocalCount: 0,
          hasUnsynced: true,
          error: outcome.error,
        };
      }
    } else if (pendingBefore > 0 && !force) {
      return {
        disconnected: false,
        wiped: false,
        keptLocalCount: 0,
        hasUnsynced: true,
        error: "Pending changes have not been synced.",
      };
    }

    if (keepLocalCopies) {
      const entries = await EntryStorage.get();
      if (
        entries.some((e) => !e.secret && e.keyId === ACCOUNT_VAULT_KEY_ID)
      ) {
        return {
          disconnected: false,
          wiped: false,
          keptLocalCount: 0,
          hasUnsynced: false,
          error:
            "Some vault entries could not be decrypted. Unlock your vault before keeping local copies.",
        };
      }

      await GoogleDriveSync.revokeToken(account.accessToken);
      await EntryStorage.replaceAllWithLocalEntries(entries);
      await clearAccountSession({ keepUsageStats: true });
      this.notifyVaultUpdated();
      return {
        disconnected: true,
        wiped: false,
        keptLocalCount: entries.length,
        hasUnsynced: false,
      };
    }

    await GoogleDriveSync.revokeToken(account.accessToken);
    await this.wipeAllLocalSecrets();
    this.notifyVaultUpdated();
    return {
      disconnected: true,
      wiped: true,
      keptLocalCount: 0,
      hasUnsynced: false,
    };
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

  static notifyAutolockReset(): void {
    try {
      chrome.runtime?.sendMessage?.({ action: "resetAutolock" }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // Ignore outside extension runtime
    }
  }
}
