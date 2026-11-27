<template>
  <div>
    <!-- Alert Dialog -->
    <div class="message-box ma-dialog" role="alertdialog" v-show="message.length && messageIdle">
      <div class="ma-dialog-body">{{ message.length ? message[0] : "" }}</div>
      <div class="ma-dialog-actions">
        <a-button type="small" variant="primary" @click="closeAlert()">{{ i18n.ok }}</a-button>
      </div>
    </div>

    <!-- Confirm Dialog -->
    <div class="message-box ma-dialog" role="dialog" v-show="confirmMessage !== ''">
      <div class="ma-dialog-body">{{ confirmMessage }}</div>
      <div class="buttons ma-dialog-actions">
        <a-button type="small" variant="secondary" @click="confirmCancel()">
          {{ i18n.no }}
        </a-button>
        <a-button type="small" variant="primary" @click="confirmOK()">
          {{ i18n.yes }}
        </a-button>
      </div>
    </div>

    <!-- Backdrop Scrim -->
    <div
      id="overlay"
      class="ma-scrim"
      v-show="(message.length && messageIdle) || confirmMessage !== ''"
    ></div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { mapState } from "vuex";

export default Vue.extend({
  computed: mapState("notification", [
    "message",
    "messageIdle",
    "confirmMessage",
  ]),
  methods: {
    closeAlert() {
      this.$store.commit("notification/closeAlert");
    },
    confirmOK() {
      const confirmEvent = new CustomEvent("confirm", { detail: true });
      window.dispatchEvent(confirmEvent);
    },
    confirmCancel() {
      const confirmEvent = new CustomEvent("confirm", { detail: false });
      window.dispatchEvent(confirmEvent);
    },
  },
});
</script>
