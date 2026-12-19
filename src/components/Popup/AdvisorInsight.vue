<template>
  <div>
    <h3>{{ insight.levelText }}</h3>
    <p>{{ insight.description }}</p>
    <div class="link">
      <a
        v-if="insight.id === 'accountSyncNotEnabled'"
        href="#"
        v-on:click.prevent="openView('AccountPage')"
        >{{ i18n.sign_in }}</a
      >
      <a
        v-else-if="insight.id === 'passwordNotSet'"
        href="#"
        v-on:click.prevent="openView('SetPasswordPage')"
        >{{ i18n.security }}</a
      >
      <a
        v-else-if="
          insight.id === 'autoLockNotSet' ||
          insight.id === 'autoFillNotEnabled' ||
          insight.id === 'smartFilterNotEnabled'
        "
        href="#"
        v-on:click.prevent="openView('PreferencesPage')"
        >{{ i18n.resize_popup_page }}</a
      >
      <a
        v-else-if="insight.link"
        href="#"
        v-on:click.prevent="openLink(insight.link)"
        >{{ i18n.learn_more }}</a
      >
      <a href="#" v-on:click.prevent="dismiss(insight)">{{ i18n.dismiss }}</a>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { AdvisorInsight } from "../../models/advisor";
import { isOptionsPageContext, openSettingsPage } from "../../utils";

export default Vue.extend({
  props: {
    insight: AdvisorInsight,
  },
  methods: {
    openView(page: string) {
      if (isOptionsPageContext()) {
        this.$store.commit("currentView/changeView", page);
        return;
      }
      const sectionMap: Record<string, string> = {
        AccountPage: "account",
        SetPasswordPage: "security",
        PreferencesPage: "general",
      };
      const params = new URLSearchParams(document.location.search.substring(1));
      const isSidePanel =
        Boolean(params.get("sidepanel")) ||
        document.body.classList.contains("is-sidepanel") ||
        window.location.pathname.endsWith("/sidepanel.html");
      openSettingsPage(sectionMap[page] || "general", {
        closePopup: !isSidePanel,
      });
    },
    dismiss(insight: AdvisorInsight) {
      this.$store.commit("advisor/dismissInsight", insight.id);
    },
    openLink(url: string) {
      window.open(url, "_blank");
    },
  },
});
</script>
