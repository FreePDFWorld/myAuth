<template>
  <div class="ma-import-panel">
    <div v-if="stage === 'edit'">
      <div class="import_code">
        <textarea
          spellcheck="false"
          v-model="importCode"
          placeholder="Paste otpauth:// URLs, otpauth-migration:// URL, CSV, or Aegis / 2FAS / andOTP / Bitwarden / myAuth JSON..."
        ></textarea>
      </div>
      <div v-if="errorMsg" class="ma-import-alert is-error" style="margin-bottom: 12px">
        {{ errorMsg }}
      </div>
      <a-button variant="primary" :disabled="busy || !importCode.trim()" @click="analyzeText()">
        {{ busy ? "Analyzing..." : "Inspect & Preview" }}
      </a-button>
    </div>

    <div v-else-if="stage === 'passphrase'" class="import_file_passphrase">
      <div class="ma-format-pill">{{ analysis.formatLabel }}</div>
      <p class="ma-helper-text">
        Encrypted backup detected. Enter its password to unlock and preview entries.
      </p>
      <div v-if="errorMsg" class="ma-import-alert is-error">{{ errorMsg }}</div>
      <a-text-input
        :label="i18n.phrase"
        type="password"
        :autofocus="true"
        v-model="importPassphrase"
        @enter="unlockEncryptedText()"
      />
      <div class="ma-import-actions">
        <a-button variant="secondary" @click="stage = 'edit'; errorMsg = ''">Back</a-button>
        <a-button variant="primary" :disabled="busy || !importPassphrase" @click="unlockEncryptedText()">
          {{ busy ? "Decrypting..." : "Unlock Backup" }}
        </a-button>
      </div>
    </div>

    <div v-else-if="stage === 'preview'" class="ma-preview-card">
      <div class="ma-preview-top">
        <div class="ma-format-pill">{{ analysis.formatLabel }}</div>
        <button type="button" class="ma-link-btn" @click="stage = 'edit'; errorMsg = ''">Edit text</button>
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
        <a-button variant="secondary" @click="stage = 'edit'; errorMsg = ''">Back</a-button>
        <a-button variant="primary" :disabled="busy" @click="confirmImport()">
          {{ busy ? "Importing..." : `Import ${previewList.length} Account(s)` }}
        </a-button>
      </div>
    </div>

    <div v-else-if="stage === 'done'" class="ma-preview-card">
      <div class="ma-import-alert is-success">
        <strong>Import complete.</strong> {{ doneSummary }}
      </div>
      <div class="ma-import-actions">
        <a-button variant="secondary" @click="reset()">Import More</a-button>
        <a-button variant="primary" @click="closeTab()">Done</a-button>
      </div>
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

export default Vue.extend({
  data() {
    return {
      stage: "edit" as "edit" | "passphrase" | "preview" | "done",
      importCode: "",
      importPassphrase: "",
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
      this.stage = "edit";
      this.importCode = "";
      this.importPassphrase = "";
      this.errorMsg = "";
      this.doneSummary = "";
    },
    closeTab() {
      if (isOptionsPageContext()) {
        this.reset();
        this.$emit("done");
        return;
      }
      window.close();
    },
    async analyzeText(passphrase?: string) {
      this.busy = true;
      this.errorMsg = "";
      try {
        const res = await parseAnyBackupContent(this.importCode, passphrase);
        this.analysis = res;
        if (res.status === "ready") {
          this.stage = "preview";
        } else if (res.status === "needs_passphrase") {
          this.stage = "passphrase";
        } else if (res.status === "wrong_passphrase") {
          this.stage = "passphrase";
          this.errorMsg = res.errorMessage || "Incorrect backup password.";
        } else {
          this.stage = "edit";
          this.errorMsg =
            res.errorMessage || "Unrecognized backup or OTP URI text.";
        }
      } catch (err) {
        this.errorMsg =
          err instanceof Error ? err.message : "Failed to parse input text.";
      } finally {
        this.busy = false;
      }
    },
    async unlockEncryptedText() {
      if (!this.importPassphrase) return;
      if (
        this.analysis.format === "myauth_encrypted" &&
        this.analysis.legacyEncryptedData
      ) {
        this.busy = true;
        this.errorMsg = "";
        try {
          const mapData = this.analysis.legacyEncryptedData as {
            [hash: string]: OTPStorage | Key;
          };
          const secret = this.analysis.legacyEncKey
            ? CryptoJS.AES.decrypt(
                this.analysis.legacyEncKey.enc,
                this.importPassphrase
              ).toString()
            : this.importPassphrase;
          const decrypted = await decryptBackupData(mapData, secret);
          const count = Object.keys(decrypted).length;
          if (count === 0) {
            this.errorMsg = "Incorrect backup password.";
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
      await this.analyzeText(this.importPassphrase);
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
          this.doneSummary = `All ${res.duplicateCount} account(s) matched existing entries and were skipped.`;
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
          err instanceof Error ? err.message : "Failed to save accounts.";
      } finally {
        this.busy = false;
      }
    },
  },
});
</script>
