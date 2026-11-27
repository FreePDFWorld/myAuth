import { decodeQrFromImageData } from "./models/qrDecode";

// @ts-expect-error - injected by url-loader
import scanGIF from "../images/scan.gif";

interface PageMatchCandidate {
  hash: string;
  issuer: string;
  account: string;
  code: string;
  matchedSite: boolean;
}

let dragStartX = 0;
let dragStartY = 0;
let isDraggingBox = false;

function getMsg(key: string, fallback: string): string {
  try {
    return chrome.i18n?.getMessage(key) || fallback;
  } catch {
    return fallback;
  }
}

function showPageToast(text: string, isError = false): void {
  const existing = document.getElementById("__myauth_toast__");
  existing?.remove();

  const toast = document.createElement("div");
  toast.id = "__myauth_toast__";
  if (isError) {
    toast.className = "is-error";
  }
  toast.textContent = text;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4500);
}

if (document.documentElement.dataset.myauthReady !== "1") {
  document.documentElement.dataset.myauthReady = "1";
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    switch (message.action) {
      case "capture":
        sendResponse("beginCapture");
        showGrayLayout();
        break;
      case "sendCaptureUrl":
        void qrDecode(
          message.info.url,
          message.info.captureBoxLeft,
          message.info.captureBoxTop,
          message.info.captureBoxWidth,
          message.info.captureBoxHeight
        );
        break;
      case "captureError":
        showPageToast(
          message.message || getMsg("capture_failed", "QR capture failed."),
          true
        );
        break;
      case "errorqr":
        showPageToast(
          getMsg("errorqr", "Unrecognized QR code. Ensure the entire QR square is selected."),
          true
        );
        break;
      case "secretqr":
      case "errorsecret":
        showPageToast(
          getMsg("errorsecret", "Invalid secret key in QR code: ") +
          (message.secret || ""),
          true
        );
        break;
      case "errorenc":
        showPageToast(
          getMsg("phrase_incorrect", "Vault is locked. Unlock myAuth first and try again."),
          true
        );
        break;
      case "added":
        showPageToast(
          `${message.account || "Account"}${getMsg("added", " has been added.")}`,
          false
        );
        break;
      case "text":
        showPageToast(`Scanned non-OTP text: ${message.text}`, false);
        break;
      case "migrationfail":
        showPageToast(getMsg("migration_fail", "Import failed."), true);
        break;
      case "migrationpartlyfail":
        showPageToast(
          getMsg("migration_partly_fail", "Some accounts in the migration QR could not be imported."),
          true
        );
        break;
      case "migrationsuccess":
        showPageToast(getMsg("updateSuccess", "Accounts imported successfully."), false);
        break;
      case "pastecode":
        pasteCode(message.code);
        break;
      case "stopCapture": {
        isDraggingBox = false;
        const captureBox = document.getElementById("__ga_captureBox__");
        if (captureBox) {
          captureBox.style.display = "none";
        }
        const grayLayout = document.getElementById("__ga_grayLayout__");
        if (grayLayout) {
          grayLayout.style.display = "none";
        }
        break;
      }
      default:
        break;
    }

    return true;
  });

  initInlineOtpAutofill();
}

function isOtpInputElement(el: EventTarget | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement)) {
    return false;
  }
  if (!["text", "number", "tel", "password"].includes(el.type)) {
    return false;
  }
  if (el.autocomplete === "one-time-code") {
    return true;
  }
  const signature = [
    el.name,
    el.id,
    el.placeholder,
    el.getAttribute("aria-label") || "",
  ]
    .join(" ")
    .toLowerCase();

  return /(2fa|otp|totp|authenticator|two[-_\s]?factor|verification[-_\s]?code|passcode)/.test(
    signature
  );
}

function initInlineOtpAutofill(): void {
  let activeInput: HTMLInputElement | null = null;
  let pillEl: HTMLElement | null = null;
  let popoverEl: HTMLElement | null = null;

  function removeUi() {
    pillEl?.remove();
    pillEl = null;
    popoverEl?.remove();
    popoverEl = null;
  }

  function positionUi(target: HTMLInputElement) {
    if (!pillEl) return;
    const rect = target.getBoundingClientRect();
    pillEl.style.top = `${window.scrollY + rect.top + (rect.height - 24) / 2}px`;
    pillEl.style.left = `${window.scrollX + rect.right - 92}px`;
  }

  function fillInput(target: HTMLInputElement, code: string) {
    target.focus();
    target.value = code;
    fireInputEvents(target);
    removeUi();
  }

  function showDropdown(target: HTMLInputElement, matches: PageMatchCandidate[], locked: boolean) {
    popoverEl?.remove();
    const box = document.createElement("div");
    box.id = "__myauth_autofill_menu__";
    const rect = target.getBoundingClientRect();
    box.style.top = `${window.scrollY + rect.bottom + 6}px`;
    box.style.left = `${window.scrollX + rect.left}px`;
    box.style.minWidth = `${Math.max(220, rect.width)}px`;

    if (locked) {
      const msg = document.createElement("div");
      msg.className = "myauth-af-empty";
      msg.textContent = "myAuth is locked. Unlock from the browser toolbar.";
      box.appendChild(msg);
    } else if (matches.length === 0) {
      const msg = document.createElement("div");
      msg.className = "myauth-af-empty";
      msg.textContent = "No OTP accounts available in myAuth.";
      box.appendChild(msg);
    } else {
      for (const item of matches) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "myauth-af-item";
        const left = document.createElement("span");
        left.className = "myauth-af-label";
        left.textContent = item.account
          ? `${item.issuer} (${item.account})`
          : item.issuer;
        const right = document.createElement("span");
        right.className = "myauth-af-code";
        right.textContent = item.code;
        btn.appendChild(left);
        btn.appendChild(right);
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          fillInput(target, item.code);
        });
        box.appendChild(btn);
      }
    }

    document.body.appendChild(box);
    popoverEl = box;
  }

  document.addEventListener("focusin", (event) => {
    if (!isOtpInputElement(event.target)) {
      return;
    }
    const input = event.target;
    activeInput = input;
    removeUi();

    const pill = document.createElement("button");
    pill.type = "button";
    pill.id = "__myauth_autofill_pill__";
    pill.textContent = "myAuth";
    pill.title = "Fill 2FA code from myAuth";
    pill.addEventListener("mousedown", (e) => {
      e.preventDefault();
      chrome.runtime.sendMessage(
        { action: "getMatchedCodesForPage" },
        (response?: { status: string; matches: PageMatchCandidate[] }) => {
          if (chrome.runtime.lastError || !response) {
            return;
          }
          if (response.status === "locked") {
            showDropdown(input, [], true);
            return;
          }
          const siteMatches = response.matches.filter((m) => m.matchedSite);
          if (siteMatches.length === 1) {
            fillInput(input, siteMatches[0].code);
          } else {
            showDropdown(input, response.matches, false);
          }
        }
      );
    });

    document.body.appendChild(pill);
    pillEl = pill;
    positionUi(input);
  });

  document.addEventListener("mousedown", (event) => {
    const target = event.target as Node | null;
    if (
      target &&
      target !== activeInput &&
      target !== pillEl &&
      !popoverEl?.contains(target)
    ) {
      removeUi();
    }
  });

  window.addEventListener(
    "scroll",
    () => {
      if (activeInput && pillEl) {
        positionUi(activeInput);
      }
    },
    true
  );
}

function showGrayLayout() {
  let grayLayout = document.getElementById("__ga_grayLayout__");
  let qrCanvas = document.getElementById("__ga_qrCanvas__");
  if (!grayLayout) {
    qrCanvas = document.createElement("canvas");
    qrCanvas.id = "__ga_qrCanvas__";
    qrCanvas.style.display = "none";
    document.body.appendChild(qrCanvas);

    grayLayout = document.createElement("div");
    grayLayout.id = "__ga_grayLayout__";
    document.body.appendChild(grayLayout);

    const gifUrl =
      typeof scanGIF === "string"
        ? scanGIF
        : (scanGIF as { default?: string })?.default || "";
    const scan = document.createElement("div");
    scan.className = "scan";
    scan.id = "__ga_scan__";
    if (gifUrl) {
      scan.style.background = `url('${gifUrl}') no-repeat center`;
    }
    grayLayout.appendChild(scan);

    const hint = document.createElement("div");
    hint.id = "__myauth_scan_hint__";
    hint.textContent = "Drag a selection box over the QR code · Esc to cancel";
    grayLayout.appendChild(hint);

    const captureBox = document.createElement("div");
    captureBox.id = "__ga_captureBox__";
    grayLayout.appendChild(captureBox);

    grayLayout.onmousedown = grayLayoutDown;
    grayLayout.onmousemove = grayLayoutMove;
    grayLayout.onmouseup = (event) => {
      grayLayoutUp(event);
    };
    grayLayout.oncontextmenu = (event) => {
      event.preventDefault();
    };
  }
  const scanEl = document.getElementById("__ga_scan__");
  const gifUrl =
    typeof scanGIF === "string"
      ? scanGIF
      : (scanGIF as { default?: string })?.default || "";
  if (scanEl && gifUrl) {
    scanEl.style.background = `url('${gifUrl}') no-repeat center`;
  }
  isDraggingBox = false;
  grayLayout.style.display = "block";
}

function grayLayoutDown(event: MouseEvent) {
  if (event.button === 1 || event.button === 2) {
    event.preventDefault();
    return;
  }
  const captureBox = document.getElementById("__ga_captureBox__");
  if (!captureBox) {
    return;
  }

  isDraggingBox = true;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  captureBox.style.left = event.clientX + "px";
  captureBox.style.top = event.clientY + "px";
  captureBox.style.width = "1px";
  captureBox.style.height = "1px";
  captureBox.style.display = "block";

  const scan = document.getElementById("__ga_scan__");
  if (scan) {
    scan.style.background = "transparent";
  }
}

function grayLayoutMove(event: MouseEvent) {
  if (!isDraggingBox || event.button === 1 || event.button === 2) {
    return;
  }
  const captureBox = document.getElementById("__ga_captureBox__");
  if (!captureBox) {
    return;
  }

  const captureBoxLeft = Math.min(dragStartX, event.clientX);
  const captureBoxTop = Math.min(dragStartY, event.clientY);
  const captureBoxWidth = Math.max(0, Math.abs(dragStartX - event.clientX) - 1);
  const captureBoxHeight = Math.max(0, Math.abs(dragStartY - event.clientY) - 1);
  captureBox.style.left = captureBoxLeft + "px";
  captureBox.style.top = captureBoxTop + "px";
  captureBox.style.width = captureBoxWidth + "px";
  captureBox.style.height = captureBoxHeight + "px";
}

function grayLayoutUp(event: MouseEvent) {
  const grayLayout = document.getElementById("__ga_grayLayout__");
  const captureBox = document.getElementById("__ga_captureBox__");
  if (!captureBox || !grayLayout) {
    isDraggingBox = false;
    return;
  }

  if (!isDraggingBox || event.button === 1 || event.button === 2) {
    isDraggingBox = false;
    return;
  }
  isDraggingBox = false;

  const captureBoxLeft = Math.min(dragStartX, event.clientX);
  const captureBoxTop = Math.min(dragStartY, event.clientY);
  const captureBoxWidth = Math.abs(dragStartX - event.clientX);
  const captureBoxHeight = Math.abs(dragStartY - event.clientY);

  if (captureBoxWidth < 12 || captureBoxHeight < 12) {
    captureBox.style.display = "none";
    showPageToast("Drag a box across the QR code to capture it (or press Esc to cancel).", false);
    return;
  }

  setTimeout(() => {
    captureBox.style.display = "none";
    grayLayout.style.display = "none";
  }, 80);

  setTimeout(() => {
    chrome.runtime.sendMessage(
      {
        action: "getCapture",
        info: {
          captureBoxLeft,
          captureBoxTop,
          captureBoxWidth,
          captureBoxHeight,
        },
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
  }, 160);
}

async function qrDecode(
  url: string,
  left: number,
  top: number,
  width: number,
  height: number
) {
  if (!url) {
    showPageToast(getMsg("capture_failed", "Screenshot capture failed."), true);
    return;
  }

  const canvas = document.getElementById(
    "__ga_qrCanvas__"
  ) as HTMLCanvasElement;
  if (!canvas) {
    return;
  }

  const qr = new Image();
  qr.onerror = () => {
    showPageToast(getMsg("capture_failed", "Failed to load captured screen image."), true);
  };
  qr.onload = () => {
    const scale = window.innerWidth > 0 ? qr.width / window.innerWidth : 1;
    canvas.width = qr.width;
    canvas.height = qr.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(qr, 0, 0);

    const sx = Math.max(0, Math.min(qr.width - 1, Math.floor(left * scale)));
    const sy = Math.max(0, Math.min(qr.height - 1, Math.floor(top * scale)));
    const sw = Math.max(1, Math.min(qr.width - sx, Math.ceil(width * scale)));
    const sh = Math.max(1, Math.min(qr.height - sy, Math.ceil(height * scale)));

    const imageData = ctx.getImageData(sx, sy, sw, sh);
    const decodedText = decodeQrFromImageData(imageData);
    if (decodedText) {
      chrome.runtime.sendMessage(
        { action: "getTotp", info: decodedText },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } else {
      showPageToast(
        getMsg("errorqr", "No QR code detected inside your selection. Try drawing a slightly looser box around the QR code."),
        true
      );
    }
  };
  qr.src = url;
}

function pasteCode(code: string) {
  const _inputBoxes = document.getElementsByTagName("input");
  const inputBoxes: HTMLInputElement[] = [];
  for (let i = 0; i < _inputBoxes.length; i++) {
    if (
      _inputBoxes[i].type === "text" ||
      _inputBoxes[i].type === "number" ||
      _inputBoxes[i].type === "tel" ||
      _inputBoxes[i].type === "password"
    ) {
      inputBoxes.push(_inputBoxes[i]);
    }
  }
  if (!inputBoxes.length) {
    return;
  }
  const identities = [
    "2fa",
    "otp",
    "authenticator",
    "factor",
    "code",
    "totp",
    "twoFactorCode",
  ];
  for (const inputBox of inputBoxes) {
    for (const identity of identities) {
      if (
        inputBox.name.toLowerCase().indexOf(identity) >= 0 ||
        inputBox.id.toLowerCase().indexOf(identity) >= 0
      ) {
        if (!inputBox.value || /^(\d{6}|\d{8})$/.test(inputBox.value)) {
          inputBox.value = code;
          fireInputEvents(inputBox);
        }
        return;
      }
    }
  }

  const activeInputBox =
    document.activeElement && document.activeElement.tagName === "INPUT"
      ? document.activeElement
      : null;
  if (activeInputBox) {
    const inputBox = activeInputBox as HTMLInputElement;
    if (!inputBox.value || /^(\d{6}|\d{8})$/.test(inputBox.value)) {
      inputBox.value = code;
      fireInputEvents(inputBox);
    }
    return;
  }

  for (const inputBox of inputBoxes) {
    if (
      (!inputBox.value || /^(\d{6}|\d{8})$/.test(inputBox.value)) &&
      inputBox.type !== "password"
    ) {
      inputBox.value = code;
      fireInputEvents(inputBox);
      return;
    }
  }
}

function fireInputEvents(inputBox: HTMLInputElement) {
  const events = [
    new KeyboardEvent("keydown"),
    new KeyboardEvent("keyup"),
    new KeyboardEvent("keypress"),
    new Event("input", { bubbles: true }),
    new Event("change", { bubbles: true }),
  ];
  for (const event of events) {
    inputBox.dispatchEvent(event);
  }
}

window.addEventListener("keydown", (event: KeyboardEvent) => {
  if (event.key === "Escape") {
    const grayLayout = document.getElementById("__ga_grayLayout__");
    const captureBox = document.getElementById("__ga_captureBox__");
    if (grayLayout && grayLayout.style.display !== "none") {
      event.preventDefault();
      isDraggingBox = false;
      grayLayout.style.display = "none";
      if (captureBox) {
        captureBox.style.display = "none";
      }
    }
  }
});
