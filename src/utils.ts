export async function getSiteName() {
  const tab = await getCurrentTab();
  const query = new URLSearchParams(document.location.search.substring(1));

  let title: string | null;
  let url: string | null;
  const titleFromQuery = query.get("title");
  const urlFromQuery = query.get("url");

  if (titleFromQuery && urlFromQuery) {
    title = decodeURIComponent(titleFromQuery);
    url = decodeURIComponent(urlFromQuery);
  } else {
    if (!tab) {
      return [null, null];
    }

    title = tab.title?.replace(/[^a-z0-9]/gi, "").toLowerCase() ?? null;
    url = tab.url ?? null;
  }

  if (!url) {
    return [title, null];
  }

  const urlParser = new URL(url);
  const hostname = urlParser.hostname; // it's always lower case

  // try to parse name from hostname
  // i.e. hostname is www.example.com
  // name should be example
  let nameFromDomain = "";

  // ip address
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    nameFromDomain = hostname;
  }

  // local network
  if (hostname.indexOf(".") === -1) {
    nameFromDomain = hostname;
  }

  const hostLevelUnits = hostname.split(".");

  if (hostLevelUnits.length === 2) {
    nameFromDomain = hostLevelUnits[0];
  }

  // www.example.com
  // example.com.cn
  if (hostLevelUnits.length > 2) {
    // example.com.cn
    if (
      ["com", "net", "org", "edu", "gov", "co"].indexOf(
        hostLevelUnits[hostLevelUnits.length - 2]
      ) !== -1
    ) {
      nameFromDomain = hostLevelUnits[hostLevelUnits.length - 3];
    } else {
      // www.example.com
      nameFromDomain = hostLevelUnits[hostLevelUnits.length - 2];
    }
  }

  nameFromDomain = nameFromDomain.replace(/-/g, "").toLowerCase();

  return [title, nameFromDomain, hostname];
}

export function getMatchedEntries(
  siteName: Array<string | null>,
  entries: OTPEntryInterface[]
) {
  if (siteName.length < 2) {
    return false;
  }

  const matched = [];

  for (const entry of entries) {
    if (isMatchedEntry(siteName, entry)) {
      matched.push(entry);
    }
  }

  return matched;
}

export function getMatchedEntriesHash(
  siteName: Array<string | null>,
  entries: OTPEntryInterface[]
) {
  const matchedEnteries = getMatchedEntries(siteName, entries);
  if (matchedEnteries) {
    return matchedEnteries.map((entry) => entry.hash);
  }

  return false;
}

function isMatchedEntry(
  siteName: Array<string | null>,
  entry: OTPEntryInterface
) {
  if (!entry.issuer) {
    return false;
  }

  const issuerHostMatches = entry.issuer.split("::");
  const issuer = issuerHostMatches[0].replace(/[^0-9a-z]/gi, "").toLowerCase();

  if (!issuer) {
    return false;
  }

  const siteTitle = siteName[0] || "";
  const siteNameFromHost = siteName[1] || "";
  const siteHost = siteName[2] || "";

  if (issuerHostMatches.length > 1) {
    if (siteHost && siteHost.indexOf(issuerHostMatches[1]) !== -1) {
      return true;
    }
  }
  // site title should be more detailed
  // so we use siteTitle.indexOf(issuer)
  if (siteTitle && siteTitle.indexOf(issuer) !== -1) {
    return true;
  }

  if (siteNameFromHost && issuer.indexOf(siteNameFromHost) !== -1) {
    return true;
  }

  return false;
}

export async function getCurrentTab() {
  const currentWindow = await chrome.windows.getCurrent();
  if (currentWindow.type === "normal" && currentWindow.id !== undefined) {
    const [tab] = await chrome.tabs.query({
      active: true,
      windowId: currentWindow.id,
    });
    if (tab) {
      return tab;
    }
  }

  const normalWindows = await chrome.windows.getAll({
    populate: true,
    windowTypes: ["normal"],
  });
  const focused = normalWindows.find((w) => w.focused) || normalWindows[0];
  const activeTab = focused?.tabs?.find((t) => t.active) || focused?.tabs?.[0];
  if (activeTab) {
    return activeTab;
  }

  const [fallbackTab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  return fallbackTab;
}

interface TabWithIdAndURL extends chrome.tabs.Tab {
  id: number;
  url: string;
}

export function okToInjectContentScript(
  tab?: chrome.tabs.Tab
): tab is TabWithIdAndURL {
  return Boolean(
    tab &&
      tab.id !== undefined &&
      tab.url !== undefined &&
      (tab.url.startsWith("https://") ||
        tab.url.startsWith("http://") ||
        tab.url.startsWith("file://"))
  );
}

function isRestrictedBrowserUrl(url?: string): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }

  const restrictedProtocols = new Set([
    "chrome:",
    "chrome-extension:",
    "chrome-search:",
    "edge:",
    "extension:",
    "brave:",
    "opera:",
    "vivaldi:",
    "arc:",
    "devtools:",
    "about:",
    "view-source:",
  ]);
  if (restrictedProtocols.has(parsed.protocol)) {
    return true;
  }

  if (parsed.protocol === "https:") {
    const host = parsed.hostname.toLowerCase();
    return (
      host === "chromewebstore.google.com" ||
      host === "addons.opera.com" ||
      (host === "chrome.google.com" &&
        parsed.pathname.startsWith("/webstore")) ||
      (host === "microsoftedge.microsoft.com" &&
        parsed.pathname.startsWith("/addons"))
    );
  }

  return false;
}

function sendRuntimeMessage(message: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (res) => {
      void chrome.runtime.lastError;
      resolve(res);
    });
  });
}

function requestAllUrlsPermission(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!chrome.permissions?.request) {
      resolve(false);
      return;
    }
    chrome.permissions.request({ origins: ["<all_urls>"] }, (granted) => {
      void chrome.runtime.lastError;
      resolve(Boolean(granted));
    });
  });
}

export async function startTabQrCapture(options: {
  isSidePanel?: boolean;
  localFileWarnMessage: string;
  captureFailedMessage: string;
  confirmLocalFile: (msg: string) => Promise<boolean>;
  onError: (msg: string) => void;
  onSuccess: () => void;
}): Promise<void> {
  // Check/acquire host permission first from Side Panel if needed so activeTab is never a silent blocker
  let tab = await getCurrentTab();

  if (!tab || tab.id === undefined) {
    options.onError(
      "No active browser tab found. Switch to a webpage showing the QR code and try again."
    );
    return;
  }

  if (isRestrictedBrowserUrl(tab.url)) {
    options.onError(
      "Cannot scan browser system or Chrome Web Store pages. Open a normal website tab with the QR code, or use Import QR Images."
    );
    return;
  }

  // If url is hidden (e.g. Side Panel without activeTab) or executeScript fails, request <all_urls> cleanly
  const injectAndStart = async (targetTab: chrome.tabs.Tab): Promise<boolean> => {
    if (targetTab.id === undefined) return false;
    await chrome.scripting.executeScript({
      target: { tabId: targetTab.id },
      files: ["/dist/content.js"],
    });
    await chrome.scripting.insertCSS({
      target: { tabId: targetTab.id },
      files: ["/css/content.css"],
    });

    if (targetTab.url?.startsWith("file:")) {
      if (await options.confirmLocalFile(options.localFileWarnMessage)) {
        openSettingsPage("import-qr");
        return false;
      }
    }

    await sendRuntimeMessage({ action: "updateContentTab", data: targetTab });
    return new Promise<boolean>((resolve) => {
      chrome.tabs.sendMessage(targetTab.id!, { action: "capture" }, (result) => {
        if (chrome.runtime.lastError || result !== "beginCapture") {
          resolve(false);
        } else {
          resolve(true);
        }
      });
    });
  };

  let started = false;
  const needsAllUrls = options.isSidePanel || !okToInjectContentScript(tab);

  if (needsAllUrls) {
    const granted = await requestAllUrlsPermission();
    if (granted) {
      tab = await getCurrentTab();
    } else if (!okToInjectContentScript(tab)) {
      options.onError(
        "Website capture access was not granted. Click the myAuth toolbar icon on the page, or grant permission when prompted."
      );
      return;
    }
  }

  if (!tab || tab.id === undefined) {
    options.onError(options.captureFailedMessage);
    return;
  }

  if (isRestrictedBrowserUrl(tab.url)) {
    options.onError(
      "Cannot scan browser system or Chrome Web Store pages. Open a normal website tab with the QR code, or use Import QR Images."
    );
    return;
  }

  try {
    started = await injectAndStart(tab);
  } catch (firstErr) {
    const granted = await requestAllUrlsPermission();
    if (granted) {
      try {
        tab = await getCurrentTab();
        if (tab && okToInjectContentScript(tab)) {
          started = await injectAndStart(tab);
        }
      } catch (secondErr) {
        console.error("QR scan retry failed:", secondErr);
      }
    } else {
      console.error("QR scan injection failed:", firstErr);
    }
  }

  if (!started) {
    options.onError(
      "Unable to start QR scanner on this tab. If scanning from Side Panel, allow site capture access or use 'Import QR Images'."
    );
    return;
  }

  options.onSuccess();
}

export function isOptionsPageContext(): boolean {
  return Boolean(
    (typeof window !== "undefined" &&
      window.location?.pathname?.endsWith("/options.html")) ||
      (typeof document !== "undefined" &&
        document.getElementById("options") !== null)
  );
}

export function openSettingsPage(
  section?: string,
  options?: { closePopup?: boolean }
): void {
  const cleanSection = section ? section.replace(/^#/, "") : "";
  const baseUrl = chrome.runtime.getURL("view/options.html");
  const targetUrl = cleanSection ? `${baseUrl}#${cleanSection}` : baseUrl;

  const finish = () => {
    if (options?.closePopup && typeof window !== "undefined") {
      window.close();
    }
  };

  if (chrome.tabs?.query) {
    chrome.tabs.query({}, (tabs) => {
      void chrome.runtime.lastError;
      const existing = (tabs || []).find(
        (t) =>
          typeof t.url === "string" &&
          t.url.startsWith(baseUrl) &&
          t.id !== undefined
      );
      if (existing && existing.id !== undefined) {
        chrome.tabs.update(
          existing.id,
          { active: true, url: targetUrl },
          () => {
            void chrome.runtime.lastError;
            if (existing.windowId !== undefined && chrome.windows?.update) {
              chrome.windows.update(existing.windowId, { focused: true }, () => {
                void chrome.runtime.lastError;
                finish();
              });
            } else {
              finish();
            }
          }
        );
        return;
      }
      chrome.tabs.create({ url: targetUrl }, () => {
        void chrome.runtime.lastError;
        finish();
      });
    });
    return;
  }

  chrome.tabs.create({ url: targetUrl });
  finish();
}
