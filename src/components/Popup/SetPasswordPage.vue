<template>
  <div class="ma-stack">
    <!-- Logged-In Account Encryption Card -->
    <div v-if="isLoggedIn" class="ma-stack">
      <div class="ma-info-note">
        Your vault is end-to-end encrypted with your <strong>myAuth account key</strong>. Secrets are encrypted locally and on the sync server.
      </div>
      <div class="ma-card-panel">
        <div class="ma-panel-title">Session Protection</div>
        <p class="ma-helper-text">
          Locking hides all OTP codes until you re-enter your account password. Signing out permanently removes all OTP secrets from this browser.
        </p>
        <div class="ma-stack-sm">
          <a-button variant="primary" @click="lockAccount()">
            {{ i18n.lock }}
          </a-button>
          <a-button variant="secondary" @click="openAccountPage()">
            Account &amp; Sync Settings
          </a-button>
        </div>
      </div>
    </div>

    <!-- Local-Only Argon2 Password Setup -->
    <div v-else class="ma-stack">
      <div class="ma-alert ma-alert-warning">{{ i18n.security_warning }}</div>
      <a-text-input
        :label="i18n.current_phrase"
        type="password"
        v-model="currentPhrase"
        v-show="!!defaultEncryption"
      />
      <a-text-input
        :label="i18n.phrase"
        type="password"
        v-model="phrase"
      />
      <a-text-input
        :label="i18n.confirm_phrase"
        type="password"
        v-model="confirm"
        @enter="changePassphrase()"
      />
      <div class="ma-btn-row" v-show="!enforcePassword">
        <a-button id="security-save" variant="primary" @click="changePassphrase()">
          {{ i18n.ok }}
        </a-button>
        <a-button
          id="security-remove"
          variant="danger"
          v-show="!!defaultEncryption"
          @click="removePassphrase()"
        >
          {{ i18n.remove }}
        </a-button>
      </div>
      <a-button
        variant="primary"
        v-show="enforcePassword"
        @click="changePassphrase()"
      >
        {{ i18n.ok }}
      </a-button>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { verifyPasswordUsingKeyID } from "../../models/password";

export default Vue.extend({
  data: function () {
    return {
      phrase: "",
      currentPhrase: "",
      confirm: "",
    };
  },
  computed: {
    isLoggedIn(): boolean {
      return Boolean(this.$store.state.sync?.isLoggedIn);
    },
    enforcePassword(): boolean {
      return this.$store.state.menu.enforcePassword;
    },
    passwordPolicy(): RegExp | null {
      if (!this.$store.state.menu.passwordPolicy) {
        return null;
      }
      try {
        return new RegExp(this.$store.state.menu.passwordPolicy);
      } catch {
        console.warn(
          "Invalid password policy.",
          this.$store.state.menu.passwordPolicy
        );
        return null;
      }
    },
    passwordPolicyHint(): string | undefined {
      return this.$store.state.menu.passwordPolicyHint;
    },
    defaultEncryption(): string | undefined {
      return this.$store.state.accounts.defaultEncryption;
    },
  },
  methods: {
    async lockAccount() {
      await this.$store.dispatch("sync/lockVault");
      this.$store.commit("currentView/changeView", "EnterPasswordPage");
    },
    openAccountPage() {
      this.$store.commit("currentView/changeView", "AccountPage");
    },
    async removePassphrase() {
      this.$store.commit("currentView/changeView", "LoadingPage");

      if (this.defaultEncryption) {
        const isCorrectPassword = await verifyPasswordUsingKeyID(
          this.defaultEncryption,
          this.currentPhrase
        );
        if (!isCorrectPassword) {
          this.$store.commit("notification/alert", this.i18n.phrase_not_match);
          this.$store.commit("currentView/changeView", "SetPasswordPage");
          return;
        }
      }

      await this.$store.dispatch("accounts/changePassphrase", "");
      this.$store.commit("notification/alert", this.i18n.updateSuccess);
      this.$store.commit("style/hideInfo");
    },
    async changePassphrase() {
      if (this.phrase === "") {
        return;
      }

      if (this.passwordPolicy && !this.passwordPolicy.test(this.phrase)) {
        const hint =
          this.passwordPolicyHint || this.i18n.password_policy_default_hint;
        this.$store.commit("notification/alert", hint);
        return;
      }

      if (this.phrase !== this.confirm) {
        this.$store.commit("notification/alert", this.i18n.phrase_not_match);
        return;
      }

      this.$store.commit("currentView/changeView", "LoadingPage");

      if (this.defaultEncryption) {
        const isCorrectPassword = await verifyPasswordUsingKeyID(
          this.defaultEncryption,
          this.currentPhrase
        );
        if (!isCorrectPassword) {
          this.$store.commit("notification/alert", this.i18n.phrase_wrong);
          this.$store.commit("currentView/changeView", "SetPasswordPage");
          return;
        }
      }

      await this.$store.dispatch("accounts/changePassphrase", this.phrase);
      this.$store.commit("notification/alert", this.i18n.updateSuccess);
      this.$store.commit("style/hideInfo");
    },
  },
});
</script>
