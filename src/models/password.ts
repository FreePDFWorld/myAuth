import { BrowserStorage, isOldKey } from "./storage";

export async function argonHash(
  value: string,
  salt: string
): Promise<string | undefined> {
  const iframe = document.getElementById("argon-sandbox");
  const message = {
    action: "hash",
    value,
    salt,
  };

  if (!iframe) {
    throw new Error("argon-sandbox missing!");
  }

  const argonPromise: Promise<string | undefined> = new Promise((resolve) => {
    const listener = (response: MessageEvent) => {
      if (response.source !== (iframe as HTMLIFrameElement).contentWindow) {
        return;
      }
      window.removeEventListener("message", listener);
      resolve(response.data.response);
    };
    window.addEventListener("message", listener);
    // @ts-expect-error bad typings
    iframe.contentWindow.postMessage(message, "*");
  });

  return argonPromise;
}

export async function argonVerify(
  value: string,
  hash: string
): Promise<boolean> {
  const iframe = document.getElementById("argon-sandbox");
  const message = {
    action: "verify",
    value,
    hash,
  };

  if (!iframe) {
    throw new Error("argon-sandbox missing!");
  }

  const argonPromise: Promise<boolean> = new Promise((resolve) => {
    const listener = (response: MessageEvent) => {
      if (response.source !== (iframe as HTMLIFrameElement).contentWindow) {
        return;
      }
      window.removeEventListener("message", listener);
      resolve(response.data.response);
    };
    window.addEventListener("message", listener);
    // @ts-expect-error bad typings
    iframe.contentWindow.postMessage(message, "*");
  });

  return argonPromise;
}

// Verify a password using keys in BrowserStorage
export async function verifyPasswordUsingKeyID(
  keyId: string,
  password: string
): Promise<boolean> {
  const keys = await BrowserStorage.getKeys();
  if (isOldKey(keys)) {
    throw new Error(
      "v3 encryption not being used with verifyPassword. This should never happen!"
    );
  }

  const key = keys.find((key) => key.id === keyId);
  if (!key) {
    throw new Error(`Key ${keyId} not in BrowserStorage`);
  }

  return verifyPasswordUsingKey(key, password);
}

export async function verifyPasswordUsingKey(
  key: Key,
  password: string
): Promise<boolean> {
  const rawHash = await argonHash(password, key.salt);
  if (!rawHash) {
    throw new Error("argon2 did not return a hash!");
  }
  const possibleHash = rawHash.split("$")[5];
  return await argonVerify(possibleHash, key.hash);
}
