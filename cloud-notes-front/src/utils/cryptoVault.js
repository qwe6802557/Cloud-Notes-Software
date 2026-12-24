/* global globalThis */
import { AUTH_CLEARED_EVENT } from './auth';

let activeSessionKey = null;
let activeSessionSalt = null;
let activeWrappedKey = null;
const lockListeners = new Set();

const notifyLockListeners = () => {
    const isUnlocked = Boolean(activeSessionKey);
    lockListeners.forEach(listener => {
        try {
            listener(isUnlocked);
        } catch {}
    });
};

const getCrypto = () => {
    if (!globalThis.crypto?.subtle) {
        throw new Error('当前运行环境不支持 WebCrypto AES-GCM 加密');
    }
    return globalThis.crypto;
};

const hexToBytes = (hex) => {
    const clean = String(hex || '').trim();
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < clean.length; i += 2) {
        bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
    }
    return bytes;
};

const bytesToHex = (bytes) => {
    let hex = '';
    for (let i = 0; i < bytes.byteLength; i += 1) {
        hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
};

const bytesToBase64 = (bytes) => {
    if (typeof globalThis.btoa === 'function') {
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i += 1) {
            binary += String.fromCharCode(bytes[i]);
        }
        return globalThis.btoa(binary);
    }
    return Buffer.from(bytes).toString('base64');
};

const base64ToBytes = (base64) => {
    if (typeof globalThis.atob === 'function') {
        const binary = globalThis.atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }
    return new Uint8Array(Buffer.from(base64, 'base64'));
};

// 生成随机十六进制盐值
export const generateRandomSaltHex = (byteLength = 16) => {
    const cryptoApi = getCrypto();
    const saltBytes = cryptoApi.getRandomValues(new Uint8Array(byteLength));
    return bytesToHex(saltBytes);
};

// 通过 PBKDF2-SHA256 从口令与盐值派生原始 256 位密钥字节（与历史 v1 deriveKeyFromPin 逐位一致）
export const deriveRawBitsFromPin = async (pin, saltHex) => {
    const cryptoApi = getCrypto();
    const enc = new TextEncoder();
    const pinBuffer = enc.encode(String(pin).trim());
    const saltBytes = hexToBytes(saltHex);

    const baseKey = await cryptoApi.subtle.importKey(
        'raw',
        pinBuffer,
        'PBKDF2',
        false,
        ['deriveBits']
    );

    const bits = await cryptoApi.subtle.deriveBits(
        {
            name: 'PBKDF2',
            salt: saltBytes,
            iterations: 100000,
            hash: 'SHA-256'
        },
        baseKey,
        256
    );
    return new Uint8Array(bits);
};

// 导入 32 字节原始 DEK 为不可导出 AES-GCM-256 会话密钥
export const importAesGcmKey = async (rawBytes) => {
    const cryptoApi = getCrypto();
    return await cryptoApi.subtle.importKey(
        'raw',
        rawBytes,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
};

// 派生 AES-GCM-256 密钥（兼容既有直接派生场景）
export const deriveKeyFromPin = async (pin, saltHex) => {
    const rawBits = await deriveRawBitsFromPin(pin, saltHex);
    return await importAesGcmKey(rawBits);
};

const wrapDekBytes = async (dekBytes, pin, saltHex) => {
    const cryptoApi = getCrypto();
    const kek = await deriveKeyFromPin(pin, saltHex);
    const iv = cryptoApi.getRandomValues(new Uint8Array(12));
    const cipherBuffer = await cryptoApi.subtle.encrypt(
        { name: 'AES-GCM', iv },
        kek,
        dekBytes
    );
    return JSON.stringify({
        v: 2,
        iv: bytesToBase64(iv),
        cipher: bytesToBase64(new Uint8Array(cipherBuffer))
    });
};

const unwrapDekBytes = async (wrappedKeyStr, pin, saltHex) => {
    const cryptoApi = getCrypto();
    const envelope = typeof wrappedKeyStr === 'string' ? JSON.parse(wrappedKeyStr) : wrappedKeyStr;
    const kek = await deriveKeyFromPin(pin, saltHex);
    const plainBuffer = await cryptoApi.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(envelope.iv) },
        kek,
        base64ToBytes(envelope.cipher)
    );
    return new Uint8Array(plainBuffer);
};

// 初始化全新随机 Master DEK 并使用口令派生 KEK 包装
export const createFreshVaultEnvelope = async (pin) => {
    const cryptoApi = getCrypto();
    const salt = generateRandomSaltHex(16);
    const dekBytes = cryptoApi.getRandomValues(new Uint8Array(32));
    const wrappedKey = await wrapDekBytes(dekBytes, pin, salt);
    const sessionKey = await importAesGcmKey(dekBytes);
    return { salt, wrappedKey, sessionKey };
};

// 解锁安全箱：有 wrappedKey 时解包主密钥，无 wrappedKey 时兼容历史 v1 直派密钥
export const unlockVaultKey = async (pin, saltHex, wrappedKey = null) => {
    if (wrappedKey) {
        const dekBytes = await unwrapDekBytes(wrappedKey, pin, saltHex);
        return await importAesGcmKey(dekBytes);
    }
    return await deriveKeyFromPin(pin, saltHex);
};

// 改密时仅重包装同一份 DEK（旧版 v1 首次改密时提取原派生字节升级为 v2 信封），历史密文零重写即可解密
export const rotateVaultEnvelope = async (oldPin, oldSaltHex, oldWrappedKey, newPin) => {
    const dekBytes = oldWrappedKey
        ? await unwrapDekBytes(oldWrappedKey, oldPin, oldSaltHex)
        : await deriveRawBitsFromPin(oldPin, oldSaltHex);
    const newSalt = generateRandomSaltHex(16);
    const newWrappedKey = await wrapDekBytes(dekBytes, newPin, newSalt);
    return { salt: newSalt, wrappedKey: newWrappedKey };
};

// 加密正文
export const encryptNote = async (plaintext, cryptoKey, saltHex) => {
    const cryptoApi = getCrypto();
    const enc = new TextEncoder();
    const iv = cryptoApi.getRandomValues(new Uint8Array(12));
    const encoded = enc.encode(plaintext || '');

    const ciphertextBuffer = await cryptoApi.subtle.encrypt(
        {
            name: 'AES-GCM',
            iv
        },
        cryptoKey,
        encoded
    );

    const cipherBytes = new Uint8Array(ciphertextBuffer);

    return JSON.stringify({
        v: 1,
        cipher: bytesToBase64(cipherBytes),
        iv: bytesToBase64(iv),
        salt: saltHex
    });
};

// 解密正文
export const decryptNote = async (envelopeStr, cryptoKey) => {
    if (!envelopeStr) return '';
    const cryptoApi = getCrypto();
    const envelope = typeof envelopeStr === 'string' ? JSON.parse(envelopeStr) : envelopeStr;
    const iv = base64ToBytes(envelope.iv);
    const cipherBytes = base64ToBytes(envelope.cipher);

    const decryptedBuffer = await cryptoApi.subtle.decrypt(
        {
            name: 'AES-GCM',
            iv
        },
        cryptoKey,
        cipherBytes
    );

    const dec = new TextDecoder();
    return dec.decode(decryptedBuffer);
};

// 会话密钥管理
export const setSessionKey = (key, saltHex, wrappedKey = null) => {
    activeSessionKey = key;
    activeSessionSalt = saltHex;
    activeWrappedKey = wrappedKey || null;
    notifyLockListeners();
};

export const getSessionKey = () => activeSessionKey;
export const getSessionSalt = () => activeSessionSalt;
export const getSessionWrappedKey = () => activeWrappedKey;

export const clearSessionKey = () => {
    activeSessionKey = null;
    activeSessionSalt = null;
    activeWrappedKey = null;
    notifyLockListeners();
};

export const hasSessionKey = () => Boolean(activeSessionKey);

export const subscribeVaultLock = (listener) => {
    lockListeners.add(listener);
    return () => lockListeners.delete(listener);
};

if (typeof window !== 'undefined') {
    window.addEventListener(AUTH_CLEARED_EVENT, () => {
        clearSessionKey();
    });
}

const cryptoVault = {
    generateRandomSaltHex,
    deriveRawBitsFromPin,
    importAesGcmKey,
    deriveKeyFromPin,
    createFreshVaultEnvelope,
    unlockVaultKey,
    rotateVaultEnvelope,
    encryptNote,
    decryptNote,
    setSessionKey,
    getSessionKey,
    getSessionSalt,
    getSessionWrappedKey,
    clearSessionKey,
    hasSessionKey,
    subscribeVaultLock
};

export default cryptoVault;
