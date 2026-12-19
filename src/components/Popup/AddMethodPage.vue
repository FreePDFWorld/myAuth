<template>
  <div class="ma-stack">
    <p class="ma-helper-text">
      Choose how you would like to add a new two-factor authentication token.
    </p>

    <button type="button" class="ma-action-tile" @click="beginCapture()">
      <span class="ma-tile-icon"><IconScan /></span>
      <span class="ma-tile-copy">
        <strong>{{ i18n.add_qr }}</strong>
        <small>Capture a QR code visible on the current browser tab</small>
      </span>
      <IconChevronRight class="ma-chevron" />
    </button>

    <button type="button" class="ma-action-tile" @click="showInfo('AddAccountPage')">
      <span class="ma-tile-icon"><IconPencil /></span>
      <span class="ma-tile-copy">
        <strong>{{ i18n.add_secret }}</strong>
        <small>Enter issuer, account name, and secret key manually</small>
      </span>
      <IconChevronRight class="ma-chevron" />
    </button>

    <button type="button" class="ma-action-tile" @click="openImport('import-qr')">
      <span class="ma-tile-icon"><IconQr /></span>
      <span class="ma-tile-copy">
        <strong>{{ i18n.import_qr_images }}</strong>
        <small>Upload one or more QR code image files</small>
      </span>
      <IconChevronRight class="ma-chevron" />
    </button>

    <button type="button" class="ma-action-tile" @click="openImport('import-text')">
      <span class="ma-tile-icon"><IconCode /></span>
      <span class="ma-tile-copy">
        <strong>{{ i18n.import_otp_urls }}</strong>
        <small>Paste otpauth:// URIs or Google Authenticator exports</small>
      </span>
      <IconChevronRight class="ma-chevron" />
    </button>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { openSettingsPage, startTabQrCapture } from "../../utils";
import IconScan from "../../../svg/scan.svg";
import IconPencil from "../../../svg/pencil.svg";
import IconQr from "../../../svg/qrcode.svg";
import IconCode from "../../../svg/code.svg";
import IconChevronRight from "../../../svg/chevron-right.svg";

export default Vue.extend({
  components: {
    IconScan,
    IconPencil,
    IconQr,
    IconCode,
    IconChevronRight,
  },
  methods: {
    openImport(section: string) {
      if (
        this.$store.getters["accounts/currentlyEncrypted"] ||
        this.$store.state.sync?.isLocked
      ) {
        this.$store.commit("notification/alert", this.i18n.phrase_incorrect);
        return;
      }
      const params = new URLSearchParams(document.location.search.substring(1));
      const isSidePanel =
        Boolean(params.get("sidepanel")) ||
        document.body.classList.contains("is-sidepanel") ||
        window.location.pathname.endsWith("/sidepanel.html");
      openSettingsPage(section, { closePopup: !isSidePanel });
    },
    showInfo(page: string) {
      if (
        this.$store.getters["accounts/currentlyEncrypted"] ||
        this.$store.state.sync?.isLocked
      ) {
        this.$store.commit("notification/alert", this.i18n.phrase_incorrect);
        return;
      }
      this.$store.commit("style/showInfo");
      this.$store.commit("currentView/changeView", page);
    },
    async beginCapture() {
      if (
        this.$store.getters["accounts/currentlyEncrypted"] ||
        this.$store.state.sync?.isLocked
      ) {
        this.$store.commit("notification/alert", this.i18n.phrase_incorrect);
        return;
      }

      const params = new URLSearchParams(document.location.search.substring(1));
      const isSidePanel =
        Boolean(params.get("sidepanel")) ||
        document.body.classList.contains("is-sidepanel") ||
        window.location.pathname.endsWith("/sidepanel.html");

      await startTabQrCapture({
        isSidePanel,
        localFileWarnMessage: this.i18n.capture_local_file_failed,
        captureFailedMessage: this.i18n.capture_failed,
        confirmLocalFile: (msg) =>
          this.$store.dispatch("notification/confirm", msg),
        onError: (msg) => this.$store.commit("notification/alert", msg),
        onSuccess: () => {
          if (isSidePanel) {
            this.$store.commit("style/hideInfo");
          } else {
            window.close();
          }
        },
      });
    },
  },
});
</script>
