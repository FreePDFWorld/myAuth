<template>
  <div class="ma-account-page">
    <!-- Logged-In View -->
    <div v-if="sync.isLoggedIn" class="ma-stack">
      <div class="ma-profile-card">
        <div class="ma-profile-avatar">{{ initials }}</div>
        <div class="ma-profile-info">
          <div class="ma-profile-name">
            {{ sync.user && sync.user.displayName }}
          </div>
          <div class="ma-profile-email">{{ sync.user && sync.user.email }}</div>
        </div>
        <span class="ma-status-chip" :class="`status-${sync.syncStatus}`">
          {{ statusLabel }}
        </span>
      </div>

      <div class="ma-alert ma-alert-warning" v-if="sync.sessionExpired">
        <div>Your Google session expired. Reconnect to resume Drive synchronization.</div>
        <div style="margin-top: 8px">
          <a-button
            variant="primary"
            type="small"
            :disabled="busy"
            @click="handleReauthorize()"
          >
            {{ busy ? "Reconnecting..." : "Reconnect Google Account" }}
          </a-button>
        </div>
      </div>
      <div class="ma-alert ma-alert-danger" v-else-if="localError || sync.errorMessage">
        {{ localError || sync.errorMessage }}
      </div>

      <div class="ma-meta-grid">
        <div class="ma-meta-item">
          <span class="ma-meta-label">Vault Revision</span>
          <span class="ma-meta-value">#{{ sync.lastSyncRevision }}</span>
        </div>
        <div class="ma-meta-item">
          <span class="ma-meta-label">Last Synced</span>
          <span class="ma-meta-value">{{ formattedLastSync }}</span>
        </div>
        <div class="ma-meta-item">
          <span class="ma-meta-label">Pending Changes</span>
          <span class="ma-meta-value">{{ sync.pendingCount }}</span>
        </div>
        <div class="ma-meta-item">
          <span class="ma-meta-label">Cloud Storage</span>
          <span
            class="ma-meta-value ma-truncate"
            title="Google Drive AppData (Zero-Trust)"
          >
            Google Drive
          </span>
        </div>
      </div>

      <div class="ma-card-panel">
        <div class="ma-sync-mode-row">
          <div>
            <div class="ma-panel-title">Sync Mode</div>
            <div class="ma-helper-text">
              {{ sync.syncMode === 'auto' ? 'Automatically sync changes across devices' : 'Sync only when you click Sync Now' }}
            </div>
          </div>
          <div class="ma-segmented ma-segmented-compact">
            <button
              type="button"
              class="ma-seg-btn"
              :class="{ active: sync.syncMode === 'auto' }"
              @click="handleSyncModeChange('auto')"
            >
              Auto
            </button>
            <button
              type="button"
              class="ma-seg-btn"
              :class="{ active: sync.syncMode === 'manual' }"
              @click="handleSyncModeChange('manual')"
            >
              Manual
            </button>
          </div>
        </div>
      </div>

      <details class="ma-details">
        <summary>Zero-Knowledge Encryption Details</summary>
        <div class="ma-helper-text" style="margin-top: 8px">
          Every OTP secret is encrypted locally using <strong>AES-256-GCM</strong> with a key derived via
          <strong>PBKDF2-SHA256 ({{ (sync.user && sync.user.kdfIterations) || 310000 }} rounds)</strong>.
          Stored inside your private Google Drive AppData folder — neither Google nor any third party can decrypt it.
        </div>
      </details>

      <div class="ma-stack-sm">
        <a-button
          variant="primary"
          :disabled="busy || sync.syncStatus === 'syncing'"
          @click="handleSyncNow()"
        >
          {{ sync.syncStatus === "syncing" ? "Syncing..." : i18n.sync_now }}
        </a-button>

        <div class="ma-btn-row">
          <a-button
            variant="secondary"
            :disabled="busy"
            @click="handleOpenRecoveryKit()"
          >
            Recovery Kit
          </a-button>

          <a-button
            variant="secondary"
            :disabled="busy"
            @click="handleLockVault()"
            v-if="!sync.isLocked"
          >
            {{ i18n.lock }}
          </a-button>
        </div>

        <a-button
          variant="danger"
          :disabled="busy"
          @click="handleLogout()"
        >
          Sign out &amp; remove local secrets
        </a-button>
      </div>
    </div>

    <!-- Logged-Out View -->
    <div v-else class="ma-stack">
      <div class="ma-info-note">
        <span v-if="localEntriesCount > 0">
          You have <strong>{{ localEntriesCount }}</strong> local OTP account(s). Signing in with Google will encrypt and sync them into your private Google Drive AppData vault.
        </span>
        <span v-else>
          Zero-trust cloud sync stored inside your own hidden <strong>Google Drive AppData</strong> folder across Chrome, Edge, Brave, and Chromium browsers.
        </span>
      </div>

      <div class="ma-alert ma-alert-danger" v-if="localError">
        {{ localError }}
      </div>

      <div v-if="currentlyEncryptedLocal" class="ma-alert ma-alert-warning">
        Unlock your local vault first before signing in so local OTPs can be encrypted for sync.
      </div>

      <div class="ma-stack">
        <a-text-input
          label="Vault Encryption Passphrase"
          type="password"
          placeholder="Minimum 8 characters"
          v-model="drivePassphrase"
          @enter="submitGoogleDrive()"
        />
        <div class="ma-helper-text">
          Use a strong passphrase you remember. Entering it on any browser decrypts and restores your Google Drive OTP vault.
        </div>
        <a-button
          variant="primary"
          :disabled="busy || currentlyEncryptedLocal"
          @click="submitGoogleDrive()"
        >
          {{ busy ? "Connecting Google Drive..." : "Sign in with Google & Sync" }}
        </a-button>

        <details
          class="ma-details"
          v-if="showWebOAuthSetup"
          :open="expandWebOAuth"
        >
          <summary>Edge &amp; Chromium Web OAuth Setup</summary>
          <div class="ma-stack-sm" style="margin-top: 8px">
            <div class="ma-helper-text">
              Microsoft Edge, Brave, Opera, and Chromium sideloads authenticate via OAuth Web Auth Flow using a Google <strong>Web application</strong> Client ID.
            </div>
            <div class="ma-helper-text" v-if="sync.redirectUri">
              Redirect URI: <code>{{ sync.redirectUri }}</code>
              <a-button
                variant="secondary"
                type="small"
                style="margin-top: 4px"
                @click="copyRedirectUri()"
              >
                Copy Redirect URI
              </a-button>
            </div>
            <div v-if="sync.managedWebOAuthClientId" class="ma-helper-text">
              Managed by organization policy:
              <strong>{{ sync.managedWebOAuthClientId }}</strong>
            </div>
            <template v-else>
              <a-text-input
                label="Google Web OAuth Client ID"
                placeholder="xxxxx.apps.googleusercontent.com"
                v-model="webClientIdInput"
              />
              <a-button
                variant="secondary"
                type="small"
                :disabled="busy"
                @click="saveWebClientId()"
              >
                Save OAuth Client ID
              </a-button>
            </template>
          </div>
        </details>
      </div>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { GoogleDriveSync } from "../../models/googleDriveSync";

export default Vue.extend({
  data() {
    const syncState = this.$store.state.sync as SyncState | undefined;
    return {
      drivePassphrase: "",
      webClientIdInput: syncState?.webOAuthClientId || "",
      needsWebOAuthConfig: false,
      prefersWebOAuth: false,
      busy: false,
      localError: "",
    };
  },
  async created() {
    this.prefersWebOAuth = await GoogleDriveSync.shouldUseWebAuthFlow();
  },
  computed: {
    sync(): SyncState {
      return this.$store.state.sync;
    },
    showWebOAuthSetup(): boolean {
      return (
        this.prefersWebOAuth ||
        this.needsWebOAuthConfig ||
        Boolean(this.sync?.webOAuthClientId)
      );
    },
    expandWebOAuth(): boolean {
      return this.needsWebOAuthConfig;
    },
    localEntriesCount(): number {
      return this.$store.state.accounts.entries.length;
    },
    currentlyEncryptedLocal(): boolean {
      return (
        !this.$store.state.sync.isLoggedIn &&
        this.$store.getters["accounts/currentlyEncrypted"]
      );
    },
    initials(): string {
      const name =
        this.sync?.user?.displayName || this.sync?.user?.email || "MA";
      const parts = name.trim().split(/\s+/);
      if (parts.length >= 2) {
        return (parts[0][0] + parts[1][0]).toUpperCase();
      }
      return name.slice(0, 2).toUpperCase();
    },
    statusLabel(): string {
      switch (this.sync?.syncStatus) {
        case "synced":
          return "Synced";
        case "syncing":
          return "Syncing";
        case "offline":
          return "Offline";
        case "session_expired":
          return "Session expired";
        case "locked":
          return "Locked";
        case "error":
          return "Error";
        default:
          return "Local";
      }
    },
    formattedLastSync(): string {
      if (!this.sync?.lastSyncAt) return "Never";
      const diffSec = Math.floor((Date.now() - this.sync.lastSyncAt) / 1000);
      if (diffSec < 15) return "Just now";
      if (diffSec < 60) return `${diffSec}s ago`;
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return `${diffMin}m ago`;
      return new Date(this.sync.lastSyncAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    },
  },
  methods: {
    async copyRedirectUri() {
      if (!this.sync?.redirectUri) return;
      try {
        await navigator.clipboard.writeText(this.sync.redirectUri);
        this.$store.dispatch(
          "notification/ephermalMessage",
          "Redirect URI copied"
        );
      } catch {
        this.localError = `Copy this Redirect URI: ${this.sync.redirectUri}`;
      }
    },
    async saveWebClientId() {
      this.localError = "";
      await this.$store.dispatch(
        "sync/setWebOAuthClientId",
        this.webClientIdInput.trim()
      );
      this.$store.dispatch(
        "notification/ephermalMessage",
        this.webClientIdInput.trim()
          ? "Web OAuth Client ID saved"
          : "Web OAuth Client ID cleared"
      );
    },
    async handleSyncModeChange(mode: "auto" | "manual") {
      await this.$store.dispatch("sync/setSyncMode", mode);
      this.$store.dispatch(
        "notification/ephermalMessage",
        mode === "auto" ? "Auto-sync enabled" : "Manual sync enabled"
      );
    },
    async handleOpenRecoveryKit() {
      await this.$store.dispatch("sync/openRecoveryKit");
    },
    async submitGoogleDrive() {
      this.localError = "";
      if (!this.drivePassphrase || this.drivePassphrase.length < 8) {
        this.localError =
          "Enter a Vault Encryption Passphrase (minimum 8 characters).";
        return;
      }

      this.busy = true;
      try {
        const outcome = await this.$store.dispatch(
          "sync/loginWithGoogleDrive",
          {
            vaultPassphrase: this.drivePassphrase,
          }
        );
        this.drivePassphrase = "";
        this.needsWebOAuthConfig = false;
        const msg =
          outcome?.pushedCount > 0 || outcome?.restoredCount > 0
            ? `Google Drive synced (${outcome.restoredCount} restored, ${outcome.pushedCount} uploaded)`
            : "Google Drive connected & synced";
        this.$store.dispatch("notification/ephermalMessage", msg);
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
            : "Google Drive sign-in failed.";
        this.localError = msg;
        if (/Web OAuth Client ID|LaunchWebAuthFlow|Web Auth Flow/i.test(msg)) {
          this.needsWebOAuthConfig = true;
        }
      } finally {
        this.busy = false;
      }
    },
    async handleReauthorize() {
      this.localError = "";
      this.busy = true;
      try {
        const outcome = await this.$store.dispatch(
          "sync/reauthorizeGoogleDrive"
        );
        if (outcome?.synced) {
          this.$store.dispatch(
            "notification/ephermalMessage",
            "Google account reconnected & synced"
          );
        } else if (outcome?.error) {
          this.localError = outcome.error;
        }
      } catch (error) {
        this.localError =
          error instanceof Error
            ? error.message
            : "Unable to reconnect Google account.";
      } finally {
        this.busy = false;
      }
    },
    async handleSyncNow() {
      this.localError = "";
      this.busy = true;
      try {
        const outcome = await this.$store.dispatch("sync/syncNow");
        if (outcome?.synced) {
          this.$store.dispatch("notification/ephermalMessage", "Vault synced");
        } else if (outcome?.error) {
          this.localError = outcome.error;
        }
      } finally {
        this.busy = false;
      }
    },
    async handleLockVault() {
      this.busy = true;
      try {
        await this.$store.dispatch("sync/lockVault");
        this.$store.commit("currentView/changeView", "EnterPasswordPage");
      } finally {
        this.busy = false;
      }
    },
    async handleLogout() {
      this.localError = "";
      const confirmed = await this.$store.dispatch(
        "notification/confirm",
        "Sign out of myAuth and remove all OTP secrets from this browser?"
      );
      if (!confirmed) {
        return;
      }

      this.busy = true;
      try {
        const res = await this.$store.dispatch("sync/logout", {
          forceWipe: false,
        });
        if (!res.wiped && res.hasUnsynced) {
          const forceConfirm = await this.$store.dispatch(
            "notification/confirm",
            "Unable to reach Google Drive for pending changes. Force sign out and wipe all local OTP secrets?"
          );
          if (!forceConfirm) {
            return;
          }
          await this.$store.dispatch("sync/logout", { forceWipe: true });
        }
        this.$store.commit("style/hideInfo");
        this.$store.commit("style/hideMenu");
        this.$store.dispatch(
          "notification/ephermalMessage",
          "Signed out · Local secrets cleared"
        );
      } finally {
        this.busy = false;
      }
    },
  },
});
</script>
