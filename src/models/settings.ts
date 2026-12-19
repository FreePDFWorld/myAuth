export enum StorageLocation {
  Sync = "sync",
  Local = "local",
}

export interface UserSettingsData {
  // local settings
  lastRemindingBackupTime?: number;
  offset?: number;
  storageLocation?: StorageLocation;
  googleWebClientId?: string;
  syncMode?: "auto" | "manual";
  migratedLegacySync?: boolean;

  // preferences
  advisorIgnoreList?: string[];
  autofill?: boolean;
  autolockEnabled?: boolean;
  autolock?: number;
  enableContextMenu?: boolean;
  encodedPhrase?: string;
  maskCodes?: boolean;
  smartFilter?: boolean;
  theme?: string;
  zoom?: number;
}

export class UserSettings {
  static items: UserSettingsData = {};

  static async updateItems() {
    UserSettings.items = await UserSettings.getAllItems();
  }

  static async convertFromLocalStorage(
    data: Storage,
    location: StorageLocation
  ) {
    const settings: UserSettingsData = {};

    for (const key in data) {
      if (isBooleanOption(key)) {
        settings[key] = data[key] === "true";
      } else if (isNumberOption(key)) {
        settings[key] = Number(data[key]);
      } else if (isJSONOption(key)) {
        settings[key] = JSON.parse(data[key]);
      } else {
        settings[key as keyof UserSettingsData] = data[key];
      }
    }

    settings.storageLocation = location;
    UserSettings.items = settings;
    await UserSettings.commitItems();
  }

  static async commitItems() {
    UserSettings.items.storageLocation = StorageLocation.Local;
    await chrome.storage.local.set({
      UserSettings: JSON.parse(JSON.stringify(UserSettings.items)),
    });
    await UserSettings.updateItems();
  }

  static async removeItem(key: keyof UserSettingsData) {
    const storageData = await UserSettings.getStorageData();
    delete storageData[key];
    UserSettings.items = storageData;
    await UserSettings.commitItems();
  }

  private static async getStorageData(): Promise<UserSettingsData> {
    const storageData: UserSettingsData =
      (await chrome.storage.local.get("UserSettings"))?.UserSettings || {};
    return storageData;
  }

  private static async getAllItems(): Promise<UserSettingsData> {
    const localSettings = await UserSettings.getStorageData();
    if (!localSettings.migratedLegacySync && chrome.storage.sync) {
      try {
        const syncSettings =
          (await chrome.storage.sync.get("UserSettings"))?.UserSettings || {};
        if (Object.keys(syncSettings).length > 0) {
          return { ...syncSettings, ...localSettings };
        }
      } catch {
        // Ignore if sync storage is unavailable in test mocks
      }
    }
    return localSettings;
  }
}

type BooleanOption =
  | "autofill"
  | "autolockEnabled"
  | "enableContextMenu"
  | "maskCodes"
  | "smartFilter";
type NumberOption = "autolock" | "lastRemindingBackupTime" | "offset" | "zoom";
type JSONOption = "advisorIgnoreList";

function isBooleanOption(key: string): key is BooleanOption {
  return [
    "autofill",
    "autolockEnabled",
    "enableContextMenu",
    "maskCodes",
    "smartFilter",
  ].includes(key);
}

function isNumberOption(key: string): key is NumberOption {
  return ["autolock", "lastRemindingBackupTime", "offset", "zoom"].includes(
    key
  );
}

function isJSONOption(key: string): key is JSONOption {
  return ["advisorIgnoreList"].includes(key);
}
