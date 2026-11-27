<template>
  <div class="ma-stack">
    <a-text-input
      :label="i18n.issuer"
      placeholder="e.g. GitHub, AWS, Google"
      :autofocus="true"
      v-model="newAccount.issuer"
    ></a-text-input>
    <a-text-input
      :label="i18n.accountName"
      placeholder="e.g. alex@company.com"
      v-model="newAccount.account"
    ></a-text-input>
    <a-text-input
      :label="i18n.secret"
      placeholder="Base32 key or paste otpauth:// URI"
      v-model="newAccount.secret"
      @enter="addNewAccount()"
    ></a-text-input>
    <div v-if="uriParsedNotice" class="ma-info-note">
      Parsed <code>otpauth://</code> setup URI and filled account details automatically.
    </div>
    <div class="ma-field">
      <label class="ma-label">Folder (optional)</label>
      <input
        type="text"
        placeholder="e.g. Work, Personal, Finance"
        class="input ma-input"
        v-model="newAccount.folder"
      />
      <div class="ma-folder-presets">
        <button
          v-for="preset in folderPresets"
          :key="preset"
          type="button"
          class="ma-chip"
          :class="{ 'is-active': newAccount.folder === preset }"
          @click="newAccount.folder = newAccount.folder === preset ? '' : preset"
        >
          {{ preset }}
        </button>
      </div>
    </div>

    <details class="ma-details">
      <summary>{{ i18n.advanced }}</summary>
      <div class="ma-stack-sm" style="margin-top: 10px">
        <div class="ma-field">
          <label class="ma-label">{{ i18n.period }}</label>
          <input
            type="number"
            min="1"
            placeholder="30"
            class="input ma-input"
            v-model.number="newAccount.period"
            :disabled="newAccount.type === OTPType.hotp"
          />
        </div>
        <a-select-input :label="i18n.digits" v-model="newAccount.digits">
          <option value="6">6</option>
          <option value="8">8</option>
        </a-select-input>
        <a-select-input :label="i18n.algorithm" v-model="newAccount.algorithm">
          <option :value="OTPAlgorithm.SHA1">SHA-1</option>
          <option :value="OTPAlgorithm.SHA256">SHA-256</option>
          <option :value="OTPAlgorithm.SHA512">SHA-512</option>
          <option :value="OTPAlgorithm.GOST3411_2012_256">GOST 34.11 256</option>
          <option :value="OTPAlgorithm.GOST3411_2012_512">GOST 34.11 512</option>
        </a-select-input>
        <a-select-input :label="i18n.type" v-model.number="newAccount.type">
          <option :value="OTPType.totp">{{ i18n.based_on_time }}</option>
          <option :value="OTPType.hotp">{{ i18n.based_on_counter }}</option>
          <option :value="OTPType.battle">Battle.net</option>
          <option :value="OTPType.steam">Steam</option>
        </a-select-input>
      </div>
    </details>

    <div class="ma-info-note">
      <span v-if="isLoggedIn">
        This OTP will be encrypted end-to-end and synced to your myAuth account.
      </span>
      <span v-else>
        No account signed in — this OTP will be saved strictly on this browser only.
      </span>
    </div>

    <a-button variant="primary" @click="addNewAccount()">
      Save Account
    </a-button>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { mapState } from "vuex";
import { parseSingleOtpAuthUri } from "../../models/importers";
import { OTPType, OTPEntry, OTPAlgorithm } from "../../models/otp";

export default Vue.extend({
  data: function (): {
    uriParsedNotice: boolean;
    folderPresets: string[];
    newAccount: {
      issuer: string;
      account: string;
      folder: string;
      secret: string;
      type: OTPType;
      period: number | undefined;
      digits: number;
      algorithm: OTPAlgorithm;
    };
  } {
    return {
      uriParsedNotice: false,
      folderPresets: ["Work", "Personal", "Finance", "DevOps"],
      newAccount: {
        issuer: "",
        account: "",
        folder: "",
        secret: "",
        type: OTPType.totp,
        period: undefined,
        digits: 6,
        algorithm: OTPAlgorithm.SHA1,
      },
    };
  },
  watch: {
    "newAccount.secret"(rawValue: string) {
      const trimmed = (rawValue || "").trim();
      if (!/^otpauth:\/\//i.test(trimmed)) {
        return;
      }
      const parsed = parseSingleOtpAuthUri(trimmed);
      if (!parsed) {
        return;
      }
      if (parsed.issuer) this.newAccount.issuer = parsed.issuer;
      if (parsed.account) this.newAccount.account = parsed.account;
      if (parsed.folder && !this.newAccount.folder) {
        this.newAccount.folder = parsed.folder;
      }
      this.newAccount.secret = parsed.secret;
      this.newAccount.type = OTPType[parsed.type] || OTPType.totp;
      this.newAccount.period = parsed.period;
      this.newAccount.digits = parsed.digits;
      // @ts-expect-error index enum by uppercase algorithm name
      this.newAccount.algorithm = OTPAlgorithm[parsed.algorithm] || OTPAlgorithm.SHA1;
      this.uriParsedNotice = true;
    },
  },
  computed: {
    ...mapState("accounts", ["OTPType", "OTPAlgorithm"]),
    isLoggedIn(): boolean {
      return Boolean(this.$store.state.sync?.isLoggedIn);
    },
  },
  methods: {
    async addNewAccount() {
      this.newAccount.secret = this.newAccount.secret.replace(/[\s-]+/g, "");

      if (this.newAccount.secret.length < 8) {
        this.$store.commit("notification/alert", this.i18n.errorsecret);
        return;
      }

      if (
        !/^[a-z2-7]+=*$/i.test(this.newAccount.secret) &&
        !/^[0-9a-f]+$/i.test(this.newAccount.secret)
      ) {
        this.$store.commit("notification/alert", this.i18n.errorsecret);
        return;
      }

      let type: OTPType;
      if (
        !/^[a-z2-7]+=*$/i.test(this.newAccount.secret) &&
        /^[0-9a-f]+$/i.test(this.newAccount.secret) &&
        this.newAccount.type === OTPType.totp
      ) {
        type = OTPType.hex;
      } else if (
        !/^[a-z2-7]+=*$/i.test(this.newAccount.secret) &&
        /^[0-9a-f]+$/i.test(this.newAccount.secret) &&
        this.newAccount.type === OTPType.hotp
      ) {
        type = OTPType.hhex;
      } else {
        type = this.newAccount.type;
      }

      if (type === OTPType.hhex || type === OTPType.hotp) {
        this.newAccount.period = undefined;
      } else if (
        typeof this.newAccount.period !== "number" ||
        this.newAccount.period < 1
      ) {
        this.newAccount.period = undefined;
      }

      const defaultEncryptionKey = this.$store.state.accounts.defaultEncryption;
      const encryptionMap = this.$store.state.accounts.encryption;
      const encryption =
        defaultEncryptionKey && encryptionMap instanceof Map
          ? encryptionMap.get(defaultEncryptionKey)
          : undefined;

      const entry = new OTPEntry(
        {
          type,
          index: 0,
          issuer: this.newAccount.issuer.trim(),
          account: this.newAccount.account.trim(),
          folder: this.newAccount.folder.trim(),
          encrypted: false,
          secret: this.newAccount.secret,
          counter: 0,
          period: this.newAccount.period,
          digits: Number(this.newAccount.digits) || 6,
          algorithm: Number(this.newAccount.algorithm) || OTPAlgorithm.SHA1,
        },
        encryption
      );

      await entry.create();
      await this.$store.dispatch("accounts/addCode", entry);
      if (this.$store.state.sync?.isLoggedIn) {
        void this.$store.dispatch("sync/autoSyncIfEnabled");
      }
      this.$store.commit("style/hideInfo");
      if (this.$store.state.style.style.isEditing) {
        this.$store.commit("style/toggleEdit");
      }

      const codes = document.getElementById("codes");
      if (codes) {
        setTimeout(() => {
          codes.scrollTop = 0;
        }, 0);
      }
    },
  },
});
</script>
