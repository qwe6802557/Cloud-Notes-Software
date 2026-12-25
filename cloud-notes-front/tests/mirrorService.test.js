const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MirrorService = require('../electron/mirrorService');
const { sanitizeSegment } = MirrorService;

const createServiceFixture = () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-notes-mirror-test-'));
    const userDataDir = path.join(tmpBase, 'userData');
    const mirrorRootA = path.join(tmpBase, 'mirror-a');
    const mirrorRootB = path.join(tmpBase, 'mirror-b');
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.mkdirSync(mirrorRootA, { recursive: true });
    fs.mkdirSync(mirrorRootB, { recursive: true });

    let nextChosenDir = mirrorRootA;
    const service = new MirrorService({
        getUserDataPath: () => userDataDir,
        dialog: {
            showOpenDialog: async () => ({ canceled: false, filePaths: [nextChosenDir] })
        },
        shell: {
            openPath: async () => ''
        }
    });

    return {
        tmpBase,
        userDataDir,
        mirrorRootA,
        mirrorRootB,
        service,
        setNextDir: dir => { nextChosenDir = dir; },
        cleanup: () => fs.rmSync(tmpBase, { recursive: true, force: true })
    };
};

test('sanitizeSegment 应拦截非法路径符与 Windows 保留设备名', () => {
    assert.equal(sanitizeSegment('CON'), '_CON');
    assert.equal(sanitizeSegment('nul.txt'), '_nul.txt');
    assert.equal(sanitizeSegment('COM1'), '_COM1');
    assert.equal(sanitizeSegment('..'), '未命名');
    assert.equal(sanitizeSegment('a/b\\c:d'), 'a-b-c-d');
});

test('fullSync 全量重建应精确删除已移除孤儿文件及升级为加密的旧明文残留', async () => {
    const fixture = createServiceFixture();
    try {
        const { service, mirrorRootA } = fixture;
        await service.setActiveUser('user-a');
        await service.selectDir(null);

        const initial = await service.runSync({
            userId: 'user-a',
            fullSync: true,
            serverTime: '2026-12-25T00:00:00.000Z',
            notebooks: [{ _id: 'nb1', name: '工作本', isEncrypted: false }],
            items: [
                { _id: 'n1', title: '保留笔记', content: 'plain-1', notebookId: 'nb1', type: 'note' },
                { _id: 'n2', title: '稍后加密', content: 'secret-plain-before', notebookId: 'nb1', type: 'note' },
                { _id: 'n3', title: '稍后删除', content: 'will-vanish', notebookId: 'nb1', type: 'note' }
            ]
        });
        assert.equal(initial.ok, true);
        assert.equal(initial.stats.written, 3);

        const p1 = path.join(mirrorRootA, '工作本', '保留笔记.md');
        const p2 = path.join(mirrorRootA, '工作本', '稍后加密.md');
        const p3 = path.join(mirrorRootA, '工作本', '稍后删除.md');
        assert.equal(fs.existsSync(p1), true);
        assert.equal(fs.existsSync(p2), true);
        assert.equal(fs.existsSync(p3), true);

        const rebuild = await service.runSync({
            userId: 'user-a',
            fullSync: true,
            serverTime: '2026-12-25T01:00:00.000Z',
            notebooks: [{ _id: 'nb1', name: '工作本', isEncrypted: false }],
            items: [
                { _id: 'n1', title: '保留笔记', content: 'plain-1', notebookId: 'nb1', type: 'note' },
                { _id: 'n2', title: '稍后加密', content: '', isEncrypted: true, notebookId: 'nb1', type: 'note' }
            ]
        });
        assert.equal(rebuild.ok, true);
        assert.equal(rebuild.stats.skippedEncrypted, 1);
        assert.equal(rebuild.stats.removed, 2);
        assert.equal(fs.existsSync(p1), true);
        assert.equal(fs.existsSync(p2), false, '升级为加密后的历史明文必须被彻底清除');
        assert.equal(fs.existsSync(p3), false, '云端已删除的孤儿笔记必须被彻底清除');
    } finally {
        fixture.cleanup();
    }
});

test('MirrorService 应按 userId 分槽隔离配置并拒绝跨账号写入同一镜像目录', async () => {
    const fixture = createServiceFixture();
    try {
        const { service, mirrorRootA } = fixture;

        await service.setActiveUser('user-a');
        await service.selectDir(null);
        const syncA = await service.runSync({
            userId: 'user-a',
            fullSync: true,
            serverTime: '2026-12-25T02:00:00.000Z',
            notebooks: [{ _id: 'nbA', name: 'A本', isEncrypted: false }],
            items: [{ _id: 'na1', title: 'A文档', content: 'from A', notebookId: 'nbA', type: 'note' }]
        });
        assert.equal(syncA.ok, true);

        // 切换至账号 B，配置槽应为空而非继承账号 A 的 rootDir
        const cfgB = await service.setActiveUser('user-b');
        assert.equal(cfgB.rootDir, '');

        // 即使账号 B 手动选中了账号 A 的同一目录，也应因 ownerUserId 冲突被拒绝覆写
        fixture.setNextDir(mirrorRootA);
        await service.selectDir(null);
        const blocked = await service.runSync({
            userId: 'user-b',
            fullSync: true,
            serverTime: '2026-12-25T03:00:00.000Z',
            notebooks: [{ _id: 'nbB', name: 'B本', isEncrypted: false }],
            items: [{ _id: 'nb1', title: 'B文档', content: 'from B', notebookId: 'nbB', type: 'note' }]
        });
        assert.equal(blocked.ok, false);
        assert.match(blocked.error, /其他账号/);
    } finally {
        fixture.cleanup();
    }
});

test('MirrorService.resolveSafePath 应阻断路径穿越与越界写入', () => {
    const fixture = createServiceFixture();
    try {
        const { service, mirrorRootA } = fixture;
        assert.equal(service.resolveSafePath(mirrorRootA, '../escape.md'), null);
        assert.equal(service.resolveSafePath(mirrorRootA, path.resolve(mirrorRootA, 'abs.md')), null);
        const safe = service.resolveSafePath(mirrorRootA, '工作本/正常笔记.md');
        assert.ok(safe && safe.startsWith(path.resolve(mirrorRootA)));
    } finally {
        fixture.cleanup();
    }
});
