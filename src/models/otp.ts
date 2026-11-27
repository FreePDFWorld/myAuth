import { KeyUtilities } from "./key-utilities";
import { UserSettings } from "./settings";
import { EntryStorage } from "./storage";

export enum OTPType {
  totp = 1,
  hotp,
  battle,
  steam,
  hex,
  hhex,
}

export enum CodeState {
  Invalid = "-1",
  Encrypted = "-2",
}

export enum OTPAlgorithm {
  SHA1 = 1,
  SHA256,
  SHA512,
  GOST3411_2012_256,
  GOST3411_2012_512,
}

export enum DataType {
  OTPStorage = "OTPStorage",
  EncOTPStorage = "EncOTPStorage",
  MyAuthVaultEntry = "MyAuthVaultEntry",
  Key = "Key",
}

export interface OTPAlgorithmSpec {
  length: number;
}

export class OTPUtil {
  static getOTPAlgorithmSpec(otpAlgorithm: OTPAlgorithm): OTPAlgorithmSpec {
    switch (otpAlgorithm) {
      case OTPAlgorithm.GOST3411_2012_256:
        return { length: 256 };
      case OTPAlgorithm.GOST3411_2012_512:
        return { length: 512 };
      default:
        return { length: 0 };
    }
  }
}

export class OTPEntry implements OTPEntryInterface {
  type: OTPType;
  index: number;
  issuer: string;
  secret: string | null;
  account: string;
  folder: string;
  hash: string;
  counter: number;
  period: number;
  digits: number;
  algorithm: OTPAlgorithm;
  pinned: boolean;
  encryption?: EncryptionInterface;
  encData?: string;
  encSecret?: string;
  keyId?: string;
  code = "&bull;&bull;&bull;&bull;&bull;&bull;";
  nextCode = "";

  constructor(
    entry:
      | {
          account?: string;
          folder?: string;
          encrypted: boolean;
          index: number;
          issuer?: string;
          secret: string;
          type: OTPType;
          counter?: number;
          period?: number;
          hash?: string;
          digits?: number;
          algorithm?: OTPAlgorithm;
          pinned?: boolean;
        }
      | {
          encrypted: true;
          keyId: string;
          encData: string;
          hash: string;
          index: number;
        },
    encryption?: EncryptionInterface
  ) {
    this.encryption = encryption;
    this.index = entry.index;

    if ("keyId" in entry) {
      this.encData = entry.encData;
      this.secret = null;
      this.hash = entry.hash;
      this.keyId = entry.keyId;

      this.type = OTPType.totp;
      this.issuer = "";
      this.account = "";
      this.folder = "";
      this.counter = 0;
      this.period = 30;
      this.digits = 6;
      this.algorithm = OTPAlgorithm.SHA1;
      this.pinned = false;
      return;
    } else if (entry.encrypted) {
      this.secret = null;
      this.encSecret = entry.secret;
    } else {
      this.secret = entry.secret;
    }

    this.type = entry.type;
    this.issuer = entry.issuer || "";
    this.account = entry.account || "";
    this.folder = (entry.folder || "").trim();
    this.hash = entry.hash || crypto.randomUUID();
    this.counter = entry.counter || 0;
    this.digits = entry.digits || 6;
    this.algorithm = entry.algorithm || OTPAlgorithm.SHA1;
    this.pinned = entry.pinned || false;
    this.period =
      this.type === OTPType.totp && entry.period ? entry.period : 30;

    if (this.type !== OTPType.hotp && this.type !== OTPType.hhex) {
      this.generate();
    }
  }

  async create() {
    await EntryStorage.add(this);
    chrome.runtime?.sendMessage?.({ action: "autoSync" }, () => {
      void chrome.runtime.lastError;
    });
  }

  async update() {
    await EntryStorage.update(this);
    chrome.runtime?.sendMessage?.({ action: "autoSync" }, () => {
      void chrome.runtime.lastError;
    });
  }

  changeEncryption(encryption: EncryptionInterface) {
    if (!this.secret) {
      return;
    }
    this.encryption = encryption;
  }

  applyEncryption(encryption: EncryptionInterface) {
    if (!encryption || !encryption.getEncryptionStatus()) {
      return;
    }

    if (this.encSecret) {
      this.secret = encryption.decryptSecretString(this.encSecret);
      if (this.secret) {
        this.encSecret = "";
      }
      return;
    }

    const decryptedData = encryption.decryptEncSecret(this);
    if (decryptedData === null) {
      return;
    }

    if (decryptedData?.dataType !== "OTPStorage") {
      console.warn("Decrypt successful, but malformed encData!", this.hash);
    }

    if (decryptedData.hash !== this.hash) {
      console.warn(
        "Decrypt successful, but hash mismatch!",
        this.hash,
        decryptedData.hash
      );
    }

    this.account = decryptedData.account || "";
    this.folder = (decryptedData.folder || "").trim();
    // @ts-expect-error need a better way to do this
    this.algorithm = OTPAlgorithm[decryptedData.algorithm] || OTPAlgorithm.SHA1;
    this.counter = decryptedData.counter || 0;
    this.digits = decryptedData.digits || 6;
    this.issuer = decryptedData.issuer || "";
    this.period = decryptedData.period || 30;
    this.pinned = decryptedData.pinned || false;
    this.secret = decryptedData.secret;
    // @ts-expect-error need a better way to do this
    this.type = OTPType[decryptedData.type] || OTPType.totp;

    if (this.type !== OTPType.hotp && this.type !== OTPType.hhex) {
      this.generate();
    }

    this.encryption = encryption;
    this.encData = "";
  }

  async delete() {
    await EntryStorage.delete(this);
    chrome.runtime?.sendMessage?.({ action: "autoSync" }, () => {
      void chrome.runtime.lastError;
    });
  }

  async next() {
    if (this.type !== OTPType.hotp && this.type !== OTPType.hhex) {
      return;
    }
    this.generate();
    if (this.secret !== null) {
      this.counter++;
      await this.update();
    }
  }

  genUUID() {
    this.hash = crypto.randomUUID();
  }

  generate() {
    const offset = UserSettings.items ? UserSettings.items.offset : 0;
    if (!UserSettings.items) {
      UserSettings.updateItems().then(() => {
        this.generate();
      });
    }

    if (!this.secret && !this.encData) {
      this.code = CodeState.Invalid;
      this.nextCode = "";
    } else if (!this.secret) {
      this.code = CodeState.Encrypted;
      this.nextCode = "";
    } else {
      try {
        this.code = KeyUtilities.generate(
          this.type,
          this.secret,
          this.counter,
          this.period,
          this.digits,
          this.algorithm,
          offset
        );
        if (this.type !== OTPType.hotp && this.type !== OTPType.hhex) {
          this.nextCode = KeyUtilities.generate(
            this.type,
            this.secret,
            this.counter,
            this.period,
            this.digits,
            this.algorithm,
            (Number(offset) || 0) + (this.period || 30)
          );
        } else {
          this.nextCode = "";
        }
      } catch (error) {
        this.code = CodeState.Invalid;
        this.nextCode = "";
        console.warn("Invalid secret.", error);
      }
    }
  }
}
