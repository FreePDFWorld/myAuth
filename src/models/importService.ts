import * as CryptoJS from "crypto-js";
import { Encryption } from "./encryption";
import { dedupeImportEntries, parseOtpAuthLines } from "./importers";
import { EntryStorage } from "./storage";
import { SyncService } from "./sync";

export async function decryptBackupData(
  backupData: { [hash: string]: OTPStorage | Key },
  passphrase: string | null
) {
  const decryptedBackupData: { [hash: string]: RawOTPStorage } = {};
  const keys: Map<string, string | null> = new Map();
  for (const hash in backupData) {
    const unknownStorageItem = backupData[hash];
    if (
      typeof unknownStorageItem !== "object" ||
      unknownStorageItem.dataType === "Key" ||
      unknownStorageItem.dataType === "MyAuthVaultEntry"
    ) {
      continue;
    }
    let storageItem: RawOTPStorage;
    if (unknownStorageItem.dataType === "EncOTPStorage") {
      if (!passphrase) {
        continue;
      }

      if (!keys.has(unknownStorageItem.keyId)) {
        keys.set(
          unknownStorageItem.keyId,
          await findAndUnlockKey(
            backupData,
            unknownStorageItem.keyId,
            passphrase
          )
        );
      }
      const decryptKey = keys.get(unknownStorageItem.keyId);
      if (!decryptKey) {
        continue;
      }

      storageItem = {
        ...unknownStorageItem,
        ...JSON.parse(
          CryptoJS.AES.decrypt(unknownStorageItem.data, decryptKey).toString(
            CryptoJS.enc.Utf8
          )
        ),
        encrypted: false,
      };
    } else {
      storageItem = unknownStorageItem;
    }
    if (!storageItem.secret) {
      continue;
    }
    if (storageItem.encrypted && !passphrase) {
      continue;
    }
    if (storageItem.encrypted && passphrase) {
      try {
        storageItem.secret = CryptoJS.AES.decrypt(
          storageItem.secret,
          passphrase
        ).toString(CryptoJS.enc.Utf8);
        storageItem.encrypted = false;
      } catch {
        continue;
      }
    }
    if (!storageItem.secret) {
      continue;
    }
    decryptedBackupData[hash] = storageItem;
  }
  return decryptedBackupData;
}

async function findAndUnlockKey(
  importData: { [key: string]: OTPStorage | Key },
  keyId: string,
  password: string
): Promise<string | null> {
  if (!(keyId in importData)) {
    return null;
  }

  const key = importData[keyId];
  if (key.dataType !== "Key" || key.id !== keyId) {
    return null;
  }

  const rawHash = await new Promise((resolve: (value: string) => void) => {
    const iframe = document.getElementById("argon-sandbox");
    const message = {
      action: "hash",
      value: password,
      salt: key.salt,
    };
    if (iframe) {
      const listener = (response: MessageEvent) => {
        if (response.source !== (iframe as HTMLIFrameElement).contentWindow) {
          return;
        }
        window.removeEventListener("message", listener);
        resolve(response.data.response);
      };
      window.addEventListener("message", listener);
      // @ts-expect-error bad typings
      iframe.contentWindow.postMessage(message, "*");
    } else {
      resolve("");
    }
  });

  const possibleHash = rawHash.split("$")[5];
  if (!possibleHash) {
    throw new Error("argon2 did not return a hash!");
  }

  const isCorrectPassword = await new Promise(
    (resolve: (value: string) => void) => {
      const iframe = document.getElementById("argon-sandbox");
      const message = {
        action: "verify",
        value: possibleHash,
        hash: key.hash,
      };
      if (iframe) {
        const listener = (response: MessageEvent) => {
          if (response.source !== (iframe as HTMLIFrameElement).contentWindow) {
            return;
          }
          window.removeEventListener("message", listener);
          resolve(response.data.response);
        };
        window.addEventListener("message", listener);
        // @ts-expect-error bad typings
        iframe.contentWindow.postMessage(message, "*");
      } else {
        resolve("");
      }
    }
  );

  if (!isCorrectPassword) {
    return null;
  }

  return possibleHash;
}

export async function getEntryDataFromOTPAuthPerLine(importCode: string) {
  return parseOtpAuthLines(importCode);
}

export async function resolveActiveEncryptionFromSession(): Promise<Encryption> {
  const { cachedPassphrase, cachedKeyId } =
    await chrome.storage.session.get();
  return new Encryption(cachedPassphrase, cachedKeyId);
}

export async function commitParsedImport(params: {
  encryption?: Encryption;
  rawEntries: { [hash: string]: RawOTPStorage };
  skipDuplicates: boolean;
}): Promise<{ importedCount: number; duplicateCount: number }> {
  const encryption =
    params.encryption || (await resolveActiveEncryptionFromSession());
  const existing = await EntryStorage.get();
  if (encryption.getEncryptionStatus()) {
    for (const item of existing) {
      await item.applyEncryption(encryption);
    }
  }

  let toImport = params.rawEntries;
  let duplicateCount = 0;

  if (params.skipDuplicates) {
    const deduped = dedupeImportEntries(params.rawEntries, existing);
    toImport = deduped.unique;
    duplicateCount = deduped.duplicateCount;
  }

  const importedCount = Object.keys(toImport).length;
  if (importedCount > 0) {
    await EntryStorage.import(encryption, toImport);
    await SyncService.autoSyncIfEnabled();
    SyncService.notifyVaultUpdated();
  }

  return { importedCount, duplicateCount };
}
