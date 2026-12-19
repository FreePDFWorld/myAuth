<template>
  <div class="ma-stack">
    <div class="ma-card-panel">
      <a-select-input :label="i18n.theme" v-model="theme">
        <option value="normal">{{ i18n.theme_light }}</option>
        <option value="dark">{{ i18n.theme_dark }}</option>
        <option value="accessibility">{{ i18n.theme_high_contrast }}</option>
      </a-select-input>
      <a-select-input :label="i18n.scale" v-model="zoom">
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

    <div class="ma-card-panel">
      <a-toggle-input :label="i18n.use_autofill" v-model="useAutofill" />
      <a-toggle-input :label="i18n.smart_filter" v-model="smartFilter" />
      <a-toggle-input
        :label="i18n.enable_context_menu"
        v-model="enableContextMenu"
        @change="requireContextMenuPermission()"
        v-if="isSupported"
      />
      <a-toggle-input
        :label="i18n.autolock_enabled || 'Auto-lock vault'"
        v-model="autolockEnabled"
        :disabled="Boolean(enforceAutolock)"
      />
      <div
        class="control-group ma-control-row"
        v-if="autolockEnabled || Boolean(enforceAutolock)"
      >
        <label class="combo-label ma-control-label">{{ i18n.autolock }}</label>
        <div class="ma-inline-number">
          <input
            class="ma-number-input"
            type="number"
            min="1"
            max="1440"
            v-model.number="autolock"
            :disabled="Boolean(enforceAutolock)"
          />
          <span class="ma-unit">{{ i18n.minutes }}</span>
        </div>
      </div>
    </div>

    <div class="ma-stack-sm">
      <a-button variant="primary" @click="openFullSettings()">
        {{ i18n.open_full_settings || "Open Settings Webpage" }}
      </a-button>
      <a-button
        v-if="!firefoxBrowser && !isSidePanel"
        variant="secondary"
        @click="openSidePanel()"
      >
        Open in Chrome Side Panel
      </a-button>
      <a-button variant="secondary" @click="popOut()">{{ i18n.popout }}</a-button>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { isFirefox, isSafari } from "../../browser";
import { openSettingsPage } from "../../utils";

export default Vue.extend({
  data() {
    return {
      firefoxBrowser: isFirefox,
      currentWindowId: undefined as number | undefined,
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
    isSidePanel(): boolean {
      const params = new URLSearchParams(document.location.search.substring(1));
      return (
        Boolean(params.get("sidepanel")) ||
        document.body.classList.contains("is-sidepanel") ||
        window.location.pathname.endsWith("/sidepanel.html")
      );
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
    theme: {
      get(): string {
        return this.$store.state.menu.theme;
      },
      set(theme: string) {
        this.$store.commit("menu/setTheme", theme);
      },
    },
    defaultEncryption(): string {
      return this.$store.state.accounts.defaultEncryption;
    },
    isLoggedIn(): boolean {
      return Boolean(this.$store.state.sync?.isLoggedIn);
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
    isSupported: {
      get(): boolean {
        return !isFirefox && !isSafari;
      },
    },
  },
  methods: {
    openFullSettings() {
      openSettingsPage("general", { closePopup: !this.isSidePanel });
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
        height: this.isSidePanel ? 540 : window.innerHeight || 540,
        width: this.isSidePanel ? 380 : window.innerWidth || 380,
      });
      if (!this.isSidePanel) {
        window.close();
      }
    },
    requireContextMenuPermission() {
      if (!this.enableContextMenu) {
        chrome.runtime.sendMessage({
          action: "updateContextMenu",
        });
        return;
      }
      chrome.permissions.request(
        {
          permissions: ["contextMenus"],
        },
        (granted) => {
          if (!granted) {
            this.enableContextMenu = false;
            return;
          }
          chrome.runtime.sendMessage({
            action: "updateContextMenu",
          });
        }
      );
    },
  },
});
</script>
