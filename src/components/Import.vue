<template>
  <div id="import" class="ma-page" :class="`theme-${activeTheme}`">
    <header class="ma-page-header">
      <div class="ma-page-brand">
        <IconBrandMark class="ma-brand-logo" />
        <div>
          <h1>{{ i18n.extName }} &middot; {{ i18n.import_backup }}</h1>
          <p>{{ i18n.otp_backup_inform }}</p>
        </div>
      </div>
    </header>

    <div class="ma-page-card" v-if="!shouldShowPassphrase">
      <div class="ma-import-badges">
        <span class="ma-import-badge">Google Authenticator</span>
        <span class="ma-import-badge">Aegis (Plain &amp; Encrypted)</span>
        <span class="ma-import-badge">2FAS (.2fas)</span>
        <span class="ma-import-badge">andOTP / Stratum</span>
        <span class="ma-import-badge">FreeOTP+</span>
        <span class="ma-import-badge">Proton</span>
        <span class="ma-import-badge">Bitwarden</span>
        <span class="ma-import-badge">LastPass</span>
        <span class="ma-import-badge">CSV &amp; otpauth://</span>
      </div>
      <div class="import_tab ma-segmented-lg">
        <input
          type="radio"
          id="import_file_radio"
          value="FileImport"
          v-model="importType"
        />
        <label for="import_file_radio">{{ i18n.import_backup_file }}</label>
        <input
          type="radio"
          id="import_qr_radio"
          value="QrImport"
          v-model="importType"
        />
        <label for="import_qr_radio">{{ i18n.import_backup_qr }}</label>
        <input
          type="radio"
          id="import_code_radio"
          value="TextImport"
          v-model="importType"
        />
        <label for="import_code_radio">{{ i18n.import_backup_code }}</label>
      </div>

      <div class="ma-page-content">
        <component v-bind:is="importType" />
      </div>
    </div>

    <div v-if="shouldShowPassphrase" class="ma-page-card error_password">
      {{ i18n.import_error_password }}
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import FileImport from "./Import/FileImport.vue";
import QrImport from "./Import/QrImport.vue";
import TextImport from "./Import/TextImport.vue";
import IconBrandMark from "../../svg/brand-mark.svg";

export default Vue.extend({
  data: function () {
    const query = location.search ? location.search.substr(1) : "";
    const importType = ["FileImport", "QrImport", "TextImport"].includes(query)
      ? query
      : "FileImport";
    const allowedThemes = new Set(["normal", "dark", "accessibility"]);
    const rawTheme = String(this.$theme || "normal");
    const activeTheme = allowedThemes.has(rawTheme) ? rawTheme : "normal";
    return {
      importType,
      activeTheme,
      shouldShowPassphrase:
        Boolean(this.$vaultLocked) || shouldShowPassphrase(this.$entries),
    };
  },
  components: {
    FileImport,
    QrImport,
    TextImport,
    IconBrandMark,
  },
  mounted() {
    chrome.runtime.onMessage.addListener((event) => {
      if (event.action === "stopImport") {
        this.shouldShowPassphrase = true;
      }
      return true;
    });
  },
});

function shouldShowPassphrase(entries: OTPEntryInterface[]) {
  for (const entry of entries) {
    if (!entry.secret) {
      return true;
    }
  }
  return false;
}
</script>
