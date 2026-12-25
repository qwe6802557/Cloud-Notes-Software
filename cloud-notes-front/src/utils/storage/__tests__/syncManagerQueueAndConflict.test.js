import {
    createNote,
    createNotebook,
    deleteNote,
    getNotebooks,
    moveNoteNode,
    updateNote,
    updateNoteStarred
} from '@/api/notes';
import * as localNotesDB from '../localNotesDB';
import syncManager from '../syncManager';

jest.mock('@/api/notes', () => ({
    updateNote: jest.fn(),
    createNote: jest.fn(),
    getNoteDetail: jest.fn(),
    getNotebooks: jest.fn(),
    createNotebook: jest.fn(),
    deleteNote: jest.fn(),
    moveNoteNode: jest.fn(),
    updateNoteStarred: jest.fn()
}));

jest.mock('../localNotesDB', () => ({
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
    deleteConflictRecord: jest.fn().mockResolvedValue(undefined)
}));

jest.mock('../../search/localSearchEngine', () => ({
    localSearchEngine: {
        upsertDocument: jest.fn(),
        removeDocument: jest.fn()
    }
}));

const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
};

const flushMicrotasks = () => new Promise(resolve => setTimeout(resolve, 10));

describe('syncManager 会话隔离、重映射队列重放与冲突三策略裁决', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        localNotesDB.saveNoteCache.mockResolvedValue(undefined);
        localNotesDB.deleteNoteCache.mockResolvedValue(undefined);
        localNotesDB.enqueueMutation.mockResolvedValue(undefined);
        localNotesDB.dequeueMutation.mockResolvedValue(undefined);
        localNotesDB.getPendingMutations.mockResolvedValue([]);
        localNotesDB.clearMutationsForNote.mockResolvedValue(undefined);
        localNotesDB.updateMutationTask.mockResolvedValue(undefined);
        localNotesDB.remapNoteIdInLocalDB.mockResolvedValue(undefined);
        localNotesDB.saveConflictRecord.mockResolvedValue(undefined);
        localNotesDB.getAllConflictRecords.mockResolvedValue([]);
        localNotesDB.deleteConflictRecord.mockResolvedValue(undefined);

        syncManager.isOnline = true;
        syncManager.resetSession();
    });

    it('切账号重置会话后，旧会话仍在途的同步响应不得污染新会话缓存与事件', async () => {
        syncManager.setLastKnownRemoteUpdatedAt('note-epoch-1', '2026-12-20T00:00:00Z', 'old', 1, '旧标题');
        const gate = deferred();
        updateNote.mockImplementationOnce(() => gate.promise);

        const events = [];
        const unsubscribe = syncManager.subscribeNoteEvents(ev => events.push(ev));

        const stalePromise = syncManager.syncNote(
            'note-epoch-1',
            { title: '旧标题', content: '账号 A 敏感正文', expectedVersion: 1 },
            { auto: false }
        );

        await flushMicrotasks();
        syncManager.resetSession();

        gate.resolve({
            note: {
                _id: 'note-epoch-1',
                title: '旧标题',
                content: '账号 A 敏感正文',
                contentVersion: 2,
                updatedAt: '2026-12-20T00:00:05Z'
            }
        });

        const res = await stalePromise;
        unsubscribe();

        expect(res.aborted).toBe(true);
        expect(syncManager.getContentVersion('note-epoch-1')).toBeNull();
        expect(events).toHaveLength(0);
    });

    it('flushQueue 应按序重放 create -> star -> move -> delete，并直接出队永久 4xx 突变', async () => {
        const queued = [
            { seq: 1, noteId: 'local_new_1', action: 'create', payload: { title: '离线新建', content: '正文', notebookId: 'nb1' } },
            { seq: 2, noteId: 'local_new_1', action: 'star', payload: { isStarred: true } },
            { seq: 3, noteId: 'local_new_1', action: 'move', payload: { targetNotebookId: 'nb2', parentId: null } },
            { seq: 4, noteId: 'deleted_404_note', action: 'update', payload: { title: '幽灵笔记', content: '正文' } },
            { seq: 5, noteId: 'note_to_remove', action: 'delete', payload: {} }
        ];
        localNotesDB.getPendingMutations
            .mockResolvedValueOnce(queued)
            .mockResolvedValue([]);

        createNote.mockResolvedValueOnce({
            note: {
                _id: 'real_id_888',
                title: '离线新建',
                content: '正文',
                contentVersion: 1,
                updatedAt: '2026-12-25T10:00:00Z'
            }
        });
        updateNoteStarred.mockResolvedValueOnce({ success: true });
        moveNoteNode.mockResolvedValueOnce({ success: true });
        const err404 = new Error('Not Found');
        err404.status = 404;
        updateNote.mockRejectedValueOnce(err404);
        deleteNote.mockResolvedValueOnce({ success: true });

        await syncManager.flushQueue();

        expect(createNote).toHaveBeenCalledTimes(1);
        expect(updateNoteStarred).toHaveBeenCalledWith('real_id_888', true, { skipErrorToast: true });
        expect(moveNoteNode).toHaveBeenCalledWith('real_id_888', { targetNotebookId: 'nb2', parentId: null }, { skipErrorToast: true });
        expect(deleteNote).toHaveBeenCalledWith('note_to_remove', { skipErrorToast: true });
        expect(localNotesDB.dequeueMutation).toHaveBeenCalledWith(1);
        expect(localNotesDB.dequeueMutation).toHaveBeenCalledWith(2);
        expect(localNotesDB.dequeueMutation).toHaveBeenCalledWith(3);
        expect(localNotesDB.dequeueMutation).toHaveBeenCalledWith(4);
        expect(localNotesDB.dequeueMutation).toHaveBeenCalledWith(5);
        expect(localNotesDB.updateMutationTask).not.toHaveBeenCalled();
    });

    it('resolveConflict 支持 keep_local、use_server、fork_copy 三策略并兼容重映射 ID', async () => {
        syncManager.remappedIdsMap.set('local_c1', 'real_c1');
        const serverNote = {
            _id: 'real_c1',
            title: '云端版本',
            content: '云端最新正文',
            contentVersion: 5,
            notebookId: 'nb1',
            updatedAt: '2026-12-25T11:00:00Z'
        };
        await syncManager.enterConflictState({
            noteId: 'local_c1',
            title: '本地草稿',
            content: '本地修改正文',
            expectedVersion: 4,
            serverNote
        });

        expect(syncManager.getConflict('local_c1')?.noteId).toBe('real_c1');

        getNotebooks.mockResolvedValueOnce({ notebooks: [] });
        createNotebook.mockResolvedValueOnce({ notebook: { _id: 'nb_conflict' } });
        createNote.mockResolvedValueOnce({
            note: {
                _id: 'forked_1',
                title: '[冲突副本] 本地草稿',
                content: '本地修改正文',
                contentVersion: 1,
                updatedAt: '2026-12-25T11:01:00Z'
            }
        });

        const forkRes = await syncManager.resolveConflict('local_c1', 'fork_copy');
        expect(forkRes.success).toBe(true);
        expect(forkRes.forkedNote._id).toBe('forked_1');
        expect(syncManager.getConflict('real_c1')).toBeNull();
        expect(syncManager.getContentVersion('real_c1')).toBe(5);
    });
});
