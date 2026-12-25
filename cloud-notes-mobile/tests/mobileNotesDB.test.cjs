const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { installModuleStubs, loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const mobileRoot = path.resolve(__dirname, '..');
const notesDbPath = path.join(mobileRoot, 'src', 'utils', 'storage', 'mobileNotesDB.ts');

describe('mobileNotesDB 本地快照、突变队列与临时ID重映射测试', () => {
  let cleanupStubs;
  let storage;
  let db;

  beforeEach(() => {
    storage = new Map();
    cleanupStubs = installModuleStubs({
      '@react-native-async-storage/async-storage': {
        getItem: async key => (storage.has(key) ? storage.get(key) : null),
        setItem: async (key, val) => {
          storage.set(key, val);
        },
        removeItem: async key => {
          storage.delete(key);
        },
        getAllKeys: async () => Array.from(storage.keys()),
        multiGet: async keys => keys.map(k => [k, storage.has(k) ? storage.get(k) : null]),
      },
    });
    db = loadFreshTsModule(notesDbPath);
  });

  afterEach(() => {
    cleanupStubs?.();
  });

  it('saveNoteCache 增量合并保留已有版本与加密元数据', async () => {
    await db.saveNoteCache({
      id: 'note-1',
      title: '初稿',
      content: '正文',
      notebookId: 'nb-1',
      contentVersion: 3,
      isEncrypted: true,
      encryptedData: 'cipher_v1',
      isDirty: true,
    });

    await db.saveNoteCache({
      id: 'note-1',
      title: '修订标题',
    });

    const cached = await db.getNoteCache('note-1');
    assert.equal(cached.title, '修订标题');
    assert.equal(cached.contentVersion, 3);
    assert.equal(cached.isEncrypted, true);
    assert.equal(cached.encryptedData, 'cipher_v1');
  });

  it('离线新建后继续编辑并完成 remapLocalNoteId 时保留后续编辑与别名解析', async () => {
    const created = await db.createOfflineNote({
      title: '离线随笔',
      content: '第一段',
      notebookId: 'nb-1',
    });
    assert.ok(created.id.startsWith('local_'));

    await db.saveNoteCache({
      id: created.id,
      title: '离线随笔-续写',
      content: '第一段\n第二段',
      isDirty: true,
    });
    await db.enqueueMutation({
      noteId: created.id,
      action: 'update',
      payload: { title: '离线随笔-续写', content: '第一段\n第二段' },
    });

    await db.remapLocalNoteId(created.id, {
      id: 'remote-88',
      title: '离线随笔',
      content: '第一段',
      updatedAt: '2026-12-25T10:00:00.000Z',
      notebookId: 'nb-1',
      contentVersion: 1,
    });

    assert.equal(await db.resolveNoteId(created.id), 'remote-88');
    const remapped = await db.getNoteCache(created.id);
    assert.equal(remapped.id, 'remote-88');
    assert.equal(remapped.content, '第一段\n第二段');
    assert.equal(remapped.isDirty, true);

    const mutations = await db.getPendingMutations();
    assert.equal(mutations.every(m => m.noteId === 'remote-88'), true);
  });

  it('离线新建尚未同步即删除时直接清空未上云任务与缓存', async () => {
    const created = await db.createOfflineNote({
      title: '瞬时草稿',
      content: '待删',
      notebookId: 'nb-1',
    });
    await db.enqueueMutation({ noteId: created.id, action: 'delete' });

    assert.equal(await db.getPendingMutationCount(), 0);
    assert.equal(await db.getNoteCache(created.id), null);
  });

  it('同一笔记的多次 move 突变自动合并为最新目标并支持冲突读写', async () => {
    const seq1 = await db.enqueueMutation({
      noteId: 'n-9',
      action: 'move',
      payload: { notebookId: 'nb-1', targetParentId: 'f-1' },
    });
    const seq2 = await db.enqueueMutation({
      noteId: 'n-9',
      action: 'move',
      payload: { notebookId: 'nb-2', targetParentId: null },
    });
    assert.equal(seq1, seq2);

    const list = await db.getPendingMutations();
    assert.equal(list.length, 1);
    assert.equal(list[0].payload.notebookId, 'nb-2');
    assert.equal(list[0].payload.targetParentId, null);

    const retries = await db.incrementMutationRetry(seq1);
    assert.equal(retries, 1);

    await db.saveConflicts([
      {
        noteId: 'n-9',
        title: '冲突文档',
        localDraft: { title: '本地', content: 'A' },
        serverNote: { title: '远端', content: 'B' },
        detectedAt: '2026-12-25T10:00:00.000Z',
      },
    ]);
    const saved = await db.getSavedConflicts();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].noteId, 'n-9');
  });
});
