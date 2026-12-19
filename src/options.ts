import Vue from "vue";
import Vuex from "vuex";

import OptionsView from "./components/Options.vue";
import CommonComponents from "./components/common/index";

import { loadI18nMessages } from "./store/i18n";
import { Accounts } from "./store/Accounts";
import { Advisor } from "./store/Advisor";
import { Sync } from "./store/Sync";
import { CurrentView } from "./store/CurrentView";
import { Menu } from "./store/Menu";
import { Notification } from "./store/Notification";
import { Permissions } from "./store/Permissions";
import { Qr } from "./store/Qr";
import { Style } from "./store/Style";
import { UserSettings } from "./models/settings";

async function init() {
  await UserSettings.updateItems();

  Vue.prototype.i18n = await loadI18nMessages();
  Vue.use(Vuex);

  for (const component of CommonComponents) {
    Vue.component(component.name, component.component);
  }

  const store = new Vuex.Store({
    modules: {
      accounts: await new Accounts().getModule(),
      advisor: await new Advisor().getModule(),
      sync: await new Sync().getModule(),
      currentView: new CurrentView().getModule(),
      menu: await new Menu().getModule(),
      notification: new Notification().getModule(),
      permissions: await new Permissions().getModule(),
      qr: new Qr().getModule(),
      style: new Style().getModule(),
    },
  });

  const instance = new Vue({
    render: (h) => h(OptionsView),
    store,
  }).$mount("#options");

  if (chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.action === "vaultUpdated") {
        void (async () => {
          await instance.$store.dispatch("sync/refreshState");
          if (instance.$store.state.sync?.isLocked) {
            instance.$store.commit("sync/setRecoveryKit", null);
            await instance.$store.dispatch("accounts/lockLocalVault");
          } else {
            await instance.$store.dispatch("accounts/updateEntries");
          }
          instance.$store.commit("advisor/updateInsight");
        })();
      } else if (message?.action === "vaultLocked") {
        void (async () => {
          instance.$store.commit("sync/setRecoveryKit", null);
          await instance.$store.dispatch("sync/refreshState");
          await instance.$store.dispatch("accounts/lockLocalVault");
          instance.$store.commit("advisor/updateInsight");
        })();
      }
    });
  }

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

  if (
    instance.$store.state.accounts.shouldShowPassphrase &&
    instance.$store.state.accounts.defaultEncryption
  ) {
    await instance.$store.dispatch("accounts/updateEntries");
  }
  instance.$store.commit("accounts/initComplete");

  try {
    document.title = `${instance.i18n.extName || "myAuth Authenticator"} — ${instance.i18n.settings || "Settings"}`;
  } catch (e) {
    console.error(e);
  }
}

void init();
