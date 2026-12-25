const Note = require('../models/Note');
const NoteHistory = require('../models/NoteHistory');
const noteLinkService = require('./noteLinkService');
const { indexSingleNote } = require('./ragIndexService');
const { invalidateUserSemanticCache } = require('./semanticRelationService');
const { invalidateUserVectorCache } = require('./vectorCacheService');
const AppError = require('../utils/AppError');
const { computeNoteContentHash } = require('../utils/noteHash');

const MAX_HISTORIES_PER_NOTE = 30;
const AUTO_SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000;

const countWords = text => {
    if (!text) return 0;
    const chineseChars = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
    const englishWords = (text.replace(/[\u4e00-\u9fa5]/g, ' ').trim().split(/\s+/).filter(Boolean) || []).length;
    return chineseChars + englishWords;
};

const trimNoteHistories = async (noteId, userId, maxKeep = MAX_HISTORIES_PER_NOTE) => {
    const totalHistories = await NoteHistory.countDocuments({ noteId, userId });
    if (totalHistories <= maxKeep) return;
    const excess = totalHistories - maxKeep;
    const oldestRecords = await NoteHistory.find({ noteId, userId })
        .sort({ createdAt: 1 })
        .limit(excess)
        .select('_id');
    const oldestIds = oldestRecords.map(item => item._id);
    if (oldestIds.length > 0) {
        await NoteHistory.deleteMany({ _id: { $in: oldestIds } });
    }
};

const recordNoteHistorySnapshot = async ({ note, userId, saveType }) => {
    const currentSaveType = saveType === 'auto'
        ? 'auto'
        : (saveType === 'rollback' ? 'rollback' : (saveType === 'conflict' ? 'conflict' : 'manual'));
    let shouldCreateSnapshot = false;

    if (currentSaveType === 'manual' || currentSaveType === 'rollback' || currentSaveType === 'conflict') {
        shouldCreateSnapshot = true;
    } else if (currentSaveType === 'auto') {
        const latestHistory = await NoteHistory.findOne({ noteId: note._id, userId }).sort({ createdAt: -1 });
        if (!latestHistory) {
            shouldCreateSnapshot = true;
        } else {
            const timeDiff = Date.now() - new Date(latestHistory.createdAt).getTime();
            const isContentDifferent = latestHistory.content !== note.content
                || latestHistory.title !== note.title
                || Boolean(latestHistory.isEncrypted) !== Boolean(note.isEncrypted)
                || (latestHistory.encryptedData || null) !== (note.encryptedData || null);
            if (timeDiff >= AUTO_SNAPSHOT_INTERVAL_MS && isContentDifferent) {
                shouldCreateSnapshot = true;
            }
        }
    }

    if (!shouldCreateSnapshot) return false;

    await NoteHistory.create({
        noteId: note._id,
        userId,
        title: note.title,
        content: note.content,
        saveType: currentSaveType,
        wordCount: countWords(note.content),
        isEncrypted: Boolean(note.isEncrypted),
        encryptedData: note.encryptedData || null
    });

    await trimNoteHistories(note._id, userId);
    return true;
};

const getNoteHistories = async (userId, noteId) => {
    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false }).select('_id').lean();
    if (!note) {
        throw new AppError('笔记不存在', 404);
    }

    return await NoteHistory.find({ noteId, userId })
        .sort({ createdAt: -1 })
        .select('_id noteId title saveType wordCount isEncrypted createdAt')
        .lean();
};

const getNoteHistoryDetail = async (userId, noteId, historyId) => {
    const history = await NoteHistory.findOne({ _id: historyId, noteId, userId }).lean();
    if (!history) {
        throw new AppError('历史版本不存在', 404);
    }
    return history;
};

// 回滚历史版本并同步维护双链拓扑、向量索引与 30 条快照上限
const rollbackNoteHistory = async (userId, noteId, historyId, user) => {
    const history = await NoteHistory.findOne({ _id: historyId, noteId, userId });
    if (!history) {
        throw new AppError('历史版本不存在', 404);
    }

    const currentNote = await Note.findOne({ _id: noteId, userId, isDeleted: false });
    if (!currentNote) {
        throw new AppError('笔记不存在', 404);
    }

    const historyIsEncrypted = Boolean(history.isEncrypted);
    const historyEncryptedData = history.encryptedData || null;
    const currentIsEncrypted = Boolean(currentNote.isEncrypted);
    const currentEncryptedData = currentNote.encryptedData || null;

    if (
        currentNote.content !== history.content ||
        currentNote.title !== history.title ||
        currentIsEncrypted !== historyIsEncrypted ||
        currentEncryptedData !== historyEncryptedData
    ) {
        await NoteHistory.create({
            noteId: currentNote._id,
            userId,
            title: currentNote.title,
            content: currentNote.content,
            isEncrypted: currentIsEncrypted,
            encryptedData: currentEncryptedData,
            saveType: 'manual',
            wordCount: countWords(currentNote.content)
        });
    }

    let nextOutlinks = currentNote.outlinks || [];
    let nextUnresolvedLinks = currentNote.unresolvedLinks || [];
    if (currentNote.type === 'note') {
        const nextLinkContent = historyIsEncrypted ? '' : (history.content || '');
        const linkResult = await noteLinkService.syncNoteLinks(
            userId,
            noteId,
            nextLinkContent,
            currentNote.outlinks || []
        );
        nextOutlinks = linkResult.outlinks;
        nextUnresolvedLinks = linkResult.unresolvedLinks;
    }

    const now = new Date();
    const rollbackUpdate = {
        $set: {
            title: history.title,
            content: history.content,
            rawContent: history.content,
            isEncrypted: historyIsEncrypted,
            encryptedData: historyEncryptedData,
            outlinks: nextOutlinks,
            unresolvedLinks: nextUnresolvedLinks,
            contentUpdatedAt: now,
            contentHash: computeNoteContentHash({
                title: history.title,
                content: history.content,
                isEncrypted: historyIsEncrypted,
                encryptedData: historyEncryptedData
            }),
            updatedAt: now
        }
    };
    const isDefaultVersion = typeof currentNote.$isDefault === 'function'
        ? currentNote.$isDefault('contentVersion')
        : false;
    if (isDefaultVersion || typeof currentNote.contentVersion !== 'number') {
        rollbackUpdate.$set.contentVersion = 2;
    } else {
        rollbackUpdate.$inc = { contentVersion: 1 };
    }

    const queryOrNote = Note.findOneAndUpdate(
        { _id: noteId, userId, isDeleted: false },
        rollbackUpdate,
        { new: true, runValidators: true }
    );
    const note = queryOrNote && typeof queryOrNote.populate === 'function'
        ? await queryOrNote.populate('tags', 'name color')
        : await queryOrNote;

    if (!note) {
        throw new AppError('笔记不存在', 404);
    }

    await NoteHistory.create({
        noteId: note._id,
        userId,
        title: note.title,
        content: note.content,
        isEncrypted: Boolean(note.isEncrypted),
        encryptedData: note.encryptedData || null,
        saveType: 'rollback',
        wordCount: countWords(note.content)
    });

    await trimNoteHistories(note._id, userId);
    invalidateUserSemanticCache(userId);
    invalidateUserVectorCache(userId);

    if (note.type === 'note' && !note.isEncrypted && user) {
        indexSingleNote(note._id, user).catch(err => {
            console.warn('[NoteHistoryService] 回滚后重建向量索引失败:', err.message);
        });
    }

    return note;
};

module.exports = {
    countWords,
    trimNoteHistories,
    recordNoteHistorySnapshot,
    getNoteHistories,
    getNoteHistoryDetail,
    rollbackNoteHistory
};
