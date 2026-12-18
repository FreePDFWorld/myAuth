# Chrome Web Store Submission & Listing Guide

Use this ready-to-paste metadata when publishing **myAuth** (`release/myAuth-chrome-v1.0.0.zip`) in the Chrome Web Store Developer Dashboard so all fields align cleanly with Chrome Web Store Developer Program Policies.

---

## 1. Store Listing Tab

### Extension Name
`myAuth`

### Summary / Manifest Description (`extDesc`, 125 / 132 characters)
`Two-factor authenticator (2FA) with local-first privacy, QR scanning, Android backup import, and encrypted Google Drive sync.`

### Category
`Productivity` *(or `Privacy & Security`)*

### Official Homepage & Support URL
- **Homepage URL:** `https://github.com/FreePDFWorld/myAuth-Authenticator`
- **Support URL:** `https://github.com/FreePDFWorld/myAuth-Authenticator/issues`
- **Privacy Policy URL:** `https://github.com/FreePDFWorld/myAuth-Authenticator/blob/main/docs/PRIVACY_POLICY.md` *(or your hosted Privacy Policy page containing `docs/PRIVACY_POLICY.md`)*

### Store Description
```text
myAuth generates and manages your 2-Step Verification (2FA) codes right in your browser with local-first storage, zero-knowledge encryption, and optional encrypted sync through your own Google Drive.

CORE AUTHENTICATION FEATURES
• Supports TOTP, HOTP, Steam Guard, Battle.net, Hex, and HHex tokens (SHA-1, SHA-256, SHA-512, 6 or 8 digits, custom periods)
• Persistent Chrome & Edge Side Panel view alongside Popup and standalone window modes
• Organize codes cleanly into custom Workspaces / Folders (Work, Personal, Finance, DevOps) plus Recently Used filtering and instant `/` keyboard search
• Expiring Next-Code preview pill when a TOTP timer drops to <= 5 seconds
• Quick Scan QR Code screen capture overlay on any active tab, plus drag-and-drop QR image upload and `otpauth://` URI paste support
• Built-in Security Advisor (weak/unencrypted vault alerts, duplicate secret detector, clock skew sync)
• Light, Dark, and High Contrast themes

ZERO-TRUST PRIVACY & GOOGLE DRIVE APPDATA SYNC
• Local-First by Default: Use myAuth offline without signing in — nothing is uploaded until you connect Google Drive
• Client-Side Encryption: When signed in, every OTP entry is encrypted on your device using PBKDF2-SHA256 (310,000 rounds) + HKDF-SHA256 + AES-256-GCM before syncing into your private, hidden Google Drive AppData folder
• Auto / Manual Sync Mode + Pending Changes counter
• Printable Emergency Recovery Kit (offline snapshot with KDF metadata)
• Flexible Disconnect: Disconnecting Google Drive revokes your OAuth token and lets you choose between keeping local copies or wiping all local OTP secrets and keys

MIGRATE BACKUPS FROM ANDROID, IOS & DESKTOP
• Google Authenticator batch QR exports (`otpauth-migration://`)
• Aegis Authenticator (plain JSON & password-encrypted scrypt/AES-256-GCM JSON)
• 2FAS Auth (plain `.2fas` & password-encrypted PBKDF2/AES-256-GCM `.2fas`)
• andOTP, Stratum, FreeOTP / FreeOTP+, Proton Authenticator, Bitwarden / Vaultwarden, LastPass Authenticator, 1Password / generic CSV, and universal `otpauth://` `.txt` lists
```

---

## 2. Privacy Practices Tab (CWS Compliance Answers)

### Single Purpose Statement
`Generate two-factor authentication (2FA / TOTP / HOTP) codes and optionally synchronize the user's client-side encrypted 2FA vault in their private Google Drive AppData folder.`

### Are you using remote code?
**No** — All scripts, UI, QR decoders, Argon2/WebCrypto logic, and backup importers are bundled inside the extension package (`connect-src` allows only Google OAuth/Drive APIs and optional Google clock sync).

### Permission Justifications
- **`activeTab`**: Reads the current tab's domain when the popup opens to suggest matching OTP accounts (`Smart Filter`) and captures the visible tab screenshot only when the user invokes **Scan QR Code**.
- **`alarms`**: Drives two background timers: vault auto-lock after the user's configured idle period and periodic background vault synchronization when Google Drive Sync is set to **Auto**.
- **`identity`**: Obtains a user-authorized OAuth 2.0 access token via `chrome.identity` only when the user explicitly clicks **Sign in with Google & Sync**.
- **`scripting`**: Injects the QR selection overlay (`dist/content.js` and `css/content.css`) when scanning a QR code on the active tab, and injects the inline autofill helper only when the user enables inline 2FA autofill and grants host permission.
- **`sidePanel`**: Allows users to dock the authenticator inside Chrome/Edge's persistent Side Panel via `view/sidepanel.html`.
- **`storage`**: Stores the user's local or encrypted OTP entries, preferences, and active session key locally inside `chrome.storage.local` and `chrome.storage.session`.
- **Host permissions (`https://www.googleapis.com/*`, `https://oauth2.googleapis.com/*`)**: Required exclusively to read/write `myauth-vault-v1.json` in the user's private Google Drive `appDataFolder`, fetch user profile display metadata, and revoke OAuth tokens upon sign-out.
- **Optional permissions (`<all_urls>`, `http://*/*`, `https://*/*`, `https://www.google.com/`, `clipboardWrite`, `contextMenus`)**: Never requested at install time; only requested on user gesture if the user triggers Side Panel cross-tab QR scanning (`<all_urls>`), enables inline 2FA autofill (`http://*/*`, `https://*/*`), syncs clock drift (`google.com`), copies codes (`clipboardWrite`), or enables context menu opening (`contextMenus`).

### Data Usage Certifications
- **Authentication information** (OTP seeds, encrypted vault passphrase verification): Check **Yes** -> Collected/processed strictly on-device to provide the extension's single purpose (never sold, never shared with third parties; encrypted client-side before optional upload to the user's own Google Drive AppData).
- **Personally identifiable information** (Google email / name when signed in): Check **Yes** -> Used strictly to display the signed-in account inside Settings / Recovery Kit (never sold, transferred, or used for advertising).
- Certify all three Limited Use policy checkboxes cleanly.

---

## 3. Notes for Chrome Web Store Reviewer
```text
1. Offline / Local-First Testing: Click "+" -> Manual Entry (or Import Backup under Settings -> Import & Export) to add/import OTP codes without signing in. Everything works offline.
2. QR Scanner: Open any webpage displaying a 2FA QR code and click the Scan QR icon (top header or Add Account -> Scan QR Code), then drag a box around the QR code.
3. Side Panel: Click the Side Panel icon in the extension header to dock myAuth beside any webpage.
4. Google Drive Sync (Optional): Click "Local" badge (top-left) -> enter an 8+ character Vault Encryption Passphrase -> "Sign in with Google & Sync". Secrets are encrypted client-side with AES-256-GCM before upload to the hidden drive.appdata folder.
```
