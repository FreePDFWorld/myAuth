<template>
  <div class="import_file ma-file-drop">
    <label
      for="import_file"
      class="ma-file-label"
      :class="{ 'is-dragover': isDragOver }"
      @dragover.prevent="isDragOver = true"
      @dragleave.prevent="isDragOver = false"
      @drop.prevent="onDrop($event)"
    >
      <span class="ma-file-title">{{ label }}</span>
      <span class="ma-file-hint">
        {{ hint || "Click to browse or drag & drop file(s) here" }}
      </span>
    </label>
    <input
      id="import_file"
      ref="fileInput"
      type="file"
      @change="onInputChange($event)"
      :accept="accept"
      :multiple="multiple"
    />
  </div>
</template>
<script lang="ts">
import Vue from "vue";

export default Vue.extend({
  props: ["label", "multiple", "accept", "hint"],
  data() {
    return {
      isDragOver: false,
    };
  },
  methods: {
    onInputChange(event: Event) {
      this.$emit("change", event);
      const target = event.target as HTMLInputElement;
      if (target?.files && target.files.length > 0) {
        this.$emit("files", target.files);
      }
    },
    onDrop(event: DragEvent) {
      this.isDragOver = false;
      const files = event.dataTransfer?.files;
      if (files && files.length > 0) {
        this.$emit("files", files);
      }
    },
  },
});
</script>
