<template>
  <div id="permissions" class="ma-page" :class="`theme-${activeTheme}`">
    <header class="ma-page-header">
      <div class="ma-page-brand">
        <IconBrandMark class="ma-brand-logo" />
        <div>
          <h1>{{ i18n.extName }} &middot; {{ i18n.permissions }}</h1>
          <p>Review permissions granted to this browser extension.</p>
        </div>
      </div>
      <label class="ma-check-pill" for="showRequiredPermission">
        <input
          type="checkbox"
          id="showRequiredPermission"
          v-model="showAllPermissions"
        />
        <span>{{ i18n.permission_show_required_permissions }}</span>
      </label>
    </header>

    <div class="ma-perm-list">
      <div class="ma-perm-card" v-for="permission in permissions" :key="permission.id">
        <div class="ma-perm-info">
          <div class="ma-perm-title">
            <code>{{ permission.id }}</code>
            <span class="ma-perm-badge" :class="{ required: !permission.revocable }">
              {{ permission.revocable ? "Optional" : "Required" }}
            </span>
          </div>
          <p>{{ permission.description }}</p>
        </div>
        <div class="ma-perm-action">
          <button
            v-if="permission.revocable"
            type="button"
            class="ma-btn ma-btn-sm ma-btn-danger"
            v-on:click="revoke(permission.id)"
          >
            {{ i18n.permission_revoke }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
<script lang="ts">
import Vue from "vue";
import { Permission } from "../models/permission";
import IconBrandMark from "../../svg/brand-mark.svg";

export default Vue.extend({
  components: {
    IconBrandMark,
  },
  computed: {
    permissions: function () {
      return this.$store.state.permissions.permissions.filter(
        (permission: Permission) => {
          return this.showAllPermissions || permission.revocable;
        }
      );
    },
  },
  data: function () {
    const allowedThemes = new Set(["normal", "dark", "accessibility"]);
    const rawTheme = String(this.$theme || "normal");
    return {
      activeTheme: allowedThemes.has(rawTheme) ? rawTheme : "normal",
      showAllPermissions: false,
    };
  },
  methods: {
    revoke(permissionId: string) {
      this.$store.commit("permissions/revokePermission", permissionId);
    },
  },
});
</script>
