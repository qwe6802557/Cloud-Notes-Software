import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

declare const Buffer: any;

let activeSessionPin: string | null = null;
let activeSessionSalt: string | null = null;
let activeWrappedKey: string | null = null;
const lockListeners = new Set<(unlocked: boolean) => void>();

const notifyLockListeners = () => {
  const isUnlocked = Boolean(activeSessionPin);
  lockListeners.forEach(listener => {
    try {
      listener(isUnlocked);
    } catch {}
  });
};

export const setSessionKey = (pin: string, salt: string, wrappedKey: string | null = null) => {
  activeSessionPin = pin;
  activeSessionSalt = salt;
  activeWrappedKey = wrappedKey;
  notifyLockListeners();
};

export const getSessionKey = () => activeSessionPin;
export const getSessionSalt = () => activeSessionSalt;
export const getSessionWrappedKey = () => activeWrappedKey;

export const clearSessionKey = () => {
  activeSessionPin = null;
  activeSessionSalt = null;
  activeWrappedKey = null;
  notifyLockListeners();
};

export const hasSessionKey = () => Boolean(activeSessionPin);

export const subscribeVaultLock = (listener: (unlocked: boolean) => void) => {
  lockListeners.add(listener);
  return () => {
    lockListeners.delete(listener);
  };
};

// 安全随机数：优先 WebCrypto，Android Hermes 原生态复用 expo-modules-core 内置 SecureRandom UUID 经 SHA-256 提取
export const getSecureRandomBytes = (byteLength: number): Uint8Array => {
  const cryptoObj = (globalThis as any)?.crypto;
  if (typeof cryptoObj?.getRandomValues === 'function') {
    return cryptoObj.getRandomValues(new Uint8Array(byteLength));
  }

  const nativeUuidv4 = (globalThis as any)?.expo?.uuidv4;
  if (typeof nativeUuidv4 === 'function') {
    const output = new Uint8Array(byteLength);
    const enc = new TextEncoder();
    let offset = 0;
    let counter = 0;
    while (offset < byteLength) {
      // 每 32 字节混合 3 次原生随机 UUIDv4（共 366 bits 熵），杜绝弱伪随机
      const seed = `${nativeUuidv4()}:${nativeUuidv4()}:${nativeUuidv4()}:${counter}`;
      const block = sha256(enc.encode(seed));
      const take = Math.min(block.byteLength, byteLength - offset);
      output.set(block.subarray(0, take), offset);
      offset += take;
      counter += 1;
    }
    return output;
  }

  throw new Error('当前运行环境缺少密码学安全随机源');
};

const getSubtleOrNull = () => {
  const subtle = (globalThis as any)?.crypto?.subtle;
  return subtle && typeof subtle.deriveBits === 'function' ? subtle : null;
};

const hexToBytes = (hex: string): Uint8Array => {
  const clean = String(hex || '').trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return bytes;
};

const bytesToHex = (bytes: Uint8Array): string => {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return typeof btoa !== 'undefined' ? btoa(binary) : Buffer.from(binary, 'binary').toString('base64');
};

const base64ToBytes = (base64: string): Uint8Array => {
  const binary = typeof atob !== 'undefined' ? atob(base64) : Buffer.from(base64, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const copyToArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const deriveRawKeyBytesNoble = async (pin: string, saltHex: string): Promise<Uint8Array> => {
  const enc = new TextEncoder();
  return await pbkdf2Async(sha256, enc.encode(pin.trim()), hexToBytes(saltHex), {
    c: 100000,
    dkLen: 32,
  });
};

const deriveRawKeyBytes = async (pin: string, saltHex: string): Promise<Uint8Array> => {
  const subtle = getSubtleOrNull();
  if (subtle) {
    const enc = new TextEncoder();
    const baseKey = await subtle.importKey('raw', copyToArrayBuffer(enc.encode(pin.trim())), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: copyToArrayBuffer(hexToBytes(saltHex)),
        iterations: 100000,
        hash: 'SHA-256',
      },
      baseKey,
      256
    );
    return new Uint8Array(bits);
  }
  return await deriveRawKeyBytesNoble(pin, saltHex);
};

const aesGcmEncryptRaw = async (keyBytes: Uint8Array, iv: Uint8Array, plaintextBytes: Uint8Array): Promise<Uint8Array> => {
  const subtle = getSubtleOrNull();
  if (subtle) {
    const key = await subtle.importKey('raw', copyToArrayBuffer(keyBytes), { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv: copyToArrayBuffer(iv) }, key, copyToArrayBuffer(plaintextBytes));
    return new Uint8Array(cipherBuf);
  }
  return gcm(keyBytes, iv).encrypt(plaintextBytes);
};

const aesGcmDecryptRaw = async (keyBytes: Uint8Array, iv: Uint8Array, cipherBytes: Uint8Array): Promise<Uint8Array> => {
  const subtle = getSubtleOrNull();
  if (subtle) {
    const key = await subtle.importKey('raw', copyToArrayBuffer(keyBytes), { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv: copyToArrayBuffer(iv) }, key, copyToArrayBuffer(cipherBytes));
    return new Uint8Array(plainBuf);
  }
  return gcm(keyBytes, iv).decrypt(cipherBytes);
};

const wrapDekBytes = async (dekBytes: Uint8Array, pin: string, saltHex: string): Promise<string> => {
  const kekBytes = await deriveRawKeyBytes(pin, saltHex);
  const iv = getSecureRandomBytes(12);
  const cipherBytes = await aesGcmEncryptRaw(kekBytes, iv, dekBytes);
  return JSON.stringify({
    v: 2,
    iv: bytesToBase64(iv),
    cipher: bytesToBase64(cipherBytes),
  });
};

const unwrapDekBytes = async (wrappedKeyStr: string, pin: string, saltHex: string): Promise<Uint8Array> => {
  const wrapped = typeof wrappedKeyStr === 'string' ? JSON.parse(wrappedKeyStr) : wrappedKeyStr;
  const kekBytes = await deriveRawKeyBytes(pin, saltHex);
  return await aesGcmDecryptRaw(kekBytes, base64ToBytes(wrapped.iv), base64ToBytes(wrapped.cipher));
};

// 初始化随机 Master DEK 并使用口令派生 KEK 包装
export const createFreshVaultEnvelope = async (pin: string) => {
  const salt = bytesToHex(getSecureRandomBytes(16));
  const dekBytes = getSecureRandomBytes(32);
  const wrappedKey = await wrapDekBytes(dekBytes, pin, salt);
  return { salt, wrappedKey };
};

// 改密时仅重包装同一份 DEK（存量 v1 首次改密时提取原派生字节升级为 v2），无需重写历史密文
export const rotateVaultEnvelope = async (
  oldPin: string,
  oldSaltHex: string,
  oldWrappedKey: string | null | undefined,
  newPin: string
) => {
  const dekBytes = oldWrappedKey
    ? await unwrapDekBytes(oldWrappedKey, oldPin, oldSaltHex)
    : await deriveRawKeyBytes(oldPin, oldSaltHex);
  const newSalt = bytesToHex(getSecureRandomBytes(16));
  const newWrappedKey = await wrapDekBytes(dekBytes, newPin, newSalt);
  return { salt: newSalt, wrappedKey: newWrappedKey };
};

const resolveDataKeyBytes = async (pin: string, saltHex: string): Promise<Uint8Array> => {
  if (activeWrappedKey && activeSessionSalt) {
    return await unwrapDekBytes(activeWrappedKey, pin, activeSessionSalt);
  }
  return await deriveRawKeyBytes(pin, saltHex);
};

// 统一 WebCrypto 与 Hermes @noble 纯 TS 双引擎实现标准 AES-GCM-256 加密，杜绝明文降级
export const encryptNote = async (plaintext: string, pin: string, saltHex: string): Promise<string> => {
  const dataKeyBytes = await resolveDataKeyBytes(pin, saltHex);
  const iv = getSecureRandomBytes(12);
  const cipherBytes = await aesGcmEncryptRaw(dataKeyBytes, iv, new TextEncoder().encode(plaintext || ''));
  return JSON.stringify({
    v: 1,
    cipher: bytesToBase64(cipherBytes),
    iv: bytesToBase64(iv),
    salt: saltHex,
  });
};

export const decryptNote = async (envelopeStr: string, pin: string): Promise<string> => {
  if (!envelopeStr) return '';
  const envelope = typeof envelopeStr === 'string' ? JSON.parse(envelopeStr) : envelopeStr;
  if (!envelope.iv || !envelope.salt) {
    throw new Error('密文信封格式无效，缺少必要加密参数');
  }
  const dataKeyBytes = await resolveDataKeyBytes(pin, envelope.salt);
  const plainBytes = await aesGcmDecryptRaw(dataKeyBytes, base64ToBytes(envelope.iv), base64ToBytes(envelope.cipher));
  return new TextDecoder().decode(plainBytes);
};
