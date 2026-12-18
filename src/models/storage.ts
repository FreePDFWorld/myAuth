import { Encryption } from "./encryption";
import { OTPEntry, OTPType, OTPAlgorithm, CodeState, DataType } from "./otp";
import { StorageLocation, UserSettings } from "./settings";
import {
  RESERVED_STORAGE_KEYS,
  clearLocalRecoveryData,
  getAccountSession,
  getActiveVaultKey,
  markEntriesDirty,
  markEntryDeleted,
  markEntryDirty,
} from "./syncStorage";
import { decryptVaultPayload, encryptVaultPayload } from "./vaultCrypto";

export const ACCOUNT_VAULT_KEY_ID = "myauth-account";

export class BrowserStorage {
  private static migrationPromise: Promise<void> | null = null;

  static async migrateLegacySyncToLocalIfNeeded(): Promise<void> {
    if (this.migrationPromise) {
      return this.migrationPromise;
    }

    this.migrationPromise = (async () => {
      await UserSettings.updateItems();
      if (UserSettings.items.migratedLegacySync) {
        return;
      }

      const localData = await chrome.storage.local.get();
      const hasLocalEntries = Object.keys(localData).some(
        (k) => !RESERVED_STORAGE_KEYS.has(k)
      );
      const account = await getAccountSession();

      if (!hasLocalEntries && !account && chrome.storage.sync) {
        try {
          const syncData = await chrome.storage.sync.get();
          const syncKeys = Object.keys(syncData).filter(
            (k) => !RESERVED_STORAGE_KEYS.has(k)
          );
          if (syncKeys.length > 0) {
            const toCopy: Record<string, unknown> = {};
            for (const key of syncKeys) {
              toCopy[key] = syncData[key];
            }
            await chrome.storage.local.set(toCopy);
          }
        } catch {
          // Ignore if chrome.storage.sync is unavailable
        }
      }

      UserSettings.items.migratedLegacySync = true;
      UserSettings.items.storageLocation = StorageLocation.Local;
      await UserSettings.commitItems();
    })();

    try {
      await this.migrationPromise;
    } finally {
      this.migrationPromise = null;
    }
  }

  static async get() {
    await this.migrateLegacySyncToLocalIfNeeded();

    const removeOtherData = function (items: Record<string, unknown>): void {
      for (const reserved of RESERVED_STORAGE_KEYS) {
        delete items[reserved];
      }

      for (const itemId in items) {
        const item = items[itemId];

        if (
          item !== null &&
          typeof item === "object" &&
          "dataType" in item &&
          item.dataType === "Key"
        ) {
          delete items[itemId];
        }
      }
    };

    const items = (await chrome.storage.local.get()) as {
      [key: string]: OTPStorage;
    };

    removeOtherData(items);

    return items;
  }

  static async getKeys(): Promise<OldKey | Key[]> {
    await this.migrateLegacySyncToLocalIfNeeded();

    const data = (await chrome.storage.local.get()) as Record<string, unknown>;

    if (data && typeof data === "object" && "key" in data) {
      if (isOldKey(data.key)) {
        return data.key;
      } else {
        console.error("'key' is malformed!");
      }
    }

    const keys: Key[] = [];
    if (data && typeof data === "object") {
      for (const record in data) {
        const key = data[record];
        if (isKey(key)) {
          keys.push(key);
        }
      }
    }

    return keys;
  }

  static async set(data: object) {
    await chrome.storage.local.set(data);
  }

  static async remove(data: string | string[]) {
    await chrome.storage.local.remove(data);
  }

  static async clearLogs() {
    const data = await chrome.storage.local.get();
    await chrome.storage.local.clear();
    await chrome.storage.local.set(data);
  }
}

export function isOldKey(key: unknown): key is OldKey {
  return Boolean(
    key &&
      typeof key === "object" &&
      "enc" in key &&
      "hash" in key &&
      key.enc &&
      key.hash &&
      typeof key.enc === "string" &&
      typeof key.hash === "string"
  );
}

function isKey(key: unknown): key is Key {
  return Boolean(
    key &&
      typeof key === "object" &&
      "dataType" in key &&
      "id" in key &&
      "salt" in key &&
      key.dataType === "Key" &&
      key.id &&
      key.salt &&
      typeof key.id === "string" &&
      typeof key.salt === "string"
  );
}

export class EntryStorage {
  static serializeRawPayload(entry: OTPEntryInterface): RawOTPStorage {
    const storageItem: RawOTPStorage = {
      encrypted: false,
      hash: entry.hash,
      index: entry.index,
      type: OTPType[entry.type],
      secret: entry.secret || "",
      dataType: DataType.OTPStorage,
    };

    if (entry.pinned) {
      storageItem.pinned = true;
    }

    if (entry.folder) {
      storageItem.folder = entry.folder;
    }

    if (entry.type === OTPType.hotp || entry.type === OTPType.hhex) {
      storageItem.counter = entry.counter;
    }

    if (entry.period && entry.period !== 30) {
      storageItem.period = entry.period;
    }

    if (entry.issuer) {
      storageItem.issuer = entry.issuer;
    }

    if (entry.account) {
      storageItem.account = entry.account;
    }

    if (entry.digits && entry.digits !== 6) {
      storageItem.digits = entry.digits;
    }

    if (entry.algorithm && entry.algorithm !== OTPAlgorithm.SHA1) {
      storageItem.algorithm = OTPAlgorithm[entry.algorithm];
    }

    return storageItem;
  }

  private static async getVaultStorageFromEntry(
    entry: OTPEntry,
    vaultKey: CryptoKey | null
  ): Promise<OTPStorage> {
    if (vaultKey && entry.secret) {
      const payload = this.serializeRawPayload(entry);
      const { ciphertext, iv } = await encryptVaultPayload(vaultKey, payload);
      return {
        dataType: "MyAuthVaultEntry",
        hash: entry.hash,
        ciphertext,
        iv,
        index: entry.index,
        updatedAt: Date.now(),
      };
    }

    if (!entry.secret && entry.keyId === ACCOUNT_VAULT_KEY_ID && entry.encData) {
      return {
        dataType: "MyAuthVaultEntry",
        hash: entry.hash,
        ciphertext: entry.encData,
        iv: "",
        index: entry.index,
        updatedAt: Date.now(),
      };
    }

    return this.getOTPStorageFromEntry(entry);
  }

  private static getOTPStorageFromEntry(
    entry: OTPEntry,
    unencrypted?: boolean
  ): OTPStorage {
    let secret: string;
    if (!entry.secret && entry.encData && entry.keyId) {
      return {
        dataType: DataType.EncOTPStorage,
        keyId: entry.keyId,
        data: entry.encData,
        index: entry.index,
      };
    } else if (entry.secret) {
      secret = entry.secret;
    } else {
      secret = "";
      console.warn("Invalid entry", entry);
    }

    let encrypted = entry.encryption?.getEncryptionStatus() || false;

    if (unencrypted && entry.secret) {
      secret = entry.secret;
      encrypted = false;
    }

    const storageItem: RawOTPStorage = {
      encrypted,
      hash: entry.hash,
      index: entry.index,
      type: OTPType[entry.type],
      secret,
    };

    if (entry.pinned) {
      storageItem.pinned = true;
    }

    if (entry.folder) {
      storageItem.folder = entry.folder;
    }

    if (entry.type === OTPType.hotp || entry.type === OTPType.hhex) {
      storageItem.counter = entry.counter;
    }

    if (entry.period && entry.period !== 30) {
      storageItem.period = entry.period;
    }

    if (entry.issuer) {
      storageItem.issuer = entry.issuer;
    }

    if (entry.account) {
      storageItem.account = entry.account;
    }

    if (entry.digits && entry.digits !== 6) {
      storageItem.digits = entry.digits;
    }

    if (entry.algorithm && entry.algorithm !== OTPAlgorithm.SHA1) {
      storageItem.algorithm = OTPAlgorithm[entry.algorithm];
    }

    if (entry.encryption?.getEncryptionKeyId()) {
      storageItem.keyId = entry.encryption.getEncryptionKeyId();
    }

    storageItem.dataType = DataType.OTPStorage;

    if (
      !unencrypted &&
      encrypted &&
      entry.encryption?.getEncryptionStatus() &&
      entry.encryption.getEncryptionKeyId()
    ) {
      const encData = entry.encryption.getEncryptedString(
        JSON.stringify(storageItem)
      );
      return {
        dataType: DataType.EncOTPStorage,
        data: encData,
        keyId: entry.encryption.getEncryptionKeyId(),
        index: entry.index,
      };
    } else if (encrypted) {
      console.error("Could not encrypt malformed entry: ", entry);
    }

    return storageItem;
  }

  static ensureUniqueIndex(data: { [hash: string]: OTPStorage }) {
    const tempEntryArray: [hash: string, storage: OTPStorage][] = [];

    for (const hash of Object.keys(data)) {
      if (
        RESERVED_STORAGE_KEYS.has(hash) ||
        (data[hash] as { dataType: string }).dataType === "Key" ||
        !this.isValidEntry(data, hash)
      ) {
        continue;
      }
      tempEntryArray.push([hash, data[hash]]);
    }

    tempEntryArray.sort((a, b) => a[1].index - b[1].index);

    let i = 0;
    const newData: { [hash: string]: OTPStorage } = tempEntryArray.reduce(
      (previous: { [hash: string]: OTPStorage }, entry) => {
        const mergedData = {
          ...previous,
          [entry[0]]: { ...entry[1], index: i },
        };
        i += 1;
        return mergedData;
      },
      {}
    );

    return newData;
  }

  private static isOTPStorage(entry: unknown) {
    if (typeof entry !== "object" || !entry) {
      return false;
    }

    return "secret" in entry || "data" in entry || "ciphertext" in entry;
  }

  private static isValidEntry(
    _data: { [hash: string]: OTPStorage },
    hash: string
  ) {
    if (typeof _data[hash] !== "object") {
      return false;
    }
    return this.isOTPStorage(_data[hash]);
  }

  static async hasEncryptionKey(): Promise<boolean> {
    const keys = await BrowserStorage.getKeys();
    if (isOldKey(keys)) {
      return true;
    }
    return keys.length !== 0;
  }

  static async hasAccountVaultEntries(): Promise<boolean> {
    const data = await BrowserStorage.get();
    return Object.values(data).some(
      (item) => item && item.dataType === "MyAuthVaultEntry"
    );
  }

  static getExport(data: OTPEntryInterface[], encrypted?: boolean) {
    try {
      const exportData: { [hash: string]: OTPStorage } = {};
      for (const entry of data) {
        if (entry.code === CodeState.Encrypted || !entry.secret) {
          continue;
        }

        exportData[entry.hash] = this.getOTPStorageFromEntry(entry, !encrypted);
      }
      return exportData;
    } catch (error) {
      return error;
    }
  }

  static async import(
    encryption: Encryption,
    data: { [hash: string]: RawOTPStorage }
  ) {
    let _data = await BrowserStorage.get();
    const vaultKey = await getActiveVaultKey();
    const importedHashes: string[] = [];

    for (const hash of Object.keys(data)) {
      if (!data[hash].secret || data[hash].encrypted) {
        continue;
      }

      const rawAlgorithm = data[hash].algorithm;
      const entryData: {
        account: string;
        folder: string;
        encrypted: false;
        index: number;
        issuer: string;
        secret: string;
        type: OTPType;
        counter: number;
        period: number;
        hash: string;
        digits: number;
        algorithm: OTPAlgorithm;
        pinned: boolean;
      } = {
        type: (parseInt(data[hash].type) as OTPType) || OTPType[OTPType.totp],
        index: data[hash].index || 0,
        issuer: data[hash].issuer || "",
        account: data[hash].account || "",
        folder: (data[hash].folder || "").trim(),
        encrypted: false,
        secret: data[hash].secret,
        counter: data[hash].counter || 0,
        period: data[hash].period || 30,
        digits: data[hash].digits || 6,
        algorithm: rawAlgorithm
          ? (parseInt(rawAlgorithm) as OTPAlgorithm)
          : OTPAlgorithm.SHA1,
        pinned: data[hash].pinned || false,
        hash: data[hash].hash || hash,
      };

      if (isNaN(entryData.period) || entryData.period <= 0) {
        entryData.period = 30;
      }
      if (entryData.digits > 10 || entryData.digits < 1) {
        entryData.digits = 6;
      }
      if (!OTPAlgorithm[entryData.algorithm]) {
        entryData.algorithm = OTPAlgorithm.SHA1;
      }

      if (/^(blz-|bliz-)/.test(entryData.secret)) {
        const secretMatches = entryData.secret.match(/^(blz-|bliz-)(.*)/);
        if (secretMatches && secretMatches.length >= 3) {
          entryData.secret = secretMatches[2];
          entryData.type = OTPType.battle;
        }
      }

      if (/^stm-/.test(entryData.secret)) {
        const secretMatches = entryData.secret.match(/^stm-(.*)/);
        if (secretMatches && secretMatches.length >= 2) {
          entryData.secret = secretMatches[1];
          entryData.type = OTPType.steam;
        }
      }

      if (
        !/^[a-z2-7]+=*$/i.test(entryData.secret) &&
        /^[0-9a-f]+$/i.test(entryData.secret) &&
        entryData.type === OTPType.totp
      ) {
        entryData.type = OTPType.hex;
      }

      if (
        !/^[a-z2-7]+=*$/i.test(entryData.secret) &&
        /^[0-9a-f]+$/i.test(entryData.secret) &&
        entryData.type === OTPType.hotp
      ) {
        entryData.type = OTPType.hhex;
      }

      if (
        !/^[a-f0-9]{8}-?[a-f0-9]{4}-?4[a-f0-9]{3}-?[89ab][a-f0-9]{3}-?[a-f0-9]{12}$/.test(
          entryData.hash
        )
      ) {
        entryData.hash = crypto.randomUUID();
      }

      const entry = new OTPEntry(entryData, encryption);
      _data[entryData.hash] = await this.getVaultStorageFromEntry(
        entry,
        vaultKey
      );
      importedHashes.push(entryData.hash);
    }

    _data = this.ensureUniqueIndex(_data);
    await BrowserStorage.set(_data);
    await markEntriesDirty(importedHashes);
  }

  static async add(entry: OTPEntry) {
    const vaultKey = await getActiveVaultKey();
    const stored = await this.getVaultStorageFromEntry(entry, vaultKey);
    await BrowserStorage.set({
      [entry.hash]: stored,
    });
    await markEntryDirty(entry.hash);
  }

  static async update(entry: OTPEntry) {
    let _data = await BrowserStorage.get();
    if (!Object.prototype.hasOwnProperty.call(_data, entry.hash)) {
      throw new Error("Entry to change does not exist.");
    }
    const vaultKey = await getActiveVaultKey();
    _data[entry.hash] = await this.getVaultStorageFromEntry(entry, vaultKey);
    _data = this.ensureUniqueIndex(_data);
    await BrowserStorage.set(_data);
    await markEntryDirty(entry.hash);
  }

  static async set(entries: OTPEntry[]) {
    let _data = await BrowserStorage.get();
    const vaultKey = await getActiveVaultKey();
    const touchedHashes: string[] = [];

    for (const entry of entries) {
      const existing = _data[entry.hash];
      const indexChanged = !existing || existing.index !== entry.index;
      if (
        existing &&
        existing.dataType === "MyAuthVaultEntry" &&
        !indexChanged &&
        !entry.secret
      ) {
        continue;
      }
      _data[entry.hash] = await this.getVaultStorageFromEntry(entry, vaultKey);
      touchedHashes.push(entry.hash);
    }

    _data = this.ensureUniqueIndex(_data);
    await BrowserStorage.set(_data);
    await markEntriesDirty(touchedHashes);
  }

  static buildEntryFromRaw(raw: RawOTPStorage, fallbackHash: string): OTPEntry {
    const hash = raw.hash || fallbackHash;
    const rawType = raw.type || OTPType[OTPType.totp];
    let type: OTPType;
    switch (rawType) {
      case "totp":
        type = OTPType.totp;
        break;
      case "hotp":
        type = OTPType.hotp;
        break;
      case "battle":
        type = OTPType.battle;
        break;
      case "steam":
        type = OTPType.steam;
        break;
      case "hex":
        type = OTPType.hex;
        break;
      case "hhex":
        type = OTPType.hhex;
        break;
      default:
        type = OTPType.totp;
    }

    let period: number | undefined;
    if (type === OTPType.totp && raw.period && raw.period > 0) {
      period = raw.period;
    }

    return new OTPEntry({
      account: raw.account,
      folder: raw.folder,
      encrypted: raw.encrypted,
      hash,
      index: raw.index,
      issuer: raw.issuer,
      secret: raw.secret,
      type,
      counter: raw.counter,
      period,
      digits: raw.digits ? Number(raw.digits) : undefined,
      // @ts-expect-error - it's fine if this ends up undefined
      algorithm: OTPAlgorithm[raw.algorithm],
      pinned: raw.pinned,
    });
  }

  static async get(): Promise<OTPEntry[]> {
    const _data = await BrowserStorage.get();
    const vaultKey = await getActiveVaultKey();
    const data: OTPEntry[] = [];

    for (const hash of Object.keys(_data)) {
      if (
        RESERVED_STORAGE_KEYS.has(hash) ||
        (_data[hash] as { dataType: string }).dataType === "Key" ||
        !this.isValidEntry(_data, hash)
      ) {
        continue;
      }

      const entryData = _data[hash];

      if (entryData.dataType === "MyAuthVaultEntry") {
        if (vaultKey) {
          try {
            const raw = await decryptVaultPayload<RawOTPStorage>(
              vaultKey,
              entryData.ciphertext,
              entryData.iv
            );
            raw.index = entryData.index;
            raw.hash = raw.hash || hash;
            data.push(this.buildEntryFromRaw(raw, hash));
            continue;
          } catch (error) {
            console.warn("Unable to decrypt MyAuthVaultEntry", hash, error);
          }
        }
        data.push(
          new OTPEntry({
            encrypted: true,
            encData: entryData.ciphertext,
            keyId: ACCOUNT_VAULT_KEY_ID,
            hash,
            index: entryData.index,
          })
        );
        continue;
      }

      if (entryData.dataType === "EncOTPStorage") {
        data.push(
          new OTPEntry({
            encrypted: true,
            encData: entryData.data,
            keyId: entryData.keyId,
            hash,
            index: entryData.index,
          })
        );
        continue;
      }

      data.push(this.buildEntryFromRaw(entryData, hash));
    }

    data.sort((a, b) => a.index - b.index);
    return data;
  }

  static async remove(hash: string) {
    await BrowserStorage.remove(hash);
  }

  static async delete(entry: OTPEntry) {
    let _data = await BrowserStorage.get();
    if (Object.prototype.hasOwnProperty.call(_data, entry.hash)) {
      delete _data[entry.hash];
    }
    _data = this.ensureUniqueIndex(_data);
    await BrowserStorage.remove(entry.hash);
    await BrowserStorage.set(_data);
    await markEntryDeleted(entry.hash);
  }

  static async replaceAllWithVaultEntries(
    entries: Array<{
      entry: OTPEntry;
      ciphertext: string;
      iv: string;
      updatedAt: number;
    }>
  ): Promise<void> {
    const existing = await BrowserStorage.get();
    const toRemove = Object.keys(existing).filter(
      (hash) => !RESERVED_STORAGE_KEYS.has(hash)
    );
    if (toRemove.length > 0) {
      await BrowserStorage.remove(toRemove);
    }

    const keys = await BrowserStorage.getKeys();
    if (!isOldKey(keys) && keys.length > 0) {
      await BrowserStorage.remove(keys.map((k) => k.id));
    } else if (isOldKey(keys)) {
      await BrowserStorage.remove("key");
    }
    await clearLocalRecoveryData();

    const nextMap: Record<string, MyAuthVaultEntry> = {};
    entries.sort((a, b) => a.entry.index - b.entry.index);
    entries.forEach((item, idx) => {
      item.entry.index = idx;
      nextMap[item.entry.hash] = {
        dataType: "MyAuthVaultEntry",
        hash: item.entry.hash,
        ciphertext: item.ciphertext,
        iv: item.iv,
        index: idx,
        updatedAt: item.updatedAt,
      };
    });

    if (Object.keys(nextMap).length > 0) {
      await BrowserStorage.set(nextMap);
    }
  }

  static async replaceAllWithLocalEntries(entries: OTPEntry[]): Promise<void> {
    const existing = await BrowserStorage.get();
    const toRemove = Object.keys(existing).filter(
      (hash) => !RESERVED_STORAGE_KEYS.has(hash)
    );
    if (toRemove.length > 0) {
      await BrowserStorage.remove(toRemove);
    }

    const keys = await BrowserStorage.getKeys();
    if (!isOldKey(keys) && keys.length > 0) {
      await BrowserStorage.remove(keys.map((k) => k.id));
    } else if (isOldKey(keys)) {
      await BrowserStorage.remove("key");
    }
    await clearLocalRecoveryData();

    const nextMap: Record<string, RawOTPStorage> = {};
    const ordered = entries
      .filter((entry) => Boolean(entry.secret))
      .slice()
      .sort((a, b) => a.index - b.index);

    ordered.forEach((entry, idx) => {
      entry.index = idx;
      nextMap[entry.hash] = this.serializeRawPayload(entry);
    });

    if (Object.keys(nextMap).length > 0) {
      await BrowserStorage.set(nextMap);
    }
  }
}

export class ManagedStorage {
  static get<T>(key: string): T | undefined;
  static get<T>(key: string, defaultValue: T): T;
  static get<T>(key: string, defaultValue?: T) {
    const managedStoragePromise = new Promise(
      (resolve: (result: T | undefined) => void) => {
        if (chrome.storage.managed) {
          chrome.storage.managed.get((data) => {
            if (chrome.runtime.lastError) {
              return resolve(defaultValue);
            }
            if (data) {
              if (data[key]) {
                return resolve(data[key]);
              }
            }
            return resolve(defaultValue);
          });
        } else {
          resolve(defaultValue);
        }
      }
    );

    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => resolve(defaultValue), 10);
    });

    return Promise.race([managedStoragePromise, timeoutPromise]);
  }
}
