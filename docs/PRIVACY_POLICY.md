# Privacy Policy for myAuth

**Effective Date:** November 27, 2026  
**Project Repository:** https://github.com/FreePDFWorld/myAuth-Authenticator

myAuth is an open-source, local-first two-factor authentication (2FA) browser extension. We do not operate tracking servers, collect telemetry, display advertisements, or sell user data.

---

## 1. Local-First Data Storage
- When you use myAuth **without signing into Google**, all OTP secrets, labels, folders, and preferences are stored strictly inside your browser's local extension storage (`chrome.storage.local` / `chrome.storage.session`).
- Secrets never leave your device in plaintext, and no external API requests are made during local OTP generation, QR image import, or encrypted backup decryption (such as Aegis or 2FAS files).

## 2. Optional Google Drive Zero-Trust Cloud Sync
- If you choose to enable **Google Drive Sync**, myAuth uses Chrome/Chromium Identity APIs (`chrome.identity`) with the narrowest scopes required:
  - `https://www.googleapis.com/auth/drive.appdata` — access strictly limited to myAuth's hidden application data folder (`myauth-vault-v1.json`) in your personal Google Drive; myAuth cannot read or list your other Drive files.
  - `https://www.googleapis.com/auth/userinfo.email` and `userinfo.profile` — used solely to display your connected Google account inside the extension UI.
- **Zero-Knowledge Encryption**: Before uploading to `drive.appdata`, every OTP secret and metadata payload is encrypted client-side on your device using **AES-256-GCM** with a key derived from your **Vault Encryption Passphrase** via **PBKDF2-SHA256 (310,000 iterations)** and **HKDF-SHA256**. Neither Google nor myAuth can decrypt your vault without your passphrase.
- **Disconnect & Local Choice**: Clicking **Disconnect Google Drive Sync** revokes the active Google OAuth token and lets you choose whether to keep local copies of your OTP accounts on your browser or wipe all local secrets, vault keys, sync metadata, and usage stats.

## 3. Google API Services User Data Policy (Limited Use Disclosure)
myAuth's use and transfer to any other app of information received from Google APIs strictly adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-data-user-data-policy), including the **Limited Use** requirements:
- Google user data is used solely to synchronize your user-initiated encrypted OTP vault across your own browsers via your personal Google Drive AppData folder.
- Data is never sold, rented, shared with advertisers or data brokers, or used for profiling or machine learning.

## 4. Browser Permissions Used
- **`storage`**: Persists local/encrypted OTP vault data and user preferences.
- **`activeTab` / optional `<all_urls>`**: Captures only the user-selected screen region during **Scan QR Code** (and matches the active domain to show relevant 2FA codes); screenshot data is processed locally in memory and never transmitted anywhere.
- **`scripting`**: Injects the temporary QR selection overlay or user-enabled inline 2FA autofill badge.
- **`sidePanel`**: Docks myAuth inside the browser's persistent Side Panel.
- **`alarms`**: Triggers periodic background sync checks (when signed in) and auto-lock timeouts.
- **`identity` + `https://www.googleapis.com/*`, `https://oauth2.googleapis.com/*`**: Authenticates your Google account and communicates directly with Google Drive AppData / OAuth endpoints when sync is enabled.
- **Optional Permissions (`clipboardWrite`, `contextMenus`, `https://www.google.com/`, `http://*/*` / `https://*/*`)**: Granted only when enabled for clipboard copying, right-click menu access, optional clock-skew synchronization, or inline 2FA autofill badges.

## 5. Remotely Hosted Code
myAuth does **not** load or execute any remotely hosted JavaScript or WebAssembly. All cryptography, QR decoders, backup importers, and UI assets are bundled locally within the extension package.

## 6. Contact & Support
For privacy questions or security reports, open an issue or review the source code at https://github.com/FreePDFWorld/myAuth-Authenticator.
