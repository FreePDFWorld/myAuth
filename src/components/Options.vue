<template>
  <div class="ma-options-shell">
    <div class="ma-options-card">
      <h2>{{ i18n.delete_all }}</h2>
      <p class="ma-options-warn">{{ i18n.delete_all_warning }}</p>
      <label class="ma-options-check" for="checkbox">
        <input type="checkbox" id="checkbox" v-model="deleteConfirm" />
        <span>{{ i18n.confirm_delete_all }}</span>
      </label>
      <button
        type="button"
        class="ma-options-danger-btn"
        v-on:click="deleteEverything()"
        v-bind:disabled="!deleteConfirm"
      >
        {{ i18n.delete_all }}
      </button>
      <p class="ma-options-success" v-show="deleteComplete">
        {{ i18n.updateSuccess }}
      </p>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";

export default Vue.extend({
  data: function () {
    return {
      deleteConfirm: false,
      deleteComplete: false,
    };
  },
  methods: {
    async deleteEverything() {
      await chrome.storage.sync.clear();
      await chrome.storage.local.clear();
      localStorage.clear();
      chrome.runtime.sendMessage({ action: "lock" });
      this.deleteConfirm = false;
      this.deleteComplete = true;
    },
  },
});
</script>
