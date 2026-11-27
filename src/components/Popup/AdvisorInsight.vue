<template>
  <div>
    <h3>{{ insight.levelText }}</h3>
    <p>{{ insight.description }}</p>
    <div class="link">
      <a
        v-if="insight.id === 'accountSyncNotEnabled'"
        href="#"
        v-on:click.prevent="openSync()"
        >{{ i18n.sign_in }}</a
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

export default Vue.extend({
  props: {
    insight: AdvisorInsight,
  },
  methods: {
    openSync() {
      this.$store.commit("currentView/changeView", "AccountPage");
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
