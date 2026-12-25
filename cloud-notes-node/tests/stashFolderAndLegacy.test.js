const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');

const QuickMemo = require('../src/models/QuickMemo');
const StashFile = require('../src/models/StashFile');
const config = require('../src/config');
const stashFolderService = require('../src/services/stashFolderService');
const stashController = require('../src/controllers/stashController');
const { buildFolderScopeFilter } = require('../src/utils/stashHelpers');

const orig = {
    qmFind: QuickMemo.find,
    qmUpdateMany: QuickMemo.updateMany,
    sfFind: StashFile.find,
    sfCreate: StashFile.create,
    sfDeleteMany: StashFile.deleteMany,
    sfUpdateMany: StashFile.updateMany,
    uploadsPath: config.uploads.path,
    quotaBytes: config.quickNotes.permanentQuotaBytes
};

afterEach(() => {
    QuickMemo.find = orig.qmFind;
    QuickMemo.updateMany = orig.qmUpdateMany;
    StashFile.find = orig.sfFind;
    StashFile.create = orig.sfCreate;
    StashFile.deleteMany = orig.sfDeleteMany;
    StashFile.updateMany = orig.sfUpdateMany;
    config.uploads.path = orig.uploadsPath;
    config.quickNotes.permanentQuotaBytes = orig.quotaBytes;
});

describe('Wave B2 随心记嵌套子目录服务与旧 /stash 加固测试', () => {
    it('buildFolderScopeFilter 对嵌套路径 a/b 仅按前缀匹配 relativePath，绝不匹配顶层 folderName', () => {
        const nested = buildFolderScopeFilter('a/b', 'a/b', {
            folderField: 'attachment.folderName',
            relativePathField: 'attachment.relativePath'
        });
        assert.equal(nested.$or.length, 1);
        assert.equal(nested.$or[0]['attachment.relativePath'].$regex, '^a/b/');

        const topLevel = buildFolderScopeFilter('a', 'a', {
            folderField: 'attachment.folderName',
            relativePathField: 'attachment.relativePath'
        });
        assert.equal(topLevel.$or[0]['attachment.folderName'], 'a');
        assert.equal(topLevel.$or[1]['attachment.relativePath'].$regex, '^a/');
    });

    it('stashFolderService.promoteFolder 应合并计算配额并拦截超 2GB 永久区转存', async () => {
        const userId = new mongoose.Types.ObjectId();
        config.quickNotes.permanentQuotaBytes = 100;

        let qmCalls = 0;
        QuickMemo.find = () => ({
            select: () => ({
                lean: async () => {
                    qmCalls += 1;
                    return qmCalls === 1
                        ? [{ _id: 'm1', attachment: { size: 60 }, content: '' }]
                        : [{ storageType: 'permanent', attachment: { size: 50 }, content: '' }];
                }
            })
        });
        StashFile.find = () => ({
            select: () => ({
                lean: async () => []
            })
        });

        await assert.rejects(
            () => stashFolderService.promoteFolder({ userId, rawFolderName: 'docs/sub', includeQuickMemo: true }),
            /超出 2GB 上限/
        );
    });

    it('stashController.uploadFile 应钳制异常 2099 年 batchExpireAt 并在建库失败时自动清理磁盘孤儿文件', async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-notes-stash-test-'));
        const stashDir = path.join(tmpDir, 'stash');
        fs.mkdirSync(stashDir, { recursive: true });
        config.uploads.path = tmpDir;

        const file1 = path.join(stashDir, 't1.txt');
        const file2 = path.join(stashDir, 't2.txt');
        fs.writeFileSync(file1, 'ok');
        fs.writeFileSync(file2, 'will-fail');

        try {
            let capturedExpireAt = null;
            StashFile.create = async doc => {
                capturedExpireAt = doc.expireAt;
                return { ...doc, _id: 'sf1', toObject: () => ({ ...doc, _id: 'sf1' }) };
            };

            const res1 = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
            await new Promise((resolve, reject) => {
                stashController.uploadFile(
                    {
                        user: { _id: new mongoose.Types.ObjectId() },
                        protocol: 'https',
                        get: () => 'notes.test',
                        file: { filename: 't1.txt', originalname: 't1.txt', path: file1, size: 2, mimetype: 'text/plain' },
                        body: { storageType: 'temp', batchExpireAt: '2099-01-01T00:00:00.000Z' }
                    },
                    res1,
                    reject
                );
                setImmediate(resolve);
            });

            const maxAllowedMs = Date.now() + 7 * 24 * 60 * 60 * 1000 + 5000;
            assert.ok(capturedExpireAt instanceof Date);
            assert.ok(capturedExpireAt.getTime() <= maxAllowedMs, '临时过期时间必须钳制在 7 天以内');

            StashFile.create = async () => {
                throw new Error('db write failed');
            };
            const err = await new Promise(resolve => {
                stashController.uploadFile(
                    {
                        user: { _id: new mongoose.Types.ObjectId() },
                        protocol: 'https',
                        get: () => 'notes.test',
                        file: { filename: 't2.txt', originalname: 't2.txt', path: file2, size: 9, mimetype: 'text/plain' },
                        body: { storageType: 'temp' }
                    },
                    res1,
                    e => resolve(e)
                );
            });
            assert.match(err.message, /db write failed/);
            assert.equal(fs.existsSync(file2), false, '建库失败时必须立即清理已落盘的孤儿文件');
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
