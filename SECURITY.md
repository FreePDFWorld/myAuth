# myAuth Security Policy & Cryptographic Model

## Encryption & Zero-Knowledge Architecture

- **Local-Only Isolation**: When signed out, OTP secrets remain exclusively in browser storage (`chrome.storage.local`) and never leave the browser.
- **Client-Side Key Derivation**:
  - **Google Drive Sync**: Your Vault Encryption Passphrase is stretched client-side with **PBKDF2-HMAC-SHA256 (310,000 iterations)** and **HKDF-SHA256** to derive the 256-bit `AES-GCM` vault encryption key. Only encrypted ciphertext, random 96-bit per-item IVs, and non-secret KDF parameters are stored in Google Drive's private `appDataFolder`.
- **Cross-Browser Authentication**: Chrome uses `chrome.identity.getAuthToken`, while Microsoft Edge, Brave, Opera, Vivaldi, and Chromium browsers use `chrome.identity.launchWebAuthFlow` with random OAuth `state` verification and exact extension-scoped `chromiumapp.org` redirect URIs.
- **Sign-Out Erasure Guarantee**: Signing out revokes Google OAuth tokens and deletes all OTP entries, vault keys, sync metadata, and usage stats from local storage.
- **Offline Backup Decryption**: Encrypted Aegis (scrypt + AES-256-GCM), encrypted 2FAS (PBKDF2-SHA256 + AES-256-GCM), and legacy encrypted backups are decrypted strictly inside extension memory with zero third-party API calls.

## Network & Extension Permissions

- `sidePanel`, `storage`, `activeTab`, `alarms`, `scripting`, `identity`: core extension UI, storage, alarms, and Google Identity OAuth across Chromium browsers.
- `clipboardWrite`, `contextMenus`, optional host origins (`https://*/*`, `http://*/*`, `<all_urls>`): requested only when corresponding user features (copy, context menu, inline 2FA autofill, Side Panel QR capture) are invoked or enabled.

## Reporting a Vulnerability

If you discover a security vulnerability in myAuth, please avoid posting raw exploit details or private credentials in public issues. Submit a private report to your repository administrator or project maintainer with reproduction steps, affected version, and impact assessment.
