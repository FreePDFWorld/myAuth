import { EntryStorage, ManagedStorage } from "../models/storage";
import { InsightLevel, AdvisorInsight } from "../models/advisor";
import { UserSettings } from "../models/settings";
import { getAccountSession } from "../models/syncStorage";

const insightsData: AdvisorInsightInterface[] = [
  {
    id: "passwordNotSet",
    level: InsightLevel.danger,
    description: chrome.i18n.getMessage("advisor_insight_password_not_set"),
    validation: async () => {
      const account = await getAccountSession();
      if (account) {
        return false;
      }
      const hasEncryptedEntry = await EntryStorage.hasEncryptionKey();
      return !hasEncryptedEntry;
    },
  },
  {
    id: "accountSyncNotEnabled",
    level: InsightLevel.info,
    description: chrome.i18n.getMessage(
      "advisor_insight_account_sync_not_enabled"
    ),
    validation: async () => {
      const account = await getAccountSession();
      return !account;
    },
  },
  {
    id: "autoLockNotSet",
    level: InsightLevel.warning,
    description: chrome.i18n.getMessage("advisor_insight_auto_lock_not_set"),
    validation: async () => {
      await UserSettings.updateItems();
      const enforcedAutolock = Number(
        await ManagedStorage.get("enforceAutolock", false)
      );
      if (enforcedAutolock > 0) {
        return false;
      }
      const hasEncryptedEntry = await EntryStorage.hasEncryptionKey();
      const account = await getAccountSession();
      return (
        (hasEncryptedEntry || Boolean(account)) &&
        UserSettings.items.autolockEnabled !== true
      );
    },
  },
  {
    id: "autoFillNotEnabled",
    level: InsightLevel.info,
    description: chrome.i18n.getMessage(
      "advisor_insight_auto_fill_not_enabled"
    ),
    validation: async () => {
      await UserSettings.updateItems();
      return UserSettings.items.autofill !== true;
    },
  },
  {
    id: "smartFilterNotEnabled",
    level: InsightLevel.info,
    description: chrome.i18n.getMessage(
      "advisor_insight_smart_filter_not_enabled"
    ),
    validation: async () => {
      await UserSettings.updateItems();
      return UserSettings.items.smartFilter === false;
    },
  },
  {
    id: "duplicateSecrets",
    level: InsightLevel.warning,
    description:
      chrome.i18n.getMessage("advisor_insight_duplicate_secrets") ||
      "Duplicate OTP secrets found. Review duplicate entries in your list to keep your vault clean.",
    validation: async () => {
      const entries = await EntryStorage.get();
      const seen = new Set<string>();
      for (const e of entries) {
        if (!e.secret) continue;
        const normalized = e.secret.replace(/[\s=-]+/g, "").toUpperCase();
        if (seen.has(normalized)) {
          return true;
        }
        seen.add(normalized);
      }
      return false;
    },
  },
];

export class Advisor implements Module {
  async getModule() {
    await UserSettings.updateItems();
    return {
      state: {
        insights: await this.getInsights(),
        ignoreList: UserSettings.items.advisorIgnoreList || [],
      },
      mutations: {
        dismissInsight: async (state: AdvisorState, insightId: string) => {
          state.ignoreList.push(insightId);
          UserSettings.items.advisorIgnoreList = state.ignoreList;
          await UserSettings.commitItems();

          state.insights = await this.getInsights();
        },
        clearIgnoreList: async (state: AdvisorState) => {
          state.ignoreList = [];
          UserSettings.items.advisorIgnoreList = undefined;
          await UserSettings.commitItems();

          state.insights = await this.getInsights();
        },
        updateInsight: async (state: AdvisorState) => {
          state.insights = await this.getInsights();
          state.ignoreList =
            typeof UserSettings.items.advisorIgnoreList === "string"
              ? JSON.parse(UserSettings.items.advisorIgnoreList || "[]")
              : UserSettings.items.advisorIgnoreList || [];
        },
      },
      namespaced: true,
    };
  }

  private async getInsights() {
    await UserSettings.updateItems();
    const advisorIgnoreList: string[] =
      typeof UserSettings.items.advisorIgnoreList === "string"
        ? JSON.parse(UserSettings.items.advisorIgnoreList || "[]")
        : UserSettings.items.advisorIgnoreList || [];

    const filteredInsightsData: AdvisorInsightInterface[] = [];

    for (const insightData of insightsData) {
      if (advisorIgnoreList.includes(insightData.id)) {
        continue;
      }

      const validation = await insightData.validation();

      if (validation) {
        filteredInsightsData.push(insightData);
      }
    }

    return filteredInsightsData.map(
      (insightData) => new AdvisorInsight(insightData)
    );
  }
}
