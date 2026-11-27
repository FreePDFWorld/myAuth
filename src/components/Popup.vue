<template>
  <div
    v-cloak
    class="ma-root"
    v-bind:class="{
      'theme-normal':
        theme !== 'accessibility' && theme !== 'dark',
      'theme-accessibility': theme === 'accessibility',
      'theme-dark': theme === 'dark',
      hideoutline,
    }"
    v-on:mousedown="hideoutline = true"
    v-on:keydown="hideoutline = false"
  >
    <MainHeader />
    <MainBody
      v-bind:class="{
        timeout: style.timeout && !style.isEditing,
        edit: style.isEditing,
      }"
    />

    <MenuPage
      id="menu"
      v-show="style.slidein || style.slideout"
      v-bind:class="{ slidein: style.slidein, slideout: style.slideout }"
    />

    <PageHandler
      v-bind:class="{
        fadein: style.fadein,
        fadeout: style.fadeout,
        show: style.show,
      }"
    />

    <NotificationHandler />

    <!-- Ephemeral Toast Snackbar -->
    <div
      id="notification"
      role="status"
      aria-live="polite"
      v-bind:class="{
        fadein: style.notificationFadein,
        fadeout: style.notificationFadeout,
      }"
    >
      {{ notification }}
    </div>

    <!-- QR Preview Overlay -->
    <div
      id="qr"
      v-bind:class="{ qrfadein: style.qrfadein, qrfadeout: style.qrfadeout }"
      v-on:click="hideQr()"
    >
      <div class="ma-qr-card" v-on:click.stop>
        <div class="ma-qr-image" v-bind:style="{ 'background-image': qr }"></div>
        <p class="ma-qr-caption">Scan with another authenticator</p>
        <button type="button" class="ma-btn ma-btn-sm ma-btn-secondary" v-on:click="hideQr()">
          {{ i18n.close }}
        </button>
      </div>
    </div>

    <!-- Clipboard helper -->
    <input type="text" id="codeClipboard" tabindex="-1" aria-hidden="true" />
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { mapState } from "vuex";

import MainHeader from "./Popup/MainHeader.vue";
import MainBody from "./Popup/MainBody.vue";
import MenuPage from "./Popup/MenuPage.vue";
import PageHandler from "./Popup/PageHandler.vue";
import NotificationHandler from "./Popup/NotificationHandler.vue";

const computedPrototype = [
  mapState("style", ["style"]),
  mapState("menu", ["theme"]),
  mapState("qr", ["qr"]),
  mapState("notification", ["notification"]),
];

const computed = {};
for (const module of computedPrototype) {
  Object.assign(computed, module);
}

export default Vue.extend({
  data: function () {
    return {
      hideoutline: true,
    };
  },
  computed,
  methods: {
    hideQr() {
      this.$store.commit("style/hideQr");
    },
  },
  components: {
    MainHeader,
    MainBody,
    MenuPage,
    PageHandler,
    NotificationHandler,
  },
});
</script>
