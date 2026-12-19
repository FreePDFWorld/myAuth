// Vue
import Vue from "vue";
import Vuex from "vuex";
import { Vue2Dragula } from "vue2-dragula";

// Components
import Popup from "./components/Popup.vue";
import CommonComponents from "./components/common/index";

// Other
import { loadI18nMessages } from "./store/i18n";
import { Style } from "./store/Style";
import { Accounts } from "./store/Accounts";
import { Sync } from "./store/Sync";
import { CurrentView } from "./store/CurrentView";
import { Menu } from "./store/Menu";
import { Notification } from "./store/Notification";
import { Qr } from "./store/Qr";
import { Advisor } from "./store/Advisor";
import { syncTimeWithGoogle } from "./syncTime";
import { StorageLocation, UserSettings } from "./models/settings";

async function migrateLocalStorageToBrowserStorage() {
  if (localStorage.length > 0) {
    const location =
      (localStorage.storageLocation as StorageLocation) || StorageLocation.Local;
    await UserSettings.convertFromLocalStorage(localStorage, location);
    localStorage.clear();
  }
}

async function init() {
  await migrateLocalStorageToBrowserStorage();
  await UserSettings.updateItems();

  // Add globals
  Vue.prototype.i18n = await loadI18nMessages();

  // Load modules
  Vue.use(Vuex);
  Vue.use(Vue2Dragula);

  // Load common components globally
  for (const component of CommonComponents) {
    Vue.component(component.name, component.component);
  }

  // State
  const store = new Vuex.Store({
    modules: {
      accounts: await new Accounts().getModule(),
      advisor: await new Advisor().getModule(),
      sync: await new Sync().getModule(),
      currentView: new CurrentView().getModule(),
      menu: await new Menu().getModule(),
      notification: new Notification().getModule(),
      qr: new Qr().getModule(),
      style: new Style().getModule(),
    },
  });

  // Render
  const instance = new Vue({
    render: (h) => h(Popup),
    store,
    mounted() {
      this.$store.commit("accounts/updateCodes");
      setInterval(() => {
        this.$store.commit("accounts/updateCodes");
      }, 1000);
    },
  }).$mount("#authenticator");

  // Listen for background sync updates while popup is open
  if (chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.action === "vaultUpdated") {
        void (async () => {
          await instance.$store.dispatch("sync/refreshState");
          if (instance.$store.state.sync?.isLocked) {
            await instance.$store.dispatch("accounts/lockLocalVault");
            instance.$store.commit("style/showInfo", true);
            instance.$store.commit(
              "currentView/changeView",
              "EnterPasswordPage"
            );
          } else {
            await instance.$store.dispatch("accounts/updateEntries");
            instance.$store.commit("advisor/updateInsight");
          }
        })();
      } else if (message?.action === "vaultLocked") {
        void (async () => {
          await instance.$store.dispatch("sync/refreshState");
          await instance.$store.dispatch("accounts/lockLocalVault");
          instance.$store.commit("style/showInfo", true);
          instance.$store.commit("currentView/changeView", "EnterPasswordPage");
        })();
      }
    });
  }

  // Keep settings, sync, and vault state synchronized when edited from Settings webpage
  if (chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      if (changes.UserSettings) {
        void (async () => {
          await UserSettings.updateItems();
          instance.$store.commit("menu/syncFromStorage", UserSettings.items);
          instance.$store.commit("advisor/updateInsight");
        })();
      }
      if (
        changes.entries ||
        changes.myauth_account_session ||
        changes.myauth_sync_meta
      ) {
        void (async () => {
          await instance.$store.dispatch("sync/refreshState");
          await instance.$store.dispatch("accounts/updateEntries");
          instance.$store.commit("advisor/updateInsight");
        })();
      }
    });
  }

  // Prompt for password if needed
  if (instance.$store.state.accounts.shouldShowPassphrase) {
    if (instance.$store.state.accounts.defaultEncryption) {
      instance.$store.commit("currentView/changeView", "LoadingPage");
      await instance.$store.dispatch("accounts/updateEntries");
    } else {
      instance.$store.commit("style/showInfo", true);
      instance.$store.commit("currentView/changeView", "EnterPasswordPage");
    }
  } else {
    instance.$store.commit("accounts/initComplete");
    if (chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ action: "resetAutolock" }, () => {
        void chrome.runtime.lastError;
      });
    }
    if (instance.$store.state.sync.isLoggedIn && !instance.$store.state.sync.isLocked) {
      void instance.$store.dispatch("sync/autoSyncIfEnabled");
    }
  }

  // Auto focus on first entry
  document.querySelector<HTMLAnchorElement>("a.entry[tabindex='0']")?.focus();

  // Set document title
  try {
    document.title = instance.i18n.extName;
  } catch (e) {
    console.error(e);
  }

  // Warn if legacy password is set
  if (UserSettings.items.encodedPhrase) {
    instance.$store.commit(
      "notification/alert",
      instance.i18n.local_passphrase_warning
    );
  }

  // Open search if '/' is pressed, dismiss modals/sheets with 'Escape'
  document.addEventListener(
    "keyup",
    (e) => {
      if (e.key === "Escape") {
        const styleState = instance.$store.state.style?.style;
        const notifState = instance.$store.state.notification;
        if (styleState?.qrfadein) {
          instance.$store.commit("style/hideQr");
          return;
        }
        if (notifState?.confirmMessage) {
          window.dispatchEvent(new CustomEvent("confirm", { detail: false }));
          return;
        }
        if (notifState?.message?.length > 0) {
          instance.$store.commit("notification/closeAlert");
          return;
        }
        if (styleState?.fadein || styleState?.show) {
          instance.$store.commit("style/hideInfo");
          return;
        }
        if (styleState?.slidein) {
          instance.$store.commit("style/hideMenu");
          return;
        }
      }
      if (e.key === "/") {
        if (instance.$store.getters["style/isMenuShown"]) {
          return;
        }
        const activeTag = document.activeElement?.tagName;
        if (activeTag === "INPUT" || activeTag === "TEXTAREA") {
          return;
        }
        instance.$store.commit("accounts/stopFilter");
        instance.$store.commit("accounts/showSearch");
        const searchInput = document.getElementById("searchInput");
        searchInput?.focus();
      }
    },
    false
  );

  // Show search box if more than 6 entries
  if (
    instance.$store.state.accounts.entries.length >= 6 &&
    !(
      instance.$store.getters["accounts/shouldFilter"] &&
      instance.$store.state.accounts.filter
    )
  ) {
    instance.$store.commit("accounts/showSearch");
  }

  const query = new URLSearchParams(document.location.search.substring(1));
  if (
    query.get("sidepanel") ||
    window.location.pathname.endsWith("/sidepanel.html")
  ) {
    document.body.classList.add("is-sidepanel");
  }
  if (query.get("popup")) {
    const zoom = Number(UserSettings.items.zoom) / 100 || 1;
    const correctHeight = 540 * zoom;
    const correctWidth = 380 * zoom;
    if (
      window.innerHeight !== correctHeight ||
      window.innerWidth !== correctWidth
    ) {
      const adjustedHeight =
        correctHeight + (window.outerHeight - window.innerHeight);
      const adjustedWidth =
        correctWidth + (window.outerWidth - window.innerWidth);
      chrome.windows.update(chrome.windows.WINDOW_ID_CURRENT, {
        height: adjustedHeight,
        width: adjustedWidth,
      });
    }
  }

  chrome.permissions.contains(
    { origins: ["https://www.google.com/"] },
    (hasPermission) => {
      if (hasPermission) {
        syncTimeWithGoogle();
      }
    }
  );
}

void init();
