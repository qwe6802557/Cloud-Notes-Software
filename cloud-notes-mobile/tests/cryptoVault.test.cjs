const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const vaultPath = path.resolve(__dirname, '../src/utils/cryptoVault.ts');
const originalCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
const originalExpo = globalThis.expo;

const restoreGlobals = () => {
  if (originalCryptoDescriptor) {
    Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor);
  }
  if (originalExpo === undefined) {
    delete globalThis.expo;
  } else {
    globalThis.expo = originalExpo;
  }
};

describe('cryptoVault 真实模块双引擎加解密与密钥轮换测试', () => {
  afterEach(() => {
    restoreGlobals();
  });

  it('WebCrypto 引擎下应支持 DEK 信封初始化、加解密往返、改密不破坏旧密文及错口令拒绝', async () => {
    const vault = loadFreshTsModule(vaultPath);
    const lockEvents = [];
    const unsub = vault.subscribeVaultLock(unlocked => lockEvents.push(unlocked));

    const { salt, wrappedKey } = await vault.createFreshVaultEnvelope('Pin@2026');
    assert.equal(salt.length, 32);

    vault.setSessionKey('Pin@2026', salt, wrappedKey);
    assert.equal(vault.hasSessionKey(), true);
    assert.deepEqual(lockEvents, [true]);

    const secretText = '零知识端到端加密笔记正文 — Cloud Notes';
    const cipherEnvelope = await vault.encryptNote(secretText, 'Pin@2026', salt);
    assert.equal(cipherEnvelope.includes(secretText), false);
    assert.equal(await vault.decryptNote(cipherEnvelope, 'Pin@2026'), secretText);

    // 改密重包装同一份 DEK 后，新口令应能无损解密历史密文
    const rotated = await vault.rotateVaultEnvelope('Pin@2026', salt, wrappedKey, 'NewPin#9999');
    vault.setSessionKey('NewPin#9999', rotated.salt, rotated.wrappedKey);
    assert.equal(await vault.decryptNote(cipherEnvelope, 'NewPin#9999'), secretText);

    // 错误口令必须抛错
    await assert.rejects(() => vault.decryptNote(cipherEnvelope, 'WrongPin000'));

    vault.clearSessionKey();
    unsub();
    assert.equal(vault.hasSessionKey(), false);
    assert.equal(lockEvents[lockEvents.length - 1], false);
  });

  it('Hermes 无 WebCrypto 环境下应回退 @noble 纯 TS 与 expo.uuidv4 熵源并与 WebCrypto 互通', async () => {
    const webVault = loadFreshTsModule(vaultPath);
    const { salt, wrappedKey } = await webVault.createFreshVaultEnvelope('CrossEngine1');
    webVault.setSessionKey('CrossEngine1', salt, wrappedKey);
    const encryptedByWebCrypto = await webVault.encryptNote('跨端互通密文内容', 'CrossEngine1', salt);

    Object.defineProperty(globalThis, 'crypto', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    globalThis.expo = {
      uuidv4: () => crypto.randomUUID(),
    };

    const nobleVault = loadFreshTsModule(vaultPath);
    nobleVault.setSessionKey('CrossEngine1', salt, wrappedKey);

    const decryptedByNoble = await nobleVault.decryptNote(encryptedByWebCrypto, 'CrossEngine1');
    assert.equal(decryptedByNoble, '跨端互通密文内容');

    const encryptedByNoble = await nobleVault.encryptNote('Hermes 端新加密内容', 'CrossEngine1', salt);
    restoreGlobals();

    const webVault2 = loadFreshTsModule(vaultPath);
    webVault2.setSessionKey('CrossEngine1', salt, wrappedKey);
    assert.equal(await webVault2.decryptNote(encryptedByNoble, 'CrossEngine1'), 'Hermes 端新加密内容');
  });
});
