import { ActionContext } from "vuex";
import { GoogleDriveSync } from "../models/googleDriveSync";
import { buildRecoveryKitHtml } from "../models/recoveryKit";
import { BrowserStorage } from "../models/storage";
import { SyncService } from "../models/sync";
import {
  SyncStatus,
  getAccountSession,
  getActiveVaultKey,
} from "../models/syncStorage";

export class Sync implements Module {
  async getModule() {
    const state = await this.buildState();

    return {
      state,
      mutations: {
        setState(state: SyncState, next: Partial<SyncState>) {
          Object.assign(state, next);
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
          payload: { vaultPassphrase: string }
        ) => {
          ctx.commit("setState", { syncStatus: "syncing", errorMessage: "" });
          try {
            const localEntries = (
              ctx.rootState as { accounts?: AccountsState }
            ).accounts?.entries as OTPEntryInterface[] | undefined;

            const { outcome } = await SyncService.loginWithGoogleDrive({
              vaultPassphrase: payload.vaultPassphrase,
              localEntries: localEntries as never,
            });
            const next = await this.buildState();
            ctx.commit("setState", next);
            await ctx.dispatch("accounts/updateEntries", null, { root: true });
            ctx.commit("advisor/updateInsight", null, { root: true });
            return outcome;
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            const next = await this.buildState();
            ctx.commit("setState", { ...next, errorMessage: message });
            throw error;
          }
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
        openRecoveryKit: async (ctx: ActionContext<SyncState, object>) => {
          const account = await getAccountSession();
          if (!account) {
            return false;
          }
          const rawVault = await BrowserStorage.get();
          const entryCount =
            (ctx.rootState as { accounts?: AccountsState }).accounts?.entries
              ?.length || 0;
          const html = buildRecoveryKitHtml({
            account,
            entryCount,
            encryptedSnapshotJson: JSON.stringify(rawVault, null, 2),
          });
          const blob = new Blob([html], { type: "text/html;charset=utf-8" });
          const url = URL.createObjectURL(blob);
          window.open(url, "_blank");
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
          options: { forceWipe?: boolean } = {}
        ) => {
          const result = await SyncService.logout(options);
          if (result.wiped) {
            await ctx.dispatch("accounts/resetLocalVault", null, {
              root: true,
            });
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
      errorMessage: account.lastError || "",
    };
  }
}
