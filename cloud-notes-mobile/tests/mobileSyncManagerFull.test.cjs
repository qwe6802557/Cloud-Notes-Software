const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { installModuleStubs, loadFreshTsModule } = require('./helpers/tsLoader.cjs');

const mobileRoot = path.resolve(__dirname, '..');
const syncManagerPath = path.join(mobileRoot, 'src', 'utils', 'storage', 'mobileSyncManager.ts');
const mobileNotesDbPath = path.join(mobileRoot, 'src', 'utils', 'storage', 'mobileNotesDB.ts');
const notesApiPath = path.join(mobileRoot, 'src', 'api', 'notesApi.ts');
const clientApiPath = path.join(mobileRoot, 'src', 'api', 'client.ts');
const searchEnginePath = path.join(mobileRoot, 'src', 'utils', 'search', 'mobileSearchEngine.ts');

describe('MobileSyncManager 队列重放、冲突裁决与生命周期卸载测试', () => {
  let cleanupStubs;
  let appStateRemoved;
  let dbState;
  let apiCalls;
  let manager;

  beforeEach(() => {
    appStateRemoved = false;
    dbState = {
      cacheMap: new Map(),
      idRemap: new Map(),
      pendingMutations: [],
      conflicts: [],
    };
    apiCalls = {
      create: [],
      update: [],
      star: [],
      move: [],
      delete: [],
    };

    cleanupStubs = installModuleStubs({
      'react-native': {
        Platform: { OS: 'android' },
        AppState: {
          addEventListener: () => ({
            remove: () => {
              appStateRemoved = true;
            },
          }),
        },
      },
      '@react-native-async-storage/async-storage': {
        getItem: async () => null,
        setItem: async () => undefined,
        removeItem: async () => undefined,
      },
      [notesApiPath]: {
        createNote: async payload => {
          apiCalls.create.push(payload);
          const id = payload.clientId?.startsWith('conflict_') ? 'forked_99' : 'real_id_88';
          return {
            code: 200,
            data: {
              _id: id,
              title: payload.title,
              content: payload.content,
              notebookId: payload.notebookId || 'nb-1',
              contentVersion: 1,
              updatedAt: '2026-12-25T10:00:00Z',
            },
          };
        },
        updateNote: async (id, payload) => {
          apiCalls.update.push({ id, payload });
          if (id === 'bad_400_note') {
            const err = new Error('Bad Request');
            err.status = 400;
            throw err;
          }
          return {
            code: 200,
            data: {
              _id: id,
              title: payload.title,
              content: payload.content,
              contentVersion: (payload.expectedVersion || 1) + 1,
              updatedAt: '2026-12-25T10:01:00Z',
            },
          };
        },
        getNoteDetail: async id => ({
          code: 200,
          data: {
            _id: id,
            title: '云端标题',
            content: '云端权威内容',
            notebookId: 'nb-1',
            contentVersion: 5,
            updatedAt: '2026-12-25T10:05:00Z',
          },
        }),
        getNotebooks: async () => ({
          code: 200,
          data: [{ _id: 'nb-1', title: '默认笔记本' }],
        }),
        createNotebook: async d => ({ code: 200, data: { _id: 'nb-conflict', ...d } }),
        deleteNote: async id => {
          apiCalls.delete.push(id);
          return { code: 200 };
        },
        updateNoteStarred: async (id, starred) => {
          apiCalls.star.push({ id, starred });
          return { code: 200 };
        },
        moveNote: async (id, payload) => {
          apiCalls.move.push({ id, payload });
          return { code: 200 };
        },
      },
      [clientApiPath]: {
        __esModule: true,
        default: { get: async () => ({ data: {} }) },
        setOnNetworkStateChange: () => {},
      },
      [mobileNotesDbPath]: {
        resolveNoteId: async id => dbState.idRemap.get(id) || id,
        getNoteCache: async id => dbState.cacheMap.get(id) || null,
        saveNoteCache: async note => {
          const prev = dbState.cacheMap.get(note.id) || {};
          dbState.cacheMap.set(note.id, { ...prev, ...note });
        },
        deleteNoteCache: async id => {
          dbState.cacheMap.delete(id);
        },
        createOfflineNote: async note => ({ ...note, id: 'local_new_1', updatedAt: '2026-12-25T10:00:00Z' }),
        remapLocalNoteId: async (tempId, realNote) => {
          dbState.idRemap.set(tempId, realNote.id);
          dbState.cacheMap.delete(tempId);
          dbState.cacheMap.set(realNote.id, { ...realNote, isDirty: false });
        },
        enqueueMutation: async mut => {
          dbState.pendingMutations.push({ seq: dbState.pendingMutations.length + 1, retryCount: 0, ...mut });
        },
        dequeueMutation: async seq => {
          dbState.pendingMutations = dbState.pendingMutations.filter(m => m.seq !== seq);
        },
        getPendingMutations: async () => dbState.pendingMutations.map(m => ({ ...m })),
        getPendingMutationCount: async () => dbState.pendingMutations.length,
        clearMutationsForNote: async noteId => {
          dbState.pendingMutations = dbState.pendingMutations.filter(m => m.noteId !== noteId);
        },
        incrementMutationRetry: async seq => {
          const item = dbState.pendingMutations.find(m => m.seq === seq);
          if (item) {
            item.retryCount = (item.retryCount || 0) + 1;
            return item.retryCount;
          }
          return 1;
        },
        getSavedConflicts: async () => [...dbState.conflicts],
        saveConflicts: async items => {
          dbState.conflicts = [...items];
        },
      },
      [searchEnginePath]: {
        mobileSearchEngine: {
          upsertDocument: () => {},
          removeDocument: () => {},
        },
      },
    });

    // 清除 sync 子模块缓存以绑定最新桩
    [
      'sync/syncConflictService.ts',
      'sync/syncNoteExecutor.ts',
      'sync/syncQueueFlusher.ts',
    ].forEach(rel => {
      delete require.cache[path.normalize(path.join(mobileRoot, 'src', 'utils', 'storage', rel))];
    });
    manager = loadFreshTsModule(syncManagerPath).default;
  });

  afterEach(() => {
    manager?.destroy();
    cleanupStubs?.();
  });

  it('flushQueue 应按序重映射 local_ create 后的 star/move 任务，并自动退队永久 400 任务', async () => {
    dbState.pendingMutations = [
      { seq: 1, noteId: 'local_draft_1', action: 'create', payload: { title: '离线草稿', content: '正文', notebookId: 'nb-1' } },
      { seq: 2, noteId: 'local_draft_1', action: 'star', payload: { isStarred: true } },
      { seq: 3, noteId: 'local_draft_1', action: 'move', payload: { notebookId: 'nb-1', targetParentId: 'folder-9' } },
      { seq: 4, noteId: 'bad_400_note', action: 'update', payload: { title: '坏任务', content: 'x' } },
    ];

    await manager.flushQueue();

    assert.equal(apiCalls.create.length, 1);
    assert.deepEqual(apiCalls.star, [{ id: 'real_id_88', starred: true }]);
    assert.deepEqual(apiCalls.move, [{ id: 'real_id_88', payload: { notebookId: 'nb-1', targetParentId: 'folder-9' } }]);
    assert.equal(dbState.pendingMutations.length, 0);
  });

  it('resolveConflict 支持 fork_copy 另存冲突副本并回落至云端权威版本', async () => {
    manager.conflictsMap.set('note-c1', {
      noteId: 'note-c1',
      title: '冲突标题',
      localDraft: { title: '本地改动', content: '本地正文', updatedAt: '2026-12-25T10:00:00Z' },
      serverNote: {
        _id: 'note-c1',
        title: '云端标题',
        content: '云端正文',
        notebookId: 'nb-1',
        contentVersion: 5,
        updatedAt: '2026-12-25T10:05:00Z',
      },
      detectedAt: '2026-12-25T10:06:00Z',
    });

    const resolved = [];
    const unsub = manager.subscribeConflictResolved((id, strategy) => resolved.push({ id, strategy }));
    const res = await manager.resolveConflict('note-c1', 'fork_copy');
    unsub();

    assert.equal(res.success, true);
    assert.equal(res.forkedNote._id, 'forked_99');
    assert.equal(manager.hasConflict('note-c1'), false);
    assert.equal(dbState.cacheMap.get('note-c1').content, '云端正文');
    assert.deepEqual(resolved, [{ id: 'note-c1', strategy: 'fork_copy' }]);
  });

  it('destroy() 应干净释放 AppState 订阅监听', () => {
    manager.destroy();
    assert.equal(appStateRemoved, true);
  });
});
