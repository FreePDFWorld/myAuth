import { Encryption } from "./models/encryption";
import { EntryStorage, ManagedStorage } from "./models/storage";
import {
  getSiteName,
  getMatchedEntries,
  getCurrentTab,
  okToInjectContentScript,
} from "./utils";
import { CodeState } from "./models/otp";
import { getOTPAuthPerLineFromOPTAuthMigration } from "./models/migration";
import { parseSingleOtpAuthUri } from "./models/importers";
import { isFirefox } from "./browser";
import { UserSettings } from "./models/settings";
import { SyncService } from "./models/sync";
import { getAccountSession, getActiveVaultKey } from "./models/syncStorage";

const SYNC_ALARM_NAME = "myauth-sync";
const AUTOLOCK_ALARM_NAME = "autolock";
const INLINE_CONTENT_SCRIPT_ID = "myauth-inline-autofill";

let contentTab: chrome.tabs.Tab | undefined;

function ensureSyncAlarm(): void {
  chrome.alarms.get(SYNC_ALARM_NAME, (alarm) => {
    if (!alarm) {
      chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 1 });
    }
  });
}

async function refreshInlineAutofillScript(): Promise<void> {
  if (!chrome.scripting?.registerContentScripts) {
    return;
  }
  await UserSettings.updateItems();
  const hasPermission = await new Promise<boolean>((resolve) => {
    chrome.permissions.contains(
      { origins: ["https://*/*", "http://*/*"] },
      (granted) => resolve(Boolean(granted))
    );
  });

  try {
    await chrome.scripting.unregisterContentScripts({
      ids: [INLINE_CONTENT_SCRIPT_ID],
    });
  } catch {
    // Ignore when not previously registered
  }

  if (UserSettings.items.autofill === true && hasPermission) {
    try {
      await chrome.scripting.registerContentScripts([
        {
          id: INLINE_CONTENT_SCRIPT_ID,
          matches: ["https://*/*", "http://*/*"],
          js: ["dist/content.js"],
          css: ["css/content.css"],
          runAt: "document_idle",
        },
      ]);
    } catch (error) {
      console.warn("Unable to register inline autofill script", error);
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  void (async () => {
    try {
      await UserSettings.updateItems();

      if (message.action === "getCapture") {
        const targetTab = contentTab?.id ? contentTab : sender.tab;
        if (!targetTab || targetTab.id === undefined) {
          sendResponse({ ok: false, error: "NO_ACTIVE_TAB" });
          return;
        }
        try {
          const url = await getCapture(targetTab);
          message.info.url = url;
          chrome.tabs.sendMessage(
            targetTab.id,
            {
              action: "sendCaptureUrl",
              info: message.info,
            },
            () => {
              void chrome.runtime.lastError;
            }
          );
          sendResponse({ ok: true });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          const friendly = /activeTab|<all_urls>/i.test(errMsg)
            ? "Screen capture permission is required. Click the myAuth toolbar icon or allow site capture permission."
            : `Unable to capture tab: ${errMsg}`;
          chrome.tabs.sendMessage(
            targetTab.id,
            { action: "captureError", message: friendly },
            () => {
              void chrome.runtime.lastError;
            }
          );
          sendResponse({ ok: false, error: friendly });
        }
        return;
      } else if (message.action === "getTotp") {
        const ok = await getTotp(message.info, false, sender.tab);
        sendResponse({ ok });
        return;
      } else if (message.action === "cachePassphrase") {
        await chrome.storage.session.set({
          cachedPassphrase: message.value,
          cachedKeyId: message.keyId,
        });
        await chrome.alarms.clear(AUTOLOCK_ALARM_NAME);
        await setAutolock();
      } else if (message.action === "lock") {
        await chrome.storage.session.set({
          cachedPassphrase: null,
          cachedKeyId: null,
        });
        await SyncService.lockAccountVault();
        chrome.runtime.sendMessage({ action: "vaultLocked" }, () => {
          void chrome.runtime.lastError;
        });
      } else if (message.action === "resetAutolock") {
        await chrome.alarms.clear(AUTOLOCK_ALARM_NAME);
        await setAutolock();
      } else if (message.action === "updateContentTab") {
        contentTab = message.data;
      } else if (message.action === "updateContextMenu") {
        await updateContextMenu();
      } else if (message.action === "refreshInlineAutofill") {
        await refreshInlineAutofillScript();
      } else if (message.action === "openSidePanel") {
        if (chrome.sidePanel?.open) {
          const win = await chrome.windows.getCurrent();
          if (win.id !== undefined) {
            await chrome.sidePanel.open({ windowId: win.id });
          }
        }
      } else if (message.action === "syncNow") {
        const outcome = await SyncService.syncNow();
        sendResponse(outcome);
        return;
      } else if (message.action === "autoSync") {
        const outcome = await SyncService.autoSyncIfEnabled();
        sendResponse(outcome);
        return;
      } else if (message.action === "getMatchedCodesForPage") {
        const resp = await getMatchedCodesForSenderTab(sender.tab);
        sendResponse(resp);
        return;
      }

      sendResponse({ ok: true });
    } catch (error) {
      console.error("[myAuth Background Error]", error);
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })();

  return true;
});

async function getMatchedCodesForSenderTab(tab?: chrome.tabs.Tab) {
  const { cachedPassphrase, cachedKeyId } = await chrome.storage.session.get();
  const activeAccount = await getAccountSession();
  const activeVaultKey = activeAccount ? await getActiveVaultKey() : null;

  if (
    (activeAccount && (activeAccount.locked || !activeVaultKey)) ||
    (!activeAccount &&
      (await EntryStorage.hasEncryptionKey()) &&
      !cachedPassphrase)
  ) {
    return { status: "locked", matches: [] };
  }

  let siteName: Array<string | null> = [null, null];
  if (tab?.url) {
    try {
      const parsed = new URL(tab.url);
      const hostname = parsed.hostname;
      const units = hostname.split(".");
      let nameFromDomain = hostname;
      if (units.length === 2) {
        nameFromDomain = units[0];
      } else if (units.length > 2) {
        nameFromDomain = ["com", "net", "org", "edu", "gov", "co"].includes(
          units[units.length - 2]
        )
          ? units[units.length - 3]
          : units[units.length - 2];
      }
      siteName = [
        tab.title?.replace(/[^a-z0-9]/gi, "").toLowerCase() ?? null,
        nameFromDomain.replace(/-/g, "").toLowerCase(),
        hostname,
      ];
    } catch {
      siteName = [null, null];
    }
  } else {
    siteName = await getSiteName();
  }

  const entries = await EntryStorage.get();
  const encryption = new Encryption(cachedPassphrase, cachedKeyId);
  for (const e of entries) {
    e.applyEncryption(encryption);
  }

  const matched = getMatchedEntries(siteName, entries) || [];
  const candidates = matched.length > 0 ? matched : entries.slice(0, 5);
  const matches = candidates
    .filter(
      (entry) =>
        entry.code !== CodeState.Encrypted && entry.code !== CodeState.Invalid
    )
    .map((entry) => ({
      hash: entry.hash,
      issuer: entry.issuer || "Account",
      account: entry.account || "",
      code: entry.code,
      matchedSite: matched.some((m) => m.hash === entry.hash),
    }));

  return { status: "ok", matches };
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM_NAME) {
    void SyncService.autoSyncIfEnabled();
    return;
  }

  if (alarm.name === AUTOLOCK_ALARM_NAME) {
    void (async () => {
      await chrome.storage.session.set({
        cachedPassphrase: null,
        cachedKeyId: null,
      });
      await SyncService.lockAccountVault();
      if (contentTab && contentTab.id) {
        chrome.tabs.sendMessage(
          contentTab.id,
          { action: "stopCapture" },
          () => {
            void chrome.runtime.lastError;
          }
        );
      }
      chrome.runtime.sendMessage({ action: "stopImport" }, () => {
        void chrome.runtime.lastError;
      });
      chrome.runtime.sendMessage({ action: "vaultLocked" }, () => {
        void chrome.runtime.lastError;
      });
    })();
  }
});

chrome.runtime.onStartup.addListener(() => {
  ensureSyncAlarm();
  void UserSettings.updateItems().then(() => setAutolock());
  void refreshInlineAutofillScript();
  void SyncService.autoSyncIfEnabled();
});

chrome.runtime.onInstalled.addListener(() => {
  ensureSyncAlarm();
  void UserSettings.updateItems().then(() => setAutolock());
  void refreshInlineAutofillScript();
});

if (chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes.UserSettings) {
      return;
    }
    void (async () => {
      await UserSettings.updateItems();
      await setAutolock();
      await updateContextMenu();
      await refreshInlineAutofillScript();
    })();
  });
}

async function getCapture(tab: chrome.tabs.Tab) {
  try {
    return await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: "png",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND/i.test(msg)) {
      await new Promise((r) => setTimeout(r, 600));
      return chrome.tabs.captureVisibleTab(tab.windowId, {
        format: "png",
      });
    }
    throw err;
  }
}

async function getTotp(
  text: string,
  silent = false,
  fallbackTab?: chrome.tabs.Tab
): Promise<boolean> {
  const targetTab = contentTab?.id ? contentTab : fallbackTab;
  if (!targetTab || !targetTab.id || !text) {
    return false;
  }
  const id = targetTab.id;
  const notifyTab = (msg: unknown) => {
    chrome.tabs.sendMessage(id, msg, () => {
      void chrome.runtime.lastError;
    });
  };

  if (text.indexOf("otpauth://") !== 0) {
    if (text.indexOf("otpauth-migration://") === 0) {
      const otpUrls = getOTPAuthPerLineFromOPTAuthMigration(text);
      if (otpUrls.length === 0) {
        !silent && notifyTab({ action: "errorqr" });
        return false;
      }

      const getTotpPromises: Array<Promise<boolean>> = [];
      for (const otpUrl of otpUrls) {
        getTotpPromises.push(getTotp(otpUrl, true, targetTab));
      }

      const getTotpResults = await Promise.allSettled(getTotpPromises);
      const failedCount = getTotpResults.filter(
        (res) => res.status === "rejected" || !res.value
      ).length;
      if (failedCount === otpUrls.length) {
        !silent && notifyTab({ action: "migrationfail" });
        return false;
      }

      await SyncService.autoSyncIfEnabled();
      SyncService.notifyVaultUpdated();

      if (failedCount > 0) {
        !silent && notifyTab({ action: "migrationpartlyfail" });
        return true;
      }

      !silent && notifyTab({ action: "migrationsuccess" });
      return true;
    } else if (text === "error decoding QR Code") {
      !silent && notifyTab({ action: "errorqr" });
      return false;
    } else {
      !silent && notifyTab({ action: "text", text });
      return true;
    }
  } else {
    const parsed = parseSingleOtpAuthUri(text);
    if (!parsed) {
      !silent && notifyTab({ action: "errorqr" });
      return false;
    }

    const { cachedPassphrase, cachedKeyId } = await chrome.storage.session.get();
    const encryption = new Encryption(cachedPassphrase, cachedKeyId);
    const hash = crypto.randomUUID();
    const entryData: { [hash: string]: RawOTPStorage } = {
      [hash]: {
        account: parsed.account,
        folder: parsed.folder,
        hash,
        issuer: parsed.issuer,
        secret: parsed.secret,
        type: parsed.type,
        encrypted: false,
        index: 0,
        counter: parsed.counter,
        pinned: false,
        period: parsed.period,
        digits: parsed.digits,
        algorithm: parsed.algorithm,
      },
    };

    const activeAccount = await getAccountSession();
    const activeVaultKey = activeAccount ? await getActiveVaultKey() : null;
    const isLockedLocal =
      !activeAccount &&
      (await EntryStorage.hasEncryptionKey()) !==
        encryption.getEncryptionStatus();
    const isLockedAccount = Boolean(
      activeAccount && (activeAccount.locked || !activeVaultKey)
    );

    if (isLockedLocal || isLockedAccount) {
      !silent && notifyTab({ action: "errorenc" });
      return false;
    }

    await EntryStorage.import(encryption, entryData);
    SyncService.notifyVaultUpdated();
    if (!silent) {
      await SyncService.autoSyncIfEnabled();
      notifyTab({
        action: "added",
        account: parsed.issuer
          ? `${parsed.issuer}${parsed.account ? ` (${parsed.account})` : ""}`
          : parsed.account || "Account",
      });
    }
    return true;
  }
}

chrome.commands.onCommand.addListener(async (command: string) => {
  await UserSettings.updateItems();
  const { cachedPassphrase, cachedKeyId } = await chrome.storage.session.get();
  const activeAccount = await getAccountSession();
  const activeVaultKey = activeAccount ? await getActiveVaultKey() : null;

  let tab: chrome.tabs.Tab | undefined;

  switch (command) {
    case "scan-qr":
      if (
        (await EntryStorage.hasEncryptionKey()) &&
        (cachedPassphrase === null || cachedPassphrase === undefined)
      ) {
        return;
      }
      if (activeAccount && (activeAccount.locked || !activeVaultKey)) {
        return;
      }

      tab = await getCurrentTab();
      if (okToInjectContentScript(tab)) {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["/dist/content.js"],
        });
        await chrome.scripting.insertCSS({
          target: { tabId: tab.id },
          files: ["/css/content.css"],
        });

        contentTab = tab;
        chrome.tabs.sendMessage(tab.id, { action: "capture" }, () => {
          void chrome.runtime.lastError;
        });
      }
      break;

    case "autofill":
      tab = await getCurrentTab();
      if (okToInjectContentScript(tab)) {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["/dist/content.js"],
        });
        await chrome.scripting.insertCSS({
          target: { tabId: tab.id },
          files: ["/css/content.css"],
        });

        contentTab = tab;

        const siteName = await getSiteName();
        const entries = await EntryStorage.get();
        const matchedEntries = getMatchedEntries(siteName, entries);

        if (matchedEntries && matchedEntries.length === 1) {
          const entry = matchedEntries[0];
          const encryption = new Encryption(cachedPassphrase, cachedKeyId);
          entry.applyEncryption(encryption);

          if (
            entry.code !== CodeState.Encrypted &&
            entry.code !== CodeState.Invalid
          ) {
            chrome.tabs.sendMessage(
              tab.id,
              {
                action: "pastecode",
                code: matchedEntries[0].code,
              },
              () => {
                void chrome.runtime.lastError;
              }
            );
          }
        }
      }
      break;

    default:
      break;
  }

  return true;
});

async function setAutolock() {
  const enforcedAutolock = Number(
    await ManagedStorage.get("enforceAutolock", false)
  );

  if (enforcedAutolock && enforcedAutolock > 0) {
    chrome.alarms.create(AUTOLOCK_ALARM_NAME, {
      delayInMinutes: enforcedAutolock,
    });
    return;
  }

  if (UserSettings.items.autolockEnabled !== true) {
    await chrome.alarms.clear(AUTOLOCK_ALARM_NAME);
    return;
  }

  const minutes = Math.max(1, Number(UserSettings.items.autolock) || 30);
  chrome.alarms.create(AUTOLOCK_ALARM_NAME, {
    delayInMinutes: minutes,
  });
}

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((_info, tab) => {
    let popupUrl = "view/popup.html?popup=true";
    if (tab && tab.url && tab.title) {
      popupUrl +=
        "&url=" +
        encodeURIComponent(tab.url) +
        "&title=" +
        encodeURIComponent(tab.title);
    }
    const windowType = isFirefox ? "detached_panel" : "popup";
    chrome.windows.create({
      url: chrome.runtime.getURL(popupUrl),
      type: windowType as chrome.windows.createTypeEnum,
      height: 540,
      width: 380,
    });
  });
}

async function updateContextMenu() {
  if (!chrome.contextMenus) {
    return;
  }
  await UserSettings.updateItems();
  chrome.permissions.contains(
    {
      permissions: ["contextMenus"],
    },
    (result) => {
      if (!result) {
        return;
      }
      chrome.contextMenus.removeAll(() => {
        void chrome.runtime.lastError;
        if (UserSettings.items.enableContextMenu === true) {
          chrome.contextMenus.create(
            {
              id: "otpContextMenu",
              title: chrome.i18n.getMessage("extName"),
              contexts: ["all"],
            },
            () => {
              void chrome.runtime.lastError;
            }
          );
        }
      });
    }
  );
}

ensureSyncAlarm();
void updateContextMenu();
void refreshInlineAutofillScript();
