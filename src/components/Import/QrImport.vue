<template>
  <div class="ma-import-panel">
    <div v-if="stage === 'select'">
      <p class="ma-helper-text" style="margin: 0 0 14px">
        {{ i18n.import_backup_qr_in_batches }} Supports single `otpauth://` QR screenshots and Google Authenticator Android multi-account `otpauth-migration://` QR exports.
      </p>
      <a-file-input
        button-type="file"
        accept="image/*"
        @files="importQrFiles($event)"
        multiple="true"
        :label="i18n.import_backup_qr"
        hint="Click to choose or drag & drop one or more QR code screenshots"
      />
      <div v-if="busy" class="ma-helper-text" style="margin-top: 12px">
        Scanning QR code image(s)...
      </div>
      <div v-if="errorMsg" class="ma-import-alert is-error" style="margin-top: 14px">
        {{ errorMsg }}
      </div>
    </div>

    <div v-else-if="stage === 'preview'" class="ma-preview-card">
      <div class="ma-preview-top">
        <div class="ma-format-pill">QR Code Export Scan</div>
        <button type="button" class="ma-link-btn" @click="reset()">Scan different images</button>
      </div>

      <div class="ma-preview-stats">
        <div class="ma-stat-box">
          <strong>{{ previewList.length }}</strong>
          <span>Accounts decoded</span>
        </div>
        <div class="ma-stat-box" v-if="failedImages.length > 0">
          <strong>{{ failedImages.length }}</strong>
          <span>Unreadable image(s)</span>
        </div>
      </div>

      <div v-if="failedImages.length > 0" class="ma-import-alert is-warning">
        Could not find a 2FA QR code in: {{ failedImages.join(", ") }}
      </div>

      <div class="ma-preview-list">
        <div
          v-for="(item, idx) in previewList.slice(0, 6)"
          :key="idx"
          class="ma-preview-item"
        >
          <span class="ma-preview-issuer">{{ item.issuer || "Account" }}</span>
          <span class="ma-preview-account">{{ item.account || "—" }}</span>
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

    <div v-else-if="stage === 'done'" class="ma-preview-card">
      <div class="ma-import-alert is-success">
        <strong>Import complete.</strong> {{ doneSummary }}
      </div>
      <div class="ma-import-actions">
        <a-button variant="secondary" @click="reset()">Scan More QRs</a-button>
        <a-button variant="primary" @click="closeTab()">Done</a-button>
      </div>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import {
  commitParsedImport,
  getEntryDataFromOTPAuthPerLine,
} from "../../models/importService";
import { Encryption } from "../../models/encryption";
import { decodeQrFromImage } from "../../models/qrDecode";
import { isOptionsPageContext } from "../../utils";

export default Vue.extend({
  data() {
    return {
      stage: "select" as "select" | "preview" | "done",
      busy: false,
      skipDuplicates: true,
      errorMsg: "",
      doneSummary: "",
      failedImages: [] as string[],
      decodedEntries: {} as { [hash: string]: RawOTPStorage },
    };
  },
  computed: {
    previewList(): RawOTPStorage[] {
      return Object.values(this.decodedEntries || {});
    },
  },
  methods: {
    reset() {
      this.stage = "select";
      this.busy = false;
      this.errorMsg = "";
      this.doneSummary = "";
      this.failedImages = [];
      this.decodedEntries = {};
    },
    closeTab() {
      if (isOptionsPageContext()) {
        this.reset();
        this.$emit("done");
        return;
      }
      window.close();
    },
    async importQrFiles(files: FileList) {
      if (!files || !files.length) return;
      this.busy = true;
      this.errorMsg = "";
      this.failedImages = [];

      try {
        const otpUrlList: string[] = [];
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const otpUrl = await getOtpUrlFromQrFile(file);
          if (otpUrl) {
            otpUrlList.push(otpUrl);
          } else {
            this.failedImages.push(file.name);
          }
        }

        if (otpUrlList.length === 0) {
          this.errorMsg =
            this.i18n.errorqr ||
            "No valid 2FA QR code could be read from the selected image(s).";
          return;
        }

        const result = await getEntryDataFromOTPAuthPerLine(
          otpUrlList.join("\n")
        );
        if (Object.keys(result.exportData).length === 0) {
          this.errorMsg =
            "QR code found, but it did not contain valid OTP account data.";
          return;
        }

        this.decodedEntries = result.exportData;
        this.stage = "preview";
      } catch (err) {
        this.errorMsg =
          err instanceof Error ? err.message : "Failed to decode QR image(s).";
      } finally {
        this.busy = false;
      }
    },
    async confirmImport() {
      this.busy = true;
      this.errorMsg = "";
      try {
        const res = await commitParsedImport({
          encryption: this.$encryption as Encryption | undefined,
          rawEntries: this.decodedEntries,
          skipDuplicates: this.skipDuplicates,
        });
        if (this.$store) {
          await this.$store.dispatch("sync/refreshState");
          await this.$store.dispatch("accounts/updateEntries");
          this.$store.commit("advisor/updateInsight");
        }
        if (res.importedCount === 0 && res.duplicateCount > 0) {
          this.doneSummary = `All ${res.duplicateCount} QR account(s) were already in your vault.`;
        } else {
          const dupNote =
            res.duplicateCount > 0
              ? ` (${res.duplicateCount} duplicate(s) skipped)`
              : "";
          this.doneSummary = `Imported ${res.importedCount} account(s) from QR image(s)${dupNote}.`;
        }
        this.stage = "done";
      } catch (err) {
        this.errorMsg =
          err instanceof Error ? err.message : "Failed to save scanned accounts.";
      } finally {
        this.busy = false;
      }
    },
  },
});

function isValidOtpPayload(data: string): boolean {
  const lower = (data || "").trim().toLowerCase();
  return (
    lower.startsWith("otpauth://") ||
    lower.startsWith("otpauth-migration://")
  );
}

async function getOtpUrlFromQrFile(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const imageUrl = reader.result as string;
      const image = document.createElement("img");
      image.onerror = () => resolve(null);
      image.onload = () => {
        resolve(
          decodeQrFromImage(image, {
            validate: isValidOtpPayload,
            trim: true,
          })
        );
      };
      image.src = imageUrl;
    };
    reader.readAsDataURL(file);
  });
}
</script>
