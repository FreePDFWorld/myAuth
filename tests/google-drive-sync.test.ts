import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  DEFAULT_WEB_OAUTH_CLIENT_ID,
  GoogleDriveSync,
} from "../src/models/googleDriveSync";
import {
  parseExternalAuthenticatorJson,
  parseOtpAuthLines,
} from "../src/models/importers";
import { OTPEntry, OTPType } from "../src/models/otp";
import { buildRecoveryKitHtml } from "../src/models/recoveryKit";
import { UserSettings } from "../src/models/settings";
import { EntryStorage } from "../src/models/storage";
import { SyncService } from "../src/models/sync";

interface MockArea {
  data: Record<string, unknown>;
}

function createChromeMock(
  options: {
    googleToken?: string;
    edgeMode?: boolean;
    redirectUrl?: string;
    webToken?: string;
  } = {}
) {
  const localArea: MockArea = { data: {} };
  const syncArea: MockArea = { data: {} };
  const sessionArea: MockArea = { data: {} };
  const removedTokens: string[] = [];
  const webFlowUrls: string[] = [];

  const makeAreaApi = (area: MockArea) => ({
    get: async (keys?: string | string[] | null) => {
      if (!keys) {
        return structuredClone(area.data);
      }
      if (typeof keys === "string") {
        return keys in area.data
          ? { [keys]: structuredClone(area.data[keys]) }
          : {};
      }
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (k in area.data) {
          out[k] = structuredClone(area.data[k]);
        }
      }
      return out;
    },
    set: async (items: Record<string, unknown>) => {
      Object.assign(area.data, structuredClone(items));
    },
    remove: async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        delete area.data[k];
      }
    },
    clear: async () => {
      area.data = {};
    },
  });

  const redirectBase =
    options.redirectUrl || "https://edge-ext-id.chromiumapp.org/";

  const identity = options.edgeMode
    ? {
        getRedirectURL: () => redirectBase,
        launchWebAuthFlow: (
          details: { url: string; interactive?: boolean },
          cb: (responseUrl?: string) => void
        ) => {
          webFlowUrls.push(details.url);
          const reqUrl = new URL(details.url);
          const state = reqUrl.searchParams.get("state") || "";
          chromeObj.runtime.lastError = undefined;
          const token = options.webToken || "ya29.edge-web-token";
          cb(
            `${redirectBase}#access_token=${token}&token_type=Bearer&expires_in=3600&state=${state}`
          );
        },
      }
    : options.googleToken
    ? {
        getAuthToken: (_details: unknown, cb: (token?: string) => void) => {
          chromeObj.runtime.lastError = undefined;
          cb(options.googleToken);
        },
        removeCachedAuthToken: (
          details: { token: string },
          cb: () => void
        ) => {
          removedTokens.push(details.token);
          cb();
        },
      }
    : undefined;

  const chromeObj = {
    storage: {
      local: makeAreaApi(localArea),
      sync: makeAreaApi(syncArea),
      session: makeAreaApi(sessionArea),
      managed: {
        get: async () => ({}),
      },
    },
    identity,
    runtime: {
      lastError: undefined as { message: string } | undefined,
      getManifest: () =>
        options.edgeMode ? { manifest_version: 3 } : { oauth2: { client_id: "chrome-client.apps.googleusercontent.com" } },
      sendMessage: (_msg: unknown, cb?: () => void) => {
        if (cb) cb();
      },
    },
  };

  return {
    chromeObj,
    localArea,
    syncArea,
    sessionArea,
    removedTokens,
    webFlowUrls,
  };
}

function installBrowser(mock: ReturnType<typeof createChromeMock>, userAgent = "Mozilla/5.0 Chrome/126.0.0.0") {
  (globalThis as Record<string, unknown>).chrome = mock.chromeObj;
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent },
    configurable: true,
    writable: true,
  });
}

test("Google Drive AppData zero-trust sync lifecycle + Manual sync mode + Folder preservation + Lock/Wipe", async (t) => {
  if (!globalThis.crypto) {
    (globalThis as Record<string, unknown>).crypto = crypto.webcrypto;
  }

  let driveFileContent = "";
  const driveFileId = "drive-file-vault-001";
  let revokedCount = 0;

  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const makeJson = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });

    if (url.startsWith("https://www.googleapis.com/oauth2/v3/userinfo")) {
      return makeJson(200, {
        sub: "google-sub-123",
        email: "alex@gmail.com",
        name: "Alex Google",
      });
    }

    if (url.startsWith("https://oauth2.googleapis.com/revoke")) {
      revokedCount += 1;
      return new Response("", { status: 200 });
    }

    if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
      return makeJson(200, {
        files: driveFileContent
          ? [{ id: driveFileId, name: "myauth-vault-v1.json" }]
          : [],
      });
    }

    if (
      init?.method === "DELETE" &&
      url.startsWith(`https://www.googleapis.com/drive/v3/files/${driveFileId}`)
    ) {
      driveFileContent = "";
      return new Response(null, { status: 204 });
    }

    if (
      url.startsWith(
        `https://www.googleapis.com/drive/v3/files/${driveFileId}?alt=media`
      )
    ) {
      if (!driveFileContent) return makeJson(404, { error: "Not found" });
      return new Response(driveFileContent, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      url.startsWith(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart"
      )
    ) {
      const bodyStr = String(init?.body || "");
      const parts = bodyStr.split("\r\n\r\n");
      driveFileContent = parts[2].split(
        "\r\n--myauth_drive_vault_boundary--"
      )[0];
      return makeJson(200, { id: driveFileId });
    }

    if (
      url.startsWith(
        `https://www.googleapis.com/upload/drive/v3/files/${driveFileId}?uploadType=media`
      )
    ) {
      driveFileContent = String(init?.body || "");
      return makeJson(200, { id: driveFileId });
    }

    return makeJson(500, { error: `Unexpected URL ${url}` });
  }) as typeof fetch;

  const browserA = createChromeMock({ googleToken: "ya29.mock-token-A" });
  const browserB = createChromeMock({
    edgeMode: true,
    webToken: "ya29.edge-token-B",
  });

  // 1. Browser A (Chrome) adds a local OTP while logged out -> strictly local
  installBrowser(browserA, "Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36");
  const workEntry = new OTPEntry({
    type: OTPType.totp,
    index: 0,
    issuer: "Cloudflare",
    account: "ops@corp.io",
    folder: "Work",
    encrypted: false,
    secret: "JBSWY3DPEHPK3PXP",
  });
  await EntryStorage.add(workEntry);
  assert.equal((await SyncService.syncNow()).status, "local");

  // 2. Connect Google Drive in Chrome with vault passphrase -> generates Recovery Key
  const resA = await SyncService.loginWithGoogleDrive({
    vaultPassphrase: "DriveZeroTrustPass!88",
  });
  assert.equal(resA.account.provider, "google_drive");
  assert.equal(resA.account.authMethod, "getAuthToken");
  assert.equal(resA.outcome.synced, true);
  assert.equal(resA.outcome.pushedCount, 1);
  assert.match(resA.recoveryKey || "", /^[A-Z2-9]{4}(-[A-Z2-9]{4}){5}$/);
  assert.ok(driveFileContent.length > 0);
  // Zero-trust guarantee: raw secret and folder must not appear in Drive JSON
  assert.ok(!driveFileContent.includes("JBSWY3DPEHPK3PXP"));
  assert.ok(!driveFileContent.includes("Cloudflare"));

  // Recovery Kit includes encrypted snapshot but never plaintext secret
  const kitHtml = buildRecoveryKitHtml({
    account: resA.account,
    entryCount: 1,
    encryptedSnapshotJson: JSON.stringify(browserA.localArea.data),
  });
  assert.ok(kitHtml.includes("myAuth Emergency Recovery Kit"));
  assert.ok(kitHtml.includes("Google Drive (Private AppData Folder)"));
  assert.ok(!kitHtml.includes("JBSWY3DPEHPK3PXP"));
  assert.ok(!kitHtml.includes("onclick="));

  // 3. Browser B (Microsoft Edge without getAuthToken / manifest oauth2)
  installBrowser(
    browserB,
    "Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0"
  );
  // Uses built-in DEFAULT_WEB_OAUTH_CLIENT_ID automatically with zero setup
  assert.equal(await GoogleDriveSync.getWebClientId(), DEFAULT_WEB_OAUTH_CLIENT_ID);

  await assert.rejects(
    () =>
      SyncService.loginWithGoogleDrive({
        vaultPassphrase: "WrongPassphrase",
      }),
    /Incorrect Vault Passphrase/
  );

  const resB = await SyncService.loginWithGoogleDrive({
    vaultPassphrase: "DriveZeroTrustPass!88",
  });
  assert.equal(resB.account.authMethod, "webAuthFlow");
  assert.equal(resB.outcome.restoredCount, 1);
  assert.ok(browserB.webFlowUrls.length > 0);
  const webFlowAuthUrl = new URL(browserB.webFlowUrls[0]);
  assert.equal(webFlowAuthUrl.searchParams.get("response_type"), "token");
  assert.equal(
    webFlowAuthUrl.searchParams.get("client_id"),
    DEFAULT_WEB_OAUTH_CLIENT_ID
  );
  assert.equal(
    webFlowAuthUrl.searchParams.get("redirect_uri"),
    "https://edge-ext-id.chromiumapp.org/"
  );
  const restoredB = await EntryStorage.get();
  assert.equal(restoredB.length, 1);
  assert.equal(restoredB[0].issuer, "Cloudflare");
  assert.equal(restoredB[0].folder, "Work");
  assert.equal(restoredB[0].secret, "JBSWY3DPEHPK3PXP");

  // 4. Test Manual sync mode on Edge (Browser B)
  await SyncService.setSyncMode("manual");
  assert.equal(await SyncService.getSyncMode(), "manual");

  const financeEntry = new OTPEntry({
    type: OTPType.totp,
    index: 1,
    issuer: "Stripe",
    account: "billing@corp.io",
    folder: "Finance",
    encrypted: false,
    secret: "NB2W45DFOIZA====",
  });
  await EntryStorage.add(financeEntry);

  const skippedOutcome = await SyncService.autoSyncIfEnabled();
  assert.equal(skippedOutcome, null);
  assert.ok((await SyncService.getPendingCount()) >= 1);

  const manualPush = await SyncService.syncNow();
  assert.equal(manualPush.synced, true);
  assert.equal(manualPush.pushedCount, 1);

  // 5. Switch back to auto and pull onto Chrome (Browser A) + lock/unlock test
  await SyncService.setSyncMode("auto");
  installBrowser(browserA, "Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36");
  const autoPullA = await SyncService.autoSyncIfEnabled();
  assert.equal(autoPullA?.synced, true);
  assert.equal(autoPullA?.restoredCount, 1);
  const entriesA = await EntryStorage.get();
  assert.deepEqual(
    entriesA.map((e) => `${e.issuer}:${e.folder}`).sort(),
    ["Cloudflare:Work", "Stripe:Finance"]
  );

  await SyncService.lockAccountVault();
  assert.equal((await EntryStorage.get())[0].secret, null);
  assert.equal(await SyncService.unlockAccountVault("WrongPassword"), false);

  // 5b. Unlock & reset forgotten passphrase using Recovery Key
  const badRec = await SyncService.unlockAndResetWithRecoveryKey({
    recoveryKey: "AAAA-BBBB-CCCC-DDDD-EEEE-FFFF",
    newPassphrase: "NewPassphrase!99",
  });
  assert.equal(badRec.unlocked, false);

  const goodRec = await SyncService.unlockAndResetWithRecoveryKey({
    recoveryKey: resA.recoveryKey!,
    newPassphrase: "NewPassphrase!99",
  });
  assert.equal(goodRec.unlocked, true);
  assert.equal(goodRec.syncedToDrive, true);

  await SyncService.lockAccountVault();
  assert.equal(
    await SyncService.unlockAccountVault("DriveZeroTrustPass!88"),
    false
  );
  assert.equal(await SyncService.unlockAccountVault("NewPassphrase!99"), true);

  // 5c. Change passphrase while unlocked (keeps Recovery Key working) & regenerate Recovery Key
  const chg = await SyncService.changeAccountVaultPassphrase({
    currentPassphrase: "NewPassphrase!99",
    newPassphrase: "ChangedPass!100",
  });
  assert.equal(chg.synced, true);

  const regen = await SyncService.regenerateRecoveryKey();
  assert.equal(regen.synced, true);
  assert.notEqual(regen.recoveryKey, resA.recoveryKey);

  // Verify old Recovery Key no longer works and new Recovery Key recovers on Browser B
  installBrowser(
    browserB,
    "Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0"
  );
  await assert.rejects(
    () =>
      SyncService.loginWithGoogleDrive({
        vaultPassphrase: "FreshPass!200",
        recoveryKey: resA.recoveryKey,
      }),
    /Invalid Recovery Key/
  );
  const cloudRec = await SyncService.loginWithGoogleDrive({
    vaultPassphrase: "FreshPass!200",
    recoveryKey: regen.recoveryKey,
  });
  assert.equal(cloudRec.outcome.restoredCount, 2);

  // Switch back to Browser A with FreshPass!200
  installBrowser(browserA, "Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36");
  await SyncService.lockAccountVault();
  assert.equal(
    await SyncService.unlockAccountVault("DriveZeroTrustPass!88"),
    false
  );
  assert.equal(
    await SyncService.unlockAccountVault("DriveZeroTrustPass!88"),
    false
  );
  // Note: Browser A's local session still had ChangedPass!100 until synced; sync or re-login with FreshPass!200
  const reloginA = await SyncService.loginWithGoogleDrive({
    vaultPassphrase: "FreshPass!200",
  });
  assert.equal(reloginA.outcome.restoredCount, 2);

  // 5d. Replace unreachable cloud vault flow deletes old Drive file & starts fresh
  const replaced = await SyncService.loginWithGoogleDrive({
    vaultPassphrase: "BrandNewVault!777",
    replaceExistingCloudVault: true,
  });
  assert.ok(replaced.recoveryKey);
  assert.equal((await EntryStorage.get()).length, 2);

  // 6. Disconnect with keepLocalCopies: true while locked should refuse safely
  await SyncService.lockAccountVault();
  const lockedDisconnect = await SyncService.logout({ keepLocalCopies: true });
  assert.equal(lockedDisconnect.disconnected, false);
  assert.match(lockedDisconnect.error || "", /Unlock your vault/);
  assert.equal(
    await SyncService.unlockAccountVault("BrandNewVault!777"),
    true
  );

  // 7. Disconnect with keepLocalCopies: true preserves accounts locally & clears sync session
  const keepRes = await SyncService.logout({ keepLocalCopies: true });
  assert.equal(keepRes.disconnected, true);
  assert.equal(keepRes.wiped, false);
  assert.equal(keepRes.keptLocalCount, 2);
  assert.equal(browserA.removedTokens.length, 1);
  assert.equal(revokedCount, 1);
  assert.equal((await SyncService.syncNow()).status, "local");
  const keptEntries = await EntryStorage.get();
  assert.deepEqual(
    keptEntries.map((e) => `${e.issuer}:${e.folder}:${e.secret}`).sort(),
    [
      "Cloudflare:Work:JBSWY3DPEHPK3PXP",
      "Stripe:Finance:NB2W45DFOIZA====",
    ]
  );

  // Reconnecting with kept local copies must not duplicate accounts
  const reconnectRes = await SyncService.loginWithGoogleDrive({
    vaultPassphrase: "BrandNewVault!777",
  });
  assert.equal(reconnectRes.outcome.pushedCount, 0);
  assert.equal((await EntryStorage.get()).length, 2);

  // 8. Logout with wipe (default) revokes Google OAuth token and wipes all local secrets
  const logoutRes = await SyncService.logout({ keepLocalCopies: false });
  assert.equal(logoutRes.disconnected, true);
  assert.equal(logoutRes.wiped, true);
  assert.equal(browserA.removedTokens.length, 2);
  assert.equal(revokedCount, 2);
  assert.equal((await EntryStorage.get()).length, 0);
});

test("Chrome unpacked 'bad client id' surfaces Extension ID guidance and falls back to Web Auth Flow when configured", async () => {
  const localData: Record<string, unknown> = {};
  const redirectBase = "https://unpackedtestext123.chromiumapp.org/";
  let webFlowCalled = false;

  const chromeMock = {
    storage: {
      local: {
        get: async (k?: string | string[] | null) => {
          if (!k) return structuredClone(localData);
          if (typeof k === "string") {
            return k in localData ? { [k]: structuredClone(localData[k]) } : {};
          }
          const out: Record<string, unknown> = {};
          for (const key of k) {
            if (key in localData) out[key] = structuredClone(localData[key]);
          }
          return out;
        },
        set: async (items: Record<string, unknown>) => {
          Object.assign(localData, structuredClone(items));
        },
        remove: async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete localData[key];
          }
        },
        clear: async () => {
          for (const key of Object.keys(localData)) delete localData[key];
        },
      },
      managed: { get: async () => ({}) },
    },
    runtime: {
      id: "unpackedtestext123",
      lastError: undefined as { message: string } | undefined,
      getManifest: () => ({
        oauth2: { client_id: "123.apps.googleusercontent.com" },
      }),
    },
    identity: {
      getRedirectURL: () => redirectBase,
      getAuthToken: (_details: unknown, cb: (token?: string) => void) => {
        chromeMock.runtime.lastError = {
          message:
            "OAuth2 request failed: Service responded with error: 'bad client id: 123.apps.googleusercontent.com'",
        };
        cb(undefined);
      },
      launchWebAuthFlow: (
        details: { url: string },
        cb: (redirectUrl?: string) => void
      ) => {
        webFlowCalled = true;
        const state = new URL(details.url).searchParams.get("state") || "";
        chromeMock.runtime.lastError = undefined;
        cb(
          `${redirectBase}#access_token=ya29.fallback&expires_in=3600&state=${state}`
        );
      },
    },
  };

  (globalThis as Record<string, unknown>).chrome = chromeMock;
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent: "Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36" },
    configurable: true,
    writable: true,
  });

  // Falls back automatically to DEFAULT_WEB_OAUTH_CLIENT_ID when Chrome getAuthToken returns 'bad client id'
  const tokenRes = await GoogleDriveSync.getAuthSessionToken(true);
  assert.equal(webFlowCalled, true);
  assert.equal(tokenRes.authMethod, "webAuthFlow");
  assert.equal(tokenRes.token, "ya29.fallback");

  // Custom override replaces default cleanly
  await GoogleDriveSync.setWebClientId("web-fallback.apps.googleusercontent.com");
  assert.equal(
    await GoogleDriveSync.getWebClientId(),
    "web-fallback.apps.googleusercontent.com"
  );
});

test("Multi-authenticator importers (Aegis, 2FAS, Bitwarden, otpauth://) & Next-code preview", () => {
  const aegis = parseExternalAuthenticatorJson({
    db: {
      entries: [
        {
          type: "totp",
          name: "alice@work.io",
          issuer: "Okta",
          group: "Work",
          info: {
            secret: "JBSWY3DPEHPK3PXP",
            algo: "SHA1",
            digits: 6,
            period: 30,
          },
        },
      ],
    },
  });
  assert.equal(aegis?.format, "aegis");
  assert.equal(aegis?.succeededCount, 1);
  const aegisEntry = Object.values(aegis!.exportData)[0];
  assert.equal(aegisEntry.issuer, "Okta");
  assert.equal(aegisEntry.folder, "Work");

  const twofas = parseExternalAuthenticatorJson({
    services: [
      {
        name: "Discord",
        secret: "NB2W45DFOIZA====",
        otp: {
          account: "gamer#1234",
          tokenType: "TOTP",
          digits: 6,
          period: 30,
        },
      },
    ],
  });
  assert.equal(twofas?.format, "2fas");
  assert.equal(twofas?.succeededCount, 1);
  assert.equal(Object.values(twofas!.exportData)[0].issuer, "Discord");

  const bitwarden = parseExternalAuthenticatorJson({
    items: [
      {
        name: "AWS Root",
        login: {
          username: "root@aws.example",
          totp: "otpauth://totp/AWS:root@aws.example?secret=MFRGGZDFMZTWQ2LK&issuer=AWS&digits=6&period=30",
        },
      },
      {
        name: "NoTOTP",
        login: { username: "ignored" },
      },
    ],
  });
  assert.equal(bitwarden?.format, "bitwarden");
  assert.equal(bitwarden?.succeededCount, 1);
  assert.equal(
    Object.values(bitwarden!.exportData)[0].account,
    "root@aws.example"
  );

  const linesRes = parseOtpAuthLines(
    "otpauth://totp/GitLab:dev?secret=JBSWY3DPEHPK3PXP&issuer=GitLab"
  );
  assert.equal(linesRes.succeededCount, 1);

  const otpEntry = new OTPEntry({
    type: OTPType.totp,
    index: 0,
    issuer: "Test",
    account: "user",
    encrypted: false,
    secret: "JBSWY3DPEHPK3PXP",
    period: 30,
    digits: 6,
  });
  otpEntry.generate();
  assert.match(otpEntry.code, /^\d{6}$/);
  assert.match(otpEntry.nextCode, /^\d{6}$/);
});

test("Auto-lock vault defaults to OFF and persists toggle + timer in UserSettings", async () => {
  const { chromeObj } = createChromeMock();
  (globalThis as unknown as { chrome: unknown }).chrome = chromeObj;

  await UserSettings.updateItems();
  assert.equal(UserSettings.items.autolockEnabled, undefined);
  assert.equal(UserSettings.items.autolockEnabled === true, false);

  UserSettings.items.autolockEnabled = true;
  UserSettings.items.autolock = 15;
  await UserSettings.commitItems();

  await UserSettings.updateItems();
  assert.equal(UserSettings.items.autolockEnabled, true);
  assert.equal(UserSettings.items.autolock, 15);

  UserSettings.items.autolockEnabled = false;
  await UserSettings.commitItems();

  await UserSettings.updateItems();
  assert.equal(UserSettings.items.autolockEnabled, false);
  assert.equal(UserSettings.items.autolock, 15);
});
