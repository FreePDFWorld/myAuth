import {
  buildRecoveryKitHtml,
  buildRecoveryKitSheetInnerHtml,
  RECOVERY_KIT_STORAGE_KEY,
  RecoveryKitPayload,
} from "./models/recoveryKit";

async function loadPayload(): Promise<RecoveryKitPayload | null> {
  if (chrome.storage?.session) {
    const data = await chrome.storage.session.get(RECOVERY_KIT_STORAGE_KEY);
    if (data?.[RECOVERY_KIT_STORAGE_KEY]) {
      await chrome.storage.session.remove(RECOVERY_KIT_STORAGE_KEY);
      return data[RECOVERY_KIT_STORAGE_KEY] as RecoveryKitPayload;
    }
  }
  if (chrome.storage?.local) {
    const data = await chrome.storage.local.get(RECOVERY_KIT_STORAGE_KEY);
    if (data?.[RECOVERY_KIT_STORAGE_KEY]) {
      await chrome.storage.local.remove(RECOVERY_KIT_STORAGE_KEY);
      return data[RECOVERY_KIT_STORAGE_KEY] as RecoveryKitPayload;
    }
  }
  return null;
}

async function initRecoveryView() {
  const root = document.getElementById("recovery-root");
  if (!root) return;

  const payload = await loadPayload();
  if (!payload || !payload.account) {
    root.innerHTML =
      '<div class="sheet"><h1>myAuth Emergency Recovery Kit</h1><p class="meta">No recovery kit snapshot was provided. Open Google Drive Sync settings in myAuth and click Recovery Kit again.</p></div>';
    return;
  }

  root.innerHTML = `<div class="sheet">${buildRecoveryKitSheetInnerHtml(
    payload
  )}<div class="actions"><button type="button" id="print-kit-btn">Print / Save as PDF</button><button type="button" id="download-kit-btn" class="secondary">Download Offline HTML</button></div></div>`;

  const printBtn = document.getElementById("print-kit-btn");
  printBtn?.addEventListener("click", () => {
    window.print();
  });

  const downloadBtn = document.getElementById("download-kit-btn");
  downloadBtn?.addEventListener("click", () => {
    const html = buildRecoveryKitHtml(payload);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "myauth-recovery-kit.html";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

void initRecoveryView();
