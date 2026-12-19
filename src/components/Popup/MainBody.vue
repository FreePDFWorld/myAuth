<template>
  <main
    id="codes"
    class="ma-main"
    v-bind:class="{ filter: shouldFilter && filter, search: entries.length > 0 || showSearch }"
  >
    <!-- Smart Site Filter Banner -->
    <div class="under-header ma-filter-banner" id="filter" v-on:click="clearFilter()">
      <span>Matched for current website</span>
      <span class="ma-filter-link">{{ i18n.show_all_entries }}</span>
    </div>

    <!-- Search Bar -->
    <div class="under-header ma-search-wrap" id="search" v-if="entries.length > 0 || showSearch">
      <div class="ma-search-box">
        <IconSearch class="ma-search-icon" />
        <input
          id="searchInput"
          v-model="searchText"
          v-bind:placeholder="i18n.search"
          type="text"
          autocomplete="off"
          v-on:keyup.enter="copyFirstVisibleEntry()"
        />
        <button
          v-if="searchText !== ''"
          type="button"
          class="ma-search-clear"
          v-on:click="searchText = ''"
          aria-label="Clear search"
        >
          <IconClose />
        </button>
        <div id="searchHint" v-else>
          <div id="searchHintBorder">/</div>
        </div>
      </div>
    </div>

    <!-- Workspace / Folder Filter Chips -->
    <div
      class="ma-folder-chips"
      v-if="(availableFolders.length > 0 || hasRecentEntries) && !style.isEditing"
    >
      <button
        type="button"
        class="ma-chip"
        :class="{ 'is-active': selectedFolder === 'ALL' }"
        v-on:click="selectedFolder = 'ALL'"
      >
        All
      </button>
      <button
        v-if="hasRecentEntries"
        type="button"
        class="ma-chip"
        :class="{ 'is-active': selectedFolder === 'RECENT' }"
        v-on:click="selectedFolder = 'RECENT'"
      >
        Recent
      </button>
      <button
        v-for="folder in availableFolders"
        :key="folder"
        type="button"
        class="ma-chip"
        :class="{ 'is-active': selectedFolder === folder }"
        v-on:click="selectedFolder = folder"
      >
        {{ folder }}
      </button>
    </div>

    <!-- Local-only notice strip when logged out with existing local entries -->
    <div
      class="ma-mode-strip"
      v-if="entries.length > 0 && !sync.isLoggedIn && !style.isEditing"
      v-on:click="openAccountSync()"
    >
      <span>Saved locally on this browser</span>
      <span class="ma-mode-cta">Enable Sync &rarr;</span>
    </div>

    <!-- Entries List -->
    <div
      class="ma-entries-list"
      v-dragula
      drake="entryDrake"
      v-on:keydown.down="focusNextEntry()"
      v-on:keydown.right="focusNextEntry()"
      v-on:keydown.up="focusLastEntry()"
      v-on:keydown.left="focusLastEntry()"
    >
      <EntryComponent
        v-for="entry in displayedEntries"
        :key="entry.hash"
        v-bind:filtered="!entry.pinned && !isMatchedEntry(entry)"
        v-bind:notSearched="!isSearchedEntry(entry) || !isFolderMatch(entry)"
        v-bind:entry="entry"
        v-bind:tabindex="getTabindex(entry)"
        v-on:used="refreshUsageStats()"
      />

      <!-- No Search / Folder Matches State -->
      <div
        class="ma-empty-state ma-no-matches"
        v-if="entries.length > 0 && !hasVisibleEntries && !style.isEditing && initComplete"
      >
        <p class="ma-empty-desc">
          <template v-if="searchText">
            No matching accounts for "<strong>{{ searchText }}</strong>".
          </template>
          <template v-else>
            No accounts match this filter.
          </template>
        </p>
        <button
          type="button"
          class="ma-btn ma-btn-sm ma-btn-secondary"
          v-on:click="clearSearchAndFilters()"
        >
          {{ i18n.show_all_entries || "Show all" }}
        </button>
      </div>

      <!-- Empty State -->
      <div class="no-entry ma-empty-state" v-if="entries.length === 0 && initComplete">
        <div class="ma-empty-badge">
          <IconKey />
        </div>
        <h3 class="ma-empty-title">{{ i18n.no_entires }}</h3>
        <p class="ma-empty-desc" v-if="sync.isLoggedIn">
          Signed in as <strong>{{ sync.user && sync.user.email }}</strong>. New codes are encrypted end-to-end and synced across your browsers.
        </p>
        <p class="ma-empty-desc" v-else>
          Codes added now are saved locally on this device only. Sign in to sync across browsers.
        </p>
        <div class="ma-empty-actions">
          <button type="button" class="ma-btn ma-btn-primary" v-on:click="openAddMethod()">
            {{ i18n.add_code }}
          </button>
          <button
            v-if="!sync.isLoggedIn"
            type="button"
            class="ma-btn ma-btn-secondary"
            v-on:click="openAccountSync()"
          >
            {{ i18n.sign_in }} to Sync
          </button>
        </div>
      </div>
    </div>
  </main>
</template>
<script lang="ts">
import Vue from "vue";
import { mapState, mapGetters } from "vuex";
import { OTPEntry } from "../../models/otp";
import { EntryStorage } from "../../models/storage";
import { getUsageStats } from "../../models/syncStorage";
import { openSettingsPage } from "../../utils";

import EntryComponent from "./EntryComponent.vue";
import IconKey from "../../../svg/key-solid.svg";
import IconSearch from "../../../svg/search.svg";
import IconClose from "../../../svg/x-circle.svg";

const computed: {
  filter: () => boolean;
  showSearch: () => boolean;
  initComplete: () => boolean;
  shouldFilter: () => boolean;
  entries: () => OTPEntry[];
  style: () => StyleState["style"];
} = {
  ...mapState("accounts", ["filter", "showSearch", "initComplete"]),
  ...mapState("style", ["style"]),
  ...mapGetters("accounts", ["shouldFilter", "entries"]),
};

export default Vue.extend({
  data: function () {
    return {
      searchText: "",
      selectedFolder: "ALL" as string,
      usageStats: {} as Record<string, number>,
    };
  },
  computed: {
    ...computed,
    sync(): SyncState {
      return this.$store.state.sync;
    },
    availableFolders(): string[] {
      const set = new Set<string>();
      for (const entry of this.entries) {
        const f = (entry.folder || "").trim();
        if (f) {
          set.add(f);
        }
      }
      return Array.from(set).sort((a, b) => a.localeCompare(b));
    },
    hasVisibleEntries(): boolean {
      return this.displayedEntries.some((entry) => this.isEntryVisible(entry));
    },
    hasRecentEntries(): boolean {
      const entries = this.entries;
      return entries.some((e) => (this.usageStats[e.hash] || 0) > 0);
    },
    displayedEntries(): OTPEntry[] {
      if (this.selectedFolder === "RECENT" && !this.style.isEditing) {
        return this.entries
          .slice()
          .sort(
            (a, b) =>
              (this.usageStats[b.hash] || 0) - (this.usageStats[a.hash] || 0)
          );
      }
      return this.entries;
    },
  },
  watch: {
    "style.isEditing"(editing: boolean) {
      if (editing && this.selectedFolder === "RECENT") {
        this.selectedFolder = "ALL";
      }
    },
    availableFolders(folders: string[]) {
      if (
        this.selectedFolder !== "ALL" &&
        this.selectedFolder !== "RECENT" &&
        !folders.includes(this.selectedFolder)
      ) {
        this.selectedFolder = "ALL";
      }
    },
    hasRecentEntries(hasRecent: boolean) {
      if (!hasRecent && this.selectedFolder === "RECENT") {
        this.selectedFolder = "ALL";
      }
    },
    "entries.length"() {
      void this.refreshUsageStats();
    },
  },
  methods: {
    async refreshUsageStats() {
      this.usageStats = await getUsageStats();
    },
    isFolderMatch(entry: OTPEntry) {
      if (this.style.isEditing || this.selectedFolder === "ALL") {
        return true;
      }
      if (this.selectedFolder === "RECENT") {
        return (this.usageStats[entry.hash] || 0) > 0;
      }
      return (entry.folder || "").trim() === this.selectedFolder;
    },
    openAddMethod() {
      this.$store.commit("style/showInfo");
      this.$store.commit("currentView/changeView", "AddMethodPage");
    },
    openAccountSync() {
      const params = new URLSearchParams(document.location.search.substring(1));
      const isSidePanel =
        Boolean(params.get("sidepanel")) ||
        document.body.classList.contains("is-sidepanel") ||
        window.location.pathname.endsWith("/sidepanel.html");
      openSettingsPage("account", { closePopup: !isSidePanel });
    },
    isMatchedEntry(entry: OTPEntry) {
      for (const hash of this.$store.getters["accounts/matchedEntries"]) {
        if (entry.hash === hash) {
          return true;
        }
      }
      return false;
    },
    isSearchedEntry(entry: OTPEntry) {
      if (this.searchText === "") {
        return true;
      }
      const q = this.searchText.toLowerCase();
      return (
        entry.issuer.toLowerCase().includes(q) ||
        entry.account.toLowerCase().includes(q) ||
        (entry.folder || "").toLowerCase().includes(q)
      );
    },
    clearFilter() {
      this.$store.dispatch("accounts/clearFilter");
    },
    clearSearchAndFilters() {
      this.searchText = "";
      this.selectedFolder = "ALL";
      this.$store.dispatch("accounts/clearFilter");
    },
    copyFirstVisibleEntry() {
      const first = document.querySelector(
        ".entry[tabindex='0']"
      ) as HTMLElement | null;
      first?.click();
    },
    isEntryVisible(entry: OTPEntry) {
      return (
        this.isSearchedEntry(entry) &&
        this.isFolderMatch(entry) &&
        (entry.pinned ||
          !this.shouldFilter ||
          !this.filter ||
          this.isMatchedEntry(entry))
      );
    },
    getTabindex(entry: OTPEntry) {
      const firstEntry = this.displayedEntries.find((item) =>
        this.isEntryVisible(item)
      );
      return entry === firstEntry ? 0 : -1;
    },
    findNextEntryIndex(reverse: boolean) {
      if (document.activeElement?.getAttribute("data-x-role") !== "entry") {
        return -1;
      }

      const activeIndex = Array.prototype.indexOf.call(
        document.querySelectorAll(".entry"),
        document.activeElement
      );
      if (activeIndex === -1) {
        return -1;
      }

      const _entries = reverse ? this.entries.slice().reverse() : this.entries;

      let nextIndex = _entries.findIndex(
        (entry, index) =>
          index >
            (reverse ? this.entries.length - 1 - activeIndex : activeIndex) &&
          this.isEntryVisible(entry)
      );

      if (nextIndex === -1) {
        nextIndex = _entries.findIndex((entry) => this.isEntryVisible(entry));
      }

      return nextIndex;
    },
    focusNextEntry() {
      const nextIndex = this.findNextEntryIndex(false);
      document
        .querySelector<HTMLLinkElement>(`.entry:nth-child(${nextIndex + 1})`)
        ?.focus();
    },
    focusLastEntry() {
      const lastIndex = this.entries.length - 1 - this.findNextEntryIndex(true);
      document
        .querySelector<HTMLLinkElement>(`.entry:nth-child(${lastIndex + 1})`)
        ?.focus();
    },
  },
  created() {
    void this.refreshUsageStats();
    this.$dragula.$service.options("entryDrake", {
      invalid: () =>
        !this.$store.state.style.style.isEditing ||
        this.selectedFolder === "RECENT",
    });

    this.$dragula.$service.eventBus.$on(
      "dropModel",
      async ({
        dragIndex,
        dropIndex,
      }: {
        dragIndex: number;
        dropIndex: number;
      }) => {
        this.$store.commit("accounts/moveCode", {
          from: dragIndex,
          to: dropIndex,
        });
        await EntryStorage.set(this.$store.state.accounts.entries);
        await this.$store.dispatch("accounts/refreshExports");
        void this.$store.dispatch("sync/autoSyncIfEnabled");
      }
    );
  },
  components: {
    EntryComponent,
    IconKey,
    IconSearch,
    IconClose,
  },
});
</script>
