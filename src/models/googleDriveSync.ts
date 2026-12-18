import { isBraveBrowser, isChromeBrowser } from "../browser";
import { UserSettings } from "./settings";
import { ManagedStorage } from "./storage";
import { GoogleAuthMethod } from "./syncStorage";

export const DRIVE_VAULT_FILENAME = "myauth-vault-v1.json";

/**
 * Optional Google Web Application OAuth Client ID fallback for Microsoft Edge,
 * Brave, Opera, Vivaldi, and Chromium browsers via chrome.identity.launchWebAuthFlow.
 * Can also be provided via ManagedStorage ("googleWebClientId") or extension settings.
 */
export const DEFAULT_WEB_OAUTH_CLIENT_ID =
  "1016134871392-sjdm2utmrqejfhpddj49p11rpujcf9ug.apps.googleusercontent.com";

export interface DriveVaultItemRecord {
  id: string;
  ciphertext: string;
  iv: string;
  updatedAt: number;
  deleted: boolean;
  deletedAt: number | null;
  revision: number;
}

export interface DriveVaultFile {
  format: "myauth-e2ee-vault";
  version: 1;
  kdfSalt: string;
  kdfIterations: number;
  recoverySalt?: string;
  wrappedByPassphrase?: {
    ciphertext: string;
    iv: string;
  };
  wrappedByRecovery?: {
    ciphertext: string;
    iv: string;
  };
  vaultCheck: {
    ciphertext: string;
    iv: string;
  };
  revision: number;
  updatedAt: number;
  items: Record<string, DriveVaultItemRecord>;
}

export interface GoogleUserProfile {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

export interface GoogleAuthTokenResult {
  token: string;
  authMethod: GoogleAuthMethod;
  tokenExpiresAt?: number;
}

export class GoogleDriveError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const GOOGLE_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
];

function isUserCancelledAuthError(message: string): boolean {
  return /did not approve|user cancelled|canceled by the user|access_denied|user closed/i.test(
    message
  );
}

function isValidGoogleClientId(value: string): boolean {
  return (
    Boolean(value) &&
    !/^https?:\/\//i.test(value) &&
    /^[a-z0-9._-]+\.apps\.googleusercontent\.com$/i.test(value)
  );
}
function isBadClientIdError(message: string): boolean {
  return /bad client id|invalid client|oauth2 not granted/i.test(message);
}

function isUnsupportedGetAuthTokenError(message: string): boolean {
  return /not supported|unsupported|oauth2 not granted|clientid|bad client id|not signed in|accounts are not supported|invalid client/i.test(
    message
  );
}

function generateOAuthStateHex(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export class GoogleDriveSync {
  static getRedirectUrl(): string {
    try {
      return chrome.identity?.getRedirectURL?.() || "";
    } catch {
      return "";
    }
  }

  static async getManagedWebClientId(): Promise<string> {
    try {
      const managed = await ManagedStorage.get<string>("googleWebClientId");
      return typeof managed === "string" ? managed.trim() : "";
    } catch {
      return "";
    }
  }

  static async getWebClientId(): Promise<string> {
    const managed = await this.getManagedWebClientId();
    if (managed) {
      return managed;
    }
    try {
      await UserSettings.updateItems();
      const saved = UserSettings.items.googleWebClientId;
      if (typeof saved === "string" && isValidGoogleClientId(saved.trim())) {
        return saved.trim();
      }
    } catch {
      // Ignore if settings unavailable in unit mocks
    }
    return DEFAULT_WEB_OAUTH_CLIENT_ID.trim();
  }

  static async setWebClientId(clientId: string): Promise<string> {
    const managed = await this.getManagedWebClientId();
    if (managed) {
      return managed;
    }
    const normalized = clientId.trim();
    await UserSettings.updateItems();
    UserSettings.items.googleWebClientId = normalized || undefined;
    await UserSettings.commitItems();
    return normalized;
  }

  static hasManifestOAuth2(): boolean {
    try {
      const manifest = chrome.runtime?.getManifest?.() as
        | { oauth2?: { client_id?: string } }
        | undefined;
      if (!manifest) {
        // Test mocks without getManifest() use getAuthToken directly when defined
        return Boolean(chrome.identity?.getAuthToken);
      }
      const clientId = manifest.oauth2?.client_id || "";
      return Boolean(clientId && !clientId.startsWith("YOUR_"));
    } catch {
      return false;
    }
  }

  static async shouldUseWebAuthFlow(
    preferredMethod?: GoogleAuthMethod
  ): Promise<boolean> {
    const hasGetAuthToken = Boolean(chrome.identity?.getAuthToken);
    const hasLaunchWebAuthFlow = Boolean(chrome.identity?.launchWebAuthFlow);

    if (preferredMethod === "webAuthFlow" && hasLaunchWebAuthFlow) {
      return true;
    }
    if (!hasGetAuthToken && hasLaunchWebAuthFlow) {
      return true;
    }
    if (!hasLaunchWebAuthFlow) {
      return false;
    }
    if (!this.hasManifestOAuth2()) {
      return true;
    }
    if (!isChromeBrowser() || (await isBraveBrowser())) {
      return true;
    }
    return false;
  }

  private static async getTokenViaChromeIdentity(
    interactive: boolean
  ): Promise<GoogleAuthTokenResult> {
    if (!chrome.identity?.getAuthToken) {
      throw new GoogleDriveError(
        501,
        "IDENTITY_UNAVAILABLE",
        "Chrome Identity API is unavailable in this browser."
      );
    }

    return new Promise((resolve, reject) => {
      chrome.identity.getAuthToken(
        {
          interactive,
          scopes: GOOGLE_DRIVE_SCOPES,
        },
        (token) => {
          if (chrome.runtime.lastError || !token) {
            const msg =
              chrome.runtime.lastError?.message ||
              "Google sign-in was cancelled or OAuth client ID is not configured for this extension ID.";
            reject(new GoogleDriveError(401, "GOOGLE_AUTH_FAILED", msg));
            return;
          }
          resolve({ token, authMethod: "getAuthToken" });
        }
      );
    });
  }

  private static async getTokenViaWebAuthFlow(
    interactive: boolean
  ): Promise<GoogleAuthTokenResult> {
    if (!chrome.identity?.launchWebAuthFlow) {
      throw new GoogleDriveError(
        501,
        "IDENTITY_UNAVAILABLE",
        "OAuth Web Auth Flow is unavailable in this browser."
      );
    }

    const clientId = await this.getWebClientId();
    const redirectUri = this.getRedirectUrl();
    if (!clientId) {
      throw new GoogleDriveError(
        400,
        "WEB_OAUTH_CLIENT_REQUIRED",
        redirectUri
          ? `Configure a Google Web OAuth Client ID under Web OAuth Settings for this browser (Redirect URI: ${redirectUri}).`
          : "Configure a Google Web OAuth Client ID under Web OAuth Settings to sign in on this Chromium browser."
      );
    }
    if (
      /^https?:\/\//i.test(clientId) ||
      !/\.apps\.googleusercontent\.com$/i.test(clientId)
    ) {
      throw new GoogleDriveError(
        400,
        "INVALID_WEB_OAUTH_CLIENT_ID",
        "Saved Google Web OAuth Client ID is invalid. Paste a Client ID ending in .apps.googleusercontent.com (not the Redirect URI)."
      );
    }
    if (!redirectUri) {
      throw new GoogleDriveError(
        501,
        "REDIRECT_URL_UNAVAILABLE",
        "Unable to determine extension OAuth redirect URI."
      );
    }

    const state = generateOAuthStateHex();
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "token");
    authUrl.searchParams.set("scope", GOOGLE_DRIVE_SCOPES.join(" "));
    authUrl.searchParams.set("include_granted_scopes", "true");
    authUrl.searchParams.set("state", state);
    if (!interactive) {
      authUrl.searchParams.set("prompt", "none");
    }

    const responseUrl = await new Promise<string>((resolve, reject) => {
      chrome.identity.launchWebAuthFlow(
        {
          url: authUrl.toString(),
          interactive,
        },
        (redirectResponse) => {
          if (chrome.runtime.lastError || !redirectResponse) {
            const msg =
              chrome.runtime.lastError?.message ||
              "Google sign-in window was closed or denied.";
            reject(new GoogleDriveError(401, "GOOGLE_AUTH_FAILED", msg));
            return;
          }
          resolve(redirectResponse);
        }
      );
    });

    const parsed = new URL(responseUrl);
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ""));
    const oauthError =
      hashParams.get("error") || parsed.searchParams.get("error");
    if (oauthError) {
      throw new GoogleDriveError(
        401,
        "GOOGLE_AUTH_FAILED",
        `Google OAuth returned error: ${oauthError}`
      );
    }

    const returnedState = hashParams.get("state");
    if (returnedState !== state) {
      throw new GoogleDriveError(
        401,
        "OAUTH_STATE_MISMATCH",
        "OAuth state verification failed. Try signing in again."
      );
    }

    const accessToken = hashParams.get("access_token");
    if (!accessToken) {
      throw new GoogleDriveError(
        401,
        "GOOGLE_AUTH_FAILED",
        "No access token was returned by Google OAuth."
      );
    }

    const expiresInSec = Number(hashParams.get("expires_in")) || 3600;
    return {
      token: accessToken,
      authMethod: "webAuthFlow",
      tokenExpiresAt: Date.now() + expiresInSec * 1000,
    };
  }

  static async getAuthSessionToken(
    interactive: boolean,
    preferredMethod?: GoogleAuthMethod
  ): Promise<GoogleAuthTokenResult> {
    if (!chrome.identity) {
      throw new GoogleDriveError(
        501,
        "IDENTITY_UNAVAILABLE",
        "Browser Identity API is unavailable."
      );
    }

    const useWebFlow = await this.shouldUseWebAuthFlow(preferredMethod);
    if (useWebFlow) {
      return this.getTokenViaWebAuthFlow(interactive);
    }

    try {
      return await this.getTokenViaChromeIdentity(interactive);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const hasWebFlow = typeof chrome.identity.launchWebAuthFlow === "function";
      if (
        hasWebFlow &&
        !isUserCancelledAuthError(msg) &&
        isUnsupportedGetAuthTokenError(msg)
      ) {
        const webClientId = await this.getWebClientId();
        if (webClientId || !isBadClientIdError(msg)) {
          return this.getTokenViaWebAuthFlow(interactive);
        }
        const extId = chrome.runtime?.id || "this extension";
        const redirectUri = this.getRedirectUrl();
        throw new GoogleDriveError(
          401,
          "BAD_OAUTH_CLIENT_ID",
          redirectUri
            ? `Manifest OAuth Client ID is not authorized for Extension ID "${extId}". Add this ID to your Chrome Extension OAuth client in Google Cloud Console, or configure a Web OAuth Client ID below (Redirect URI: ${redirectUri}).`
            : `Manifest OAuth Client ID is not authorized for Extension ID "${extId}". Add this ID in Google Cloud Console or configure a Web OAuth Client ID below.`
        );
      }
      throw error;
    }
  }

  static async getAuthToken(interactive: boolean): Promise<string> {
    const res = await this.getAuthSessionToken(interactive);
    return res.token;
  }

  static async removeCachedToken(token: string): Promise<void> {
    if (!chrome.identity?.removeCachedAuthToken || !token) {
      return;
    }
    await new Promise<void>((resolve) => {
      chrome.identity.removeCachedAuthToken({ token }, () => resolve());
    });
  }

  static async revokeToken(token?: string): Promise<void> {
    if (!token) {
      return;
    }
    await this.removeCachedToken(token);
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
        { method: "POST" }
      );
    } catch {
      // Best-effort remote token revocation
    }
  }

  private static async fetchWithAutoRefresh(
    token: string,
    url: string,
    init: RequestInit = {},
    authMethod?: GoogleAuthMethod
  ): Promise<{ response: Response; token: string; tokenExpiresAt?: number }> {
    const doFetch = async (authToken: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        return await fetch(url, {
          ...init,
          signal: controller.signal,
          headers: {
            ...(init.headers || {}),
            Authorization: `Bearer ${authToken}`,
          },
        });
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          throw new GoogleDriveError(
            408,
            "DRIVE_TIMEOUT",
            "Google Drive sync timed out — check your internet connection."
          );
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    };

    let res = await doFetch(token);
    if (res.status === 401) {
      if (authMethod !== "webAuthFlow") {
        await this.removeCachedToken(token);
      }
      const next = await this.getAuthSessionToken(false, authMethod);
      res = await doFetch(next.token);
      return {
        response: res,
        token: next.token,
        tokenExpiresAt: next.tokenExpiresAt,
      };
    }
    return { response: res, token };
  }

  static async fetchUserProfile(
    token: string,
    authMethod?: GoogleAuthMethod
  ): Promise<{
    profile: GoogleUserProfile;
    token: string;
    tokenExpiresAt?: number;
  }> {
    const {
      response,
      token: nextToken,
      tokenExpiresAt,
    } = await this.fetchWithAutoRefresh(
      token,
      "https://www.googleapis.com/oauth2/v3/userinfo",
      {},
      authMethod
    );
    if (!response.ok) {
      throw new GoogleDriveError(
        response.status,
        "USERINFO_FAILED",
        "Failed to read Google account profile."
      );
    }
    const profile = (await response.json()) as GoogleUserProfile;
    if (!profile.email) {
      throw new GoogleDriveError(
        400,
        "MISSING_EMAIL",
        "Google account email was not returned."
      );
    }
    return { profile, token: nextToken, tokenExpiresAt };
  }

  static async findVaultFileId(
    token: string,
    authMethod?: GoogleAuthMethod
  ): Promise<{
    fileId: string | null;
    token: string;
    tokenExpiresAt?: number;
  }> {
    const q = encodeURIComponent(
      `name='${DRIVE_VAULT_FILENAME}' and trashed=false`
    );
    const {
      response,
      token: nextToken,
      tokenExpiresAt,
    } = await this.fetchWithAutoRefresh(
      token,
      `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)&pageSize=1`,
      {},
      authMethod
    );
    if (!response.ok) {
      throw new GoogleDriveError(
        response.status,
        "DRIVE_LIST_FAILED",
        "Unable to query Google Drive AppData folder."
      );
    }
    const data = (await response.json()) as {
      files?: Array<{ id: string }>;
    };
    return {
      fileId: data.files && data.files.length > 0 ? data.files[0].id : null,
      token: nextToken,
      tokenExpiresAt,
    };
  }

  static async downloadVaultFile(
    token: string,
    fileId: string,
    authMethod?: GoogleAuthMethod
  ): Promise<{
    vault: DriveVaultFile;
    token: string;
    tokenExpiresAt?: number;
  }> {
    const {
      response,
      token: nextToken,
      tokenExpiresAt,
    } = await this.fetchWithAutoRefresh(
      token,
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      {},
      authMethod
    );
    if (!response.ok) {
      throw new GoogleDriveError(
        response.status,
        "DRIVE_DOWNLOAD_FAILED",
        "Unable to download encrypted vault from Google Drive."
      );
    }
    const vault = (await response.json()) as DriveVaultFile;
    return { vault, token: nextToken, tokenExpiresAt };
  }

  static async uploadVaultFile(
    token: string,
    fileId: string | null,
    vault: DriveVaultFile,
    authMethod?: GoogleAuthMethod
  ): Promise<{ fileId: string; token: string; tokenExpiresAt?: number }> {
    const payload = JSON.stringify(vault);

    if (fileId) {
      const {
        response,
        token: nextToken,
        tokenExpiresAt,
      } = await this.fetchWithAutoRefresh(
        token,
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json; charset=UTF-8",
          },
          body: payload,
        },
        authMethod
      );
      if (!response.ok) {
        throw new GoogleDriveError(
          response.status,
          "DRIVE_UPDATE_FAILED",
          "Failed to update encrypted vault in Google Drive."
        );
      }
      const data = (await response.json()) as { id: string };
      return { fileId: data.id || fileId, token: nextToken, tokenExpiresAt };
    }

    const boundary = "myauth_drive_vault_boundary";
    const metadata = JSON.stringify({
      name: DRIVE_VAULT_FILENAME,
      parents: ["appDataFolder"],
    });
    const multipartBody = [
      `--${boundary}`,
      "Content-Type: application/json; charset=UTF-8",
      "",
      metadata,
      `--${boundary}`,
      "Content-Type: application/json; charset=UTF-8",
      "",
      payload,
      `--${boundary}--`,
      "",
    ].join("\r\n");

    const {
      response,
      token: nextToken,
      tokenExpiresAt,
    } = await this.fetchWithAutoRefresh(
      token,
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
      {
        method: "POST",
        headers: {
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      },
      authMethod
    );
    if (!response.ok) {
      throw new GoogleDriveError(
        response.status,
        "DRIVE_CREATE_FAILED",
        "Failed to create encrypted vault in Google Drive."
      );
    }
    const data = (await response.json()) as { id: string };
    return { fileId: data.id, token: nextToken, tokenExpiresAt };
  }

  static async deleteVaultFile(
    token: string,
    fileId: string,
    authMethod?: GoogleAuthMethod
  ): Promise<{ token: string; tokenExpiresAt?: number }> {
    const {
      response,
      token: nextToken,
      tokenExpiresAt,
    } = await this.fetchWithAutoRefresh(
      token,
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
      {
        method: "DELETE",
      },
      authMethod
    );
    if (!response.ok && response.status !== 404) {
      throw new GoogleDriveError(
        response.status,
        "DRIVE_DELETE_FAILED",
        "Unable to delete old encrypted vault from Google Drive."
      );
    }
    return { token: nextToken, tokenExpiresAt };
  }
}
