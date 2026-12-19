import { ActionContext } from "vuex";
import { GoogleDriveSync } from "../models/googleDriveSync";
import {
  RECOVERY_KIT_STORAGE_KEY,
  RecoveryKitPayload,
} from "../models/recoveryKit";
import { BrowserStorage } from "../models/storage";
import { LogoutOptions, SyncService } from "../models/sync";
import {
  SyncStatus,
  getAccountSession,
  getActiveVaultKey,
} from "../models/syncStorage";
import { isOptionsPageContext } from "../utils";

export class Sync implements Module {
  async getModule() {
    const state: SyncState = {
      ...(await this.buildState()),
      recoveryKitPayload: null,
    };

    return {
      state,
      mutations: {
        setState(state: SyncState, next: Partial<SyncState>) {
          Object.assign(state, next);
        },
        setRecoveryKit(
          state: SyncState,
          payload: RecoveryKitPayload | null
        ) {
          state.recoveryKitPayload = payload;
        },
      },
      actions: {
        refreshState: async (ctx: ActionContext<SyncState, object>) => {
          const next = await this.buildState();
          ctx.commit("setState", next);
        },
        setWebOAuthClientId: async (
          ctx: ActionContext<SyncState, object>,
          clientId: string
        ) => {
          const saved = await GoogleDriveSync.setWebClientId(clientId);
          ctx.commit("setState", { webOAuthClientId: saved });
        },
        setSyncMode: async (
          ctx: ActionContext<SyncState, object>,
          mode: "auto" | "manual"
        ) => {
          const saved = await SyncService.setSyncMode(mode);
          ctx.commit("setState", { syncMode: saved });
        },
        loginWithGoogleDrive: async (
          ctx: ActionContext<SyncState, object>,
          payload: {
            vaultPassphrase: string;
            recoveryKey?: string;
            replaceExistingCloudVault?: boolean;
          }
        ) => {
          ctx.commit("setState", { syncStatus: "syncing", errorMessage: "" });
          try {
            const localEntries = (
              ctx.rootState as { accounts?: AccountsState }
            ).accounts?.entries as OTPEntryInterface[] | undefined;

            const { outcome, recoveryKey } =
              await SyncService.loginWithGoogleDrive({
                vaultPassphrase: payload.vaultPassphrase,
                recoveryKey: payload.recoveryKey,
                replaceExistingCloudVault: payload.replaceExistingCloudVault,
                localEntries: localEntries as never,
              });
            const next = await this.buildState();
            ctx.commit("setState", next);
            await ctx.dispatch("accounts/updateEntries", null, { root: true });
            ctx.commit("advisor/updateInsight", null, { root: true });
            return { ...outcome, recoveryKey };
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            const next = await this.buildState();
            ctx.commit("setState", { ...next, errorMessage: message });
            throw error;
          }
        },
        changeVaultPassphrase: async (
          ctx: ActionContext<SyncState, object>,
          payload: { currentPassphrase: string; newPassphrase: string }
        ) => {
          const res = await SyncService.changeAccountVaultPassphrase(payload);
          const next = await this.buildState();
          ctx.commit("setState", next);
          return res;
        },
        regenerateRecoveryKey: async (
          ctx: ActionContext<SyncState, object>
        ) => {
          const res = await SyncService.regenerateRecoveryKey();
          const next = await this.buildState();
          ctx.commit("setState", next);
          return res;
        },
        reauthorizeGoogleDrive: async (
          ctx: ActionContext<SyncState, object>
        ) => {
          ctx.commit("setState", { syncStatus: "syncing", errorMessage: "" });
          try {
            const outcome = await SyncService.reauthorizeGoogleDrive();
            const next = await this.buildState();
            ctx.commit("setState", {
              ...next,
              syncStatus: outcome.status,
              errorMessage: outcome.error || next.errorMessage,
            });
            if (outcome.restoredCount > 0 || outcome.pushedCount > 0) {
              await ctx.dispatch("accounts/updateEntries", null, {
                root: true,
              });
              ctx.commit("advisor/updateInsight", null, { root: true });
            }
            return outcome;
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            const next = await this.buildState();
            ctx.commit("setState", { ...next, errorMessage: message });
            throw error;
          }
        },
        syncNow: async (ctx: ActionContext<SyncState, object>) => {
          if (!ctx.state.isLoggedIn || ctx.state.isLocked) {
            return null;
          }
          ctx.commit("setState", { syncStatus: "syncing", errorMessage: "" });
          const outcome = await SyncService.syncNow();
          const next = await this.buildState();
          ctx.commit("setState", {
            ...next,
            syncStatus: outcome.status,
            errorMessage: outcome.error || next.errorMessage,
          });
          if (outcome.restoredCount > 0 || outcome.pushedCount > 0) {
            await ctx.dispatch("accounts/updateEntries", null, { root: true });
            ctx.commit("advisor/updateInsight", null, { root: true });
          }
          return outcome;
        },
        autoSyncIfEnabled: async (ctx: ActionContext<SyncState, object>) => {
          if (ctx.state.syncMode !== "auto") {
            const pendingCount = await SyncService.getPendingCount();
            ctx.commit("setState", { pendingCount });
            return null;
          }
          return ctx.dispatch("syncNow");
        },
        openRecoveryKit: async (
          ctx: ActionContext<SyncState, object>,
          options: { recoveryKey?: string } = {}
        ) => {
          const account = await getAccountSession();
          if (!account) {
            return false;
          }
          const rawVault = await BrowserStorage.get();
          const entryCount =
            (ctx.rootState as { accounts?: AccountsState }).accounts?.entries
              ?.length || 0;
          const payload: RecoveryKitPayload = {
            account,
            entryCount,
            encryptedSnapshotJson: JSON.stringify(rawVault, null, 2),
            recoveryKey: options?.recoveryKey || undefined,
          };
          if (isOptionsPageContext()) {
            ctx.commit("setRecoveryKit", payload);
            return true;
          }
          if (chrome.storage?.session) {
            await chrome.storage.session.set({
              [RECOVERY_KIT_STORAGE_KEY]: payload,
            });
          } else {
            await chrome.storage.local.set({
              [RECOVERY_KIT_STORAGE_KEY]: payload,
            });
          }
          const recoveryUrl = chrome.runtime?.getURL
            ? chrome.runtime.getURL("view/recovery.html")
            : "recovery.html";
          if (chrome.tabs?.create) {
            chrome.tabs.create({ url: recoveryUrl });
          } else {
            window.open(recoveryUrl, "_blank");
          }
          return true;
        },
        lockVault: async (ctx: ActionContext<SyncState, object>) => {
          await SyncService.lockAccountVault();
          const next = await this.buildState();
          ctx.commit("setState", next);
          await ctx.dispatch("accounts/updateEntries", null, { root: true });
        },
        logout: async (
          ctx: ActionContext<SyncState, object>,
          options: LogoutOptions = {}
        ) => {
          const result = await SyncService.logout(options);
          if (result.disconnected) {
            if (result.wiped) {
              await ctx.dispatch("accounts/resetLocalVault", null, {
                root: true,
              });
            } else {
              await ctx.dispatch("accounts/updateEntries", null, {
                root: true,
              });
            }
            const next = await this.buildState();
            ctx.commit("setState", next);
            ctx.commit("advisor/updateInsight", null, { root: true });
          }
          return result;
        },
      },
      namespaced: true,
    };
  }

  private async buildState(): Promise<SyncState> {
    const account = await getAccountSession();
    const syncMode = await SyncService.getSyncMode();
    const pendingCount = await SyncService.getPendingCount();
    const managedWebOAuthClientId =
      await GoogleDriveSync.getManagedWebClientId();
    const webOAuthClientId = await GoogleDriveSync.getWebClientId();
    const redirectUri = GoogleDriveSync.getRedirectUrl();

    if (!account) {
      return {
        provider: "google_drive",
        syncMode,
        isLoggedIn: false,
        isLocked: false,
        sessionExpired: false,
        syncStatus: "local",
        user: null,
        webOAuthClientId,
        managedWebOAuthClientId,
        redirectUri,
        lastSyncAt: 0,
        lastSyncRevision: 0,
        pendingCount: 0,
        hasRecoveryKey: false,
        vaultHeaderDirty: false,
        errorMessage: "",
      };
    }

    const vaultKey = await getActiveVaultKey();
    const isLocked = Boolean(account.locked || !vaultKey);
    let syncStatus: SyncStatus = "synced";
    if (isLocked) {
      syncStatus = "locked";
    } else if (account.sessionExpired) {
      syncStatus = "session_expired";
    } else if (account.lastError) {
      syncStatus = /fetch|network|offline/i.test(account.lastError)
        ? "offline"
        : "error";
    }

    return {
      provider: "google_drive",
      authMethod: account.authMethod,
      syncMode,
      isLoggedIn: true,
      isLocked,
      sessionExpired: Boolean(account.sessionExpired),
      syncStatus,
      user: account.user,
      webOAuthClientId,
      managedWebOAuthClientId,
      redirectUri,
      lastSyncAt: account.lastSyncAt,
      lastSyncRevision: account.lastSyncRevision,
      pendingCount,
      hasRecoveryKey: Boolean(
        account.wrappedByRecovery && account.recoverySalt
      ),
      vaultHeaderDirty: Boolean(account.vaultHeaderDirty),
      errorMessage: account.lastError || "",
    };
  }
}
