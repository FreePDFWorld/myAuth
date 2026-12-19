<template>
  <header class="header ma-header">
    <div class="ma-brand" v-on:dblclick="popOut()" title="Double-click to open in window">
      <IconBrandMark class="ma-brand-logo" />
      <span class="ma-brand-name">{{ i18n.extShortName || "myAuth" }}</span>
      <button
        type="button"
        id="i-sync"
        class="ma-sync-pill ma-sync-icon-only"
        :class="`status-${sync.syncStatus}`"
        :title="syncTooltip"
        :aria-label="syncTooltip"
        v-on:click="openAccountSync()"
      >
        <IconSync v-if="sync.syncStatus === 'syncing'" class="ma-spin" />
        <IconCloudCheck v-else-if="sync.syncStatus === 'synced'" />
        <IconLock v-else-if="sync.syncStatus === 'locked'" />
        <IconCloudOff v-else />
      </button>
    </div>

    <div class="ma-header-actions" v-show="!isPopup()">
      <button
        type="button"
        class="icon ma-icon-btn"
        id="i-plus"
        v-bind:title="i18n.add_code"
        v-on:click="showInfo('AddMethodPage')"
      >
        <IconPlus />
      </button>
      <button
        type="button"
        class="icon ma-icon-btn"
        id="i-qr"
        v-bind:title="i18n.add_qr"
        v-show="!style.isEditing"
        v-on:click="beginCapture()"
      >
        <IconScan />
      </button>
      <button
        type="button"
        class="icon ma-icon-btn"
        :class="{ 'is-active': style.isEditing }"
        id="i-edit"
        v-bind:title="i18n.edit"
        v-on:click="editEntry()"
      >
        <IconCheck v-if="style.isEditing" />
        <IconPencil v-else />
      </button>
      <button
        type="button"
        class="icon ma-icon-btn"
        id="i-sidepanel"
        title="Open in Side Panel"
        v-on:click="openSidePanel()"
        v-show="!style.isEditing && !isSidePanel() && !isPopup() && !firefoxBrowser"
      >
        <IconPanel />
      </button>
      <button
        type="button"
        class="icon ma-icon-btn"
        id="i-lock"
        v-bind:title="i18n.lock"
        v-on:click="lock()"
        v-show="!style.isEditing && canLockVault"
      >
        <IconLock />
      </button>
      <button
        type="button"
        class="icon ma-icon-btn"
        id="i-menu"
        v-bind:title="i18n.settings"
        v-on:click="showMenu()"
        v-show="!style.isEditing"
      >
        <IconCog />
      </button>
    </div>
  </header>
</template>
<script lang="ts">
import Vue from "vue";
import { mapState } from "vuex";
import { openSettingsPage, startTabQrCapture } from "../../utils";

import IconBrandMark from "../../../svg/brand-mark.svg";
import IconCog from "../../../svg/cog.svg";
import IconLock from "../../../svg/lock.svg";
import IconSync from "../../../svg/sync.svg";
import IconCloudCheck from "../../../svg/cloud-check.svg";
import IconCloudOff from "../../../svg/cloud-off.svg";
import IconScan from "../../../svg/scan.svg";
import IconPencil from "../../../svg/pencil.svg";
import IconCheck from "../../../svg/check.svg";
import IconPlus from "../../../svg/plus.svg";
import IconPanel from "../../../svg/panel.svg";
import { isFirefox } from "../../browser";

const computedPrototype = [
  mapState("style", ["style"]),
  mapState("accounts", ["defaultEncryption"]),
];

const computed = {};
for (const module of computedPrototype) {
  Object.assign(computed, module);
}

export default Vue.extend({
  data() {
    return {
      currentWindowId: undefined as number | undefined,
      firefoxBrowser: isFirefox,
    };
  },
  created() {
    if (chrome.windows?.getCurrent) {
      chrome.windows.getCurrent({ populate: false }, (win) => {
        if (!chrome.runtime.lastError && win?.id !== undefined) {
          this.currentWindowId = win.id;
        }
      });
    }
  },
  computed: {
    ...computed,
    sync(): SyncState {
      return this.$store.state.sync;
    },
    canLockVault(): boolean {
      const syncState = this.sync;
      const defaultEnc = (this as unknown as { defaultEncryption: string }).defaultEncryption;
      return Boolean(defaultEnc || (syncState?.isLoggedIn && !syncState?.isLocked));
    },
    syncBadgeText(): string {
      const syncState = this.sync;
      switch (syncState?.syncStatus) {
        case "synced":
          if (syncState.syncMode === "manual" && (syncState.pendingCount || 0) > 0) {
            return `${syncState.pendingCount} pending`;
          }
          return this.i18n.status_synced || "Synced";
        case "syncing":
          return this.i18n.status_syncing || "Syncing";
        case "offline":
        case "error":
          return this.i18n.status_offline || "Offline";
        case "session_expired":
          return "Re-auth";
        case "locked":
          return this.i18n.status_locked || "Locked";
        default:
          return this.i18n.status_local_only || "Local";
      }
    },
    syncTooltip(): string {
      const syncState = this.sync;
      if (!syncState?.isLoggedIn) {
        return "Local-only mode. Click to sign in and sync OTPs across browsers.";
      }
      if (syncState.errorMessage) {
        return `${syncState.user?.email} (${syncState.errorMessage})`;
      }
      return `Signed in as ${syncState.user?.email} · Click to manage sync`;
    },
  },
  methods: {
    isPopup() {
      const params = new URLSearchParams(document.location.search.substring(1));
      return params.get("popup");
    },
    isSidePanel() {
      const params = new URLSearchParams(document.location.search.substring(1));
      return (
        Boolean(params.get("sidepanel")) ||
        document.body.classList.contains("is-sidepanel") ||
        window.location.pathname.endsWith("/sidepanel.html")
      );
    },
    openSidePanel() {
      const sidePanelApi = (
        chrome as unknown as {
          sidePanel?: { open?: (opts: { windowId: number }) => Promise<void> };
        }
      ).sidePanel;
      if (sidePanelApi?.open && this.currentWindowId !== undefined) {
        void sidePanelApi
          .open({ windowId: this.currentWindowId })
          .then(() => window.close())
          .catch(() => {
            chrome.runtime.sendMessage({ action: "openSidePanel" }, () => window.close());
          });
        return;
      }
      chrome.runtime.sendMessage({ action: "openSidePanel" }, () => window.close());
    },
    popOut() {
      const windowType = isFirefox ? "detached_panel" : "popup";
      chrome.windows.create({
        url: chrome.runtime.getURL("view/popup.html?popup=true"),
        type: windowType as chrome.windows.createTypeEnum,
        height: window.innerHeight,
        width: window.innerWidth,
      });
      window.close();
    },
    showMenu() {
      openSettingsPage(undefined, { closePopup: !this.isSidePanel() });
    },
    openAccountSync() {
      if (this.$store.state.style.style.isEditing) {
        this.$store.commit("style/toggleEdit");
      }
      openSettingsPage("account", { closePopup: !this.isSidePanel() });
    },
    showInfo(page: string) {
      if (page === "AddMethodPage") {
        if (
          this.$store.state.menu.enforcePassword &&
          !this.$store.state.accounts.defaultEncryption &&
          !this.$store.state.sync.isLoggedIn
        ) {
          openSettingsPage("security", { closePopup: !this.isSidePanel() });
          return;
        }
      }
      this.$store.commit("style/showInfo");
      this.$store.commit("currentView/changeView", page);
    },
    editEntry() {
      this.$store.commit("style/toggleEdit");
      this.$store.commit("accounts/stopFilter");
    },
    lock() {
      const sidePanel = Boolean(this.isSidePanel());
      chrome.runtime.sendMessage({ action: "lock" }, async () => {
        void chrome.runtime.lastError;
        if (sidePanel) {
          await this.$store.dispatch("sync/refreshState");
          await this.$store.dispatch("accounts/lockLocalVault");
          this.$store.commit("style/showInfo", true);
          this.$store.commit("currentView/changeView", "EnterPasswordPage");
        } else {
          window.close();
        }
      });
    },
    async beginCapture() {
      if (
        this.$store.state.menu.enforcePassword &&
        !this.$store.state.accounts.defaultEncryption &&
        !this.$store.state.sync.isLoggedIn
      ) {
        openSettingsPage("security", { closePopup: !this.isSidePanel() });
        return;
      }

      if (this.$store.getters["accounts/currentlyEncrypted"] || this.$store.state.sync.isLocked) {
        this.$store.commit("notification/alert", this.i18n.phrase_incorrect);
        return;
      }

      const isSidePanel = Boolean(this.isSidePanel());
      await startTabQrCapture({
        isSidePanel,
        localFileWarnMessage: this.i18n.capture_local_file_failed,
        captureFailedMessage: this.i18n.capture_failed,
        confirmLocalFile: (msg) =>
          this.$store.dispatch("notification/confirm", msg),
        onError: (msg) => this.$store.commit("notification/alert", msg),
        onSuccess: () => {
          if (!isSidePanel) {
            window.close();
          }
        },
      });
    },
  },
  components: {
    IconBrandMark,
    IconCog,
    IconLock,
    IconSync,
    IconCloudCheck,
    IconCloudOff,
    IconScan,
    IconPencil,
    IconCheck,
    IconPlus,
    IconPanel,
  },
});
</script>
