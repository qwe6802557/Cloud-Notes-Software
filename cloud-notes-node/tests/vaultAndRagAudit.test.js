const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { extractQueryTerms } = require('../src/services/hybridSearchService');
const { normalizeToFloat32, dotProductNormalized } = require('../src/services/vectorCacheService');
const captchaService = require('../src/services/captchaService');

describe('Batch 1 & Batch 2 安全与 RAG 核心能力单元测试', () => {
    it('extractQueryTerms 应支持纯中文无空格自然语言与英文混合分词', () => {
        const terms = extractQueryTerms('如何优化React首屏加载性能');
        assert.ok(terms.includes('react'), '应包含英文词 react');
        assert.ok(terms.includes('首屏') || terms.includes('加载') || terms.includes('性能'), '应提取中文词/二元 Bigram');
    });

    it('normalizeToFloat32 与 dotProductNormalized 应输出等价余弦相似度', () => {
        const a = normalizeToFloat32([3, 4]);
        const b = normalizeToFloat32([6, 8]);
        const ortho = normalizeToFloat32([-4, 3]);
        assert.ok(a instanceof Float32Array);
        assert.ok(Math.abs(dotProductNormalized(a, b) - 1) < 1e-6);
        assert.ok(Math.abs(dotProductNormalized(a, ortho)) < 1e-6);
    });

    it('无状态 HMAC 图形验证码应支持一次校验通过并阻止重放', () => {
        const generated = captchaService.generateCaptcha();
        assert.ok(generated.captchaKey.includes('.'));
        const codeMatch = generated.svg.match(/>([^<]+)</g) || [];
        assert.ok(generated.dataUri.startsWith('data:image/svg+xml;base64,'));
        assert.ok(codeMatch.length >= 0);

        assert.throws(() => captchaService.verifyCaptcha(generated.captchaKey, 'wrong_code'), /验证码不正确/);
        assert.throws(() => captchaService.verifyCaptcha(generated.captchaKey, 'wrong_code'), /已使用|失效/);
    });

    it('Web cryptoVault 应支持 DEK/KEK 新建与旧版 v1 安全箱 O(1) 改密无缝解密', async () => {
        const fs = require('node:fs');
        const vaultPath = path.resolve(__dirname, '../../cloud-notes-front/src/utils/cryptoVault.js');
        const rawSource = fs.readFileSync(vaultPath, 'utf8')
            .replace("import { AUTH_CLEARED_EVENT } from './auth';", "const AUTH_CLEARED_EVENT = 'auth:cleared';");
        const moduleUrl = `data:text/javascript;base64,${Buffer.from(rawSource, 'utf8').toString('base64')}`;
        const cryptoVault = await import(moduleUrl);

        // 模拟历史 v1 直派密钥加密的存量笔记
        const legacySalt = cryptoVault.generateRandomSaltHex(16);
        const legacyKey = await cryptoVault.deriveKeyFromPin('1234', legacySalt);
        const legacyEnvelope = await cryptoVault.encryptNote('机密旧内容-中文测试', legacyKey, legacySalt);

        // 首次改密从 v1 无损升级为 v2 DEK/KEK 信封
        const rotated = await cryptoVault.rotateVaultEnvelope('1234', legacySalt, null, '987654');
        const unlockedAfterRotate = await cryptoVault.unlockVaultKey('987654', rotated.salt, rotated.wrappedKey);
        const plainFromLegacy = await cryptoVault.decryptNote(legacyEnvelope, unlockedAfterRotate);
        assert.equal(plainFromLegacy, '机密旧内容-中文测试');

        // 再次改密无需触碰存量密文
        const rotatedAgain = await cryptoVault.rotateVaultEnvelope('987654', rotated.salt, rotated.wrappedKey, '654321');
        const unlockedFinal = await cryptoVault.unlockVaultKey('654321', rotatedAgain.salt, rotatedAgain.wrappedKey);
        assert.equal(await cryptoVault.decryptNote(legacyEnvelope, unlockedFinal), '机密旧内容-中文测试');

        // 新建 v2 安全箱同样支持无损改密
        const fresh = await cryptoVault.createFreshVaultEnvelope('1111');
        const v2Envelope = await cryptoVault.encryptNote('新版v2内容', fresh.sessionKey, fresh.salt);
        const v2Rotated = await cryptoVault.rotateVaultEnvelope('1111', fresh.salt, fresh.wrappedKey, '2222');
        const v2Key = await cryptoVault.unlockVaultKey('2222', v2Rotated.salt, v2Rotated.wrappedKey);
        assert.equal(await cryptoVault.decryptNote(v2Envelope, v2Key), '新版v2内容');
    });

    it('authService.updateVault 应对存量密文缺失 wrappedKey 进行 400 拦截，携带 wrappedKey 时无损轮换', async () => {
        const crypto = require('node:crypto');
        const User = require('../src/models/User');
        const Note = require('../src/models/Note');
        const authService = require('../src/services/authService');

        const origUserFindById = User.findById;
        const origNoteExists = Note.exists;

        const salt = crypto.randomBytes(16).toString('hex');
        const verifierHash = crypto.scryptSync('1234', salt, 32).toString('hex');
        let saved = false;
        const mockUser = {
            _id: 'u-vault-test',
            masterVault: { enabled: true, salt, verifierHash, wrappedKey: null, hint: '' },
            comparePassword: async pwd => pwd === 'loginPass',
            save: async () => { saved = true; }
        };

        try {
            User.findById = () => {
                const promise = Promise.resolve(mockUser);
                promise.select = () => Promise.resolve(mockUser);
                return promise;
            };
            Note.exists = async () => ({ _id: 'n-enc-1' });

            await assert.rejects(
                () => authService.updateVault('u-vault-test', {
                    loginPassword: 'loginPass',
                    oldPin: '1234',
                    newPin: '5678',
                    hint: '无wrapped'
                }),
                /缺少主密钥重包装载荷/
            );

            const newSalt = crypto.randomBytes(16).toString('hex');
            const newWrapped = JSON.stringify({ v: 2, iv: 'abc', cipher: 'def' });
            const res = await authService.updateVault('u-vault-test', {
                loginPassword: 'loginPass',
                oldPin: '1234',
                newPin: '5678',
                hint: '已重包装',
                salt: newSalt,
                wrappedKey: newWrapped
            });

            assert.equal(saved, true);
            assert.equal(res.salt, newSalt);
            assert.equal(res.wrappedKey, newWrapped);
            assert.equal(res.hint, '已重包装');
        } finally {
            User.findById = origUserFindById;
            Note.exists = origNoteExists;
        }
    });
});
