<template>
  <button
    :type="nativeType || 'button'"
    :disabled="disabled"
    :class="[
      'ma-btn',
      type === 'small' ? 'ma-btn-sm' : '',
      variant ? `ma-btn-${variant}` : 'ma-btn-secondary',
    ]"
    v-on="$listeners"
  >
    <slot></slot>
  </button>
</template>
<script lang="ts">
import Vue from "vue";

export default Vue.extend({
  props: ["type", "variant", "disabled", "nativeType"],
});
</script>
