const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const Note = require('../src/models/Note');
const NoteHistory = require('../src/models/NoteHistory');
const NoteChunk = require('../src/models/NoteChunk');
const Notebook = require('../src/models/Notebook');
const Tag = require('../src/models/Tag');
const noteLinkService = require('../src/services/noteLinkService');
const noteLifecycleService = require('../src/services/noteLifecycleService');
const notebookService = require('../src/services/notebookService');

const originals = {
    noteFind: Note.find,
    noteFindOne: Note.findOne,
    noteUpdateOne: Note.updateOne,
    noteUpdateMany: Note.updateMany,
    noteDeleteMany: Note.deleteMany,
    historyDeleteMany: NoteHistory.deleteMany,
    chunkDeleteMany: NoteChunk.deleteMany,
    chunkUpdateMany: NoteChunk.updateMany,
    notebookFindOne: Notebook.findOne,
    notebookFindByIdAndUpdate: Notebook.findByIdAndUpdate,
    tagUpdateMany: Tag.updateMany
};

afterEach(() => {
    Note.find = originals.noteFind;
    Note.findOne = originals.noteFindOne;
    Note.updateOne = originals.noteUpdateOne;
    Note.updateMany = originals.noteUpdateMany;
    Note.deleteMany = originals.noteDeleteMany;
    NoteHistory.deleteMany = originals.historyDeleteMany;
    NoteChunk.deleteMany = originals.chunkDeleteMany;
    NoteChunk.updateMany = originals.chunkUpdateMany;
    Notebook.findOne = originals.notebookFindOne;
    Notebook.findByIdAndUpdate = originals.notebookFindByIdAndUpdate;
    Tag.updateMany = originals.tagUpdateMany;
});

describe('Batch 3 回收站生命周期、删本迁移与重命名双链联动单元测试', () => {
    it('rewriteBacklinksOnTitleRename 应同步改写引用方中的 [[旧标题]]、锚点与别名', async () => {
        const userId = new mongoose.Types.ObjectId();
        const targetId = new mongoose.Types.ObjectId();
        const refId = new mongoose.Types.ObjectId();
        const updates = [];

        Note.find = () => ({
            select: async () => [
                {
                    _id: refId,
                    title: '汇总',
                    content: '详见 [[旧架构设计]] 与 [[旧架构设计#缓存]] 以及 [[旧架构设计|架构文]]',
                    isEncrypted: false,
                    encryptedData: null
                }
            ]
        });
        Note.updateOne = async (filter, update) => {
            updates.push({ filter, update });
            return { modifiedCount: 1 };
        };

        const res = await noteLinkService.rewriteBacklinksOnTitleRename(
            userId,
            targetId,
            '旧架构设计',
            '新架构方案'
        );

        assert.equal(res.updatedCount, 1);
        assert.equal(
            updates[0].update.$set.content,
            '详见 [[新架构方案]] 与 [[新架构方案#缓存]] 以及 [[新架构方案|架构文]]'
        );
        assert.equal(updates[0].update.$inc.contentVersion, 1);
    });

    it('permanentlyDeleteNote 与 emptyUserTrash 应级联物理删除 Note、NoteHistory 与 NoteChunk', async () => {
        const userId = new mongoose.Types.ObjectId();
        const folderId = new mongoose.Types.ObjectId();
        const childId = new mongoose.Types.ObjectId();
        const purged = { note: null, history: null, chunk: null };

        Note.findOne = async () => ({ _id: folderId, userId, type: 'folder', isDeleted: true, tags: [] });
        let findCalls = 0;
        Note.find = () => ({
            select: () => ({
                lean: async () => {
                    findCalls += 1;
                    return findCalls === 1 ? [{ _id: childId }] : [];
                }
            })
        });
        Note.deleteMany = async filter => {
            purged.note = filter._id.$in.map(String);
            return { deletedCount: purged.note.length };
        };
        NoteHistory.deleteMany = async filter => {
            purged.history = filter.noteId.$in.map(String);
            return { deletedCount: 1 };
        };
        NoteChunk.deleteMany = async filter => {
            purged.chunk = filter.noteId.$in.map(String);
            return { deletedCount: 2 };
        };

        const singleRes = await noteLifecycleService.permanentlyDeleteNote(userId, folderId);
        assert.equal(singleRes.deletedCount, 2);
        assert.deepEqual(purged.note.sort(), [String(folderId), String(childId)].sort());
        assert.deepEqual(purged.history.sort(), [String(folderId), String(childId)].sort());
        assert.deepEqual(purged.chunk.sort(), [String(folderId), String(childId)].sort());

        Note.find = () => ({
            select: () => ({
                lean: async () => [{ _id: childId }]
            })
        });
        const emptyRes = await noteLifecycleService.emptyUserTrash(userId);
        assert.equal(emptyRes.deletedCount, 1);
    });

    it('deleteNotebook 应同步迁移全量笔记（含回收站）与 NoteChunk 的 notebookId', async () => {
        const userId = new mongoose.Types.ObjectId();
        const deletedNbId = new mongoose.Types.ObjectId();
        const defaultNbId = new mongoose.Types.ObjectId();
        let noteFilter = null;
        let chunkFilter = null;
        let chunkUpdate = null;

        Notebook.findOne = async query => {
            if (query._id) {
                return { _id: deletedNbId, userId, isDefault: false };
            }
            return { _id: defaultNbId, userId, isDefault: true };
        };
        Note.updateMany = async filter => {
            noteFilter = filter;
            return { modifiedCount: 3 };
        };
        NoteChunk.updateMany = async (filter, update) => {
            chunkFilter = filter;
            chunkUpdate = update;
            return { modifiedCount: 5 };
        };
        Notebook.findByIdAndUpdate = async (id, update) => ({ _id: id, ...update });

        await notebookService.deleteNotebook(deletedNbId, userId);

        assert.equal(noteFilter.isDeleted, undefined, '应同时迁移回收站笔记避免成为孤儿');
        assert.equal(String(chunkFilter.notebookId), String(deletedNbId));
        assert.equal(String(chunkUpdate.notebookId), String(defaultNbId));
    });

    it('reclaimOrphanNoteImages 应回收无引用磁盘图片并保留仍被其他笔记共享的图片', async () => {
        const fs = require('node:fs');
        const path = require('node:path');
        const config = require('../src/config');
        const notesDir = path.join(config.uploads.path, 'notes');
        fs.mkdirSync(notesDir, { recursive: true });

        const orphanFile = `test-orphan-${Date.now()}.png`;
        const sharedFile = `test-shared-${Date.now()}.png`;
        const orphanPath = path.join(notesDir, orphanFile);
        const sharedPath = path.join(notesDir, sharedFile);
        fs.writeFileSync(orphanPath, Buffer.from([137, 80, 78, 71]));
        fs.writeFileSync(sharedPath, Buffer.from([137, 80, 78, 71]));

        const origNoteExists = Note.exists;
        const origHistoryExists = NoteHistory.exists;
        try {
            Note.exists = async query => {
                const pattern = query?.content;
                if (pattern instanceof RegExp && pattern.test(`/uploads/notes/${sharedFile}`)) {
                    return { _id: 'still-referenced' };
                }
                return null;
            };
            NoteHistory.exists = async () => null;

            const extracted = noteLifecycleService.extractNoteUploadFilenames(
                `![a](/uploads/notes/${orphanFile}) ![](https://x.test/uploads/notes/${sharedFile})`
            );
            assert.deepEqual(extracted.sort(), [orphanFile, sharedFile].sort());

            const reclaimed = await noteLifecycleService.reclaimOrphanNoteImages(extracted);
            assert.equal(reclaimed, 1);
            assert.equal(fs.existsSync(orphanPath), false, '孤儿图片应被物理删除');
            assert.equal(fs.existsSync(sharedPath), true, '被共享引用的图片应完整保留');
        } finally {
            Note.exists = origNoteExists;
            NoteHistory.exists = origHistoryExists;
            if (fs.existsSync(orphanPath)) fs.unlinkSync(orphanPath);
            if (fs.existsSync(sharedPath)) fs.unlinkSync(sharedPath);
        }
    });
});
