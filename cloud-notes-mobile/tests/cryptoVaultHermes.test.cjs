const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

test('Hermes @noble 纯 JS 密码学引擎与 WebCrypto AES-GCM-256 跨引擎双向互通及 DEK/KEK 改密', async () => {
  const { gcm } = await import('@noble/ciphers/aes.js');
  const { pbkdf2Async } = await import('@noble/hashes/pbkdf2.js');
  const { sha256 } = await import('@noble/hashes/sha2.js');

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const pin = '1234';
  const newPin = '8888';
  const saltBytes = crypto.randomBytes(16);
  const newSaltBytes = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const plaintext = '跨端Hermes与WebCrypto互通中文密文-2026';

  // 1) @noble 派生密钥与 WebCrypto PBKDF2 原始字节应逐位完全一致
  const nobleKey = await pbkdf2Async(sha256, enc.encode(pin), saltBytes, { c: 100000, dkLen: 32 });
  const baseKey = await globalThis.crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const webKey = new Uint8Array(
    await globalThis.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' }, baseKey, 256)
  );
  assert.deepEqual(Buffer.from(nobleKey), Buffer.from(webKey));

  // 2) WebCrypto 加密 -> @noble 解密
  const webAesKey = await globalThis.crypto.subtle.importKey('raw', webKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const webCipher = new Uint8Array(
    await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, webAesKey, enc.encode(plaintext))
  );
  const noblePlain = dec.decode(gcm(nobleKey, iv).decrypt(webCipher));
  assert.equal(noblePlain, plaintext);

  // 3) @noble 加密 -> WebCrypto 解密
  const nobleCipher = gcm(nobleKey, iv).encrypt(enc.encode(plaintext));
  const webPlain = dec.decode(
    await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, webAesKey, nobleCipher)
  );
  assert.equal(webPlain, plaintext);

  // 4) 使用 @noble 模拟 Hermes 环境重包装 DEK 改密，再用新 PIN 经 WebCrypto 解包原 DEK 解密历史密文
  const dek = crypto.randomBytes(32);
  const wrapIv1 = crypto.randomBytes(12);
  const wrapIv2 = crypto.randomBytes(12);
  const wrappedV1 = gcm(nobleKey, wrapIv1).encrypt(dek);
  const unwrappedDek = gcm(nobleKey, wrapIv1).decrypt(wrappedV1);
  const newNobleKek = await pbkdf2Async(sha256, enc.encode(newPin), newSaltBytes, { c: 100000, dkLen: 32 });
  const wrappedV2 = gcm(newNobleKek, wrapIv2).encrypt(unwrappedDek);

  const noteCipher = gcm(dek, iv).encrypt(enc.encode(plaintext));
  const newWebKek = await globalThis.crypto.subtle.importKey('raw', newNobleKek, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const webUnwrappedDek = new Uint8Array(
    await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: wrapIv2 }, newWebKek, wrappedV2)
  );
  const webDekKey = await globalThis.crypto.subtle.importKey('raw', webUnwrappedDek, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const finalPlain = dec.decode(
    await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, webDekKey, noteCipher)
  );
  assert.equal(finalPlain, plaintext);
});
