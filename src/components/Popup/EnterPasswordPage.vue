<template>
  <div class="ma-unlock-wrap" v-on:keydown.stop>
    <div class="ma-unlock-hero">
      <div class="ma-unlock-badge">
        <IconLock />
      </div>
      <h2 class="ma-unlock-title">myAuth Locked</h2>
      <p class="ma-unlock-subtitle" v-if="sync && sync.isLoggedIn">
        Enter password for <strong>{{ sync.user && sync.user.email }}</strong> to unlock your vault.
      </p>
      <p class="ma-unlock-subtitle" v-else>{{ i18n.passphrase_info }}</p>
    </div>

    <a-text-input
      type="password"
      v-model="password"
      placeholder="Enter password"
      @enter="applyPassphrase()"
      :class="{ badInput: wrongPassword }"
      :autofocus="true"
    />
    <label class="warning ma-field-error" v-show="wrongPassword">{{
      i18n.phrase_not_match
    }}</label>
    <a-button type="small" variant="primary" @click="applyPassphrase()">
      Unlock
    </a-button>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import IconLock from "../../../svg/lock.svg";

export default Vue.extend({
  data: function () {
    return {
      password: "",
    };
  },
  computed: {
    wrongPassword() {
      return this.$store.state.accounts.wrongPassword;
    },
    sync(): SyncState | undefined {
      return this.$store.state.sync;
    },
  },
  methods: {
    async applyPassphrase() {
      await this.$store.dispatch("accounts/applyPassphrase", this.password);
      const firstEntry = document.querySelector(
        ".entry[tabindex='0']"
      ) as HTMLElement;
      firstEntry?.focus();
    },
  },
  components: {
    IconLock,
  },
});
</script>
