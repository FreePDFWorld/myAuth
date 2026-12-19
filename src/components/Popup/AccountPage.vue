<template>
  <div class="ma-account-page">
    <!-- Logged-In View -->
    <div v-if="sync.isLoggedIn" class="ma-stack">
      <!-- One-Time Recovery Key Card -->
      <div v-if="oneTimeRecoveryKey" class="ma-card-panel">
        <div class="ma-panel-title">Save Your Recovery Key</div>
        <div class="ma-alert ma-alert-warning">
          This key is shown <strong>only once</strong>. If you ever forget your Vault Passcode, this Recovery Key lets you unlock and reset it without losing your 2FA accounts.
        </div>
        <div class="ma-recovery-code">{{ oneTimeRecoveryKey }}</div>
        <div class="ma-btn-row">
          <a-button variant="secondary" type="small" @click="copyOneTimeRecoveryKey()">
            Copy Key
          </a-button>
          <a-button variant="secondary" type="small" @click="handleOpenRecoveryKit(oneTimeRecoveryKey)">
            Recovery Kit
          </a-button>
        </div>
        <a-button variant="primary" type="small" @click="oneTimeRecoveryKey = ''">
          I've Saved My Recovery Key
        </a-button>
      </div>

      <div class="ma-profile-card">
        <div class="ma-profile-avatar">
          <img
            v-if="sync.user && sync.user.avatarUrl && !avatarError"
            :src="sync.user.avatarUrl"
            class="ma-avatar-img"
            width="42"
            height="42"
            alt=""
            @error="avatarError = true"
          />
          <template v-else>{{ initials }}</template>
        </div>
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

      <details class="ma-details" :open="!sync.hasRecoveryKey">
        <summary>Passphrase &amp; Recovery Key</summary>
        <div class="ma-stack-sm" style="margin-top: 10px">
          <div v-if="!sync.hasRecoveryKey" class="ma-alert ma-alert-warning">
            This legacy vault does not have a Recovery Key yet. Enter your current passphrase and set a new passphrase below once to generate a 24-character Recovery Key.
          </div>
          <div class="ma-helper-text">
            Remember your passphrase and keep your Recovery Key stored offline. If both are lost, nobody—not Google or myAuth—can recover your encrypted accounts.
          </div>
          <a-text-input
            label="Current Vault Passphrase"
            type="password"
            placeholder="Enter current passphrase"
            v-model="currentVaultPass"
          />
          <a-text-input
            label="New Vault Passphrase"
            type="password"
            placeholder="Minimum 8 characters"
            v-model="newVaultPass"
          />
          <a-text-input
            label="Confirm New Passphrase"
            type="password"
            placeholder="Re-enter new passphrase"
            v-model="confirmNewVaultPass"
            @enter="handleChangeVaultPassphrase()"
          />
          <a-button
            variant="secondary"
            type="small"
            :disabled="busy"
            @click="handleChangeVaultPassphrase()"
          >
            {{ busy ? "Updating..." : "Update Vault Passphrase" }}
          </a-button>
          <a-button
            v-if="sync.hasRecoveryKey"
            variant="secondary"
            type="small"
            :disabled="busy"
            @click="handleRegenerateRecoveryKey()"
          >
            Generate New Recovery Key
          </a-button>
        </div>
      </details>

      <details class="ma-details">
        <summary>Zero-Knowledge Encryption Details</summary>
        <div class="ma-helper-text" style="margin-top: 8px">
          Every OTP secret is encrypted locally using <strong>AES-256-GCM</strong> with a key derived via
          <strong>PBKDF2-SHA256 ({{ (sync.user && sync.user.kdfIterations) || 310000 }} rounds)</strong>.
          Stored inside your private Google Drive AppData folder — neither Google nor any third party can decrypt it.
        </div>
      </details>

      <div class="ma-stack-sm ma-account-actions">
        <a-button
          variant="primary"
          :disabled="busy || sync.syncStatus === 'syncing'"
          @click="handleSyncNow()"
        >
          {{ sync.syncStatus === "syncing" ? "Syncing..." : i18n.sync_now }}
        </a-button>

        <div class="ma-btn-row ma-account-secondary-row">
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
          class="ma-disconnect-btn"
          variant="danger"
          :disabled="busy"
          @click="openDisconnectModal()"
        >
          Disconnect Google Drive Sync
        </a-button>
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
      <div class="ma-alert ma-alert-danger ma-alert-dismissible" v-else-if="localError || sync.errorMessage">
        <span class="ma-alert-text">{{ localError || sync.errorMessage }}</span>
        <button
          v-if="localError"
          type="button"
          class="ma-alert-close"
          aria-label="Dismiss error"
          @click="localError = ''"
        >
          &times;
        </button>
      </div>

      <!-- Disconnect Choice Modal -->
      <div
        v-if="showDisconnectModal"
        class="ma-scrim"
        @click="closeDisconnectModal()"
      ></div>
      <div
        v-if="showDisconnectModal"
        class="message-box ma-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="disconnectDialogTitle"
      >
        <div id="disconnectDialogTitle" class="ma-dialog-title">
          Disconnect Google Drive?
        </div>
        <div class="ma-dialog-body" v-if="localEntriesCount > 0">
          You have <strong>{{ localEntriesCount }}</strong> synced OTP account(s).
          Choose whether to keep local copies on this browser or wipe all local secrets.
          Your encrypted backup in Google Drive will remain intact.
        </div>
        <div class="ma-dialog-body" v-else>
          Sign out of Google Drive sync on this browser? Your encrypted backup in Google Drive will remain intact.
        </div>
        <div class="ma-dialog-actions-stack">
          <a-button
            v-if="localEntriesCount > 0"
            variant="primary"
            type="small"
            :disabled="busy"
            @click="confirmDisconnect(true)"
          >
            Keep Local Copies ({{ localEntriesCount }})
          </a-button>
          <a-button
            variant="danger"
            type="small"
            :disabled="busy"
            @click="confirmDisconnect(false)"
          >
            {{ localEntriesCount > 0 ? "Wipe All Local Secrets" : "Disconnect" }}
          </a-button>
          <a-button
            variant="secondary"
            type="small"
            :disabled="busy"
            @click="closeDisconnectModal()"
          >
            Cancel
          </a-button>
        </div>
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
          Use a strong passphrase you remember.
        </div>
        <div class="ma-alert ma-alert-warning">
          <strong>Important:</strong> After setup, save the Recovery Key shown once. If you forget your passphrase and lose your Recovery Key, nobody—neither Google nor myAuth—can recover your encrypted vault.
        </div>
        <a-button
          variant="primary"
          :disabled="busy || currentlyEncryptedLocal"
          @click="submitGoogleDrive()"
        >
          {{ busy ? "Connecting Google Drive..." : "Sign in with Google & Sync" }}
        </a-button>

        <div class="ma-link-row">
          <button
            type="button"
            class="ma-text-link"
            @click="showCloudRecovery = !showCloudRecovery"
          >
            {{ showCloudRecovery ? "Hide cloud vault recovery" : "Forgot existing cloud vault passcode?" }}
          </button>
        </div>

        <div v-if="showCloudRecovery" class="ma-card-panel">
          <div class="ma-panel-title">Recover or Replace Cloud Vault</div>
          <div class="ma-helper-text">
            If you already have a Google Drive vault and forgot its passphrase, unlock it with your saved <strong>Recovery Key</strong> to set a new passcode, or delete the unreachable cloud vault to start fresh.
          </div>
          <a-text-input
            label="Saved Recovery Key"
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            v-model="cloudRecoveryKey"
          />
          <a-text-input
            label="New Vault Passphrase"
            type="password"
            placeholder="Minimum 8 characters"
            v-model="cloudRecoveryNewPass"
          />
          <a-text-input
            label="Confirm New Passphrase"
            type="password"
            placeholder="Re-enter new passphrase"
            v-model="cloudRecoveryConfirmPass"
            @enter="submitCloudRecovery()"
          />
          <a-button
            variant="primary"
            type="small"
            :disabled="busy || currentlyEncryptedLocal"
            @click="submitCloudRecovery()"
          >
            {{ busy ? "Recovering..." : "Recover & Set New Passphrase" }}
          </a-button>
          <a-button
            variant="danger"
            type="small"
            :disabled="busy || currentlyEncryptedLocal"
            @click="openReplaceCloudModal()"
          >
            Delete Old Cloud Vault &amp; Start Fresh
          </a-button>
        </div>

        <!-- Confirm Delete & Replace Unreachable Cloud Vault Modal -->
        <div
          v-if="showReplaceCloudModal"
          class="ma-scrim"
          @click="showReplaceCloudModal = false"
        ></div>
        <div
          v-if="showReplaceCloudModal"
          class="message-box ma-dialog"
          role="dialog"
          aria-modal="true"
        >
          <div class="ma-dialog-title">Delete Old Google Drive Vault?</div>
          <div class="ma-dialog-body">
            This permanently deletes your unreachable encrypted vault in Google Drive and creates a brand-new vault with your new passphrase. Any accounts stored only in that old cloud vault cannot be recovered.
          </div>
          <div class="ma-stack-sm" style="margin-bottom: 12px">
            <a-text-input
              label="New Vault Passphrase"
              type="password"
              placeholder="Minimum 8 characters"
              v-model="replaceCloudPass"
            />
            <label class="ma-check-inline">
              <input type="checkbox" v-model="replaceCloudConfirmed" />
              <span>I understand the old Google Drive vault will be permanently deleted.</span>
            </label>
          </div>
          <div class="ma-dialog-actions-stack">
            <a-button
              variant="danger"
              type="small"
              :disabled="busy || !replaceCloudConfirmed || replaceCloudPass.length < 8"
              @click="confirmReplaceCloudVault()"
            >
              {{ busy ? "Replacing..." : "Delete Old Vault & Start Fresh" }}
            </a-button>
            <a-button
              variant="secondary"
              type="small"
              :disabled="busy"
              @click="showReplaceCloudModal = false"
            >
              Cancel
            </a-button>
          </div>
        </div>

        <div class="ma-alert ma-alert-danger ma-alert-dismissible" v-if="localError">
          <span class="ma-alert-text">{{ localError }}</span>
          <button
            type="button"
            class="ma-alert-close"
            aria-label="Dismiss error"
            @click="localError = ''"
          >
            &times;
          </button>
        </div>

        <details
          class="ma-details"
          v-if="showWebOAuthSetup"
          :open="expandWebOAuth"
        >
          <summary>Web OAuth Setup (Edge, Brave &amp; Unpacked Chrome)</summary>
          <div class="ma-stack-sm" style="margin-top: 8px">
            <div class="ma-helper-text">
              Microsoft Edge, Brave, Opera, and unpacked Chromium builds can authenticate via OAuth Web Auth Flow using a Google <strong>Web application</strong> Client ID.
            </div>
            <div class="ma-helper-text ma-redirect-box" v-if="sync.redirectUri">
              <div>Redirect URI (add in Google Cloud Console):</div>
              <code>{{ sync.redirectUri }}</code>
              <div>
                <a-button
                  variant="secondary"
                  type="small"
                  style="margin-top: 6px"
                  @click="copyRedirectUri()"
                >
                  Copy Redirect URI
                </a-button>
              </div>
            </div>
            <div v-if="sync.managedWebOAuthClientId" class="ma-helper-text">
              Managed by organization policy:
              <strong>{{ sync.managedWebOAuthClientId }}</strong>
            </div>
            <template v-else>
              <a-text-input
                label="Custom Google Web OAuth Client ID (Optional)"
                :placeholder="
                  hasDefaultWebClientId
                    ? 'Using built-in myAuth client (override optional)'
                    : 'xxxxx.apps.googleusercontent.com'
                "
                v-model="webClientIdInput"
              />
              <a-button
                variant="secondary"
                type="small"
                :disabled="busy"
                @click="saveWebClientId()"
              >
                {{ webClientIdInput.trim() ? "Save Custom Client ID" : "Reset to Built-in Client" }}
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
import {
  DEFAULT_WEB_OAUTH_CLIENT_ID,
  GoogleDriveSync,
} from "../../models/googleDriveSync";

export default Vue.extend({
  data() {
    const syncState = this.$store.state.sync as SyncState | undefined;
    const savedId = syncState?.webOAuthClientId || "";
    const isCustomSaved =
      Boolean(savedId) && savedId !== DEFAULT_WEB_OAUTH_CLIENT_ID.trim();
    return {
      drivePassphrase: "",
      webClientIdInput: isCustomSaved ? savedId : "",
      needsWebOAuthConfig: false,
      prefersWebOAuth: false,
      busy: false,
      localError: "",
      avatarError: false,
      showDisconnectModal: false,
      oneTimeRecoveryKey: "",
      currentVaultPass: "",
      newVaultPass: "",
      confirmNewVaultPass: "",
      showCloudRecovery: false,
      cloudRecoveryKey: "",
      cloudRecoveryNewPass: "",
      cloudRecoveryConfirmPass: "",
      showReplaceCloudModal: false,
      replaceCloudPass: "",
      replaceCloudConfirmed: false,
    };
  },
  async created() {
    this.prefersWebOAuth = await GoogleDriveSync.shouldUseWebAuthFlow();
    document.addEventListener("keyup", this.onEscapeKey, true);
  },
  beforeDestroy() {
    document.removeEventListener("keyup", this.onEscapeKey, true);
  },
  computed: {
    sync(): SyncState {
      return this.$store.state.sync;
    },
    hasDefaultWebClientId(): boolean {
      return Boolean(DEFAULT_WEB_OAUTH_CLIENT_ID.trim());
    },
    hasCustomWebClientId(): boolean {
      const current = this.sync?.webOAuthClientId || "";
      return (
        Boolean(current) && current !== DEFAULT_WEB_OAUTH_CLIENT_ID.trim()
      );
    },
    showWebOAuthSetup(): boolean {
      if (this.needsWebOAuthConfig || this.hasCustomWebClientId) {
        return true;
      }
      if (!this.hasDefaultWebClientId && this.prefersWebOAuth) {
        return true;
      }
      return false;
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
      const trimmed = this.webClientIdInput.trim();
      if (
        trimmed &&
        (/^https?:\/\//i.test(trimmed) ||
          !/^[a-z0-9._-]+\.apps\.googleusercontent\.com$/i.test(trimmed))
      ) {
        this.localError =
          "Enter a valid Google Web OAuth Client ID ending in .apps.googleusercontent.com (not the Redirect URI).";
        return;
      }
      await this.$store.dispatch("sync/setWebOAuthClientId", trimmed);
      await this.$store.dispatch("sync/refreshState");
      this.$store.dispatch(
        "notification/ephermalMessage",
        trimmed
          ? "Custom Web OAuth Client ID saved"
          : "Using built-in Web OAuth Client ID"
      );
    },
    async handleSyncModeChange(mode: "auto" | "manual") {
      await this.$store.dispatch("sync/setSyncMode", mode);
      this.$store.dispatch(
        "notification/ephermalMessage",
        mode === "auto" ? "Auto-sync enabled" : "Manual sync enabled"
      );
    },
    async handleOpenRecoveryKit(recoveryKey?: string) {
      await this.$store.dispatch("sync/openRecoveryKit", {
        recoveryKey: recoveryKey || this.oneTimeRecoveryKey || undefined,
      });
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
        if (outcome?.recoveryKey) {
          this.oneTimeRecoveryKey = outcome.recoveryKey;
        }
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
        if (/Incorrect Vault Passphrase/i.test(msg)) {
          this.showCloudRecovery = true;
        }
        if (
          /Web OAuth Client ID|LaunchWebAuthFlow|Web Auth Flow|Extension ID|bad client id|redirect_uri_mismatch|invalid_client|unauthorized_client/i.test(
            msg
          )
        ) {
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
    onEscapeKey(e: KeyboardEvent) {
      if (
        e.key === "Escape" &&
        (this.showDisconnectModal || this.showReplaceCloudModal)
      ) {
        e.stopImmediatePropagation();
        if (!this.busy) {
          this.showDisconnectModal = false;
          this.showReplaceCloudModal = false;
        }
      }
    },
    async copyOneTimeRecoveryKey() {
      if (!this.oneTimeRecoveryKey) return;
      try {
        await navigator.clipboard.writeText(this.oneTimeRecoveryKey);
        this.$store.dispatch(
          "notification/ephermalMessage",
          "Recovery Key copied"
        );
      } catch {
        this.localError = `Copy this Recovery Key: ${this.oneTimeRecoveryKey}`;
      }
    },
    async handleChangeVaultPassphrase() {
      this.localError = "";
      if (!this.currentVaultPass) {
        this.localError = "Enter your current Vault Passphrase.";
        return;
      }
      if (!this.newVaultPass || this.newVaultPass.length < 8) {
        this.localError =
          "New Vault Passphrase must be at least 8 characters.";
        return;
      }
      if (this.newVaultPass !== this.confirmNewVaultPass) {
        this.localError = "New passphrases do not match.";
        return;
      }

      this.busy = true;
      try {
        const res = await this.$store.dispatch("sync/changeVaultPassphrase", {
          currentPassphrase: this.currentVaultPass,
          newPassphrase: this.newVaultPass,
        });
        this.currentVaultPass = "";
        this.newVaultPass = "";
        this.confirmNewVaultPass = "";
        if (res?.recoveryKey) {
          this.oneTimeRecoveryKey = res.recoveryKey;
        }
        this.$store.dispatch(
          "notification/ephermalMessage",
          res?.synced
            ? "Vault passphrase updated & synced"
            : "Vault passphrase updated locally (sync when online)"
        );
      } catch (error) {
        this.localError =
          error instanceof Error
            ? error.message
            : "Failed to update Vault Passphrase.";
      } finally {
        this.busy = false;
      }
    },
    async handleRegenerateRecoveryKey() {
      this.localError = "";
      const confirmed = await this.$store.dispatch(
        "notification/confirm",
        "Generate a new Recovery Key? Your previous Recovery Key will stop working immediately."
      );
      if (!confirmed) return;

      this.busy = true;
      try {
        const res = await this.$store.dispatch("sync/regenerateRecoveryKey");
        this.oneTimeRecoveryKey = res.recoveryKey;
        this.$store.dispatch(
          "notification/ephermalMessage",
          res.synced
            ? "New Recovery Key generated & synced"
            : "New Recovery Key generated locally"
        );
      } catch (error) {
        this.localError =
          error instanceof Error
            ? error.message
            : "Unable to generate new Recovery Key.";
      } finally {
        this.busy = false;
      }
    },
    async submitCloudRecovery() {
      this.localError = "";
      if (!this.cloudRecoveryKey.trim()) {
        this.localError = "Enter your saved Recovery Key.";
        return;
      }
      if (!this.cloudRecoveryNewPass || this.cloudRecoveryNewPass.length < 8) {
        this.localError =
          "New Vault Passphrase must be at least 8 characters.";
        return;
      }
      if (this.cloudRecoveryNewPass !== this.cloudRecoveryConfirmPass) {
        this.localError = "New passphrases do not match.";
        return;
      }

      this.busy = true;
      try {
        const outcome = await this.$store.dispatch(
          "sync/loginWithGoogleDrive",
          {
            vaultPassphrase: this.cloudRecoveryNewPass,
            recoveryKey: this.cloudRecoveryKey.trim(),
          }
        );
        this.cloudRecoveryKey = "";
        this.cloudRecoveryNewPass = "";
        this.cloudRecoveryConfirmPass = "";
        this.showCloudRecovery = false;
        this.$store.dispatch(
          "notification/ephermalMessage",
          outcome?.restoredCount > 0
            ? `Vault recovered (${outcome.restoredCount} restored) & passphrase updated`
            : "Vault recovered & passphrase updated"
        );
      } catch (error) {
        this.localError =
          error instanceof Error
            ? error.message
            : "Unable to recover Google Drive vault.";
      } finally {
        this.busy = false;
      }
    },
    openReplaceCloudModal() {
      this.localError = "";
      this.replaceCloudPass = this.drivePassphrase.length >= 8 ? this.drivePassphrase : "";
      this.replaceCloudConfirmed = false;
      this.showReplaceCloudModal = true;
    },
    async confirmReplaceCloudVault() {
      if (!this.replaceCloudConfirmed || this.replaceCloudPass.length < 8) {
        return;
      }
      this.localError = "";
      this.showReplaceCloudModal = false;
      this.busy = true;
      try {
        const outcome = await this.$store.dispatch(
          "sync/loginWithGoogleDrive",
          {
            vaultPassphrase: this.replaceCloudPass,
            replaceExistingCloudVault: true,
          }
        );
        this.replaceCloudPass = "";
        this.replaceCloudConfirmed = false;
        this.drivePassphrase = "";
        this.showCloudRecovery = false;
        if (outcome?.recoveryKey) {
          this.oneTimeRecoveryKey = outcome.recoveryKey;
        }
        this.$store.dispatch(
          "notification/ephermalMessage",
          "New Google Drive vault created"
        );
      } catch (error) {
        this.localError =
          error instanceof Error
            ? error.message
            : "Unable to replace Google Drive vault.";
      } finally {
        this.busy = false;
      }
    },
    openDisconnectModal() {
      this.localError = "";
      if (this.sync?.isLocked) {
        this.localError =
          "Unlock your vault before disconnecting Google Drive sync.";
        return;
      }
      this.showDisconnectModal = true;
    },
    closeDisconnectModal() {
      if (this.busy) return;
      this.showDisconnectModal = false;
    },
    async confirmDisconnect(keepLocalCopies: boolean) {
      this.localError = "";
      this.showDisconnectModal = false;
      this.busy = true;
      try {
        let res = await this.$store.dispatch("sync/logout", {
          keepLocalCopies,
        });

        if (!res.disconnected && res.hasUnsynced) {
          const promptMsg = keepLocalCopies
            ? "Unable to upload pending changes to Google Drive. Disconnect anyway? Your latest accounts will stay saved locally on this browser."
            : "Unable to reach Google Drive for pending changes. Force disconnect and wipe all local OTP secrets? Unsynced changes will be lost.";
          const forceConfirm = await this.$store.dispatch(
            "notification/confirm",
            promptMsg
          );
          if (!forceConfirm) {
            return;
          }
          res = await this.$store.dispatch("sync/logout", {
            keepLocalCopies,
            forceWipe: !keepLocalCopies,
            forceDisconnect: keepLocalCopies,
          });
        }

        if (!res.disconnected) {
          this.localError =
            res.error || "Unable to disconnect Google Drive sync.";
          return;
        }

        this.$store.commit("style/hideInfo");
        this.$store.commit("style/hideMenu");
        this.$store.dispatch(
          "notification/ephermalMessage",
          res.wiped
            ? "Disconnected · Local secrets cleared"
            : `Disconnected · Kept ${res.keptLocalCount} local account(s)`
        );
      } finally {
        this.busy = false;
      }
    },
  },
});
</script>
