import {
    clearAuth,
    getOwnerUserId,
    getScopedStorageKey,
    getToken,
    getUser,
    setOwnerUserId,
    setToken,
    setUser
} from '../auth';
import { getSessionKey, setSessionKey } from '../cryptoVault';
import { getCachedAIConfig, setCachedAIConfig } from '../preferences';
import {
    clearAccountSession,
    ensureCurrentSessionOwnership,
    prepareSessionForUser
} from '../sessionCleanup';
import { localSearchEngine } from '../search/localSearchEngine';
import * as localNotesDB from '../storage/localNotesDB';
import syncManager from '../storage/syncManager';

jest.mock('@/api/notes', () => ({
    updateNote: jest.fn(),
    createNote: jest.fn(),
    getNoteDetail: jest.fn(),
    getNotebooks: jest.fn(),
    createNotebook: jest.fn(),
    deleteNote: jest.fn(),
    moveNoteNode: jest.fn(),
    updateNoteStarred: jest.fn(),
    resetPendingNotebooksRequest: jest.fn()
}));

jest.mock('../storage/localNotesDB', () => ({
    getLocalDBName: jest.fn(userId => {
        const normalized = String(userId || '').trim();
        return normalized ? `cloud_notes_local_db_${normalized}` : 'cloud_notes_local_db';
    }),
    clearAllLocalData: jest.fn().mockResolvedValue(undefined),
    closeLocalDB: jest.fn(),
    saveNoteCache: jest.fn().mockResolvedValue(undefined),
    deleteNoteCache: jest.fn().mockResolvedValue(undefined),
    enqueueMutation: jest.fn().mockResolvedValue(undefined),
    dequeueMutation: jest.fn().mockResolvedValue(undefined),
    getPendingMutations: jest.fn().mockResolvedValue([]),
    clearMutationsForNote: jest.fn().mockResolvedValue(undefined),
    updateMutationTask: jest.fn().mockResolvedValue(undefined),
    remapNoteIdInLocalDB: jest.fn().mockResolvedValue(undefined),
    saveConflictRecord: jest.fn().mockResolvedValue(undefined),
    getAllConflictRecords: jest.fn().mockResolvedValue([]),
    deleteConflictRecord: jest.fn().mockResolvedValue(undefined),
    getAllSearchIndexDocs: jest.fn().mockResolvedValue([]),
    saveSearchIndexDocs: jest.fn().mockResolvedValue(undefined),
    upsertSearchIndexDoc: jest.fn().mockResolvedValue(undefined),
    deleteSearchIndexDoc: jest.fn().mockResolvedValue(undefined)
}));

describe('多账号切换数据隔离与会话清理验证', () => {
    beforeEach(() => {
        localStorage.clear();
        jest.clearAllMocks();
        localNotesDB.clearAllLocalData.mockResolvedValue(undefined);
        localNotesDB.getAllConflictRecords.mockResolvedValue([]);
        localNotesDB.getPendingMutations.mockResolvedValue([]);
        localNotesDB.saveNoteCache.mockResolvedValue(undefined);
        localNotesDB.deleteNoteCache.mockResolvedValue(undefined);
        localNotesDB.enqueueMutation.mockResolvedValue(undefined);
        localNotesDB.dequeueMutation.mockResolvedValue(undefined);
        localNotesDB.clearMutationsForNote.mockResolvedValue(undefined);
        localNotesDB.updateMutationTask.mockResolvedValue(undefined);
        localNotesDB.remapNoteIdInLocalDB.mockResolvedValue(undefined);
        localNotesDB.saveConflictRecord.mockResolvedValue(undefined);
        localNotesDB.deleteConflictRecord.mockResolvedValue(undefined);
        localNotesDB.getAllSearchIndexDocs.mockResolvedValue([]);
        localNotesDB.saveSearchIndexDocs.mockResolvedValue(undefined);
        localNotesDB.upsertSearchIndexDoc.mockResolvedValue(undefined);
        localNotesDB.deleteSearchIndexDoc.mockResolvedValue(undefined);
        localNotesDB.getLocalDBName.mockImplementation(userId => {
            const normalized = String(userId || '').trim();
            return normalized ? `cloud_notes_local_db_${normalized}` : 'cloud_notes_local_db';
        });
        syncManager.resetSession();
        localSearchEngine.reset();
    });

    it('按 userId 生成隔离存储键与 IndexedDB 库名，不同账号绝不串读标签与 AI 配置', () => {
        const userA = { _id: 'user_a_001' };
        const userB = { _id: 'user_b_002' };

        setUser(userA);
        localStorage.setItem(getScopedStorageKey('cloud_notes_tabs_workspace_v2'), JSON.stringify({
            primaryTabs: [{ id: 'note_a_1', title: 'G邮箱' }]
        }));
        setCachedAIConfig({ model: 'glm-a', apiKey: 'secret-a' });

        expect(localNotesDB.getLocalDBName('user_a_001')).toBe('cloud_notes_local_db_user_a_001');

        setUser(userB);
        expect(localStorage.getItem(getScopedStorageKey('cloud_notes_tabs_workspace_v2'))).toBeNull();
        expect(getCachedAIConfig()).toBeNull();
        expect(localNotesDB.getLocalDBName('user_b_002')).toBe('cloud_notes_local_db_user_b_002');
    });

    it('主动退出登录应清空凭据、用户工作区键、IndexedDB 缓存以及内存中的保险箱密钥与索引', async () => {
        const userA = { _id: 'user_a_001' };
        setToken('token-a');
        setUser(userA);
        setOwnerUserId('user_a_001');
        setSessionKey({ secret: 'mock-aes-key' }, 'salt-a');
        syncManager.setLastKnownRemoteUpdatedAt('note_a_1', '2026-11-30T00:00:00Z', '私密正文', 3, 'G邮箱');
        localSearchEngine.upsertDocument({ id: 'note_a_1', title: 'G邮箱', snippet: '敏感账号密码' });

        localStorage.setItem(getScopedStorageKey('cloud_notes_tabs_workspace_v2', userA), 'tabs-a');
        localStorage.setItem(getScopedStorageKey('cloud_notes_last_active_note_id', userA), 'note_a_1');
        localStorage.setItem(getScopedStorageKey('cloud_notes_expanded_folders_nb1', userA), '["f1"]');

        await clearAccountSession();

        expect(getToken()).toBeNull();
        expect(getUser()).toBeNull();
        expect(getOwnerUserId()).toBe('');
        expect(getSessionKey()).toBeNull();
        expect(syncManager.getContentVersion('note_a_1')).toBeNull();
        expect(localSearchEngine.getTotalDocsCount()).toBe(0);
        expect(localNotesDB.clearAllLocalData).toHaveBeenCalledWith('cloud_notes_local_db_user_a_001');
        expect(localNotesDB.closeLocalDB).toHaveBeenCalled();
        expect(localStorage.getItem(getScopedStorageKey('cloud_notes_tabs_workspace_v2', userA))).toBeNull();
        expect(localStorage.getItem(getScopedStorageKey('cloud_notes_last_active_note_id', userA))).toBeNull();
        expect(localStorage.getItem(getScopedStorageKey('cloud_notes_expanded_folders_nb1', userA))).toBeNull();
    });

    it('401 过期保留 owner 标识；同账号重登保留工作区，切换新账号则彻底擦除旧账号数据', async () => {
        const userA = { _id: 'user_a_001' };
        const userB = { _id: 'user_b_002' };

        setToken('token-a');
        setUser(userA);
        setOwnerUserId('user_a_001');
        setSessionKey({ secret: 'mock-aes-key' }, 'salt-a');
        localStorage.setItem(getScopedStorageKey('cloud_notes_tabs_workspace_v2', userA), 'tabs-a');

        // 模拟 401 过期
        clearAuth({ preserveOwner: true });
        expect(getSessionKey()).toBeNull();
        expect(getOwnerUserId()).toBe('user_a_001');

        // 同账号重登：保留自己的工作区标签，不触发跨账号清库
        await prepareSessionForUser(userA);
        expect(localStorage.getItem(getScopedStorageKey('cloud_notes_tabs_workspace_v2', userA))).toBe('tabs-a');
        expect(localNotesDB.clearAllLocalData).not.toHaveBeenCalled();

        // 切换为账号 B 登录：立即清洗账号 A 的工作区、文件夹展开态与本地 DB
        localStorage.setItem('cloud_notes_tabs_workspace_v2', 'legacy-tabs');
        await prepareSessionForUser(userB);
        expect(localNotesDB.clearAllLocalData).toHaveBeenCalledWith('cloud_notes_local_db_user_a_001');
        expect(localStorage.getItem(getScopedStorageKey('cloud_notes_tabs_workspace_v2', userA))).toBeNull();
        expect(localStorage.getItem('cloud_notes_tabs_workspace_v2')).toBeNull();
        expect(getOwnerUserId()).toBe('user_b_002');
    });

    it('历史无 owner 标记且存在遗留全局键时，主工作台挂载会自动清掉旧无主全局键', async () => {
        localStorage.setItem('cloud_notes_tabs_workspace_v2', 'stale-legacy-tabs');
        localStorage.setItem('cloud_notes_last_active_note_id', 'old_note_id');
        localStorage.setItem('cloud_notes_expanded_folders_oldnb1', '["f1"]');
        localStorage.setItem('cloud_notes_user_preferences', '{"fontSize":"large"}');
        setUser({ _id: 'user_b_002' });

        await ensureCurrentSessionOwnership();

        expect(localStorage.getItem('cloud_notes_tabs_workspace_v2')).toBeNull();
        expect(localStorage.getItem('cloud_notes_last_active_note_id')).toBeNull();
        expect(localStorage.getItem('cloud_notes_expanded_folders_oldnb1')).toBeNull();
        expect(localStorage.getItem('cloud_notes_user_preferences')).toBe('{"fontSize":"large"}');
        expect(getOwnerUserId()).toBe('user_b_002');
    });
});
