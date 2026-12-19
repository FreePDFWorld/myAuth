<template>
  <div class="ma-unlock-wrap" v-on:keydown.stop>
    <!-- One-time New Recovery Key after Local Recovery -->
    <div v-if="mode === 'recovery_saved'" class="ma-stack">
      <div class="ma-unlock-hero">
        <div class="ma-unlock-badge">
          <IconLock />
        </div>
        <h2 class="ma-unlock-title">Save New Recovery Key</h2>
        <p class="ma-unlock-subtitle">
          Your password has been reset. Save this new Recovery Key offline—it is shown only once.
        </p>
      </div>
      <div class="ma-recovery-code">{{ freshRecoveryKey }}</div>
      <div class="ma-btn-row">
        <a-button type="small" variant="secondary" @click="copyFreshRecoveryKey()">
          Copy Key
        </a-button>
        <a-button type="small" variant="primary" @click="finishLocalRecovery()">
          I've Saved It
        </a-button>
      </div>
    </div>

    <!-- Recovery Key Unlock & Passcode Reset -->
    <div v-else-if="mode === 'recover'" class="ma-stack">
      <div class="ma-unlock-hero">
        <div class="ma-unlock-badge">
          <IconLock />
        </div>
        <h2 class="ma-unlock-title">Recover Vault Access</h2>
        <p class="ma-unlock-subtitle">
          Enter your saved Recovery Key to unlock your accounts and set a new passcode.
        </p>
      </div>

      <a-text-input
        label="Recovery Key"
        placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
        v-model="recoveryKeyInput"
        :autofocus="true"
      />
      <a-text-input
        label="New Vault Passcode"
        type="password"
        :placeholder="isDriveVault ? 'Minimum 8 characters' : 'Enter new password'"
        v-model="newPassword"
      />
      <a-text-input
        label="Confirm New Passcode"
        type="password"
        placeholder="Re-enter new passcode"
        v-model="confirmNewPassword"
        @enter="submitRecovery()"
      />
      <label
        class="warning ma-field-error"
        :class="{ 'is-hidden': !recoveryError }"
        :aria-hidden="!recoveryError"
      >{{ recoveryError || "" }}</label>

      <a-button
        type="small"
        variant="primary"
        :disabled="busy"
        @click="submitRecovery()"
      >
        {{ busy ? "Recovering..." : "Reset Passcode & Unlock" }}
      </a-button>
      <div class="ma-link-row">
        <button type="button" class="ma-text-link" @click="switchMode('unlock')">
          Back to Unlock
        </button>
      </div>
    </div>

    <!-- Reset / Wipe Vault Confirmation -->
    <div v-else-if="mode === 'reset'" class="ma-stack">
      <div class="ma-unlock-hero">
        <div class="ma-unlock-badge">
          <IconLock />
        </div>
        <h2 class="ma-unlock-title">Reset myAuth Vault?</h2>
      </div>
      <div class="ma-alert ma-alert-danger">
        Resetting permanently deletes all local OTP secrets and keys from this browser. Without your passcode or Recovery Key, locked data cannot be recovered.
        <span v-if="isDriveVault">
          (Your encrypted Google Drive backup remains untouched in Google Drive.)
        </span>
      </div>
      <label class="ma-check-inline">
        <input type="checkbox" v-model="resetConfirmed" />
        <span>I understand all local OTP data on this browser will be erased.</span>
      </label>
      <div class="ma-btn-row">
        <a-button type="small" variant="secondary" :disabled="busy" @click="switchMode('unlock')">
          Cancel
        </a-button>
        <a-button
          type="small"
          variant="danger"
          :disabled="busy || !resetConfirmed"
          @click="confirmResetVault()"
        >
          {{ busy ? "Resetting..." : "Erase & Reset" }}
        </a-button>
      </div>
    </div>

    <!-- Normal Passcode Unlock -->
    <template v-else>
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
      <label
        class="warning ma-field-error"
        :class="{ 'is-hidden': !wrongPassword }"
        :aria-hidden="!wrongPassword"
      >{{ wrongPassword ? i18n.phrase_not_match : "" }}</label>
      <a-button type="small" variant="primary" @click="applyPassphrase()">
        Unlock
      </a-button>
      <div class="ma-link-row">
        <button
          v-if="canRecoverWithKey"
          type="button"
          class="ma-text-link"
          @click="switchMode('recover')"
        >
          Use Recovery Key
        </button>
        <button
          type="button"
          class="ma-text-link is-danger"
          @click="switchMode('reset')"
        >
          Forgot passcode? Reset
        </button>
      </div>
    </template>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import IconLock from "../../../svg/lock.svg";

export default Vue.extend({
  data: function () {
    return {
      mode: "unlock" as "unlock" | "recover" | "reset" | "recovery_saved",
      password: "",
      recoveryKeyInput: "",
      newPassword: "",
      confirmNewPassword: "",
      recoveryError: "",
      resetConfirmed: false,
      freshRecoveryKey: "",
      busy: false,
    };
  },
  computed: {
    wrongPassword() {
      return this.$store.state.accounts.wrongPassword;
    },
    sync(): SyncState | undefined {
      return this.$store.state.sync;
    },
    isDriveVault(): boolean {
      return Boolean(this.sync?.isLoggedIn);
    },
    canRecoverWithKey(): boolean {
      return Boolean(
        this.sync?.hasRecoveryKey ||
          this.$store.state.accounts?.hasLocalRecoveryKey
      );
    },
  },
  methods: {
    switchMode(next: "unlock" | "recover" | "reset") {
      this.mode = next;
      this.recoveryError = "";
      this.resetConfirmed = false;
      this.$store.commit("accounts/wrongPassword", false);
    },
    async applyPassphrase() {
      await this.$store.dispatch("accounts/applyPassphrase", this.password);
      const firstEntry = document.querySelector(
        ".entry[tabindex='0']"
      ) as HTMLElement;
      firstEntry?.focus();
    },
    async submitRecovery() {
      this.recoveryError = "";
      if (!this.recoveryKeyInput.trim()) {
        this.recoveryError = "Enter your saved Recovery Key.";
        return;
      }
      if (this.isDriveVault && this.newPassword.length < 8) {
        this.recoveryError =
          "New Vault Passcode must be at least 8 characters.";
        return;
      }
      if (!this.newPassword) {
        this.recoveryError = "Enter a new password.";
        return;
      }
      if (this.newPassword !== this.confirmNewPassword) {
        this.recoveryError = this.i18n.phrase_not_match;
        return;
      }

      this.busy = true;
      try {
        const res = await this.$store.dispatch(
          "accounts/recoverWithRecoveryKey",
          {
            recoveryKey: this.recoveryKeyInput.trim(),
            newPassword: this.newPassword,
          }
        );
        if (!res?.ok) {
          this.recoveryError = res?.error || "Recovery failed.";
          return;
        }
        this.recoveryKeyInput = "";
        this.newPassword = "";
        this.confirmNewPassword = "";
        if (res.newRecoveryKey) {
          this.freshRecoveryKey = res.newRecoveryKey;
          this.mode = "recovery_saved";
          this.$emit("recovery-saved-pending", true);
          return;
        }
        this.$store.dispatch(
          "notification/ephermalMessage",
          res.syncedToDrive === false
            ? "Passcode reset locally (sync Drive when online)"
            : "Passcode reset & vault unlocked"
        );
      } finally {
        this.busy = false;
      }
    },
    async copyFreshRecoveryKey() {
      if (!this.freshRecoveryKey) return;
      try {
        await navigator.clipboard.writeText(this.freshRecoveryKey);
        this.$store.dispatch(
          "notification/ephermalMessage",
          "Recovery Key copied"
        );
      } catch {
        // Fallback silent
      }
    },
    finishLocalRecovery() {
      this.freshRecoveryKey = "";
      this.mode = "unlock";
      this.$emit("recovery-saved-pending", false);
      this.$store.commit("style/hideInfo", true);
      this.$store.dispatch(
        "notification/ephermalMessage",
        "Password reset & vault unlocked"
      );
    },
    async confirmResetVault() {
      if (!this.resetConfirmed) return;
      this.busy = true;
      try {
        await this.$store.dispatch("accounts/resetEntireVault");
        this.mode = "unlock";
        this.password = "";
        this.resetConfirmed = false;
        this.$store.dispatch(
          "notification/ephermalMessage",
          "myAuth reset · Local data cleared"
        );
      } finally {
        this.busy = false;
      }
    },
  },
  components: {
    IconLock,
  },
});
</script>
