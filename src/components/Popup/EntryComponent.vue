<template>
  <a
    role="button"
    data-x-role="entry"
    v-bind:tabindex="tabindex"
    v-bind:class="{
      entry: true,
      'ma-entry-card': true,
      pinnedEntry: entry.pinned,
      'no-copy': noCopy(entry.code),
      'is-copied': justCopied,
    }"
    v-on:click="copyCode(entry)"
    v-on:keydown.enter="copyCode(entry)"
  >
    <div class="ma-entry-top">
      <div class="ma-entry-avatar" :style="avatarStyle">
        <img
          v-if="brandIcon && brandIcon.imageUrl"
          :src="brandIcon.imageUrl"
          class="ma-brand-img"
          width="22"
          height="22"
          alt=""
        />
        <svg
          v-else-if="brandIcon && brandIcon.path"
          viewBox="0 0 24 24"
          class="ma-brand-svg"
          aria-hidden="true"
        >
          <path :d="brandIcon.path" />
        </svg>
        <template v-else>{{ monogram }}</template>
      </div>
      <div class="ma-entry-meta">
        <div class="issuer ma-entry-issuer" v-if="!style.isEditing">
          <span>{{ issuerLabel }}</span>
          <span v-if="entry.folder" class="ma-folder-tag">{{ entry.folder }}</span>
        </div>
        <div class="issuer account ma-entry-account" v-if="!style.isEditing && entry.account">
          {{ entry.account }}
        </div>
        <div class="issuerEdit ma-entry-edit-fields" v-if="style.isEditing" v-on:click.stop>
          <input
            v-bind:placeholder="i18n.issuer"
            type="text"
            v-model="entry.issuer"
            v-on:change="saveEntryEdit(entry)"
          />
          <input
            v-bind:placeholder="i18n.accountName"
            type="text"
            v-model="entry.account"
            v-on:change="saveEntryEdit(entry)"
          />
          <input
            placeholder="Folder (e.g. Work, Personal)"
            type="text"
            v-model="entry.folder"
            v-on:change="saveEntryEdit(entry)"
          />
        </div>
      </div>

      <div class="ma-entry-actions" v-if="!style.isEditing">
        <button
          type="button"
          class="showqr ma-card-icon-btn"
          v-if="shouldShowQrIcon(entry)"
          v-on:click.stop="showQr(entry)"
          title="Show QR code"
        >
          <IconQr />
        </button>
        <button
          type="button"
          class="pin ma-card-icon-btn"
          :class="{ 'is-pinned': entry.pinned }"
          v-on:click.stop="pin(entry)"
          :title="entry.pinned ? 'Unpin' : 'Pin to top'"
        >
          <IconPin />
        </button>
      </div>

      <div class="ma-entry-edit-controls" v-else v-on:click.stop>
        <button
          type="button"
          class="deleteAction ma-card-icon-btn ma-delete-btn"
          v-on:click="removeEntry(entry)"
          title="Delete account"
        >
          <IconMinusCircle />
        </button>
        <div class="movehandle ma-drag-handle" title="Drag to reorder">
          <IconBars />
        </div>
      </div>
    </div>

    <div class="ma-entry-bottom">
      <div
        v-bind:class="{
          code: true,
          'ma-otp-code': true,
          hotp: isHotp,
          timeout: !isHotp && remainingSeconds <= 5,
          'is-masked': maskCodes && !style.isEditing && !noCopy(entry.code),
        }"
        v-html="style.isEditing ? showBulls(entry) : formatDisplayCode(entry.code)"
      ></div>

      <button
        v-if="!isHotp && !style.isEditing && !noCopy(entry.code) && remainingSeconds <= 5 && entry.nextCode"
        type="button"
        class="ma-next-code"
        v-on:click.stop="copyNextCode(entry)"
        title="Next code ready — click to copy"
      >
        Next {{ formatDisplayCode(entry.nextCode) }}
      </button>

      <div class="ma-entry-right-indicator">
        <span v-if="justCopied" class="ma-copied-tag">
          <IconCheck /> Copied
        </span>
        <button
          type="button"
          v-else-if="isHotp"
          v-bind:class="{ counter: true, 'ma-hotp-btn': true, disabled: style.hotpDisabled }"
          v-on:click.stop="nextCode(entry)"
          title="Generate next code"
        >
          <IconRedo />
        </button>
        <div
          v-else-if="sectorStart && !style.isEditing && !noCopy(entry.code)"
          class="sector ma-timer-ring"
          :class="{ 'is-warning': remainingSeconds <= 5 }"
          :title="`${remainingSeconds}s remaining`"
        >
          <svg viewBox="0 0 24 24">
            <circle class="ma-ring-track" cx="12" cy="12" r="9" />
            <circle
              class="ma-ring-progress"
              cx="12"
              cy="12"
              r="9"
              :stroke-dasharray="ringCircumference"
              :stroke-dashoffset="ringDashOffset"
            />
          </svg>
          <span class="ma-timer-text">{{ remainingSeconds }}</span>
        </div>
      </div>
    </div>
  </a>
</template>
<script lang="ts">
import Vue from "vue";
import { mapState } from "vuex";
import * as QRGen from "qrcode-generator";
import { matchBrandIcon, BrandIconSpec } from "../../models/brandIcons";
import { OTPEntry, OTPType, CodeState, OTPAlgorithm } from "../../models/otp";
import { EntryStorage } from "../../models/storage";
import { recordEntryUsed } from "../../models/syncStorage";
import { getCurrentTab, okToInjectContentScript } from "../../utils";

import IconMinusCircle from "../../../svg/minus-circle.svg";
import IconRedo from "../../../svg/redo.svg";
import IconQr from "../../../svg/qrcode.svg";
import IconBars from "../../../svg/bars.svg";
import IconPin from "../../../svg/pin.svg";
import IconCheck from "../../../svg/check.svg";

const RING_RADIUS = 9;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const AVATAR_PALETTES = [
  { bg: "#E8F0FE", fg: "#1967D2" },
  { bg: "#E6F4EA", fg: "#137333" },
  { bg: "#FEF7E0", fg: "#B06000" },
  { bg: "#F3E8FD", fg: "#7627BB" },
  { bg: "#E4F7FB", fg: "#007B83" },
  { bg: "#FCE8E6", fg: "#C5221F" },
];

const computedPrototype = [
  mapState("accounts", [
    "OTPType",
    "sectorStart",
    "sectorOffset",
    "second",
    "encryption",
  ]),
  mapState("style", ["style"]),
];

const computed = {};
for (const module of computedPrototype) {
  Object.assign(computed, module);
}

export default Vue.extend({
  data() {
    return {
      justCopied: false,
      ringCircumference: RING_CIRCUMFERENCE,
    };
  },
  computed: {
    ...computed,
    maskCodes(): boolean {
      return Boolean(this.$store.state.menu?.maskCodes);
    },
    isHotp(): boolean {
      const e = this.entry as OTPEntry;
      return e.type === OTPType.hotp || e.type === OTPType.hhex;
    },
    remainingSeconds(): number {
      const e = this.entry as OTPEntry;
      const sec = (this as unknown as { second: number }).second || 0;
      const period = e.period || 30;
      return period - (sec % period);
    },
    ringDashOffset(): number {
      const e = this.entry as OTPEntry;
      const period = e.period || 30;
      const elapsed = period - this.remainingSeconds;
      return (elapsed / period) * RING_CIRCUMFERENCE;
    },
    issuerLabel(): string {
      const e = this.entry as OTPEntry;
      const raw = (e.issuer || "").split("::")[0].trim();
      return raw || e.account || "Account";
    },
    monogram(): string {
      const label = this.issuerLabel.replace(/[^a-zA-Z0-9 ]/g, "").trim();
      if (!label) return "2FA";
      const parts = label.split(/\s+/);
      if (parts.length >= 2) {
        return (parts[0][0] + parts[1][0]).toUpperCase();
      }
      return label.slice(0, 2).toUpperCase();
    },
    brandIcon(): BrandIconSpec | null {
      const e = this.entry as OTPEntry;
      return matchBrandIcon(e.issuer, e.account);
    },
    avatarStyle(): { backgroundColor: string; color: string } {
      if (this.brandIcon) {
        return {
          backgroundColor: this.brandIcon.bg,
          color: this.brandIcon.fg,
        };
      }
      return {
        backgroundColor: this.avatarPalette.bg,
        color: this.avatarPalette.fg,
      };
    },
    avatarPalette(): { bg: string; fg: string } {
      const str = this.issuerLabel;
      let hash = 0;
      for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
      }
      return AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
    },
  },
  props: {
    entry: OTPEntry,
    tabindex: Number,
  },
  methods: {
    noCopy(code: string) {
      return (
        code === CodeState.Encrypted ||
        code === CodeState.Invalid ||
        code.startsWith("&bull;")
      );
    },
    shouldShowQrIcon(entry: OTPEntry) {
      return (
        !this.$store.state.menu.exportDisabled &&
        entry.secret !== null &&
        entry.type !== OTPType.battle &&
        entry.type !== OTPType.steam
      );
    },
    formatDisplayCode(code: string) {
      if (code === CodeState.Encrypted) {
        return this.i18n.encrypted;
      } else if (code === CodeState.Invalid) {
        return this.i18n.invalid;
      } else if (/^\d{6}$/.test(code)) {
        return `${code.slice(0, 3)} ${code.slice(3)}`;
      } else if (/^\d{8}$/.test(code)) {
        return `${code.slice(0, 4)} ${code.slice(4)}`;
      }
      return code;
    },
    showBulls(entry: OTPEntry) {
      if (entry.code === CodeState.Encrypted) {
        return this.i18n.encrypted;
      } else if (entry.code === CodeState.Invalid) {
        return this.i18n.invalid;
      }

      if (entry.code.startsWith("&bull;")) {
        return entry.code;
      }

      return new Array(entry.digits).fill("&bull;").join("");
    },
    async saveEntryEdit(entry: OTPEntry) {
      await entry.update();
      await this.$store.dispatch("accounts/refreshExports");
      void this.$store.dispatch("sync/autoSyncIfEnabled");
    },
    async removeEntry(entry: OTPEntry) {
      if (
        await this.$store.dispatch(
          "notification/confirm",
          this.i18n.confirm_delete
        )
      ) {
        await entry.delete();
        await this.$store.dispatch("accounts/deleteCode", entry.hash);
        void this.$store.dispatch("sync/autoSyncIfEnabled");
      }
    },
    async pin(entry: OTPEntry) {
      this.$store.commit("accounts/pinEntry", entry);
      await EntryStorage.set(this.$store.state.accounts.entries);
      await this.$store.dispatch("accounts/refreshExports");
      void this.$store.dispatch("sync/autoSyncIfEnabled");
      const codesEl = document.getElementById("codes") as HTMLDivElement;
      if (codesEl) {
        codesEl.scrollTop = 0;
      }
    },
    showQr(entry: OTPEntry) {
      this.$store.commit("qr/setQr", getQrUrl(entry));
      this.$store.commit("style/showQr");
    },
    async nextCode(entry: OTPEntry) {
      if (this.$store.state.style.style.hotpDisabled) {
        return;
      }
      this.$store.commit("style/toggleHotpDisabled");
      await entry.next();
      void this.$store.dispatch("sync/autoSyncIfEnabled");
      setTimeout(() => {
        this.$store.commit("style/toggleHotpDisabled");
      }, 3000);
    },
    copyNextCode(entry: OTPEntry) {
      if (!entry.nextCode || this.$store.state.style.style.isEditing) {
        return;
      }
      this.performCopy(entry.nextCode, entry);
    },
    async copyCode(entry: OTPEntry) {
      if (
        this.$store.state.style.style.isEditing ||
        entry.code === CodeState.Invalid ||
        entry.code.startsWith("&bull;")
      ) {
        return;
      }

      if (entry.code === CodeState.Encrypted) {
        this.$store.commit("style/showInfo", true);
        this.$store.commit("currentView/changeView", "EnterPasswordPage");
        return;
      }

      this.performCopy(entry.code, entry);
    },
    performCopy(codeToCopy: string, entry: OTPEntry) {
      const executeCopyAndFeedback = async () => {
        if (this.$store.state.menu.useAutofill) {
          await insertContentScript();
          const tab = await getCurrentTab();
          if (tab && tab.id) {
            chrome.tabs.sendMessage(
              tab.id,
              {
                action: "pastecode",
                code: codeToCopy,
              },
              () => {
                void chrome.runtime.lastError;
              }
            );
          }
        }

        let copied = false;
        if (navigator.clipboard?.writeText) {
          try {
            await navigator.clipboard.writeText(codeToCopy);
            copied = true;
          } catch {
            copied = false;
          }
        }

        if (!copied) {
          const codeClipboard = document.getElementById(
            "codeClipboard"
          ) as HTMLInputElement | null;
          if (codeClipboard) {
            const lastActiveElement = document.activeElement as HTMLElement | null;
            codeClipboard.value = codeToCopy;
            codeClipboard.focus();
            codeClipboard.select();
            copied = document.execCommand("Copy");
            codeClipboard.value = "";
            lastActiveElement?.focus();
          }
        }

        if (!copied) {
          this.$store.dispatch(
            "notification/ephermalMessage",
            "Unable to copy code to clipboard"
          );
          return;
        }

        await recordEntryUsed(entry.hash);
        this.$emit("used", entry.hash);

        this.justCopied = true;
        setTimeout(() => {
          this.justCopied = false;
        }, 1200);

        this.$store.dispatch(
          "notification/ephermalMessage",
          this.i18n.copied
        );
      };

      chrome.permissions.request(
        { permissions: ["clipboardWrite"] },
        () => {
          void chrome.runtime.lastError;
          void executeCopyAndFeedback();
        }
      );
    },
  },
  components: {
    IconMinusCircle,
    IconRedo,
    IconQr,
    IconBars,
    IconPin,
    IconCheck,
  },
});

function getQrUrl(entry: OTPEntry) {
  const label = entry.issuer
    ? entry.issuer + ":" + entry.account
    : entry.account;
  const type =
    entry.type === OTPType.hex
      ? OTPType[OTPType.totp]
      : entry.type === OTPType.hhex
      ? OTPType[OTPType.hotp]
      : OTPType[entry.type];
  const otpauth =
    "otpauth://" +
    type +
    "/" +
    encodeURIComponent(label) +
    "?secret=" +
    entry.secret +
    (entry.issuer
      ? "&issuer=" + encodeURIComponent(entry.issuer.split("::")[0])
      : "") +
    (entry.type === OTPType.hotp || entry.type === OTPType.hhex
      ? "&counter=" + entry.counter
      : "") +
    (entry.type === OTPType.totp && entry.period !== 30
      ? "&period=" + entry.period
      : "") +
    (entry.digits !== 6 ? "&digits=" + entry.digits : "") +
    (entry.algorithm !== OTPAlgorithm.SHA1
      ? "&algorithm=" + OTPAlgorithm[entry.algorithm]
      : "");
  const qr = QRGen(0, "L");
  qr.addData(otpauth);
  qr.make();
  return qr.createDataURL(5);
}

async function insertContentScript() {
  const tab = await getCurrentTab();
  if (okToInjectContentScript(tab)) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["/dist/content.js"],
    });
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id },
      files: ["/css/content.css"],
    });
  }
}
</script>
