<template>
  <aside class="ma-drawer">
    <header class="header ma-header">
      <button type="button" class="icon ma-icon-btn" id="i-close" v-on:click="hideMenu()" title="Back">
        <IconArrowLeft />
      </button>
      <span id="menuName" class="ma-drawer-title">{{ i18n.settings }}</span>
      <span class="ma-header-spacer"></span>
    </header>

    <div id="menuBody" class="ma-drawer-body">
      <!-- Account Sync Summary Card -->
      <div class="ma-menu-account-card" v-on:click="showInfo('AccountPage')">
        <div class="ma-menu-account-avatar">
          <img
            v-if="sync && sync.isLoggedIn && sync.user && sync.user.avatarUrl && !avatarError"
            :src="sync.user.avatarUrl"
            class="ma-avatar-img"
            width="38"
            height="38"
            alt=""
            @error="avatarError = true"
          />
          <span v-else-if="sync && sync.isLoggedIn">{{ accountInitials }}</span>
          <IconUser v-else />
        </div>
        <div class="ma-menu-account-text">
          <div class="ma-menu-account-title">
            {{
              sync && sync.isLoggedIn
                ? (sync.user && sync.user.displayName) || "myAuth Account"
                : i18n.account_sync
            }}
          </div>
          <div class="ma-menu-account-sub">
            {{
              sync && sync.isLoggedIn
                ? sync.user && sync.user.email
                : "Sign in to sync across browsers"
            }}
          </div>
        </div>
        <IconChevronRight class="ma-chevron" />
      </div>

      <div class="ma-menu-section-label">Vault &amp; Security</div>
      <div class="menuList ma-menu-group">
        <p v-bind:title="i18n.advisor" v-on:click="showInfo('AdvisorPage')">
          <span class="ma-menu-icon"><IconAdvisor /></span>
          <span class="ma-menu-text">{{ i18n.advisor }}</span>
          <span class="ma-pill-count" v-if="insightCount > 0">{{ insightCount }}</span>
          <IconChevronRight class="ma-chevron" />
        </p>
        <p v-bind:title="i18n.security" v-on:click="showInfo('SetPasswordPage')">
          <span class="ma-menu-icon"><IconLock /></span>
          <span class="ma-menu-text">{{ i18n.security }}</span>
          <IconChevronRight class="ma-chevron" />
        </p>
        <p v-bind:title="i18n.permissions" v-on:click="openSettingsSection('permissions')">
          <span class="ma-menu-icon"><IconClipboardCheck /></span>
          <span class="ma-menu-text">{{ i18n.permissions }}</span>
          <IconChevronRight class="ma-chevron" />
        </p>
      </div>

      <div class="ma-menu-section-label">Data &amp; Preferences</div>
      <div class="menuList ma-menu-group">
        <p v-bind:title="i18n.backup" v-on:click="showInfo('BackupPage')">
          <span class="ma-menu-icon"><IconExchange /></span>
          <span class="ma-menu-text">{{ i18n.backup }}</span>
          <IconChevronRight class="ma-chevron" />
        </p>
        <p v-bind:title="i18n.sync_clock" v-on:click="syncClock()" v-if="isSupported">
          <span class="ma-menu-icon"><IconSync /></span>
          <span class="ma-menu-text">{{ i18n.sync_clock }}</span>
          <IconChevronRight class="ma-chevron" />
        </p>
        <p v-bind:title="i18n.resize_popup_page" v-on:click="showInfo('PreferencesPage')">
          <span class="ma-menu-icon"><IconWrench /></span>
          <span class="ma-menu-text">{{ i18n.resize_popup_page }}</span>
          <IconChevronRight class="ma-chevron" />
        </p>
      </div>

      <div class="ma-menu-section-label">Support</div>
      <div class="menuList ma-menu-group">
        <p v-bind:title="i18n.feedback" v-on:click="openHelp()">
          <span class="ma-menu-icon"><IconComments /></span>
          <span class="ma-menu-text">{{ i18n.feedback }}</span>
          <IconChevronRight class="ma-chevron" />
        </p>
        <p v-bind:title="i18n.about" v-on:click="openSettingsSection('licenses')">
          <span class="ma-menu-icon"><IconInfo /></span>
          <span class="ma-menu-text">{{ i18n.about }}</span>
          <IconChevronRight class="ma-chevron" />
        </p>
      </div>

      <div id="version">Version {{ version }}</div>
    </div>
  </aside>
</template>
<script lang="ts">
import Vue from "vue";
import { syncTimeWithGoogle } from "../../syncTime";

import IconArrowLeft from "../../../svg/arrow-left.svg";
import IconInfo from "../../../svg/info.svg";
import IconExchange from "../../../svg/exchange.svg";
import IconLock from "../../../svg/lock.svg";
import IconSync from "../../../svg/sync.svg";
import IconWrench from "../../../svg/wrench.svg";
import IconAdvisor from "../../../svg/lightbulb.svg";
import IconComments from "../../../svg/comments.svg";
import IconClipboardCheck from "../../../svg/clipboard-check.svg";
import IconUser from "../../../svg/user.svg";
import IconChevronRight from "../../../svg/chevron-right.svg";
import { isSafari } from "../../browser";
import { UserSettings } from "../../models/settings";
import { openSettingsPage } from "../../utils";

export default Vue.extend({
  data() {
    return {
      avatarError: false,
    };
  },
  components: {
    IconArrowLeft,
    IconInfo,
    IconExchange,
    IconLock,
    IconSync,
    IconWrench,
    IconAdvisor,
    IconComments,
    IconClipboardCheck,
    IconUser,
    IconChevronRight,
  },
  computed: {
    version(): string {
      return this.$store.state.menu?.version || "0.0.0";
    },
    sync(): SyncState | undefined {
      return this.$store.state.sync;
    },
    insightCount(): number {
      return this.$store.state.advisor?.insights?.length || 0;
    },
    accountInitials(): string {
      const name =
        this.sync?.user?.displayName || this.sync?.user?.email || "MA";
      return name.slice(0, 2).toUpperCase();
    },
    isSupported: {
      get(): boolean {
        return !isSafari;
      },
    },
  },
  methods: {
    hideMenu() {
      this.$store.commit("style/hideMenu");
    },
    openHelp() {
      let url = "https://github.com/FreePDFWorld/myAuth-Authenticator/issues";

      const feedbackURL = this.$store.state.menu.feedbackURL;
      if (typeof feedbackURL === "string" && feedbackURL) {
        url = feedbackURL;
      }

      chrome.tabs.create({ url });
    },
    openSettingsSection(section: string) {
      const params = new URLSearchParams(document.location.search.substring(1));
      const isSidePanel =
        Boolean(params.get("sidepanel")) ||
        document.body.classList.contains("is-sidepanel") ||
        window.location.pathname.endsWith("/sidepanel.html");
      openSettingsPage(section, { closePopup: !isSidePanel });
    },
    showInfo(tab: string) {
      const sectionMap: Record<string, string> = {
        AccountPage: "account",
        AdvisorPage: "advisor",
        SetPasswordPage: "security",
        BackupPage: "backup",
        PreferencesPage: "general",
      };
      if (sectionMap[tab]) {
        this.openSettingsSection(sectionMap[tab]);
        return;
      }
      if (
        (this.$store.getters["accounts/currentlyEncrypted"] ||
          this.$store.state.sync?.isLocked) &&
        tab === "SetPasswordPage"
      ) {
        this.$store.commit("notification/alert", this.i18n.phrase_incorrect);
        return;
      }
      this.$store.commit("style/showInfo");
      this.$store.commit("currentView/changeView", tab);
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
  },
});
</script>
