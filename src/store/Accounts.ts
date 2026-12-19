import { EntryStorage, BrowserStorage, isOldKey } from "../models/storage";
import { Encryption } from "../models/encryption";
import * as CryptoJS from "crypto-js";
import { OTPType, OTPAlgorithm, DataType } from "../models/otp";
import { ActionContext } from "vuex";
import { getSiteName, getMatchedEntriesHash } from "../utils";
import { isChromium } from "../browser";
import { UserSettings } from "../models/settings";
import { SyncService } from "../models/sync";
import {
  clearLocalRecoveryData,
  getAccountSession,
  getActiveVaultKey,
  getLocalRecoveryData,
  saveLocalRecoveryData,
} from "../models/syncStorage";
import {
  DEFAULT_KDF_ITERATIONS,
  decryptVaultPayload,
  deriveRecoveryWrapKey,
  encryptVaultPayload,
  generateRecoveryKey,
  generateSaltBase64,
} from "../models/vaultCrypto";

const LegacyEncryption = "LegacyEncryption";

export class Accounts implements Module {
  async getModule() {
    const cachedKeyInfo = await this.getCachedKeyInfo();
    const encryption: Map<string, EncryptionInterface> = new Map();
    if (cachedKeyInfo.cachedKeyId) {
      encryption.set(
        cachedKeyInfo.cachedKeyId,
        new Encryption(
          cachedKeyInfo.cachedPassphrase,
          cachedKeyInfo.cachedKeyId
        )
      );
    }

    const account = await getAccountSession();
    const vaultKey = account ? await getActiveVaultKey() : null;
    const isAccountLocked = Boolean(account && (account.locked || !vaultKey));
    const hasLocalKey = await EntryStorage.hasEncryptionKey();
    const hasLocalRecoveryKey = Boolean(await getLocalRecoveryData());
    const shouldShowPassphrase = isAccountLocked || hasLocalKey;
    const entries = shouldShowPassphrase ? [] : await this.getEntries();

    await UserSettings.updateItems();

    return {
      state: {
        entries,
        encryption,
        defaultEncryption: cachedKeyInfo.cachedKeyId || "",
        OTPType,
        OTPAlgorithm,
        shouldShowPassphrase,
        sectorStart: false,
        sectorOffset: 0,
        second: 0,
        filter: true,
        siteName: await getSiteName(),
        showSearch: false,
        exportData: await EntryStorage.getExport(entries),
        exportEncData: await EntryStorage.getExport(entries, true),
        keys: await BrowserStorage.getKeys(),
        wrongPassword: false,
        hasLocalRecoveryKey,
        initComplete: false,
      },
      getters: {
        shouldFilter(
          state: AccountsState,
          getters: { matchedEntries: string[] }
        ) {
          return (
            UserSettings.items.smartFilter === true &&
            getters.matchedEntries.length
          );
        },
        matchedEntries: (state: AccountsState) => {
          return getMatchedEntriesHash(state.siteName, state.entries);
        },
        currentlyEncrypted(state: AccountsState) {
          for (const entry of state.entries) {
            if (entry.secret === null) {
              return true;
            }
          }
          return false;
        },
        entries(state: AccountsState) {
          const pinnedEntries = state.entries.filter((entry) => entry.pinned);
          const unpinnedEntries = state.entries.filter(
            (entry) => !entry.pinned
          );
          return [...pinnedEntries, ...unpinnedEntries];
        },
      },
      mutations: {
        stopFilter(state: AccountsState) {
          state.filter = false;
        },
        showSearch(state: AccountsState) {
          state.showSearch = true;
        },
        updateCodes(state: AccountsState) {
          let second = new Date().getSeconds();
          if (UserSettings.items.offset) {
            second += Number(UserSettings.items.offset) + 60;
          }

          second = second % 60;
          state.second = second;

          let currentlyEncrypted = false;
          for (const entry of state.entries) {
            if (entry.secret === null) {
              currentlyEncrypted = true;
            }
          }

          if (
            !state.sectorStart &&
            state.entries.length > 0 &&
            !currentlyEncrypted
          ) {
            state.sectorStart = true;
            state.sectorOffset = -second;
          }

          const entries = state.entries as OTPEntryInterface[];
          for (let i = 0; i < entries.length; i++) {
            if (
              entries[i].type !== OTPType.hotp &&
              entries[i].type !== OTPType.hhex
            ) {
              entries[i].generate();
            }
          }
        },
        loadCodes(state: AccountsState, newCodes: OTPEntryInterface[]) {
          state.entries = newCodes;
        },
        moveCode(state: AccountsState, opts: { from: number; to: number }) {
          state.entries.splice(
            opts.to,
            0,
            state.entries.splice(opts.from, 1)[0]
          );

          for (let i = 0; i < state.entries.length; i++) {
            if (state.entries[i].index !== i) {
              state.entries[i].index = i;
            }
          }
        },
        pinEntry(state: AccountsState, entry: OTPEntryInterface) {
          const target = state.entries.find((item) => item.hash === entry.hash);
          if (target) {
            target.pinned = !target.pinned;
          }
        },
        updateExport(
          state: AccountsState,
          exportData: { [k: string]: OTPEntryInterface }
        ) {
          state.exportData = exportData;
        },
        updateEncExport(
          state: AccountsState,
          data: {
            entries: { [k: string]: OTPEntryInterface };
            keys: Key[] | OldKey;
          }
        ) {
          if (isOldKey(data.keys)) {
            return;
          }

          const keys = data.keys.reduce((prev: { [id: string]: Key }, key) => {
            prev[key.id] = key;
            return prev;
          }, {});
          state.exportEncData = { ...data.entries, ...keys };
        },
        wrongPassword(state: AccountsState, flag = true) {
          state.wrongPassword = flag;
        },
        setHasLocalRecoveryKey(state: AccountsState, flag: boolean) {
          state.hasLocalRecoveryKey = flag;
        },
        setPassphraseState(
          state: AccountsState,
          payload: {
            shouldShowPassphrase: boolean;
            defaultEncryption?: string;
          }
        ) {
          state.shouldShowPassphrase = payload.shouldShowPassphrase;
          if (payload.defaultEncryption !== undefined) {
            state.defaultEncryption = payload.defaultEncryption;
          }
        },
        initComplete(state: AccountsState) {
          state.initComplete = true;
        },
      },
      actions: {
        resetLocalVault: async (state: ActionContext<AccountsState, object>) => {
          state.state.encryption.clear();
          state.commit("setPassphraseState", {
            shouldShowPassphrase: false,
            defaultEncryption: "",
          });
          state.commit("wrongPassword", false);
          state.commit("loadCodes", []);
          state.commit("updateExport", {});
          state.commit("updateEncExport", { entries: {}, keys: [] });
          state.commit("initComplete");
        },
        lockLocalVault: async (state: ActionContext<AccountsState, object>) => {
          state.state.encryption.clear();
          state.commit("setPassphraseState", {
            shouldShowPassphrase: true,
            defaultEncryption: "",
          });
          state.commit("wrongPassword", false);
          state.commit("setHasLocalRecoveryKey", Boolean(await getLocalRecoveryData()));
          state.commit("loadCodes", []);
          state.commit("updateExport", {});
          state.commit("updateEncExport", { entries: {}, keys: [] });
        },
        recoverWithRecoveryKey: async (
          state: ActionContext<AccountsState, object>,
          payload: { recoveryKey: string; newPassword: string }
        ): Promise<{
          ok: boolean;
          error?: string;
          syncedToDrive?: boolean;
          newRecoveryKey?: string;
        }> => {
          const account = await getAccountSession();
          if (account && (account.locked || !(await getActiveVaultKey()))) {
            const res = await SyncService.unlockAndResetWithRecoveryKey({
              recoveryKey: payload.recoveryKey,
              newPassphrase: payload.newPassword,
            });
            if (!res.unlocked) {
              return { ok: false, error: res.error };
            }
            state.commit("setPassphraseState", {
              shouldShowPassphrase: false,
            });
            state.commit("wrongPassword", false);
            await state.dispatch("updateEntries");
            await state.dispatch("sync/refreshState", null, { root: true });
            state.commit("style/hideInfo", true, { root: true });
            return { ok: true, syncedToDrive: res.syncedToDrive };
          }

          // Local-only Argon2 vault recovery
          const rec = await getLocalRecoveryData();
          if (!rec) {
            return {
              ok: false,
              error: "No Recovery Key is configured for this local vault.",
            };
          }
          if (!payload.newPassword) {
            return { ok: false, error: "Enter a new password." };
          }

          let unwrapped: { keyId: string; saltedHash: string };
          try {
            const recKey = await deriveRecoveryWrapKey(
              payload.recoveryKey,
              rec.salt,
              rec.iterations
            );
            unwrapped = await decryptVaultPayload<{
              keyId: string;
              saltedHash: string;
            }>(recKey, rec.wrapped.ciphertext, rec.wrapped.iv);
          } catch {
            return { ok: false, error: "Recovery Key is invalid." };
          }

          if (!unwrapped?.keyId || !unwrapped?.saltedHash) {
            return { ok: false, error: "Recovery Key payload is invalid." };
          }

          state.state.encryption.set(
            unwrapped.keyId,
            new Encryption(unwrapped.saltedHash, unwrapped.keyId)
          );
          state.state.defaultEncryption = unwrapped.keyId;
          await state.dispatch("updateEntries");

          const newRecoveryKey = (await state.dispatch(
            "changePassphrase",
            payload.newPassword
          )) as string;

          state.commit("setPassphraseState", { shouldShowPassphrase: false });
          state.commit("wrongPassword", false);
          return { ok: true, newRecoveryKey };
        },
        resetEntireVault: async (
          state: ActionContext<AccountsState, object>
        ) => {
          await SyncService.wipeAllLocalSecrets();
          await clearLocalRecoveryData();
          if (chrome.storage.session) {
            await chrome.storage.session.clear();
          }
          state.commit("setHasLocalRecoveryKey", false);
          await state.dispatch("resetLocalVault");
          await state.dispatch("sync/refreshState", null, { root: true });
          state.commit("advisor/updateInsight", null, { root: true });
          state.commit("style/hideInfo", true, { root: true });
        },
        refreshExports: async (state: ActionContext<AccountsState, object>) => {
          state.commit(
            "updateExport",
            await EntryStorage.getExport(state.state.entries)
          );
          state.commit("updateEncExport", {
            entries: await EntryStorage.getExport(state.state.entries, true),
            keys: await BrowserStorage.getKeys(),
          });
        },
        deleteCode: async (
          state: ActionContext<AccountsState, object>,
          hash: string
        ) => {
          const index = state.state.entries.findIndex(
            (entry) => entry.hash === hash
          );
          if (index > -1) {
            state.state.entries.splice(index, 1);
          }
          state.commit(
            "updateExport",
            await EntryStorage.getExport(state.state.entries)
          );
          state.commit("updateEncExport", {
            entries: await EntryStorage.getExport(state.state.entries, true),
            keys: await BrowserStorage.getKeys(),
          });
        },
        addCode: async (
          state: ActionContext<AccountsState, object>,
          entry: OTPEntryInterface
        ) => {
          state.state.entries.unshift(entry);
          state.commit(
            "updateExport",
            await EntryStorage.getExport(state.state.entries)
          );
          state.commit("updateEncExport", {
            entries: await EntryStorage.getExport(state.state.entries, true),
            keys: await BrowserStorage.getKeys(),
          });
        },
        applyPassphrase: async (
          state: ActionContext<AccountsState, object>,
          password: string
        ) => {
          if (!password) {
            return;
          }

          state.commit("wrongPassword", false);
          state.commit("currentView/changeView", "LoadingPage", { root: true });

          const account = await getAccountSession();
          if (account && (account.locked || !(await getActiveVaultKey()))) {
            const unlocked = await SyncService.unlockAccountVault(password);
            if (!unlocked) {
              state.commit("wrongPassword", true);
              state.commit("currentView/changeView", "EnterPasswordPage", {
                root: true,
              });
              return;
            }
            state.commit("setPassphraseState", {
              shouldShowPassphrase: false,
            });
            await state.dispatch("updateEntries");
            await state.dispatch("sync/refreshState", null, { root: true });
            state.commit("currentView/changeView", "", { root: true });
            state.commit("style/hideInfo", true, { root: true });
            return;
          }

          // Local Argon2 vault unlock
          let saltedHash = "";
          let migrationNeeded = false;
          const encKeys = await BrowserStorage.getKeys();
          if (isOldKey(encKeys)) {
            const key = CryptoJS.AES.decrypt(encKeys.enc, password).toString();
            const isCorrectPassword = await postArgonMessage({
              action: "verify",
              value: key,
              hash: encKeys.hash,
            });

            if (!isCorrectPassword) {
              state.commit("wrongPassword", true);
              state.commit("currentView/changeView", "EnterPasswordPage", {
                root: true,
              });
              return;
            }

            state.state.encryption.set(
              LegacyEncryption,
              new Encryption(key, LegacyEncryption)
            );
            migrationNeeded = true;
          } else if (encKeys.length === 0) {
            state.state.encryption.set(
              LegacyEncryption,
              new Encryption(password, LegacyEncryption)
            );
            await state.dispatch("updateEntries");

            if (state.getters.currentlyEncrypted) {
              state.commit("wrongPassword", true);
              state.commit("currentView/changeView", "EnterPasswordPage", {
                root: true,
              });
              return;
            }

            migrationNeeded = true;
          } else {
            for (const key of encKeys) {
              const rawHash = (await postArgonMessage({
                action: "hash",
                value: password,
                salt: key.salt,
              })) as string;

              const possibleHash = rawHash.split("$")[5];
              if (!possibleHash) {
                throw new Error("argon2 did not return a hash!");
              }

              const isCorrectPassword = await postArgonMessage({
                action: "verify",
                value: possibleHash,
                hash: key.hash,
              });

              if (isCorrectPassword) {
                state.state.encryption.set(
                  key.id,
                  new Encryption(possibleHash, key.id)
                );
                state.state.defaultEncryption = key.id;
                saltedHash = possibleHash;
              }
            }

            await state.dispatch("updateEntries");

            if (!saltedHash) {
              state.commit("wrongPassword", true);
              state.commit("currentView/changeView", "EnterPasswordPage", {
                root: true,
              });
              return;
            }
          }

          if (migrationNeeded) {
            const rawSaltedHash = await genHash(password);
            const salt = window.atob(rawSaltedHash.split("$")[4]);
            saltedHash = rawSaltedHash.split("$")[5];
            const hashOfHash = await genHash(saltedHash);

            if (!saltedHash || !hashOfHash) {
              throw new Error("argon2 did not return a hash!");
            }

            const key: Key = {
              dataType: DataType.Key,
              id: crypto.randomUUID(),
              salt: salt,
              hash: hashOfHash,
              version: 3,
            };
            const newEncryption = new Encryption(saltedHash, key.id);
            state.state.encryption.set(key.id, newEncryption);
            state.state.defaultEncryption = key.id;

            const toRemove: string[] = [];
            for (const entry of state.state.entries) {
              if (!entry.secret) {
                continue;
              }
              await entry.changeEncryption(newEncryption);
              if (
                /[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}/i.test(
                  entry.hash
                )
              ) {
                toRemove.push(entry.hash);
                entry.genUUID();
              }
            }

            await BrowserStorage.set({ [key.id]: key });
            await EntryStorage.set(state.state.entries);
            await BrowserStorage.remove(toRemove);
            await BrowserStorage.remove("key");
            await state.dispatch("updateEntries");
          }

          if (!saltedHash) {
            throw new Error("Empty saltedHash! This should never happen.");
          }

          let needUpdateStorage = false;
          const defaultEncryption = state.state.encryption.get(
            state.state.defaultEncryption
          );
          if (!defaultEncryption) {
            throw new Error(
              "defaultEncryption is empty, this should never happen!"
            );
          }
          for (const entry of state.state.entries) {
            if (
              entry.encryption?.getEncryptionKeyId() !==
              state.state.defaultEncryption
            ) {
              await entry.changeEncryption(defaultEncryption);
              needUpdateStorage = true;
            }
          }

          if (needUpdateStorage) {
            await EntryStorage.set(state.state.entries);
            await state.dispatch("updateEntries");
          }

          if (!state.getters.currentlyEncrypted) {
            chrome.runtime.sendMessage({
              action: "cachePassphrase",
              value: saltedHash,
              keyId: defaultEncryption.getEncryptionKeyId(),
            });
          }

          state.commit("setPassphraseState", { shouldShowPassphrase: false });
          state.commit("currentView/changeView", "", { root: true });
          state.commit("style/hideInfo", true, { root: true });
        },
        changePassphrase: async (
          state: ActionContext<AccountsState, object>,
          password: string
        ) => {
          if (password) {
            const rawSaltedHash = await genHash(password);
            const salt = window.atob(rawSaltedHash.split("$")[4]);
            const saltedHash = rawSaltedHash.split("$")[5];
            const hashOfHash = await genHash(saltedHash);

            if (!saltedHash || !hashOfHash) {
              throw new Error("argon2 did not return a hash!");
            }

            const removeKeys: string[] = [];
            const keys = await BrowserStorage.getKeys();
            if (isOldKey(keys)) {
              throw new Error(
                "OldKey still being used. This should never happen!"
              );
            }
            const key: Key = {
              dataType: DataType.Key,
              id: crypto.randomUUID(),
              salt: salt,
              hash: hashOfHash,
              version: 3,
            };

            const linkedKeys = new Map<string, undefined>();
            for (const entry of state.state.entries) {
              await entry.changeEncryption(new Encryption(saltedHash, key.id));
              if (
                /[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}/i.test(
                  entry.hash
                )
              ) {
                removeKeys.push(entry.hash);
                entry.genUUID();
              }

              if (entry.encryption?.getEncryptionKeyId()) {
                linkedKeys.set(
                  entry.encryption.getEncryptionKeyId(),
                  undefined
                );
              }
            }

            await BrowserStorage.set({ [key.id]: key });
            await EntryStorage.set(state.state.entries);
            if (state.state.entries.length !== 0) {
              for (const storedKey of keys) {
                if (!linkedKeys.has(storedKey.id)) {
                  removeKeys.push(storedKey.id);
                }
              }
            }
            if (removeKeys.length) {
              await BrowserStorage.remove(removeKeys);
            }

            state.state.encryption.set(
              key.id,
              new Encryption(saltedHash, key.id)
            );
            state.state.defaultEncryption = key.id;

            await state.dispatch("updateEntries");

            if (isChromium) {
              await BrowserStorage.clearLogs();
            }

            chrome.runtime.sendMessage({
              action: "cachePassphrase",
              value: saltedHash,
              keyId: key.id,
            });

            const localRecoveryKey = generateRecoveryKey();
            const recSalt = generateSaltBase64(16);
            const recKey = await deriveRecoveryWrapKey(
              localRecoveryKey,
              recSalt,
              DEFAULT_KDF_ITERATIONS
            );
            const wrapped = await encryptVaultPayload(recKey, {
              keyId: key.id,
              saltedHash,
            });
            await saveLocalRecoveryData({
              keyId: key.id,
              salt: recSalt,
              iterations: DEFAULT_KDF_ITERATIONS,
              wrapped,
            });
            state.commit("setHasLocalRecoveryKey", true);
            UserSettings.items.encodedPhrase = undefined;
            await UserSettings.removeItem("encodedPhrase");
            return localRecoveryKey;
          } else {
            for (const entry of state.state.entries) {
              await entry.changeEncryption(new Encryption("", ""));
            }
            await EntryStorage.set(state.state.entries);

            await BrowserStorage.remove("key");
            const keyId = state.state.encryption
              .get(state.state.defaultEncryption)
              ?.getEncryptionKeyId();
            if (keyId) {
              await BrowserStorage.remove(keyId);
            }
            state.state.defaultEncryption = "";

            await state.dispatch("updateEntries");

            await clearLocalRecoveryData();
            state.commit("setHasLocalRecoveryKey", false);

            chrome.runtime.sendMessage({
              action: "lock",
            });
          }

          UserSettings.items.encodedPhrase = undefined;
          await UserSettings.removeItem("encodedPhrase");
          return "";
        },
        updateEntries: async (state: ActionContext<AccountsState, object>) => {
          const entries = await this.getEntries();

          for (const entry of entries) {
            if (entry.encSecret) {
              const legacyEncryption = state.state.encryption.get(
                LegacyEncryption
              );
              if (legacyEncryption) {
                await entry.applyEncryption(legacyEncryption);
              }
            } else if (entry.keyId) {
              const entryEncryption = state.state.encryption.get(entry.keyId);
              if (entryEncryption) {
                await entry.applyEncryption(entryEncryption);
              }
            }
          }

          state.commit("loadCodes", entries);
          state.commit("updateCodes");
          state.commit(
            "updateExport",
            await EntryStorage.getExport(state.state.entries)
          );
          state.commit("updateEncExport", {
            entries: await EntryStorage.getExport(state.state.entries, true),
            keys: await BrowserStorage.getKeys(),
          });
          state.commit("initComplete");
        },
        clearFilter: (state: ActionContext<AccountsState, object>) => {
          state.commit("stopFilter");
          if (state.state.entries.length >= 10) {
            state.commit("showSearch");
          }
        },
      },
      namespaced: true,
    };
  }

  private async getCachedKeyInfo() {
    if (!chrome.storage.session) {
      return { cachedPassphrase: undefined, cachedKeyId: undefined };
    }
    const {
      cachedPassphrase,
      cachedKeyId,
    } = await chrome.storage.session.get();

    return { cachedPassphrase, cachedKeyId };
  }

  private async getEntries() {
    return EntryStorage.get();
  }
}

async function postArgonMessage(message: Record<string, unknown>) {
  return new Promise((resolve) => {
    const iframe = document.getElementById("argon-sandbox");
    if (!iframe) {
      resolve(false);
      return;
    }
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
  });
}

async function genHash(value: string): Promise<string> {
  const randomValues = window.crypto.getRandomValues(new Uint16Array(8));
  let salt = "";
  for (const byte of randomValues) {
    salt += byte.toString(16);
  }

  return (await postArgonMessage({
    action: "hash",
    value,
    salt,
  })) as string;
}
