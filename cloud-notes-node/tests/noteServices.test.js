const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const Note = require('../src/models/Note');
const Notebook = require('../src/models/Notebook');
const NoteChunk = require('../src/models/NoteChunk');
const NoteHistory = require('../src/models/NoteHistory');
const noteLinkService = require('../src/services/noteLinkService');
const noteListService = require('../src/services/noteListService');
const noteMutationService = require('../src/services/noteMutationService');
const noteHistoryService = require('../src/services/noteHistoryService');
const noteSyncAndSearchService = require('../src/services/noteSyncAndSearchService');
const noteLifecycleService = require('../src/services/noteLifecycleService');

const orig = {
    noteFind: Note.find,
    noteFindOne: Note.findOne,
    noteFindOneAndUpdate: Note.findOneAndUpdate,
    noteUpdateMany: Note.updateMany,
    notebookFindOne: Notebook.findOne,
    chunkUpdateMany: NoteChunk.updateMany,
    historyFindOne: NoteHistory.findOne,
    historyCreate: NoteHistory.create,
    historyCount: NoteHistory.countDocuments,
    historyFind: NoteHistory.find,
    historyDeleteMany: NoteHistory.deleteMany,
    syncNoteLinks: noteLinkService.syncNoteLinks
};

afterEach(() => {
    Note.find = orig.noteFind;
    Note.findOne = orig.noteFindOne;
    Note.findOneAndUpdate = orig.noteFindOneAndUpdate;
    Note.updateMany = orig.noteUpdateMany;
    Notebook.findOne = orig.notebookFindOne;
    NoteChunk.updateMany = orig.chunkUpdateMany;
    NoteHistory.findOne = orig.historyFindOne;
    NoteHistory.create = orig.historyCreate;
    NoteHistory.countDocuments = orig.historyCount;
    NoteHistory.find = orig.historyFind;
    NoteHistory.deleteMany = orig.historyDeleteMany;
    noteLinkService.syncNoteLinks = orig.syncNoteLinks;
});

describe('Wave B1 笔记拆分服务单元测试', () => {
    it('noteListService.parseSortSpec 与 buildDestinationFolderTree 应防注入并线性构建嵌套树', () => {
        assert.deepEqual(noteListService.parseSortSpec('-deletedAt'), { deletedAt: -1 });
        assert.deepEqual(noteListService.parseSortSpec('bad$field'), { updatedAt: -1 });

        const tree = noteListService.buildDestinationFolderTree([
            { id: 'f1', title: '一级', parentId: null, notebookId: 'nb1' },
            { id: 'f2', title: '二级', parentId: 'f1', notebookId: 'nb1' },
            { id: 'f3', title: '三级', parentId: 'f2', notebookId: 'nb1' }
        ]);
        assert.equal(tree.length, 1);
        assert.equal(tree[0].children[0].id, 'f2');
        assert.equal(tree[0].children[0].children[0].id, 'f3');
    });

    it('noteMutationService.updateNote 应剥离 isDeleted/backlinkCount 等受控字段', async () => {
        const userId = new mongoose.Types.ObjectId();
        const noteId = new mongoose.Types.ObjectId();
        let capturedUpdate = null;

        Note.findOne = async () => ({
            _id: noteId,
            userId,
            title: '原标题',
            content: '原正文',
            type: 'note',
            isDeleted: false,
            isEncrypted: false,
            encryptedData: null,
            tags: [],
            outlinks: [],
            contentVersion: 2,
            $isDefault: () => false
        });
        Note.findOneAndUpdate = (_filter, update) => {
            capturedUpdate = update.$set;
            return {
                populate: async () => ({
                    _id: noteId,
                    userId,
                    title: '新标题',
                    content: '原正文',
                    type: 'note',
                    contentVersion: 3
                })
            };
        };
        NoteHistory.create = async doc => doc;
        NoteHistory.countDocuments = async () => 1;
        noteLinkService.rewriteBacklinksOnTitleRename = async () => ({ updatedCount: 0 });
        noteLinkService.resolveUnresolvedBacklinksOnTitleChange = async () => {};

        await noteMutationService.updateNote(userId, noteId, {
            title: '新标题',
            isDeleted: true,
            backlinkCount: 999,
            outlinks: ['fake']
        }, null);

        assert.equal(capturedUpdate.title, '新标题');
        assert.equal(capturedUpdate.isDeleted, undefined);
        assert.equal(capturedUpdate.backlinkCount, undefined);
        assert.equal(capturedUpdate.outlinks, undefined);
    });

    it('noteMutationService.deleteNote 重复删除已软删笔记应返回 404 且不二次扣减', async () => {
        const userId = new mongoose.Types.ObjectId();
        const noteId = new mongoose.Types.ObjectId();
        let capturedQuery = null;

        Note.findOne = async query => {
            capturedQuery = query;
            return null;
        };

        await assert.rejects(() => noteMutationService.deleteNote(userId, noteId), /不存在/);
        assert.equal(capturedQuery.isDeleted, false);
    });

    it('noteMutationService.moveNote 跨笔记本移动应校验目标归属并同步迁移 NoteChunk', async () => {
        const userId = new mongoose.Types.ObjectId();
        const noteId = new mongoose.Types.ObjectId();
        const oldNb = new mongoose.Types.ObjectId();
        const newNb = new mongoose.Types.ObjectId();
        let chunkMigratedTo = null;

        Note.findOne = async () => ({
            _id: noteId,
            userId,
            type: 'note',
            notebookId: oldNb,
            isDeleted: false
        });
        Notebook.findOne = () => ({ select: async () => null });

        await assert.rejects(
            () => noteMutationService.moveNote(userId, noteId, { targetParentId: null, notebookId: newNb.toString() }),
            /目标笔记本不存在/
        );

        Notebook.findOne = () => ({ select: async () => ({ _id: newNb }) });
        NoteChunk.updateMany = async (_filter, update) => {
            chunkMigratedTo = update.notebookId;
            return { modifiedCount: 2 };
        };
        Note.findOneAndUpdate = async (_filter, update) => ({ _id: noteId, ...update });

        const res = await noteMutationService.moveNote(userId, noteId, {
            targetParentId: null,
            notebookId: newNb.toString()
        });
        assert.equal(chunkMigratedTo, newNb.toString());
        assert.equal(res.targetNotebookId, newNb.toString());
    });

    it('noteHistoryService.rollbackNoteHistory 应同步双链并裁剪超过 30 条的历史记录', async () => {
        const userId = new mongoose.Types.ObjectId();
        const noteId = new mongoose.Types.ObjectId();
        const historyId = new mongoose.Types.ObjectId();
        let syncedLinksCalled = false;
        let trimmedIds = null;

        NoteHistory.findOne = async () => ({
            _id: historyId,
            noteId,
            userId,
            title: '旧标题',
            content: '引用 [[目标笔记]]',
            isEncrypted: false,
            encryptedData: null
        });
        Note.findOne = async () => ({
            _id: noteId,
            userId,
            type: 'note',
            title: '当前标题',
            content: '当前正文',
            isEncrypted: false,
            encryptedData: null,
            outlinks: [],
            contentVersion: 4,
            $isDefault: () => false
        });
        noteLinkService.syncNoteLinks = async () => {
            syncedLinksCalled = true;
            return { outlinks: ['n-target'], unresolvedLinks: [] };
        };
        Note.findOneAndUpdate = () => ({
            populate: async () => ({
                _id: noteId,
                type: 'note',
                title: '旧标题',
                content: '引用 [[目标笔记]]',
                isEncrypted: false,
                contentVersion: 5
            })
        });
        NoteHistory.create = async doc => doc;
        NoteHistory.countDocuments = async () => 32;
        NoteHistory.find = () => ({
            sort: () => ({
                limit: () => ({
                    select: async () => [{ _id: 'h-old-1' }, { _id: 'h-old-2' }]
                })
            })
        });
        NoteHistory.deleteMany = async filter => {
            trimmedIds = filter._id.$in;
            return { deletedCount: 2 };
        };

        await noteHistoryService.rollbackNoteHistory(userId, noteId, historyId, null);
        assert.equal(syncedLinksCalled, true);
        assert.deepEqual(trimmedIds, ['h-old-1', 'h-old-2']);
    });

    it('noteSyncAndSearchService.searchNotes 应转义正则元字符并屏蔽加密笔记摘要', async () => {
        const userId = new mongoose.Types.ObjectId();
        let capturedFilter = null;

        Note.find = filter => {
            capturedFilter = filter;
            return {
                sort: () => ({
                    limit: () => ({
                        select: () => ({
                            populate: () => ({
                                lean: async () => [
                                    {
                                        _id: 'n1',
                                        title: '含[括号]笔记',
                                        content: 'ciphertext-should-not-leak',
                                        isEncrypted: true,
                                        type: 'note',
                                        notebookId: { _id: 'nb1', name: '私密本' }
                                    }
                                ]
                            })
                        })
                    })
                })
            };
        };

        const results = await noteSyncAndSearchService.searchNotes(userId, '[括号](');
        assert.equal(capturedFilter.$or[0].title.$regex, '\\[括号\\]\\(');
        assert.equal(capturedFilter.$or[1].isEncrypted.$ne, true);
        assert.equal(results[0].snippet, '');
    });

    it('noteLifecycleService.exportNoteZip 应拦截加密笔记直接导出', async () => {
        Note.findOne = () => ({
            lean: async () => ({ _id: 'n-enc', title: '私密', isEncrypted: true })
        });
        await assert.rejects(
            () => noteLifecycleService.exportNoteZip('u1', 'n-enc', {}),
            /加密笔记不支持/
        );
    });
});
