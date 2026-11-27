<template>
  <div class="control-group ma-control-row">
    <label class="combo-label ma-control-label">{{ label }}</label>
    <input
      class="checkbox ma-switch"
      type="checkbox"
      :checked="checked"
      :disabled="disabled"
      @change="$emit('change', $event.target.checked)"
    />
  </div>
</template>
<script lang="ts">
import Vue from "vue";

export default Vue.extend({
  props: {
    label: String,
    checked: Boolean,
    disabled: Boolean,
  },
  model: {
    prop: "checked",
    event: "change",
  },
});
</script>
