# Migrating Backups into myAuth (Android, iOS & Desktop)

Open **Settings -> Import & Export -> Import Backup** inside myAuth (or open `view/import.html`) and drag-and-drop your exported file, QR screenshot(s), or pasted text. Duplicate accounts already present in your vault are skipped automatically by default.

## Supported Android & Mobile Authenticators

### Google Authenticator (Android / iOS)
1. In Google Authenticator, tap the menu -> **Transfer accounts** -> **Export accounts**.
2. Save screenshots of the displayed QR code(s) (multiple batch QRs are supported).
3. Open myAuth **Import QR Image Backup** and select or drag-and-drop all QR screenshots together.
   - You can also paste decoded `otpauth-migration://offline?data=...` links under **Import Text / URLs**.

### Aegis Authenticator (Android)
1. In Aegis, go to **Settings -> Backups / Import & Export -> Export Vault**.
2. Export either **Plain JSON** or **Encrypted JSON** (with your Aegis password).
3. Drop the exported `.json` file into myAuth **Import Backup File**.
   - Encrypted Aegis backups prompt for your Aegis backup password locally in-browser and preserve your Android groups as **myAuth Folders**.

### 2FAS Auth (Android / iOS)
1. Open **Settings -> 2FAS Backup -> Export to file**.
2. Drop the `.2fas` file (plain or password-protected) into **Import Backup File**.
   - Password-protected `.2fas` files prompt for your backup password and preserve your 2FAS groups as **myAuth Folders**.

### andOTP / Stratum (Android)
1. In andOTP, export **Plaintext JSON** (Note: binary `.json.aes` containers cannot be unpacked directly in Chromium—choose Plaintext JSON or decrypt first with `andotp-decrypt`). In Stratum, export plain JSON.
2. Drop the `.json` file into **Import Backup File**; tags/groups map into myAuth Folders automatically.

### FreeOTP / FreeOTP+ (Android)
1. Export JSON tokens (`tokens` array) from FreeOTP+.
2. Drop the `.json` file into **Import Backup File**; signed byte secrets are converted to Base32 automatically.

## Desktop & Password Managers

- **Proton Authenticator**: Export unencrypted JSON (PGP-armored backups should be decrypted before import).
- **Bitwarden / Vaultwarden**: Export **Unencrypted JSON** or **CSV** (encrypted Bitwarden JSON cannot be unlocked offline).
- **LastPass Authenticator**: Export JSON backup (`accounts`).
- **1Password / Generic CSV / `otpauth://` lists**: Upload `.csv` or `.txt` files or paste lines into **Import Text / URLs**.
