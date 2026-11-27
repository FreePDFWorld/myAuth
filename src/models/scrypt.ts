/**
 * Pure-TypeScript RFC 7914 scrypt key derivation for browser Web Crypto & Node.
 * Used to decrypt Aegis Authenticator encrypted JSON backups locally on-device.
 */

function integerify(b: Uint32Array, offsetWords: number): number {
  return b[offsetWords] >>> 0;
}

function salsa208Xor(b: Uint32Array, bOff: number, x: Uint32Array): void {
  for (let i = 0; i < 16; i++) {
    x[i] = b[bOff + i];
  }
  for (let i = 8; i > 0; i -= 2) {
    let t: number;
    t = (x[0] + x[12]) >>> 0; x[4] ^= (t << 7) | (t >>> 25);
    t = (x[4] + x[0]) >>> 0;  x[8] ^= (t << 9) | (t >>> 23);
    t = (x[8] + x[4]) >>> 0;  x[12] ^= (t << 13) | (t >>> 19);
    t = (x[12] + x[8]) >>> 0; x[0] ^= (t << 18) | (t >>> 14);

    t = (x[5] + x[1]) >>> 0;  x[9] ^= (t << 7) | (t >>> 25);
    t = (x[9] + x[5]) >>> 0;  x[13] ^= (t << 9) | (t >>> 23);
    t = (x[13] + x[9]) >>> 0; x[1] ^= (t << 13) | (t >>> 19);
    t = (x[1] + x[13]) >>> 0; x[5] ^= (t << 18) | (t >>> 14);

    t = (x[10] + x[6]) >>> 0; x[14] ^= (t << 7) | (t >>> 25);
    t = (x[14] + x[10]) >>> 0; x[2] ^= (t << 9) | (t >>> 23);
    t = (x[2] + x[14]) >>> 0; x[6] ^= (t << 13) | (t >>> 19);
    t = (x[6] + x[2]) >>> 0;  x[10] ^= (t << 18) | (t >>> 14);

    t = (x[15] + x[11]) >>> 0; x[3] ^= (t << 7) | (t >>> 25);
    t = (x[3] + x[15]) >>> 0; x[7] ^= (t << 9) | (t >>> 23);
    t = (x[7] + x[3]) >>> 0;  x[11] ^= (t << 13) | (t >>> 19);
    t = (x[11] + x[7]) >>> 0; x[15] ^= (t << 18) | (t >>> 14);

    t = (x[0] + x[3]) >>> 0;  x[1] ^= (t << 7) | (t >>> 25);
    t = (x[1] + x[0]) >>> 0;  x[2] ^= (t << 9) | (t >>> 23);
    t = (x[2] + x[1]) >>> 0;  x[3] ^= (t << 13) | (t >>> 19);
    t = (x[3] + x[2]) >>> 0;  x[0] ^= (t << 18) | (t >>> 14);

    t = (x[5] + x[4]) >>> 0;  x[6] ^= (t << 7) | (t >>> 25);
    t = (x[6] + x[5]) >>> 0;  x[7] ^= (t << 9) | (t >>> 23);
    t = (x[7] + x[6]) >>> 0;  x[4] ^= (t << 13) | (t >>> 19);
    t = (x[4] + x[7]) >>> 0;  x[5] ^= (t << 18) | (t >>> 14);

    t = (x[10] + x[9]) >>> 0; x[11] ^= (t << 7) | (t >>> 25);
    t = (x[11] + x[10]) >>> 0; x[8] ^= (t << 9) | (t >>> 23);
    t = (x[8] + x[11]) >>> 0; x[9] ^= (t << 13) | (t >>> 19);
    t = (x[9] + x[8]) >>> 0;  x[10] ^= (t << 18) | (t >>> 14);

    t = (x[15] + x[14]) >>> 0; x[12] ^= (t << 7) | (t >>> 25);
    t = (x[12] + x[15]) >>> 0; x[13] ^= (t << 9) | (t >>> 23);
    t = (x[13] + x[12]) >>> 0; x[14] ^= (t << 13) | (t >>> 19);
    t = (x[14] + x[13]) >>> 0; x[15] ^= (t << 18) | (t >>> 14);
  }
  for (let i = 0; i < 16; i++) {
    b[bOff + i] = (b[bOff + i] + x[i]) >>> 0;
  }
}

function blockMix(
  b: Uint32Array,
  inOff: number,
  outOff: number,
  r: number,
  tmp: Uint32Array,
  salsaScratch: Uint32Array
): void {
  const blockWords = 32 * r;
  const lastIn = inOff + blockWords - 16;
  for (let i = 0; i < 16; i++) {
    tmp[i] = b[lastIn + i];
  }
  for (let i = 0; i < 2 * r; i++) {
    const src = inOff + i * 16;
    for (let j = 0; j < 16; j++) {
      tmp[j] ^= b[src + j];
    }
    salsa208Xor(tmp, 0, salsaScratch);
    const dest =
      outOff + ((i & 1) === 0 ? (i >>> 1) * 16 : (r + (i >>> 1)) * 16);
    for (let j = 0; j < 16; j++) {
      b[dest + j] = tmp[j];
    }
  }
}

function roMix(b: Uint32Array, bOff: number, n: number, r: number): void {
  const blockWords = 32 * r;
  const v = new Uint32Array(n * blockWords);
  const xy = new Uint32Array(2 * blockWords);
  const tmp = new Uint32Array(16);
  const salsaScratch = new Uint32Array(16);

  xy.set(b.subarray(bOff, bOff + blockWords), 0);

  for (let i = 0; i < n; i += 2) {
    v.set(xy.subarray(0, blockWords), i * blockWords);
    blockMix(xy, 0, blockWords, r, tmp, salsaScratch);

    v.set(xy.subarray(blockWords, 2 * blockWords), (i + 1) * blockWords);
    blockMix(xy, blockWords, 0, r, tmp, salsaScratch);
  }

  const mask = n - 1;
  for (let i = 0; i < n; i += 2) {
    let j = integerify(xy, blockWords - 16) & mask;
    let vOff = j * blockWords;
    for (let k = 0; k < blockWords; k++) {
      xy[k] ^= v[vOff + k];
    }
    blockMix(xy, 0, blockWords, r, tmp, salsaScratch);

    j = integerify(xy, 2 * blockWords - 16) & mask;
    vOff = j * blockWords;
    for (let k = 0; k < blockWords; k++) {
      xy[blockWords + k] ^= v[vOff + k];
    }
    blockMix(xy, blockWords, 0, r, tmp, salsaScratch);
  }

  b.set(xy.subarray(0, blockWords), bOff);
}

async function pbkdf2Sha256(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  byteLength: number
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    password as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    byteLength * 8
  );
  return new Uint8Array(bits);
}

export async function deriveScryptKey(
  password: string,
  salt: Uint8Array,
  n: number,
  r: number,
  p: number,
  dkLen: number
): Promise<Uint8Array> {
  if (n < 2 || (n & (n - 1)) !== 0 || n > 1048576) {
    throw new Error(`Unsupported scrypt cost parameter N=${n}`);
  }
  if (r <= 0 || r > 64 || p <= 0 || p > 16) {
    throw new Error(`Unsupported scrypt parameters r=${r}, p=${p}`);
  }
  if (dkLen <= 0 || dkLen > 1024) {
    throw new Error(`Unsupported scrypt key length ${dkLen}`);
  }

  const passwordBytes = new TextEncoder().encode(password.normalize("NFKC"));
  const blockSize = 128 * r;
  const bBytes = await pbkdf2Sha256(passwordBytes, salt, 1, p * blockSize);
  const bWords = new Uint32Array(
    bBytes.buffer,
    bBytes.byteOffset,
    bBytes.byteLength >>> 2
  );

  for (let i = 0; i < p; i++) {
    roMix(bWords, i * 32 * r, n, r);
  }

  return pbkdf2Sha256(passwordBytes, bBytes, 1, dkLen);
}
