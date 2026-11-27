<template>
  <div class="control-group ma-control-row">
    <label class="combo-label ma-control-label">{{ label }}</label>
    <select
      class="ma-select"
      :value="value"
      :disabled="disabled"
      @input="$emit('input', $event.target.value)"
      @change="$emit('change')"
    >
      <slot></slot>
    </select>
  </div>
</template>
<script lang="ts">
import Vue from "vue";

export default Vue.extend({
  props: ["label", "value", "disabled"],
});
</script>
