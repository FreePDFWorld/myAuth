<template>
  <div class="ma-import-panel">
    <!-- Step 1: Drop / Select Backup File -->
    <div v-if="stage === 'select'">
      <a-file-input
        button-type="file"
        accept=".json,.2fas,.txt,.csv,.auth,application/json,text/plain,text/csv"
        @files="handleFiles($event)"
        :label="i18n.import_backup_file"
        hint="Supports Aegis (plain or encrypted), 2FAS, andOTP, FreeOTP+, Proton, Bitwarden, LastPass, CSV, myAuth JSON, and otpauth:// text"
      />
    </div>

    <!-- Step 2: Passphrase Needed for Encrypted Backups -->
    <div v-else-if="stage === 'passphrase'" class="import_file_passphrase">
      <div class="ma-format-pill">{{ analysis.formatLabel }}</div>
      <p class="ma-helper-text">
        This backup is encrypted. Enter its backup password to unlock and preview accounts before importing.
      </p>
      <div v-if="errorMsg" class="ma-import-alert is-error">{{ errorMsg }}</div>
      <a-text-input
        :label="i18n.phrase"
        type="password"
        :autofocus="true"
        @enter="unlockWithPassphrase()"
        v-model="passphrase"
      />
      <div class="ma-import-actions">
        <a-button variant="secondary" @click="reset()">Choose Another File</a-button>
        <a-button variant="primary" :disabled="busy || !passphrase" @click="unlockWithPassphrase()">
          {{ busy ? "Decrypting..." : "Unlock Backup" }}
        </a-button>
      </div>
    </div>

    <!-- Step 3: Preview & Confirm -->
    <div v-else-if="stage === 'preview'" class="ma-preview-card">
      <div class="ma-preview-top">
        <div>
          <div class="ma-format-pill">{{ analysis.formatLabel }}</div>
          <div class="ma-preview-filename" v-if="fileName">{{ fileName }}</div>
        </div>
        <button type="button" class="ma-link-btn" @click="reset()">Change file</button>
      </div>

      <div class="ma-preview-stats">
        <div class="ma-stat-box">
          <strong>{{ previewList.length }}</strong>
          <span>Found</span>
        </div>
        <div class="ma-stat-box" v-if="analysis.failedCount > 0">
          <strong>{{ analysis.failedCount }}</strong>
          <span>Skipped invalid</span>
        </div>
      </div>

      <div class="ma-preview-list">
        <div
          v-for="(item, idx) in previewList.slice(0, 6)"
          :key="idx"
          class="ma-preview-item"
        >
          <span class="ma-preview-issuer">{{ item.issuer || "Account" }}</span>
          <span class="ma-preview-account">{{ item.account || "—" }}</span>
          <span v-if="item.folder" class="ma-import-badge">{{ item.folder }}</span>
        </div>
        <div v-if="previewList.length > 6" class="ma-preview-more">
          + {{ previewList.length - 6 }} more account(s)
        </div>
      </div>

      <label class="ma-check-row">
        <input type="checkbox" v-model="skipDuplicates" />
        <span>Skip duplicate accounts already saved in myAuth</span>
      </label>

      <div v-if="errorMsg" class="ma-import-alert is-error">{{ errorMsg }}</div>

      <div class="ma-import-actions">
        <a-button variant="secondary" @click="reset()">Cancel</a-button>
        <a-button variant="primary" :disabled="busy" @click="confirmImport()">
          {{ busy ? "Importing..." : `Import ${previewList.length} Account(s)` }}
        </a-button>
      </div>
    </div>

    <!-- Step 4: Completed -->
    <div v-else-if="stage === 'done'" class="ma-preview-card">
      <div class="ma-import-alert is-success">
        <strong>Import complete.</strong> {{ doneSummary }}
      </div>
      <div class="ma-import-actions">
        <a-button variant="secondary" @click="reset()">Import Another</a-button>
        <a-button variant="primary" @click="closeTab()">Done</a-button>
      </div>
    </div>

    <div v-if="stage === 'select' && errorMsg" class="ma-import-alert is-error" style="margin-top: 14px">
      {{ errorMsg }}
    </div>
  </div>
</template>
<script lang="ts">
import * as CryptoJS from "crypto-js";
import Vue from "vue";
import {
  commitParsedImport,
  decryptBackupData,
} from "../../models/importService";
import { Encryption } from "../../models/encryption";
import { ImportAnalysis, parseAnyBackupContent } from "../../models/importers";
import { isOptionsPageContext } from "../../utils";

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

export default Vue.extend({
  data() {
    return {
      stage: "select" as "select" | "passphrase" | "preview" | "done",
      fileName: "",
      rawText: "",
      passphrase: "",
      skipDuplicates: true,
      busy: false,
      errorMsg: "",
      doneSummary: "",
      analysis: {
        status: "empty",
        format: "unknown",
        formatLabel: "",
        exportData: {},
        failedCount: 0,
        succeededCount: 0,
      } as ImportAnalysis,
    };
  },
  computed: {
    previewList(): RawOTPStorage[] {
      return Object.values(this.analysis.exportData || {});
    },
  },
  methods: {
    reset() {
      this.stage = "select";
      this.fileName = "";
      this.rawText = "";
      this.passphrase = "";
      this.errorMsg = "";
      this.doneSummary = "";
      this.busy = false;
    },
    closeTab() {
      if (isOptionsPageContext()) {
        this.reset();
        this.$emit("done");
        return;
      }
      window.close();
    },
    handleFiles(files: FileList) {
      this.errorMsg = "";
      if (!files || !files.length) return;
      const file = files[0];
      if (file.size === 0) {
        this.errorMsg = "The selected file is empty.";
        return;
      }
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        this.errorMsg =
          "Backup file exceeds the 10 MB safety limit. Export without media thumbnails if needed.";
        return;
      }
      this.fileName = file.name;
      const reader = new FileReader();
      reader.onerror = () => {
        this.errorMsg = "Unable to read the selected file from disk.";
      };
      reader.onload = async () => {
        this.rawText = typeof reader.result === "string" ? reader.result : "";
        await this.analyzeRawText();
      };
      reader.readAsText(file, "utf8");
    },
    async analyzeRawText(passphraseInput?: string) {
      this.busy = true;
      this.errorMsg = "";
      try {
        const res = await parseAnyBackupContent(this.rawText, passphraseInput);
        this.analysis = res;
        if (res.status === "ready") {
          this.stage = "preview";
        } else if (res.status === "needs_passphrase") {
          this.stage = "passphrase";
        } else if (res.status === "wrong_passphrase") {
          this.stage = "passphrase";
          this.errorMsg = res.errorMessage || "Incorrect backup password.";
        } else {
          this.stage = "select";
          this.errorMsg =
            res.errorMessage || this.i18n.migration_fail || "Unsupported backup format.";
        }
      } catch (err) {
        this.stage = "select";
        this.errorMsg =
          err instanceof Error ? err.message : "Failed to parse backup file.";
      } finally {
        this.busy = false;
      }
    },
    async unlockWithPassphrase() {
      if (!this.passphrase) return;
      this.errorMsg = "";

      if (this.analysis.format === "myauth_encrypted" && this.analysis.legacyEncryptedData) {
        this.busy = true;
        try {
          const mapData = this.analysis.legacyEncryptedData as {
            [hash: string]: OTPStorage | Key;
          };
          const secretOrKey = this.analysis.legacyEncKey
            ? CryptoJS.AES.decrypt(
                this.analysis.legacyEncKey.enc,
                this.passphrase
              ).toString()
            : this.passphrase;
          const decrypted = await decryptBackupData(mapData, secretOrKey);
          const count = Object.keys(decrypted).length;
          if (count === 0) {
            this.errorMsg = "Incorrect backup password — unable to decrypt entries.";
            return;
          }
          this.analysis = {
            ...this.analysis,
            status: "ready",
            exportData: decrypted,
            succeededCount: count,
          };
          this.stage = "preview";
        } catch {
          this.errorMsg = "Incorrect backup password.";
        } finally {
          this.busy = false;
        }
        return;
      }

      await this.analyzeRawText(this.passphrase);
    },
    async confirmImport() {
      this.busy = true;
      this.errorMsg = "";
      try {
        const res = await commitParsedImport({
          encryption: this.$encryption as Encryption | undefined,
          rawEntries: this.analysis.exportData,
          skipDuplicates: this.skipDuplicates,
        });
        if (this.$store) {
          await this.$store.dispatch("sync/refreshState");
          await this.$store.dispatch("accounts/updateEntries");
          this.$store.commit("advisor/updateInsight");
        }
        if (res.importedCount === 0 && res.duplicateCount > 0) {
          this.doneSummary = `All ${res.duplicateCount} account(s) were already in your vault and skipped as duplicates.`;
        } else {
          const dupNote =
            res.duplicateCount > 0
              ? ` (${res.duplicateCount} duplicate(s) skipped)`
              : "";
          this.doneSummary = `Imported ${res.importedCount} account(s)${dupNote}.`;
        }
        this.stage = "done";
      } catch (err) {
        this.errorMsg =
          err instanceof Error ? err.message : "Failed to save imported accounts.";
      } finally {
        this.busy = false;
      }
    },
  },
});
</script>
