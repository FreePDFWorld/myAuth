<template>
  <div class="ma-field">
    <label v-if="label" class="ma-label">{{ label }}</label>
    <div class="ma-input-wrap">
      <input
        :type="computedType"
        class="input ma-input"
        :class="{ 'has-toggle': isPasswordField }"
        :value="value"
        :placeholder="placeholder || ''"
        :autocomplete="autocomplete || 'off'"
        :disabled="disabled"
        @input="$emit('input', $event.target.value)"
        @keyup.enter="$emit('enter')"
        ref="textInput"
      />
      <button
        v-if="isPasswordField"
        type="button"
        class="ma-eye-btn"
        tabindex="-1"
        @click="revealed = !revealed"
        :aria-label="revealed ? 'Hide password' : 'Show password'"
      >
        <IconEyeOff v-if="revealed" />
        <IconEye v-else />
      </button>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import IconEye from "../../../svg/eye.svg";
import IconEyeOff from "../../../svg/eye-off.svg";

export default Vue.extend({
  props: ["label", "value", "type", "autofocus", "placeholder", "autocomplete", "disabled"],
  data() {
    return {
      revealed: false,
    };
  },
  computed: {
    isPasswordField(): boolean {
      return this.type === "password";
    },
    computedType(): string {
      if (this.type === "password") {
        return this.revealed ? "text" : "password";
      }
      return this.type ? this.type : "text";
    },
  },
  mounted() {
    if (!this.$props.autofocus) {
      return;
    }
    const textInput = this.$refs.textInput;
    if (textInput instanceof HTMLInputElement) {
      textInput.focus();
    }
  },
  components: {
    IconEye,
    IconEyeOff,
  },
});
</script>
