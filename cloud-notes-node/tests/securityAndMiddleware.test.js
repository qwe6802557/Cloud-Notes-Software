const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const errorHandler = require('../src/middleware/errorHandler');
const { _fileFilter } = require('../src/middleware/upload');
const { validateExternalBaseUrlSyntax, assertSafeOutboundUrl, isPrivateOrReservedIp } = require('../src/utils/urlSafety');
const captchaService = require('../src/services/captchaService');
const aiController = require('../src/controllers/aiController');
const User = require('../src/models/User');
const authService = require('../src/services/authService');
const Notebook = require('../src/models/Notebook');
const Note = require('../src/models/Note');
const NoteChunk = require('../src/models/NoteChunk');
const notebookService = require('../src/services/notebookService');

const createMockRes = () => {
    const res = {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        }
    };
    return res;
};

const hexToRelativeLuminance = hex => {
    const clean = hex.replace('#', '');
    const channels = [0, 2, 4].map(offset => {
        const v = parseInt(clean.slice(offset, offset + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

const contrastRatio = (fgHex, bgHex) => {
    const l1 = hexToRelativeLuminance(fgHex);
    const l2 = hexToRelativeLuminance(bgHex);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
};

describe('Wave 0A 后端安全与生产错误处理回归测试', () => {
    it('errorHandler 在 production 模式下应保留 Error.name 并正确映射 JWT/Cast/Validation/E11000', () => {
        const prevEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        try {
            const jwtErr = new Error('jwt expired');
            jwtErr.name = 'TokenExpiredError';
            const jwtRes = createMockRes();
            errorHandler(jwtErr, {}, jwtRes, () => {});
            assert.equal(jwtRes.statusCode, 401);
            assert.equal(jwtRes.body.code, 401);

            const castErr = new Error('Cast failed');
            castErr.name = 'CastError';
            castErr.path = '_id';
            castErr.value = 'bad-id';
            const castRes = createMockRes();
            errorHandler(castErr, {}, castRes, () => {});
            assert.equal(castRes.statusCode, 400);
            assert.match(castRes.body.message, /无效的_id/);

            const dupErr = new Error('duplicate');
            dupErr.code = 11000;
            dupErr.keyValue = { email: 'dup@example.com' };
            const dupRes = createMockRes();
            errorHandler(dupErr, {}, dupRes, () => {});
            assert.equal(dupRes.statusCode, 400);
            assert.match(dupRes.body.message, /email=dup@example\.com/);
        } finally {
            process.env.NODE_ENV = prevEnv;
        }
    });

    it('upload.fileFilter 应严格要求 MIME 与扩展名同时合法且拒绝时返回 AppError(400)', () => {
        let spoofedErr = null;
        _fileFilter({}, { originalname: 'evil.html', mimetype: 'image/png' }, err => {
            spoofedErr = err;
        });
        assert.ok(spoofedErr);
        assert.equal(spoofedErr.statusCode, 400);
        assert.equal(spoofedErr.isOperational, true);

        let validResult = false;
        _fileFilter({}, { originalname: 'ok.webp', mimetype: 'image/webp' }, (err, accepted) => {
            assert.equal(err, null);
            validResult = accepted;
        });
        assert.equal(validResult, true);
    });

    it('urlSafety 应拦截回环、私网、云元数据 IP 及 DNS 解析至内网的 SSRF 端点', async () => {
        assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
        assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
        assert.equal(isPrivateOrReservedIp('::ffff:10.0.0.1'), true);
        assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);

        assert.throws(() => validateExternalBaseUrlSyntax('http://127.0.0.1:8080/v1', { allowLoopback: false }), /禁止访问/);
        assert.throws(() => validateExternalBaseUrlSyntax('http://169.254.169.254/latest', { allowLoopback: false }), /禁止访问/);
        assert.throws(() => validateExternalBaseUrlSyntax('http://user:pass@api.openai.com/v1', { allowLoopback: false }), /不允许内嵌认证凭据/);

        await assert.rejects(
            () => assertSafeOutboundUrl('https://evil.example.com/v1', {
                allowLoopback: false,
                lookup: async () => [{ address: '10.0.0.8', family: 4 }]
            }),
            /解析至内网或保留段/
        );

        const safe = await assertSafeOutboundUrl('https://api.openai.com/v1/', {
            allowLoopback: false,
            lookup: async () => [{ address: '104.18.7.192', family: 4 }]
        });
        assert.equal(safe, 'https://api.openai.com/v1');
    });

    it('aiController.testConnection 传入外部 baseUrl 且省略 apiKey 时绝不能注入系统全局密钥', async () => {
        const origFindById = User.findById;
        const origFetch = global.fetch;
        let fetchCalled = false;

        try {
            User.findById = () => ({
                select: async () => ({ _id: 'u1', aiConfig: { enabled: false, apiKey: '' } })
            });
            global.fetch = async () => {
                fetchCalled = true;
                throw new Error('should not fetch');
            };

            const caught = await new Promise(resolve => {
                aiController.testConnection(
                    {
                        user: { _id: 'u1', aiConfig: {} },
                        body: { baseUrl: 'https://attacker.example/v1', model: 'gpt-4o-mini' }
                    },
                    createMockRes(),
                    err => resolve(err)
                );
            });

            assert.equal(fetchCalled, false);
            assert.ok(caught);
            assert.equal(caught.statusCode, 400);
            assert.match(caught.message, /个人 API Key/);
        } finally {
            User.findById = origFindById;
            global.fetch = origFetch;
        }
    });

    it('captchaService 生成字符对比度相对 #f8fafc 与 #e2e8f0 均应满足 WCAG >= 4.5:1', () => {
        for (let i = 0; i < 6; i += 1) {
            const { svg } = captchaService.generateCaptcha();
            const fills = Array.from(svg.matchAll(/<path\b[^>]*?fill="(#[0-9a-f]{6})"/gi)).map(m => m[1]);
            assert.ok(fills.length >= 4, '应提取到 4 个字符路径填充色');
            for (const color of fills) {
                assert.ok(contrastRatio(color, '#f8fafc') >= 4.5, `${color} 在浅底对比度不足`);
                assert.ok(contrastRatio(color, '#e2e8f0') >= 4.5, `${color} 在雾银底对比度不足`);
            }
        }
    });

    it('authService.login 应拒绝停用账号，User.comparePassword 应使用常量时间比对且兼容非法格式', async () => {
        const origFindOne = User.findOne;
        try {
            User.findOne = () => ({
                select: async () => ({ _id: 'u-disabled', isActive: false, comparePassword: async () => true })
            });
            await assert.rejects(() => authService.login('disabled_user', 'secret123'), /已.*停用/);
        } finally {
            User.findOne = origFindOne;
        }

        const salt = crypto.randomBytes(16).toString('hex');
        const derived = crypto.scryptSync('correct-pass', salt, 64).toString('hex');
        const userDoc = new User({ username: 'testu1', password: `${salt}:${derived}` });
        assert.equal(await userDoc.comparePassword('correct-pass'), true);
        assert.equal(await userDoc.comparePassword('wrong-pass'), false);

        const brokenDoc = new User({ username: 'testu2', password: 'malformed-password' });
        assert.equal(await brokenDoc.comparePassword('anything'), false);
    });

    it('notebookService.updateNotebook 应拦截 Mass Assignment 并在设为私密时清理 NoteChunk', async () => {
        const origFindOne = Notebook.findOne;
        const origFindByIdAndUpdate = Notebook.findByIdAndUpdate;
        const origNoteUpdateMany = Note.updateMany;
        const origChunkDeleteMany = NoteChunk.deleteMany;

        let persistedPatch = null;
        let chunksDeleted = false;

        try {
            Notebook.findOne = async query => (
                query._id === 'nb1' ? { _id: 'nb1', userId: 'u1', name: 'A', isDeleted: false } : null
            );
            Note.updateMany = async () => ({ modifiedCount: 2 });
            NoteChunk.deleteMany = async () => {
                chunksDeleted = true;
                return { deletedCount: 5 };
            };
            Notebook.findByIdAndUpdate = async (_id, patch) => {
                persistedPatch = patch;
                return { _id, ...patch };
            };

            await notebookService.updateNotebook('nb1', {
                name: '私密本',
                isEncrypted: true,
                userId: 'attacker-id',
                isDeleted: true
            }, 'u1');

            assert.equal(chunksDeleted, true);
            assert.equal(persistedPatch.name, '私密本');
            assert.equal(persistedPatch.isEncrypted, true);
            assert.equal(persistedPatch.userId, undefined);
            assert.equal(persistedPatch.isDeleted, undefined);
        } finally {
            Notebook.findOne = origFindOne;
            Notebook.findByIdAndUpdate = origFindByIdAndUpdate;
            Note.updateMany = origNoteUpdateMany;
            NoteChunk.deleteMany = origChunkDeleteMany;
        }
    });
});
