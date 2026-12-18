# myAuth — Enterprise 2FA Extension & Zero-Trust Google Drive Sync

**myAuth** is an enterprise-ready Manifest V3 extension for **Google Chrome**, **Microsoft Edge**, **Brave**, **Opera**, **Vivaldi**, and other Chromium-based browsers. It generates and synchronizes two-factor authentication (TOTP, HOTP, Steam, Battle.net, Hex/HHex) codes with local-first privacy, zero-knowledge end-to-end encryption, and cross-platform Android/Desktop backup migration.

---

## Core Architecture & Features

### 1. Local-First by Default & Flexible Disconnect
- **Unauthenticated Mode (Local-Only)**: Adding OTPs without signing into Google stores secrets strictly inside `chrome.storage.local` on your device—nothing is uploaded remotely.
- **Sign-In Merge & Restore**: When you sign in with Google, existing local OTP entries are encrypted client-side and merged into your Google Drive vault while restoring remote accounts automatically across your Chrome, Edge, and Chromium browsers.
- **Flexible Disconnect (Keep Local or Wipe)**: Disconnecting Google Drive Sync revokes OAuth tokens and prompts you to choose between keeping local copies of your accounts on this browser or wiping all local OTP secrets, vault keys, and sync metadata.

### 2. Zero-Trust Google Drive Cloud Sync (Cross-Chromium)
- **Google Drive AppData Sync**: Stores a single E2EE vault blob (`myauth-vault-v1.json`) inside your private, hidden Google Drive Application Data folder (`drive.appdata`). Encrypted locally with a **Vault Encryption Passphrase** (`PBKDF2-SHA256` 310,000 iterations + `HKDF-SHA256` + `AES-256-GCM`) so neither Google nor any third party can read your seeds.
- **Cross-Browser Google OAuth**:
  - **Google Chrome**: Uses `chrome.identity.getAuthToken` natively with the extension's Chrome Extension OAuth Client ID.
  - **Microsoft Edge, Brave, Opera, Vivaldi & Chromium**: Automatically uses `chrome.identity.launchWebAuthFlow` with dynamic `chrome.identity.getRedirectURL()` (`https://<extension-id>.chromiumapp.org/`).
- **Auto / Manual Sync Toggle**: Switch between automatic background sync or explicit **Manual only** mode (`Pending Changes` counter + click `Sync now` when ready).
- **Printable Emergency Recovery Kit**: Export a standalone offline printable recovery sheet with your encrypted vault snapshot and account metadata.

### 3. Productivity & Browser Integration
- **Browser Side Panel (`chrome.sidePanel`)**: Dock myAuth persistently beside any web page via the header Side Panel icon across Chrome and Edge.
- **One-Click Inline 2FA Autofill**: Focusing OTP inputs triggers an unobtrusive `myAuth` fill badge directly on matching sites (via optional host permission grant).
- **Workspaces / Folders & Recently Used**: Organize accounts into folders (`Work`, `Personal`, `Finance`, `DevOps`, or custom names) and filter rapidly by folder, `Recent`, or `/` keyboard search (`Esc` closes overlays).
- **Expiring Next-Code Preview**: When a TOTP timer drops to `<= 5s`, click the **Next** pill to copy the upcoming period's code immediately without waiting.
- **Paste `otpauth://` URIs in Manual Add**: Pasting a full `otpauth://...` link into the Secret box auto-fills Issuer, Account, Folder, Type, Period, Digits, and Algorithm.
- **Material 3 Themes**: Light, Dark, and High Contrast accessibility themes.

### 4. Foolproof Cross-Platform & Android Backup Importer
myAuth auto-detects and validates backups before importing, with drag-and-drop file/QR upload and automatic duplicate skipping:

| Source App / Platform | Supported Formats | Notes |
| --- | --- | --- |
| **Google Authenticator (Android/iOS)** | `otpauth-migration://` QR images (batch) & pasted URIs | Full Protobuf wire decoder supporting long labels, UTF-8, SHA1/256/512, 6/8 digits, HOTP/TOTP |
| **Aegis Authenticator (Android)** | Plain JSON & **Password-Encrypted JSON** | Decrypts scrypt + AES-256-GCM slots locally in-browser; preserves Android groups as folders & Steam tokens |
| **2FAS Auth (Android/iOS)** | Plain `.2fas` JSON & **Password-Encrypted `.2fas`** | Decrypts `servicesEncrypted` (PBKDF2-SHA256 + AES-256-GCM); preserves group names as folders |
| **andOTP / Stratum (Android)** | Plain JSON array & `{ Authenticators }` JSON | Maps `tags[0]` / groups to folders and preserves Steam / HOTP / TOTP types |
| **FreeOTP / FreeOTP+ (Android)** | JSON backup (`tokens`) | Automatically decodes signed `int8` byte secret arrays into Base32 |
| **Proton Authenticator** | Plain JSON (`entries`) | Imports embedded `otpauth://` URIs and metadata |
| **Bitwarden / Vaultwarden** | Unencrypted JSON (`items`) & CSV | Preserves folders & extracts `login.totp` URIs or Base32 keys |
| **LastPass Authenticator** | JSON (`accounts`) | Preserves issuer, account, digits, and period |
| **Generic / 1Password CSV & URI Text** | `.csv`, `.txt` (`otpauth://` lines) | Quoted RFC 4180 CSV parser + batch URI validator |
| **myAuth Backups** | Full JSON (+ Folders), `otpauth://` `.txt`, Argon2/AES encrypted JSON | Native export & import |

See [docs/IMPORT_GUIDE.md](docs/IMPORT_GUIDE.md) for backup migration steps, [docs/PRIVACY_POLICY.md](docs/PRIVACY_POLICY.md) for the privacy policy, and [docs/CHROME_WEB_STORE_LISTING.md](docs/CHROME_WEB_STORE_LISTING.md) for Chrome Web Store submission copy and permission justifications.

---

## Development & Installation

### 1. Install Dependencies
```bash
npm install
```

### 2. Build for Chrome, Edge, or Both Chromium Targets
```bash
npm run build:chrome    # Production build into ./chrome (for Chrome / CWS)
npm run build:edge      # Production build into ./edge (for Edge / Brave / Opera / Vivaldi)
npm run build:chromium  # Production build into both ./chrome and ./edge
```
- **Chrome**: Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `./chrome`.
- **Microsoft Edge**: Open `edge://extensions`, enable **Developer mode**, click **Load unpacked**, and select `./edge`.
- **Brave / Opera / Vivaldi**: Enable **Developer mode** in extensions (`brave://extensions`, `opera://extensions`, `vivaldi://extensions`), click **Load unpacked**, and select `./edge` (or `./chrome`).

### 3. Google Cloud OAuth Setup
- **Chrome (`manifests/manifest-chrome.json`)**: Uses an OAuth 2.0 Client ID of type **Chrome Extension** under `oauth2.client_id`.
- **Edge, Brave, Opera, Vivaldi (`chrome.identity.launchWebAuthFlow`)**: Create an OAuth 2.0 Client ID of type **Web application** in the same Google Cloud Console project and add each browser's `Redirect URI` (`https://<extension-id>.chromiumapp.org/`, shown inside **Settings -> Google Drive Sync -> Edge & Chromium Web OAuth Setup**).

### 4. Enterprise Managed Storage Policy
Administrators can enforce policies via Chrome/Edge Managed Storage ([manifests/schema-chrome.json](manifests/schema-chrome.json)):
- `googleWebClientId` (Google Web OAuth Client ID for Edge / Brave / Chromium `launchWebAuthFlow`)
- `disableExport`, `enforcePassword`, `enforceAutolock`, `passwordPolicy`, `passwordPolicyHint`, `feedbackURL`

---

## Testing & Verification

```bash
npm run lint           # ESLint across TypeScript & JS
npm run test:unit      # Google Drive multi-browser sync (Chrome + Edge) + cross-platform importer tests
npm run build:chromium # Production Webpack + TypeScript + Sass + LICENSE bundles into ./chrome and ./edge
```

---

## License & Attribution

Licensed under the [MIT License](LICENSE). See [NOTICE](NOTICE) for third-party notices and upstream Authenticator Extension attribution.
