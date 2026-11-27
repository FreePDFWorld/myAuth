<template>
  <div id="info" class="ma-sheet">
    <div
      class="ma-sheet-header"
      v-if="!(info === 'EnterPasswordPage' || info === 'LoadingPage')"
    >
      <span class="ma-sheet-title">{{ sheetTitle }}</span>
      <button
        type="button"
        id="infoClose"
        class="icon ma-icon-btn"
        v-on:click="hideInfo()"
        :aria-label="i18n.close"
      >
        <IconXCircle />
      </button>
    </div>
    <component v-bind:is="info" id="infoContent" class="ma-sheet-body"></component>
  </div>
</template>
<script lang="ts">
import Vue from "vue";

import IconXCircle from "../../../svg/x-circle.svg";

import AccountPage from "./AccountPage.vue";
import AddAccountPage from "./AddAccountPage.vue";
import AddMethodPage from "./AddMethodPage.vue";
import SetPasswordPage from "./SetPasswordPage.vue";
import EnterPasswordPage from "./EnterPasswordPage.vue";
import BackupPage from "./BackupPage.vue";
import PreferencesPage from "./PreferencesPage.vue";
import AdvisorPage from "./AdvisorPage.vue";
import LoadingPage from "./LoadingPage.vue";

export default Vue.extend({
  computed: {
    info(): string {
      return this.$store.state.currentView.info;
    },
    sheetTitle(): string {
      switch (this.info) {
        case "AccountPage":
          return this.i18n.account_sync || "myAuth Account & Sync";
        case "AddMethodPage":
        case "AddAccountPage":
          return this.i18n.add_code || "Add Account";
        case "SetPasswordPage":
          return this.i18n.security || "Vault Security";
        case "BackupPage":
          return this.i18n.backup || "Import & Export";
        case "PreferencesPage":
          return this.i18n.resize_popup_page || "Preferences";
        case "AdvisorPage":
          return this.i18n.advisor || "Security Advisor";
        default:
          return "myAuth";
      }
    },
  },
  methods: {
    hideInfo() {
      this.$store.commit("style/hideInfo");
    },
  },
  components: {
    IconXCircle,
    AccountPage,
    AddAccountPage,
    AddMethodPage,
    SetPasswordPage,
    EnterPasswordPage,
    BackupPage,
    PreferencesPage,
    AdvisorPage,
    LoadingPage,
  },
});
</script>
