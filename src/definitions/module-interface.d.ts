/* eslint-disable @typescript-eslint/ban-types */
interface Module {
  getModule(): Promise<VuexConstructor> | VuexConstructor;
}

interface VuexConstructor {
  state?: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    [key: string]: any;
  };
  mutations?: {
    [key: string]: Function;
  };
  actions?: {
    [key: string]:
      | Function
      | {
          root: boolean;
          handler: Function;
        };
  };
  getters?: {
    [key: string]: Function;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  modules?: Record<string, any>;
  plugins?: Array<Function>;
  strict?: boolean;
  devtools?: boolean;
}

interface MenuState {
  version: string;
  zoom: number;
  autolockEnabled: boolean;
  autolock: number;
  useAutofill: boolean;
  smartFilter: boolean;
  enableContextMenu: boolean;
  maskCodes: boolean;
  theme: string;
  exportDisabled: boolean;
  enforcePassword: boolean;
  enforceAutolock: number | boolean;
  feedbackURL?: string;
  passwordPolicy?: string;
  passwordPolicyHint?: string;
}

interface StyleState {
  style: {
    timeout: boolean;
    isEditing: boolean;
    slidein: boolean;
    slideout: boolean;
    fadein: boolean;
    fadeout: boolean;
    show: boolean;
    qrfadein: boolean;
    qrfadeout: boolean;
    notificationFadein: boolean;
    notificationFadeout: boolean;
    hotpDisabled: boolean;
  };
}

interface AccountsState {
  entries: OTPEntryInterface[];
  defaultEncryption: string;
  encryption: Map<string, EncryptionInterface>;
  OTPType: number;
  OTPAlgorithm: number;
  shouldShowPassphrase: boolean;
  sectorStart: boolean;
  sectorOffset: number;
  second: number;
  notification: string;
  filter: boolean;
  siteName: (string | null)[];
  showSearch: boolean;
  exportData: { [k: string]: OTPEntryInterface };
  exportEncData: { [k: string]: OTPEntryInterface | Key };
  keys: OldKey | Key[];
  wrongPassword: boolean;
  hasLocalRecoveryKey: boolean;
  initComplete: boolean;
}

interface NotificationState {
  message: Array<string>;
  confirmMessage: string;
  messageIdle: boolean;
  notification: string;
}

interface SyncUserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  kdfSalt: string;
  kdfIterations: number;
  vaultRevision: number;
  createdAt: number;
}

interface SyncState {
  provider: "google_drive";
  syncMode: "auto" | "manual";
  isLoggedIn: boolean;
  isLocked: boolean;
  sessionExpired: boolean;
  syncStatus:
    | "local"
    | "synced"
    | "syncing"
    | "offline"
    | "error"
    | "session_expired"
    | "locked";
  user: SyncUserProfile | null;
  webOAuthClientId: string;
  managedWebOAuthClientId: string;
  redirectUri: string;
  authMethod?: "getAuthToken" | "webAuthFlow";
  lastSyncAt: number;
  lastSyncRevision: number;
  pendingCount: number;
  hasRecoveryKey?: boolean;
  vaultHeaderDirty?: boolean;
  errorMessage: string;
  recoveryKitPayload?: unknown | null;
}

interface AdvisorState {
  insights: AdvisorInsightInterface[];
  ignoreList: string[];
}

interface PermissionsState {
  permissions: PermissionInterface[];
}
