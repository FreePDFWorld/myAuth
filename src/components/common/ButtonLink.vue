<template>
  <a
    :href="href"
    :download="download"
    :class="[
      'ma-btn',
      type === 'small' ? 'ma-btn-sm' : '',
      variant ? `ma-btn-${variant}` : 'ma-btn-secondary',
    ]"
    target="_blank"
  >
    <slot></slot>
  </a>
</template>
<script lang="ts">
import Vue from "vue";

export default Vue.extend({
  props: ["type", "variant", "href", "download"],
});
</script>
