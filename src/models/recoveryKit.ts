import { AccountSessionData } from "./syncStorage";

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildRecoveryKitHtml(params: {
  account: AccountSessionData;
  entryCount: number;
  encryptedSnapshotJson: string;
}): string {
  const { account, entryCount, encryptedSnapshotJson } = params;
  const created = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const providerLabel = "Google Drive (Private AppData Folder)";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>myAuth Emergency Recovery Kit</title>
  <style>
    body {
      font-family: "Google Sans", "Segoe UI", Roboto, Arial, sans-serif;
      color: #1f1f1f;
      background: #f8f9fa;
      margin: 0;
      padding: 32px 20px;
    }
    .sheet {
      max-width: 740px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #d2d7df;
      border-radius: 14px;
      padding: 28px 32px;
    }
    .top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #e0e3e7;
      padding-bottom: 16px;
      margin-bottom: 20px;
    }
    h1 { margin: 0; font-size: 20px; color: #0b57d0; }
    .meta { font-size: 12px; color: #5f6368; }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 20px;
    }
    .box {
      border: 1px solid #e0e3e7;
      border-radius: 10px;
      padding: 12px;
      background: #f8f9fa;
    }
    .box label {
      display: block;
      font-size: 11px;
      text-transform: uppercase;
      color: #5f6368;
      margin-bottom: 4px;
    }
    .box strong { font-size: 13px; word-break: break-all; }
    .warn {
      background: #fef7e0;
      border: 1px solid #f9ab00;
      border-radius: 10px;
      padding: 12px 14px;
      font-size: 13px;
      color: #7c4a03;
      margin-bottom: 18px;
    }
    .pass-line {
      border: 1px dashed #9aa0a6;
      border-radius: 8px;
      padding: 14px;
      margin: 14px 0 20px;
      font-size: 13px;
      color: #5f6368;
    }
    pre {
      background: #f1f3f4;
      border: 1px solid #e0e3e7;
      border-radius: 10px;
      padding: 12px;
      font-size: 11px;
      white-space: pre-wrap;
      word-break: break-all;
      max-height: 260px;
      overflow: auto;
    }
    .actions { margin-top: 16px; display: flex; gap: 10px; }
    button {
      padding: 9px 16px;
      border-radius: 8px;
      border: 1px solid #1a73e8;
      background: #1a73e8;
      color: #fff;
      font-weight: 600;
      cursor: pointer;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .actions { display: none; }
      .sheet { border: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div>
        <h1>myAuth Emergency Recovery Kit</h1>
        <div class="meta">Generated ${escapeHtml(created)}</div>
      </div>
      <div class="meta">Zero-Knowledge E2EE Vault</div>
    </div>

    <div class="warn">
      <strong>Store this document in a secure physical location or password manager.</strong>
      Your vault is encrypted client-side using PBKDF2-SHA256 (${account.user.kdfIterations.toLocaleString()} iterations) and AES-256-GCM. Without your Vault Passphrase, neither Google nor myAuth can decrypt these accounts.
    </div>

    <div class="grid">
      <div class="box">
        <label>Account Email</label>
        <strong>${escapeHtml(account.user.email)}</strong>
      </div>
      <div class="box">
        <label>Sync Provider</label>
        <strong>${escapeHtml(providerLabel)}</strong>
      </div>
      <div class="box">
        <label>Vault Revision &amp; Entries</label>
        <strong>Revision #${account.lastSyncRevision} &middot; ${entryCount} OTP account(s)</strong>
      </div>
      <div class="box">
        <label>KDF Salt (Base64)</label>
        <strong>${escapeHtml(account.user.kdfSalt)}</strong>
      </div>
    </div>

    <div class="pass-line">
      <strong>Write down your Vault Passphrase hint (never store full plaintext passwords online):</strong>
      <br /><br />
      ________________________________________________________________________
    </div>

    <h3>Encrypted Vault Snapshot</h3>
    <pre>${escapeHtml(encryptedSnapshotJson)}</pre>

    <div class="actions">
      <button onclick="window.print()">Print / Save as PDF</button>
    </div>
  </div>
</body>
</html>`;
}
