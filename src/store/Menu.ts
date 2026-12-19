import { UserSettings, UserSettingsData } from "../models/settings";
import { ManagedStorage } from "../models/storage";
import { isOptionsPageContext } from "../utils";

const ALLOWED_THEMES = new Set(["normal", "dark", "accessibility"]);

function sanitizeAutolockMinutes(minutes: number): number {
  const numeric = Math.floor(Number(minutes) || 0);
  return numeric >= 1 ? numeric : 30;
}

export class Menu implements Module {
  async getModule() {
    await UserSettings.updateItems();

    const storedTheme = UserSettings.items.theme || "normal";
    const theme = ALLOWED_THEMES.has(storedTheme) ? storedTheme : "normal";
    const enforceAutolock = await ManagedStorage.get("enforceAutolock", false);
    const enforcedMinutes = Number(enforceAutolock);
    const autolockEnabled =
      enforcedMinutes > 0
        ? true
        : UserSettings.items.autolockEnabled === true;
    const autolock =
      enforcedMinutes > 0
        ? enforcedMinutes
        : UserSettings.items.autolock !== undefined &&
            Number(UserSettings.items.autolock) > 0
          ? Number(UserSettings.items.autolock)
          : 30;

    const menuState = {
      state: {
        version: chrome.runtime.getManifest()?.version || "0.0.0",
        zoom: Number(UserSettings.items.zoom) || 100,
        useAutofill: UserSettings.items.autofill === true,
        smartFilter: UserSettings.items.smartFilter === true,
        enableContextMenu: UserSettings.items.enableContextMenu === true,
        maskCodes: UserSettings.items.maskCodes === true,
        theme,
        autolockEnabled,
        autolock,
        exportDisabled: await ManagedStorage.get("disableExport", false),
        enforcePassword: await ManagedStorage.get("enforcePassword", false),
        enforceAutolock,
        feedbackURL: await ManagedStorage.get<string>("feedbackURL"),
        passwordPolicy: await ManagedStorage.get<string>("passwordPolicy"),
        passwordPolicyHint: await ManagedStorage.get<string>(
          "passwordPolicyHint"
        ),
      },
      mutations: {
        setZoom: (state: MenuState, zoom: number) => {
          state.zoom = zoom;
          UserSettings.items.zoom = zoom;
          void UserSettings.commitItems();
          this.resize(zoom);
        },
        setAutofill(state: MenuState, useAutofill: boolean) {
          state.useAutofill = useAutofill;
          UserSettings.items.autofill = useAutofill;
          void UserSettings.commitItems();
        },
        setSmartFilter(state: MenuState, smartFilter: boolean) {
          state.smartFilter = smartFilter;
          UserSettings.items.smartFilter = smartFilter;
          void UserSettings.commitItems();
        },
        setEnableContextMenu(state: MenuState, enableContextMenu: boolean) {
          state.enableContextMenu = enableContextMenu;
          UserSettings.items.enableContextMenu = enableContextMenu;
          void UserSettings.commitItems();
        },
        setMaskCodes(state: MenuState, maskCodes: boolean) {
          state.maskCodes = maskCodes;
          UserSettings.items.maskCodes = maskCodes;
          void UserSettings.commitItems();
        },
        setTheme(state: MenuState, theme: string) {
          const nextTheme = ALLOWED_THEMES.has(theme) ? theme : "normal";
          state.theme = nextTheme;
          UserSettings.items.theme = nextTheme;
          void UserSettings.commitItems();
        },
        setAutolockEnabled(state: MenuState, enabled: boolean) {
          state.autolockEnabled = enabled;
          UserSettings.items.autolockEnabled = enabled;
          if (enabled && (!state.autolock || state.autolock < 1)) {
            state.autolock = 30;
            UserSettings.items.autolock = 30;
          }
          void UserSettings.commitItems();
        },
        setAutolock(state: MenuState, autolock: number) {
          const sanitized = sanitizeAutolockMinutes(autolock);
          state.autolock = sanitized;
          UserSettings.items.autolock = sanitized;
          void UserSettings.commitItems();
        },
        syncFromStorage: (state: MenuState, settings: UserSettingsData) => {
          const nextZoom = Number(settings.zoom) || 100;
          state.zoom = nextZoom;
          this.resize(nextZoom);
          state.useAutofill = settings.autofill === true;
          state.smartFilter = settings.smartFilter === true;
          state.enableContextMenu = settings.enableContextMenu === true;
          state.maskCodes = settings.maskCodes === true;
          const nextTheme = settings.theme || "normal";
          state.theme = ALLOWED_THEMES.has(nextTheme) ? nextTheme : "normal";
          const enforced = Number(state.enforceAutolock);
          state.autolockEnabled =
            enforced > 0 ? true : settings.autolockEnabled === true;
          state.autolock =
            enforced > 0
              ? enforced
              : settings.autolock !== undefined && Number(settings.autolock) > 0
                ? Number(settings.autolock)
                : 30;
        },
      },
      namespaced: true,
    };

    this.resize(menuState.state.zoom);

    return menuState;
  }

  private resize(zoom: number) {
    if (
      typeof document === "undefined" ||
      isOptionsPageContext() ||
      document.body?.classList.contains("is-sidepanel") ||
      (typeof window !== "undefined" &&
        window.location?.pathname?.endsWith("/sidepanel.html"))
    ) {
      return;
    }
    if (zoom !== 100) {
      document.body.style.marginBottom = 540 * (zoom / 100 - 1) + "px";
      document.body.style.marginRight = 380 * (zoom / 100 - 1) + "px";
      document.body.style.transform = "scale(" + zoom / 100 + ")";
    } else {
      document.body.style.marginBottom = "";
      document.body.style.marginRight = "";
      document.body.style.transform = "";
    }
  }
}
