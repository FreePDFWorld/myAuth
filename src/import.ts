import Vue from "vue";
import ImportView from "./components/Import.vue";
import CommonComponents from "./components/common/index";
import { loadI18nMessages } from "./store/i18n";

import { Encryption } from "./models/encryption";
import {
  commitParsedImport,
  decryptBackupData,
  getEntryDataFromOTPAuthPerLine,
} from "./models/importService";
import { UserSettings } from "./models/settings";
import { EntryStorage } from "./models/storage";
import { getAccountSession, getActiveVaultKey } from "./models/syncStorage";

export {
  commitParsedImport,
  decryptBackupData,
  getEntryDataFromOTPAuthPerLine,
};

async function init() {
  await UserSettings.updateItems();
  Vue.prototype.i18n = await loadI18nMessages();
  Vue.prototype.$theme = UserSettings.items.theme || "normal";

  for (const component of CommonComponents) {
    Vue.component(component.name, component.component);
  }

  const { cachedPassphrase, cachedKeyId } = await chrome.storage.session.get();
  const encryption = new Encryption(cachedPassphrase, cachedKeyId);
  const entries = await EntryStorage.get();

  if (encryption.getEncryptionStatus()) {
    for (const entry of entries) {
      await entry.applyEncryption(encryption);
    }
  }

  const account = await getAccountSession();
  const vaultKey = account ? await getActiveVaultKey() : null;
  Vue.prototype.$vaultLocked = Boolean(account && (account.locked || !vaultKey));
  Vue.prototype.$entries = entries;
  Vue.prototype.$encryption = encryption;

  const instance = new Vue({
    render: (h) => h(ImportView),
  }).$mount("#import");

  try {
    document.title = instance.i18n.extName;
  } catch (e) {
    console.error(e);
  }
}

void init();
