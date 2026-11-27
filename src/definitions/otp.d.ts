interface OTPEntryInterface {
  type: number; // OTPType
  index: number;
  issuer: string;
  secret: string | null;
  account: string;
  folder: string;
  hash: string;
  counter: number;
  code: string;
  nextCode: string;
  period: number;
  digits: number;
  algorithm: number; // OTPAlgorithm
  pinned: boolean;
  encData?: string;
  encryption?: EncryptionInterface;
  create(): Promise<void>;
  update(): Promise<void>;
  next(): Promise<void>;
  applyEncryption(encryption: EncryptionInterface): void;
  changeEncryption(encryption: EncryptionInterface): void;
  delete(): Promise<void>;
  generate(): void;
  genUUID(): void;
}

interface EncryptionInterface {
  getEncryptedString(data: string): string;
  decryptSecretString(entry: string): string | null;
  decryptEncSecret(entry: OTPEntryInterface): RawOTPStorage | null;
  getEncryptionStatus(): boolean;
  updateEncryptionPassword(password: string): void;
  getEncryptionKeyId(): string;
  setEncryptionKeyId(id: string): void;
}

interface RawOTPStorage {
  dataType?: "OTPStorage";
  account?: string;
  folder?: string;
  encrypted: boolean;
  keyId?: string;
  hash: string;
  index: number;
  issuer?: string;
  secret: string;
  type: string;
  counter?: number;
  period?: number;
  digits?: number;
  algorithm?: string;
  pinned?: boolean;
}

interface EncOTPStorage {
  dataType: "EncOTPStorage";
  keyId: string;
  data: string;
  index: number;
}

interface MyAuthVaultEntry {
  dataType: "MyAuthVaultEntry";
  hash: string;
  ciphertext: string;
  iv: string;
  index: number;
  updatedAt: number;
}

type OTPStorage = RawOTPStorage | EncOTPStorage | MyAuthVaultEntry;

interface OldKey {
  enc: string;
  hash: string;
}

interface Key {
  dataType: "Key";
  id: string;
  salt: string;
  hash: string;
  version: 3;
}
