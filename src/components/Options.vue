<template>
  <div
    id="options"
    v-cloak
    class="ma-options-app"
    :class="{
      'theme-normal': theme !== 'accessibility' && theme !== 'dark',
      'theme-accessibility': theme === 'accessibility',
      'theme-dark': theme === 'dark',
    }"
  >
    <a class="ma-skip-link" href="#ma-settings-main">Skip to settings</a>

    <header class="ma-opt-header">
      <div class="ma-opt-header-inner">
        <div class="ma-opt-brand">
          <IconBrandMark class="ma-brand-logo" />
          <div>
            <h1>{{ i18n.extName || "myAuth Authenticator" }}</h1>
            <p class="ma-opt-subtitle">{{ i18n.settings || "Settings" }}</p>
          </div>
        </div>

        <div class="ma-opt-header-actions">
          <button
            type="button"
            class="ma-opt-status-pill"
            :class="`status-${sync.syncStatus}`"
            :disabled="isVaultLocked || holdRecoveryKeyScreen"
            @click="!(isVaultLocked || holdRecoveryKeyScreen) && selectSection('account')"
          >
            <IconSync v-if="sync.syncStatus === 'syncing'" class="ma-spin" />
            <IconCloudCheck v-else-if="sync.syncStatus === 'synced' && !isVaultLocked" />
            <IconLock v-else-if="isVaultLocked" />
            <IconCloudOff v-else />
            <span>{{ vaultStatusLabel }}</span>
          </button>

          <button
            v-if="canLockVault"
            type="button"
            class="ma-btn ma-btn-sm ma-btn-secondary"
            @click="lockVault()"
          >
            <IconLock class="ma-btn-icon" />
            <span>{{ i18n.lock || "Lock Vault" }}</span>
          </button>

          <span class="ma-opt-version">v{{ version }}</span>
        </div>
      </div>
    </header>

    <!-- Strict Lock Gate: block all settings tabs & data until vault is unlocked -->
    <main
      v-if="isVaultLocked || holdRecoveryKeyScreen"
      id="ma-settings-main"
      class="ma-opt-lock-gate"
      tabindex="-1"
    >
      <div class="ma-opt-card ma-opt-lock-card">
        <EnterPasswordPage @recovery-saved-pending="holdRecoveryKeyScreen = $event" />
      </div>
    </main>

    <div v-else class="ma-opt-shell">
      <nav class="ma-opt-nav" aria-label="Settings sections">
        <ul class="ma-opt-nav-list">
          <li v-for="item in navItems" :key="item.id">
            <button
              type="button"
              class="ma-opt-nav-btn"
              :class="{ active: activeSection === item.id }"
              :aria-current="activeSection === item.id ? 'page' : undefined"
              @click="selectSection(item.id)"
            >
              <component :is="item.icon" class="ma-nav-icon" />
              <span class="ma-nav-label">{{ item.label }}</span>
              <span
                v-if="item.badge && item.badge > 0"
                class="ma-pill-count"
              >
                {{ item.badge }}
              </span>
            </button>
          </li>
        </ul>
      </nav>

      <main id="ma-settings-main" class="ma-opt-main" tabindex="-1">

        <!-- 1. General & Auto-Lock -->
        <section v-show="activeSection === 'general'" class="ma-opt-section">
          <div class="ma-opt-section-head">
            <h2>General &amp; Auto-Lock</h2>
            <p>Configure vault locking behavior, appearance, popup layout, and browser integrations.</p>
          </div>

          <div class="ma-opt-card">
            <div class="ma-opt-card-header">
              <h3>Vault Auto-Lock</h3>
              <span
                class="ma-opt-chip"
                :class="autolockEnabled || Boolean(enforceAutolock) ? 'is-on' : 'is-off'"
              >
                {{ autolockEnabled || Boolean(enforceAutolock) ? `On (${autolock} min)` : "Off" }}
              </span>
            </div>

            <div class="ma-toggle-solo">
              <a-toggle-input
                :label="i18n.autolock_enabled || 'Auto-lock vault'"
                v-model="autolockEnabled"
                :disabled="Boolean(enforceAutolock)"
              />
            </div>

            <p class="ma-helper-text">
              <template v-if="enforceAutolock">
                Managed by organization policy: vault locks automatically after {{ enforceAutolock }} minute(s).
              </template>
              <template v-else>
                {{ i18n.autolock_desc || "Automatically lock your vault after a period of inactivity. Turned off by default." }}
              </template>
            </p>

            <div
              v-if="autolockEnabled || Boolean(enforceAutolock)"
              class="ma-autolock-timer-box"
            >
              <div class="ma-control-row">
                <div>
                  <label class="ma-control-label" for="opt-autolock-minutes">
                    {{ i18n.autolock || "Auto-lock timeout" }}
                  </label>
                  <div class="ma-helper-text">
                    Locks the extension session after this many minutes of inactivity.
                  </div>
                </div>
                <div class="ma-inline-number">
                  <input
                    id="opt-autolock-minutes"
                    class="ma-number-input"
                    type="number"
                    min="1"
                    max="1440"
                    v-model.number="autolock"
                    :disabled="Boolean(enforceAutolock)"
                  />
                  <span class="ma-unit">{{ i18n.minutes || "min" }}</span>
                </div>
              </div>

              <div v-if="!enforceAutolock" class="ma-preset-row">
                <span class="ma-preset-label">Quick presets:</span>
                <button
                  v-for="preset in autolockPresets"
                  :key="preset"
                  type="button"
                  class="ma-preset-btn"
                  :class="{ active: autolock === preset }"
                  @click="autolock = preset"
                >
                  {{ preset }} {{ i18n.minutes || "min" }}
                </button>
              </div>

              <div v-if="!hasVaultProtection" class="ma-alert ma-alert-warning">
                Auto-lock only protects encrypted vaults. Set a Vault Password in
                <button
                  type="button"
                  class="ma-inline-link"
                  @click="selectSection('security')"
                >
                  Vault Security
                </button>
                or sign in under
                <button
                  type="button"
                  class="ma-inline-link"
                  @click="selectSection('account')"
                >
                  Google Drive Sync
                </button>.
              </div>
            </div>
          </div>

          <div class="ma-opt-grid-2">
            <div class="ma-opt-card">
              <div class="ma-opt-card-header">
                <h3>Appearance &amp; Popup Display</h3>
              </div>
              <a-select-input :label="i18n.theme || 'Appearance'" v-model="theme">
                <option value="normal">{{ i18n.theme_light || "Light" }}</option>
                <option value="dark">{{ i18n.theme_dark || "Dark" }}</option>
                <option value="accessibility">{{ i18n.theme_high_contrast || "High Contrast" }}</option>
              </a-select-input>
              <a-select-input :label="i18n.scale || 'Popup Interface Scale'" v-model="zoom">
                <option value="125">125%</option>
                <option value="100">100%</option>
                <option value="90">90%</option>
                <option value="80">80%</option>
                <option value="67">67%</option>
              </a-select-input>
              <a-toggle-input
                :label="i18n.mask_codes || 'Hide codes until hovered'"
                v-model="maskCodes"
              />
            </div>

            <div class="ma-opt-card">
              <div class="ma-opt-card-header">
                <h3>Browser Integration</h3>
              </div>
              <a-toggle-input
                :label="i18n.use_autofill || 'Autofill on Click'"
                v-model="useAutofill"
              />
              <a-toggle-input
                :label="i18n.smart_filter || 'Site Smart Filter'"
                v-model="smartFilter"
              />
              <a-toggle-input
                v-if="isContextMenuSupported"
                :label="i18n.enable_context_menu || 'Context Menu Shortcut'"
                v-model="enableContextMenu"
                @change="requireContextMenuPermission()"
              />
              <div v-if="!safariBrowser" class="ma-control-row">
                <div>
                  <div class="ma-control-label">{{ i18n.sync_clock || "Sync Clock with Google" }}</div>
                  <div class="ma-helper-text">
                    Correct local system clock drift so time-based 2FA codes stay accurate.
                  </div>
                </div>
                <a-button
                  type="small"
                  variant="secondary"
                  @click="syncClock()"
                >
                  {{ i18n.sync_clock || "Sync Clock" }}
                </a-button>
              </div>
            </div>
          </div>
        </section>

        <!-- 2. Google Drive Sync -->
        <section v-show="activeSection === 'account'" class="ma-opt-section">
          <div class="ma-opt-section-head ma-opt-section-head-row">
            <div>
              <h2>Google Drive Sync</h2>
              <p>Encrypt and synchronize your OTP vault via your private Google Drive AppData folder.</p>
            </div>
            <a-button
              v-if="activeRecoveryKit"
              type="small"
              variant="secondary"
              @click="closeRecoveryKit()"
            >
              Back to Sync Settings
            </a-button>
          </div>

          <!-- Inline Emergency Recovery Kit View (stays inside Settings page) -->
          <div v-if="activeRecoveryKit" class="ma-opt-card ma-recovery-kit-card">
            <div class="ma-rk-top">
              <div>
                <h3>myAuth Emergency Recovery Kit</h3>
                <div class="ma-helper-text">Zero-Knowledge End-to-End Encrypted Vault Snapshot</div>
              </div>
              <div class="ma-btn-row ma-rk-actions">
                <a-button type="small" variant="primary" @click="printRecoveryKit()">
                  Print / Save as PDF
                </a-button>
                <a-button type="small" variant="secondary" @click="downloadRecoveryKitHtml()">
                  Download Offline HTML
                </a-button>
                <a-button type="small" variant="secondary" @click="closeRecoveryKit()">
                  Close
                </a-button>
              </div>
            </div>

            <div class="ma-alert ma-alert-warning">
              <strong>Store this document in a secure physical location or password manager.</strong>
              Your vault is encrypted client-side using PBKDF2-SHA256 ({{ activeRecoveryKit.account.user.kdfIterations.toLocaleString() }} iterations) and AES-256-GCM. Without your Vault Passphrase or saved Recovery Key, neither Google nor myAuth can decrypt these accounts.
            </div>

            <div class="ma-rk-grid">
              <div class="ma-rk-box">
                <span class="ma-rk-label">Account Email</span>
                <strong class="ma-rk-val">{{ activeRecoveryKit.account.user.email }}</strong>
              </div>
              <div class="ma-rk-box">
                <span class="ma-rk-label">Sync Provider</span>
                <strong class="ma-rk-val">Google Drive (Private AppData Folder)</strong>
              </div>
              <div class="ma-rk-box">
                <span class="ma-rk-label">Vault Revision &amp; Entries</span>
                <strong class="ma-rk-val">
                  Revision #{{ activeRecoveryKit.account.lastSyncRevision }} &middot; {{ activeRecoveryKit.entryCount }} OTP account(s)
                </strong>
              </div>
              <div class="ma-rk-box">
                <span class="ma-rk-label">KDF Salt (Base64)</span>
                <strong class="ma-rk-val">{{ activeRecoveryKit.account.user.kdfSalt }}</strong>
              </div>
              <div class="ma-rk-box ma-rk-box-full">
                <span class="ma-rk-label">Vault Recovery Key</span>
                <strong v-if="activeRecoveryKit.recoveryKey" class="ma-recovery-code" style="margin-top: 6px; display: block;">
                  {{ activeRecoveryKit.recoveryKey }}
                </strong>
                <strong v-else class="ma-rk-val">
                  {{
                    activeRecoveryKit.account.wrappedByRecovery
                      ? "Configured at setup (use Passphrase & Recovery Key → Generate New Recovery Key if lost)"
                      : "Not set on this legacy vault (update passphrase once to generate one)"
                  }}
                </strong>
              </div>
            </div>

            <div>
              <div class="ma-panel-title" style="margin-bottom: 6px">Encrypted Vault Snapshot</div>
              <pre class="ma-license-text ma-rk-pre">{{ activeRecoveryKit.encryptedSnapshotJson }}</pre>
            </div>
          </div>

          <AccountPage v-else />
        </section>

        <!-- 3. Vault Security -->
        <section v-show="activeSection === 'security'" class="ma-opt-section">
          <div class="ma-opt-section-head">
            <h2>Vault Security</h2>
            <p>Manage local vault encryption, passcodes, and one-time Emergency Recovery Keys.</p>
          </div>

          <div>
            <div
              v-if="isDecrypting"
              class="ma-opt-card ma-opt-busy-banner"
            >
              <div class="ma-spinner"></div>
              <span>Updating vault encryption...</span>
            </div>
            <SetPasswordPage v-show="!isDecrypting" />
          </div>
        </section>

        <!-- 4. Backup & Restore -->
        <section v-show="activeSection === 'backup'" class="ma-opt-section">
          <div class="ma-opt-section-head">
            <h2>Backup &amp; Restore</h2>
            <p>Export encrypted or plain backups, universal OTP URIs, or import accounts from other authenticators.</p>
          </div>

          <div class="ma-opt-grid-2">
            <BackupPage @select-import="selectImportTab($event)" />

            <div class="ma-opt-card" id="ma-import-card">
              <div class="ma-opt-card-header">
                <h3>{{ i18n.import_backup || "Import Backup" }}</h3>
                <span class="ma-opt-chip is-on" v-if="!isVaultLocked">Local Only</span>
              </div>
              <p class="ma-helper-text">
                {{ i18n.otp_backup_inform || "Import otpauth:// URLs, QR images, or JSON backups from compatible authenticators." }}
              </p>

              <div v-if="isVaultLocked" class="ma-stack-sm">
                <div class="ma-alert ma-alert-warning">
                  {{ i18n.import_error_password || "Unlock myAuth before importing backups." }}
                </div>
                <a-button
                  variant="primary"
                  type="small"
                  @click="selectSection('security')"
                >
                  Unlock Vault
                </a-button>
              </div>

              <template v-else>
                <div class="ma-import-badges">
                  <span class="ma-import-badge">Aegis</span>
                  <span class="ma-import-badge">2FAS</span>
                  <span class="ma-import-badge">Google Auth QR</span>
                  <span class="ma-import-badge">andOTP / Stratum</span>
                  <span class="ma-import-badge">Bitwarden</span>
                  <span class="ma-import-badge">CSV &amp; otpauth://</span>
                </div>

                <div class="ma-segmented-lg" role="tablist" aria-label="Import method">
                  <input
                    type="radio"
                    id="opt_import_file_radio"
                    value="FileImport"
                    v-model="importTab"
                  />
                  <label for="opt_import_file_radio">{{ i18n.import_backup_file || "Backup File" }}</label>
                  <input
                    type="radio"
                    id="opt_import_qr_radio"
                    value="QrImport"
                    v-model="importTab"
                  />
                  <label for="opt_import_qr_radio">{{ i18n.import_backup_qr || "QR Images" }}</label>
                  <input
                    type="radio"
                    id="opt_import_code_radio"
                    value="TextImport"
                    v-model="importTab"
                  />
                  <label for="opt_import_code_radio">{{ i18n.import_backup_code || "Text / URLs" }}</label>
                </div>

                <component :is="importTab" @done="handleImportDone()" />
              </template>
            </div>
          </div>
        </section>

        <!-- 5. Security Advisor -->
        <section v-show="activeSection === 'advisor'" class="ma-opt-section">
          <div class="ma-opt-section-head">
            <h2>Security Advisor</h2>
            <p>Recommendations to strengthen your 2FA vault security and workflow.</p>
          </div>
          <AdvisorPage />
        </section>

        <!-- 6. Extension Permissions -->
        <section v-show="activeSection === 'permissions'" class="ma-opt-section">
          <div class="ma-opt-section-head ma-opt-section-head-row">
            <div>
              <h2>Extension Permissions</h2>
              <p>Review permissions granted to myAuth Authenticator and revoke optional ones anytime.</p>
            </div>
            <label class="ma-check-pill" for="optShowRequiredPerms">
              <input
                id="optShowRequiredPerms"
                type="checkbox"
                v-model="showAllPermissions"
              />
              <span>{{ i18n.permission_show_required_permissions || "Show required permissions" }}</span>
            </label>
          </div>

          <div class="ma-perm-list">
            <div class="ma-perm-card" v-for="permission in permissionsList" :key="permission.id">
              <div class="ma-perm-info">
                <div class="ma-perm-title">
                  <code>{{ permission.id }}</code>
                  <span class="ma-perm-badge" :class="{ required: !permission.revocable }">
                    {{ permission.revocable ? "Optional" : "Required" }}
                  </span>
                </div>
                <p>{{ permission.description }}</p>
              </div>
              <div class="ma-perm-action">
                <button
                  v-if="permission.revocable"
                  type="button"
                  class="ma-btn ma-btn-sm ma-btn-danger"
                  @click="revokePermission(permission.id)"
                >
                  {{ i18n.permission_revoke || "Revoke" }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- 7. About & Reset -->
        <section v-show="activeSection === 'about'" class="ma-opt-section">
          <div class="ma-opt-section-head">
            <h2>About &amp; Reset</h2>
            <p>Documentation, privacy policy, open-source licenses, and local vault reset.</p>
          </div>

          <div class="ma-opt-card">
            <div class="ma-opt-card-header">
              <h3>{{ i18n.extName || "myAuth Authenticator" }}</h3>
              <span class="ma-opt-version">Version {{ version }}</span>
            </div>
            <p class="ma-helper-text">
              Open-source, local-first two-factor authenticator (2FA) extension by FreePDFWorld with optional zero-knowledge Google Drive AppData sync.
            </p>
            <div class="ma-link-grid">
              <a
                class="ma-btn ma-btn-secondary"
                href="https://freepdfworld.github.io/myAuth-Authenticator/"
                target="_blank"
                rel="noopener"
              >
                Website
              </a>
              <a
                class="ma-btn ma-btn-secondary"
                href="https://freepdfworld.github.io/myAuth-Authenticator/privacy.html"
                target="_blank"
                rel="noopener"
              >
                Privacy Policy
              </a>
              <a
                class="ma-btn ma-btn-secondary"
                :href="feedbackUrl"
                target="_blank"
                rel="noopener"
              >
                {{ i18n.feedback || "Support & Feedback" }}
              </a>
              <button
                type="button"
                class="ma-btn ma-btn-secondary"
                @click="toggleLicenses()"
              >
                {{ showLicenses ? "Hide Licenses" : (i18n.about || "Licenses & About") }}
              </button>
            </div>
          </div>

          <div v-if="showLicenses" class="ma-opt-card ma-license-panel">
            <div class="ma-opt-card-header">
              <h3>Open Source Licenses &amp; Attributions</h3>
              <button
                type="button"
                class="ma-link-btn"
                @click="showLicenses = false"
              >
                Close
              </button>
            </div>
            <p class="ma-helper-text">
              <strong>myAuth Authenticator</strong> is licensed under the MIT License (Copyright &copy; 2026 myAuth Contributors; Copyright &copy; 2017-2025 Authenticator Extension). Droid Sans Mono &mdash; Apache License 2.0.
            </p>
            <div v-if="licensesLoading" class="ma-helper-text">Loading licenses...</div>
            <div v-else-if="licenseEntries.length > 0" class="ma-license-list">
              <details
                v-for="(entry, idx) in licenseEntries"
                :key="idx"
                class="ma-license-item"
              >
                <summary>{{ entry.name }}</summary>
                <pre class="ma-license-text">{{ entry.text }}</pre>
              </details>
            </div>
            <div v-else class="ma-helper-text">
              Full license notices are included in the extension package under MIT / Apache 2.0 licenses.
            </div>
          </div>

          <div class="ma-opt-card ma-opt-danger-card">
            <div class="ma-opt-card-header">
              <h3 class="ma-danger-heading">{{ i18n.delete_all || "Reset myAuth" }}</h3>
            </div>
            <p class="ma-helper-text">
              {{ i18n.delete_all_warning }}
              <span v-if="sync && sync.isLoggedIn">
                (Your encrypted vault stored in Google Drive will not be deleted.)
              </span>
            </p>
            <label class="ma-check-inline" for="opt-delete-confirm">
              <input type="checkbox" id="opt-delete-confirm" v-model="deleteConfirm" />
              <span>{{ i18n.confirm_delete_all }}</span>
            </label>
            <div>
              <button
                type="button"
                class="ma-options-danger-btn"
                @click="deleteEverything()"
                :disabled="!deleteConfirm"
              >
                {{ i18n.delete_all || "Reset myAuth" }}
              </button>
            </div>
            <p class="ma-options-success" :class="{ 'is-hidden': !deleteComplete }">
              {{ deleteComplete ? (i18n.updateSuccess || "Success.") : "" }}
            </p>
          </div>
        </section>
      </main>
    </div>

    <NotificationHandler />

    <div
      id="notification"
      role="status"
      aria-live="polite"
      :class="{
        fadein: style.notificationFadein,
        fadeout: style.notificationFadeout,
      }"
    >
      {{ notification }}
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { mapState } from "vuex";
import { isFirefox, isSafari } from "../browser";
import { Permission } from "../models/permission";
import { buildRecoveryKitHtml, RecoveryKitPayload } from "../models/recoveryKit";
import { UserSettings } from "../models/settings";
import { syncTimeWithGoogle } from "../syncTime";

import AccountPage from "./Popup/AccountPage.vue";
import AdvisorPage from "./Popup/AdvisorPage.vue";
import BackupPage from "./Popup/BackupPage.vue";
import EnterPasswordPage from "./Popup/EnterPasswordPage.vue";
import NotificationHandler from "./Popup/NotificationHandler.vue";
import SetPasswordPage from "./Popup/SetPasswordPage.vue";
import FileImport from "./Import/FileImport.vue";
import QrImport from "./Import/QrImport.vue";
import TextImport from "./Import/TextImport.vue";

import IconBrandMark from "../../svg/brand-mark.svg";
import IconClipboardCheck from "../../svg/clipboard-check.svg";
import IconCloudCheck from "../../svg/cloud-check.svg";
import IconCloudOff from "../../svg/cloud-off.svg";
import IconCog from "../../svg/cog.svg";
import IconExchange from "../../svg/exchange.svg";
import IconInfo from "../../svg/info.svg";
import IconLightbulb from "../../svg/lightbulb.svg";
import IconLock from "../../svg/lock.svg";
import IconSync from "../../svg/sync.svg";

type SectionId =
  | "general"
  | "account"
  | "security"
  | "backup"
  | "advisor"
  | "permissions"
  | "about";

type ImportTabId = "FileImport" | "QrImport" | "TextImport";

const VALID_SECTIONS = new Set<SectionId>([
  "general",
  "account",
  "security",
  "backup",
  "advisor",
  "permissions",
  "about",
]);

function readRouteFromHash(): {
  section: SectionId;
  importTab: ImportTabId;
  showLicenses: boolean;
} {
  const raw = window.location.hash.replace(/^#/, "").toLowerCase();
  if (raw === "import-qr") {
    return { section: "backup", importTab: "QrImport", showLicenses: false };
  }
  if (raw === "import-text") {
    return { section: "backup", importTab: "TextImport", showLicenses: false };
  }
  if (raw === "import" || raw === "import-file") {
    return { section: "backup", importTab: "FileImport", showLicenses: false };
  }
  if (raw === "licenses") {
    return { section: "about", importTab: "FileImport", showLicenses: true };
  }
  return {
    section: VALID_SECTIONS.has(raw as SectionId)
      ? (raw as SectionId)
      : "general",
    importTab: "FileImport",
    showLicenses: false,
  };
}

export default Vue.extend({
  components: {
    AccountPage,
    AdvisorPage,
    BackupPage,
    EnterPasswordPage,
    NotificationHandler,
    SetPasswordPage,
    FileImport,
    QrImport,
    TextImport,
    IconBrandMark,
    IconClipboardCheck,
    IconCloudCheck,
    IconCloudOff,
    IconCog,
    IconExchange,
    IconInfo,
    IconLightbulb,
    IconLock,
    IconSync,
  },
  data() {
    const initial = readRouteFromHash();
    return {
      activeSection: initial.section,
      importTab: initial.importTab,
      showLicenses: initial.showLicenses,
      holdRecoveryKeyScreen: false,
      licensesLoading: false,
      licenseEntries: [] as Array<{ name: string; text: string }>,
      autolockPresets: [5, 15, 30, 60],
      showAllPermissions: false,
      deleteConfirm: false,
      deleteComplete: false,
      safariBrowser: isSafari,
    };
  },
  mounted() {
    window.addEventListener("hashchange", this.handleHashChange);
    if (this.showLicenses) {
      void this.loadLicenses();
    }
  },
  beforeDestroy() {
    window.removeEventListener("hashchange", this.handleHashChange);
  },
  watch: {
    "$store.state.currentView.info"(viewName: string) {
      const map: Partial<Record<string, SectionId>> = {
        AccountPage: "account",
        SetPasswordPage: "security",
        BackupPage: "backup",
        PreferencesPage: "general",
        AdvisorPage: "advisor",
      };
      const target = map[viewName];
      if (target) {
        this.selectSection(target);
        this.$store.commit("currentView/changeView", "");
      }
    },
  },
  computed: {
    ...mapState("style", ["style"]),
    ...mapState("notification", ["notification"]),
    version(): string {
      return this.$store.state.menu?.version || "1.0.0";
    },
    sync(): SyncState {
      return this.$store.state.sync;
    },
    insightCount(): number {
      return this.$store.state.advisor?.insights?.length || 0;
    },
    theme: {
      get(): string {
        return this.$store.state.menu.theme;
      },
      set(theme: string) {
        this.$store.commit("menu/setTheme", theme);
      },
    },
    zoom: {
      get(): number {
        return this.$store.state.menu.zoom;
      },
      set(zoom: number) {
        this.$store.commit("menu/setZoom", Number(zoom));
      },
    },
    useAutofill: {
      get(): boolean {
        return this.$store.state.menu.useAutofill;
      },
      set(useAutofill: boolean) {
        this.$store.commit("menu/setAutofill", useAutofill);
        if (useAutofill) {
          chrome.permissions.request(
            { origins: ["https://*/*", "http://*/*"] },
            () => {
              chrome.runtime.sendMessage({ action: "refreshInlineAutofill" });
            }
          );
        } else {
          chrome.runtime.sendMessage({ action: "refreshInlineAutofill" });
        }
      },
    },
    smartFilter: {
      get(): boolean {
        return this.$store.state.menu.smartFilter;
      },
      set(smartFilter: boolean) {
        this.$store.commit("menu/setSmartFilter", smartFilter);
        if (smartFilter) {
          this.$store.commit(
            "notification/alert",
            this.i18n.activate_auto_filter
          );
        }
      },
    },
    enableContextMenu: {
      get(): boolean {
        return this.$store.state.menu.enableContextMenu;
      },
      set(enableContextMenu: boolean) {
        this.$store.commit("menu/setEnableContextMenu", enableContextMenu);
      },
    },
    maskCodes: {
      get(): boolean {
        return this.$store.state.menu.maskCodes;
      },
      set(maskCodes: boolean) {
        this.$store.commit("menu/setMaskCodes", maskCodes);
      },
    },
    isContextMenuSupported(): boolean {
      return !isFirefox && !isSafari;
    },
    enforceAutolock() {
      return this.$store.state.menu.enforceAutolock;
    },
    autolockEnabled: {
      get(): boolean {
        if (Number(this.$store.state.menu.enforceAutolock) > 0) {
          return true;
        }
        return Boolean(this.$store.state.menu.autolockEnabled);
      },
      set(enabled: boolean) {
        this.$store.commit("menu/setAutolockEnabled", enabled);
        chrome.runtime.sendMessage({ action: "resetAutolock" }, () => {
          void chrome.runtime.lastError;
        });
      },
    },
    autolock: {
      get(): number {
        if (Number(this.$store.state.menu.enforceAutolock) > 0) {
          return Number(this.$store.state.menu.enforceAutolock);
        }
        return this.$store.state.menu.autolock;
      },
      set(autolock: number) {
        const sanitized = Math.max(1, Math.floor(Number(autolock) || 30));
        this.$store.commit("menu/setAutolock", sanitized);
        chrome.runtime.sendMessage({ action: "resetAutolock" }, () => {
          void chrome.runtime.lastError;
        });
      },
    },
    defaultEncryption(): string {
      return this.$store.state.accounts?.defaultEncryption || "";
    },
    hasVaultProtection(): boolean {
      return Boolean(this.defaultEncryption || this.sync?.isLoggedIn);
    },
    isVaultLocked(): boolean {
      const acc = this.$store.state.accounts as AccountsState | undefined;
      return Boolean(
        this.$store.getters["accounts/currentlyEncrypted"] ||
          this.sync?.isLocked ||
          (!this.sync?.isLoggedIn &&
            acc?.shouldShowPassphrase &&
            !acc?.defaultEncryption)
      );
    },
    activeRecoveryKit(): RecoveryKitPayload | null {
      return (this.sync?.recoveryKitPayload as RecoveryKitPayload | null) || null;
    },
    canLockVault(): boolean {
      return Boolean(
        !this.isVaultLocked &&
          (this.defaultEncryption || (this.sync?.isLoggedIn && !this.sync?.isLocked))
      );
    },
    isDecrypting(): boolean {
      return this.$store.state.currentView?.info === "LoadingPage";
    },
    vaultStatusLabel(): string {
      if (this.isVaultLocked) {
        return this.i18n.status_locked || "Locked";
      }
      if (!this.sync?.isLoggedIn) {
        return this.i18n.status_local_only || "Local only";
      }
      if (this.sync.syncStatus === "syncing") {
        return this.i18n.status_syncing || "Syncing...";
      }
      if (
        this.sync.syncStatus === "offline" ||
        this.sync.syncStatus === "error" ||
        this.sync.syncStatus === "session_expired"
      ) {
        return this.i18n.status_offline || "Offline";
      }
      return this.i18n.status_synced || "Synced";
    },
    permissionsList(): Permission[] {
      const list: Permission[] =
        this.$store.state.permissions?.permissions || [];
      return list.filter((p) => this.showAllPermissions || p.revocable);
    },
    feedbackUrl(): string {
      const custom = this.$store.state.menu?.feedbackURL;
      return typeof custom === "string" && custom
        ? custom
        : "https://github.com/FreePDFWorld/myAuth-Authenticator/issues";
    },
    navItems(): Array<{
      id: SectionId;
      label: string;
      icon: string;
      badge?: number;
    }> {
      return [
        { id: "general", label: "General & Auto-Lock", icon: "IconCog" },
        { id: "account", label: this.i18n.account_sync || "Google Drive Sync", icon: "IconCloudCheck" },
        { id: "security", label: this.i18n.security || "Vault Security", icon: "IconLock" },
        { id: "backup", label: this.i18n.backup || "Backup & Restore", icon: "IconExchange" },
        {
          id: "advisor",
          label: this.i18n.advisor || "Security Advisor",
          icon: "IconLightbulb",
          badge: this.insightCount,
        },
        { id: "permissions", label: this.i18n.permissions || "Permissions", icon: "IconClipboardCheck" },
        { id: "about", label: "About & Reset", icon: "IconInfo" },
      ];
    },
  },
  methods: {
    handleHashChange() {
      const route = readRouteFromHash();
      this.activeSection = route.section;
      if (route.section === "backup") {
        this.importTab = route.importTab;
      }
      if (route.showLicenses) {
        this.showLicenses = true;
        void this.loadLicenses();
      }
    },
    selectSection(id: SectionId) {
      this.activeSection = id;
      if (window.location.hash !== `#${id}`) {
        history.replaceState(null, "", `#${id}`);
      }
    },
    selectImportTab(tab: ImportTabId) {
      this.activeSection = "backup";
      this.importTab = tab;
    },
    handleImportDone() {
      this.$store.dispatch("notification/ephermalMessage", "Accounts updated");
    },
    toggleLicenses() {
      this.showLicenses = !this.showLicenses;
      if (this.showLicenses) {
        void this.loadLicenses();
      }
    },
    async loadLicenses() {
      if (this.licenseEntries.length > 0 || this.licensesLoading) {
        return;
      }
      this.licensesLoading = true;
      try {
        const res = await fetch(chrome.runtime.getURL("view/licenses.html"));
        if (!res.ok) return;
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        const headings = Array.from(doc.querySelectorAll(".licenses h3"));
        const parsed: Array<{ name: string; text: string }> = [];
        for (const h3 of headings) {
          const next = h3.nextElementSibling;
          const name = (h3.textContent || "").trim();
          const text = (next?.textContent || "").trim();
          if (name && text) {
            parsed.push({ name, text });
          }
        }
        this.licenseEntries = parsed;
      } catch {
        // Fallback notice remains visible
      } finally {
        this.licensesLoading = false;
      }
    },
    lockVault() {
      this.$store.commit("sync/setRecoveryKit", null);
      chrome.runtime.sendMessage({ action: "lock" }, async () => {
        void chrome.runtime.lastError;
        await this.$store.dispatch("sync/refreshState");
        await this.$store.dispatch("accounts/lockLocalVault");
        this.$store.commit("advisor/updateInsight");
      });
    },
    closeRecoveryKit() {
      this.$store.commit("sync/setRecoveryKit", null);
    },
    printRecoveryKit() {
      window.print();
    },
    downloadRecoveryKitHtml() {
      if (!this.activeRecoveryKit) return;
      const html = buildRecoveryKitHtml(this.activeRecoveryKit);
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "myauth-recovery-kit.html";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    requireContextMenuPermission() {
      if (!this.enableContextMenu) {
        chrome.runtime.sendMessage({ action: "updateContextMenu" });
        return;
      }
      chrome.permissions.request(
        { permissions: ["contextMenus"] },
        (granted) => {
          if (!granted) {
            this.enableContextMenu = false;
            return;
          }
          chrome.runtime.sendMessage({ action: "updateContextMenu" });
        }
      );
    },
    syncClock() {
      chrome.permissions.request(
        { origins: ["https://www.google.com/"] },
        async (granted) => {
          if (granted) {
            await UserSettings.updateItems();
            const message = await syncTimeWithGoogle();
            this.$store.commit("notification/alert", this.i18n[message]);
          }
        }
      );
    },
    revokePermission(permissionId: string) {
      this.$store.commit("permissions/revokePermission", permissionId);
    },
    async deleteEverything() {
      await chrome.storage.sync.clear();
      await chrome.storage.local.clear();
      localStorage.clear();
      chrome.runtime.sendMessage({ action: "lock" }, () => {
        void chrome.runtime.lastError;
      });
      await this.$store.dispatch("sync/refreshState");
      await this.$store.dispatch("accounts/updateEntries");
      this.$store.commit("advisor/updateInsight");
      this.deleteConfirm = false;
      this.deleteComplete = true;
    },
  },
});
</script>
