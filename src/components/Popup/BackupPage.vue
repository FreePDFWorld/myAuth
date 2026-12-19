<template>
  <div class="ma-stack">
    <!-- Cloud Sync Callout -->
    <div class="ma-card-panel">
      <div class="ma-panel-title">Google Drive Cloud Sync</div>
      <p class="ma-helper-text" v-if="sync && sync.isLoggedIn">
        Signed in as <strong>{{ sync.user && sync.user.email }}</strong>. Your encrypted OTPs sync automatically across Chrome, Edge, and Chromium browsers.
      </p>
      <p class="ma-helper-text" v-else>
        Sign in with your Google Account to back up and automatically sync your OTPs across Chrome, Edge, Brave, and other Chromium browsers.
      </p>
      <a-button variant="primary" @click="openAccountPage()">
        {{ sync && sync.isLoggedIn ? "Manage Google Drive Sync" : "Sign in with Google" }}
      </a-button>
    </div>

    <!-- Local File Export & Import -->
    <div class="ma-card-panel" v-show="!exportDisabled">
      <div class="ma-panel-title">Portable Backup Files</div>
      <p class="ma-helper-text">{{ i18n.backup_file_info }}</p>

      <div class="ma-alert ma-alert-warning" v-if="!defaultEncryption">
        {{ i18n.export_info }}
      </div>
      <div class="ma-alert ma-alert-warning" v-if="unsupportedAccounts">
        {{ i18n.otp_unsupported_warn }}
      </div>
      <div class="ma-alert ma-alert-warning" v-if="currentlyEncrypted">
        {{ i18n.phrase_incorrect_export }}
      </div>

      <div class="ma-stack-sm">
        <a-button-link
          download="myauth-backup.json"
          :href="exportFile"
          v-if="isDataLinkSupported"
        >
          Export Full Backup (JSON + Folders)
        </a-button-link>
        <a-button
          @click="downloadBackUpExportFile()"
          v-if="!isDataLinkSupported"
        >
          Export Full Backup (JSON + Folders)
        </a-button>

        <a-button-link
          download="myauth-backup.txt"
          :href="exportOneLineOtpAuthFile"
          variant="secondary"
          v-if="!unsupportedAccounts && isDataLinkSupported"
        >
          Export Universal URIs (.txt)
        </a-button-link>
        <a-button
          @click="downloadBackUpOneLineOtpAuthFile()"
          variant="secondary"
          v-if="!unsupportedAccounts && !isDataLinkSupported"
        >
          Export Universal URIs (.txt)
        </a-button>

        <a-button-link
          download="myauth-encrypted-backup.json"
          :href="exportEncryptedFile"
          variant="secondary"
          v-if="!!defaultEncryption && isDataLinkSupported"
        >
          {{ i18n.download_enc_backup }}
        </a-button-link>
        <a-button
          @click="downloadBackUpExportEncryptedFile()"
          variant="secondary"
          v-if="!!defaultEncryption && !isDataLinkSupported"
        >
          {{ i18n.download_enc_backup }}
        </a-button>

        <a-button
          v-if="!isInOptionsPage"
          variant="secondary"
          @click="openImportPage()"
        >
          {{ i18n.import_backup }}
        </a-button>
      </div>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { isSafari } from "../../browser";
import { openSettingsPage } from "../../utils";

export default Vue.extend({
  data: function () {
    return {
      exportFile: "",
      exportEncryptedFile: "",
      exportOneLineOtpAuthFile: "",
    };
  },
  created() {
    this.rebuildExportUrls();
  },
  beforeDestroy() {
    this.revokeExportUrls();
  },
  watch: {
    exportData: {
      deep: true,
      handler() {
        this.rebuildExportUrls();
      },
    },
    exportEncData: {
      deep: true,
      handler() {
        this.rebuildExportUrls();
      },
    },
  },
  computed: {
    exportData(): { [h: string]: RawOTPStorage } {
      return this.$store.state.accounts.exportData || {};
    },
    exportEncData(): { [h: string]: RawOTPStorage } {
      return this.$store.state.accounts.exportEncData || {};
    },
    unsupportedAccounts(): boolean {
      return hasUnsupportedAccounts(this.exportData);
    },
    sync(): SyncState | undefined {
      return this.$store.state.sync;
    },
    defaultEncryption(): string {
      return this.$store.state.accounts.defaultEncryption;
    },
    exportDisabled(): boolean {
      return this.$store.state.menu.exportDisabled;
    },
    currentlyEncrypted(): boolean {
      return this.$store.getters["accounts/currentlyEncrypted"];
    },
    isDataLinkSupported(): boolean {
      return !isSafari;
    },
    isInOptionsPage(): boolean {
      return typeof document !== "undefined" && document.getElementById("options") !== null;
    },
  },
  methods: {
    openImportPage() {
      const params = new URLSearchParams(document.location.search.substring(1));
      const isSidePanel =
        Boolean(params.get("sidepanel")) ||
        document.body.classList.contains("is-sidepanel") ||
        window.location.pathname.endsWith("/sidepanel.html");
      openSettingsPage("import-file", { closePopup: !isSidePanel });
    },
    revokeExportUrls() {
      for (const url of [
        this.exportFile,
        this.exportEncryptedFile,
        this.exportOneLineOtpAuthFile,
      ]) {
        if (url && url.startsWith("blob:")) {
          URL.revokeObjectURL(url);
        }
      }
    },
    rebuildExportUrls() {
      this.revokeExportUrls();
      this.exportFile = getBackupFile(this.exportData);
      this.exportEncryptedFile = getBackupFile(this.exportEncData);
      this.exportOneLineOtpAuthFile = getOneLineOtpBackupFile(this.exportData);
    },
    openAccountPage() {
      this.$store.commit("style/showInfo");
      this.$store.commit("currentView/changeView", "AccountPage");
    },
    downloadBackUpOneLineOtpAuthFile() {
      window.open(getOneLineOtpBackupFile(this.exportData));
    },
    downloadBackUpExportFile() {
      window.open(getBackupFile(this.exportData));
    },
    downloadBackUpExportEncryptedFile() {
      window.open(getBackupFile(this.exportEncData));
    },
  },
});

function hasUnsupportedAccounts(exportData: { [h: string]: RawOTPStorage }) {
  for (const entry of Object.keys(exportData)) {
    if (
      exportData[entry].type === "battle" ||
      exportData[entry].type === "steam"
    ) {
      return true;
    }
  }
  return false;
}

function getBackupFile(
  entryData: { [hash: string]: RawOTPStorage },
  key?: Record<string, unknown>
) {
  const clone = { ...entryData };
  if (key) {
    Object.assign(clone, { key });
  }
  let json = JSON.stringify(clone, null, 2);
  json = json.replace(/\n/g, "\r\n");
  return downloadFileUrlBuilder(json);
}

function getOneLineOtpBackupFile(entryData: { [hash: string]: RawOTPStorage }) {
  const otpAuthLines: string[] = [];
  for (const hash of Object.keys(entryData)) {
    const otpStorage = entryData[hash];
    const issuer = otpStorage.issuer ? removeUnsafeData(otpStorage.issuer) : "";
    const account = otpStorage.account ? removeUnsafeData(otpStorage.account) : "";
    const label = issuer ? issuer + ":" + account : account;
    let type = "";
    if (otpStorage.type === "totp" || otpStorage.type === "hex") {
      type = "totp";
    } else if (otpStorage.type === "hotp" || otpStorage.type === "hhex") {
      type = "hotp";
    } else {
      continue;
    }

    const otpAuthLine =
      "otpauth://" +
      type +
      "/" +
      label +
      "?secret=" +
      otpStorage.secret +
      (issuer ? "&issuer=" + issuer : "") +
      (type === "hotp" ? "&counter=" + otpStorage.counter : "") +
      (type === "totp" && otpStorage.period
        ? "&period=" + otpStorage.period
        : "") +
      (otpStorage.digits ? "&digits=" + otpStorage.digits : "") +
      (otpStorage.algorithm ? "&algorithm=" + otpStorage.algorithm : "");

    otpAuthLines.push(otpAuthLine);
  }

  return downloadFileUrlBuilder(otpAuthLines.join("\r\n"));
}

function downloadFileUrlBuilder(content: string) {
  const blob = new Blob([content], { type: "application/octet-stream" });
  return URL.createObjectURL(blob);
}

function removeUnsafeData(data: string) {
  return encodeURIComponent(data.split("::")[0].replace(/:/g, ""));
}
</script>
