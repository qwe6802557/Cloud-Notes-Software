const Note = require('../models/Note');
const Notebook = require('../models/Notebook');
const Tag = require('../models/Tag');
const NoteHistory = require('../models/NoteHistory');
const NoteChunk = require('../models/NoteChunk');
const noteLinkService = require('./noteLinkService');
const { indexSingleNote, clearNoteIndex } = require('./ragIndexService');
const { invalidateUserSemanticCache } = require('./semanticRelationService');
const { invalidateUserVectorCache } = require('./vectorCacheService');
const { recordNoteHistorySnapshot } = require('./noteHistoryService');
const AppError = require('../utils/AppError');
const { computeNoteContentHash } = require('../utils/noteHash');

const CONTENT_MUTATION_KEYS = new Set(['title', 'content', 'rawContent', 'isEncrypted', 'encryptedData']);
const BLOCKED_UPDATE_KEYS = [
    '_id', 'userId', 'createdAt', 'updatedAt', 'contentVersion', 'contentUpdatedAt',
    'contentHash', 'clientId', 'isDeleted', 'deletedAt', 'outlinks',
    'unresolvedLinks', 'backlinkCount', 'lastOpenedAt'
];

// 统一评估更新载荷相对当前文档是否存在实质内容变更及非内容元数据变更
const evaluateNoteSnapshotChange = (noteDoc, updateData) => {
    const nextTitle = updateData.title !== undefined ? String(updateData.title).trim() : noteDoc.title;
    const nextContent = updateData.content !== undefined ? updateData.content : noteDoc.content;
    const nextIsEncrypted = updateData.isEncrypted !== undefined
        ? Boolean(updateData.isEncrypted)
        : Boolean(noteDoc.isEncrypted);
    const nextEncryptedData = updateData.encryptedData !== undefined
        ? (updateData.encryptedData || null)
        : (noteDoc.encryptedData || null);

    const hasContentChange =
        (updateData.title !== undefined && nextTitle !== (noteDoc.title || '').trim()) ||
        (updateData.content !== undefined && updateData.content !== (noteDoc.content ?? '')) ||
        (updateData.rawContent !== undefined && updateData.rawContent !== noteDoc.rawContent) ||
        (updateData.isEncrypted !== undefined && nextIsEncrypted !== Boolean(noteDoc.isEncrypted)) ||
        (updateData.encryptedData !== undefined && nextEncryptedData !== (noteDoc.encryptedData || null));

    const recomputedServerHash = computeNoteContentHash({
        title: (noteDoc.title || '').trim(),
        content: noteDoc.content ?? '',
        isEncrypted: Boolean(noteDoc.isEncrypted),
        encryptedData: noteDoc.encryptedData || null
    });
    const serverHash = noteDoc.contentHash || recomputedServerHash;
    const incomingHash = computeNoteContentHash({
        title: nextTitle,
        content: nextContent,
        isEncrypted: nextIsEncrypted,
        encryptedData: nextEncryptedData
    });

    const isSameSnapshot = !hasContentChange && (incomingHash === serverHash || incomingHash === recomputedServerHash);
    const hasNonContentUpdate = Object.keys(updateData).some(key => !CONTENT_MUTATION_KEYS.has(key));

    return {
        nextTitle,
        nextContent,
        nextIsEncrypted,
        nextEncryptedData,
        hasContentChange,
        isSameSnapshot,
        hasNonContentUpdate
    };
};

// 安全填充标签关联字段，兼容测试桩对象或标准 Mongoose Query
const hydrateNoteWithTags = async (noteId, userId, fallbackDoc) => {
    const queryOrDoc = Note.findOne({ _id: noteId, userId, isDeleted: false });
    if (queryOrDoc && typeof queryOrDoc.populate === 'function') {
        return (await queryOrDoc.populate('tags', 'name color')) || fallbackDoc;
    }
    return (await queryOrDoc) || fallbackDoc;
};

const buildServerNoteSnapshot = noteDoc => ({
    _id: noteDoc._id,
    id: noteDoc._id.toString(),
    title: noteDoc.title,
    content: noteDoc.content,
    rawContent: noteDoc.rawContent,
    isEncrypted: Boolean(noteDoc.isEncrypted),
    encryptedData: noteDoc.encryptedData || null,
    contentVersion: noteDoc.contentVersion || 1,
    contentUpdatedAt: noteDoc.contentUpdatedAt || noteDoc.updatedAt,
    contentHash: noteDoc.contentHash || '',
    updatedAt: noteDoc.updatedAt,
    notebookId: noteDoc.notebookId,
    parentId: noteDoc.parentId || null
});

const findDescendantIds = async (parentIds, userId, queryDeleted = false) => {
    const allIds = [...parentIds];
    let currentParents = [...parentIds];

    while (currentParents.length > 0) {
        const children = await Note.find({
            parentId: { $in: currentParents },
            userId,
            isDeleted: queryDeleted
        }).select('_id');

        if (children.length === 0) break;

        const childIds = children.map(child => child._id);
        allIds.push(...childIds);
        currentParents = childIds;
    }

    return allIds;
};

const createNote = async (userId, body, options = {}) => {
    const { title, content, notebookId, tags, type = 'note', parentId = null, isEncrypted, encryptedData, clientId } = body;
    const normalizedClientId = typeof clientId === 'string' && clientId.trim() ? clientId.trim() : null;

    if (options.excludeEncrypted && (isEncrypted || encryptedData)) {
        throw new AppError('个人访问令牌无权访问或写入加密安全箱内容', 403);
    }

    if (normalizedClientId) {
        const existingNote = await Note.findOne({
            userId,
            clientId: normalizedClientId,
            isDeleted: false
        }).populate('tags', 'name color');

        if (existingNote) {
            if (options.excludeEncrypted && existingNote.isEncrypted) {
                throw new AppError('个人访问令牌无权访问或写入加密安全箱内容', 403);
            }
            return {
                statusCode: 200,
                message: existingNote.type === 'folder' ? '目录已存在' : '笔记已存在',
                note: existingNote
            };
        }
    }

    const safeParentId = parentId && parentId !== 'null' ? parentId : null;
    let parentNode = null;
    if (safeParentId) {
        parentNode = await Note.findOne({ _id: safeParentId, userId, isDeleted: false });
        if (!parentNode) {
            throw new AppError('目标父目录不存在', 404);
        }
        if (parentNode.type !== 'folder') {
            throw new AppError('父节点必须是目录类型', 400);
        }
    }

    let finalIsEncrypted = Boolean(isEncrypted);
    if (!finalIsEncrypted) {
        if (parentNode && parentNode.isEncrypted) {
            finalIsEncrypted = true;
        } else if (!safeParentId && notebookId) {
            const nb = await Notebook.findById(notebookId).select('isEncrypted');
            if (nb && nb.isEncrypted) finalIsEncrypted = true;
        }
    }
    if (options.excludeEncrypted && finalIsEncrypted) {
        throw new AppError('个人访问令牌无权访问或写入加密安全箱内容', 403);
    }

    const now = new Date();
    const finalTitle = (title || '').trim() || (type === 'folder' ? '新建文件夹' : '无标题笔记');
    const finalContent = type === 'folder' ? '' : (content || '');
    const finalEncryptedData = encryptedData || null;
    const contentHash = computeNoteContentHash({
        title: finalTitle,
        content: finalContent,
        isEncrypted: finalIsEncrypted,
        encryptedData: finalEncryptedData
    });

    let note;
    try {
        note = await Note.create({
            title: finalTitle,
            content: finalContent,
            rawContent: finalContent,
            notebookId,
            userId,
            type,
            parentId: safeParentId,
            tags: tags || [],
            isEncrypted: finalIsEncrypted,
            encryptedData: finalEncryptedData,
            clientId: normalizedClientId,
            contentVersion: 1,
            contentUpdatedAt: now,
            contentHash
        });
    } catch (err) {
        if (err && err.code === 11000 && normalizedClientId) {
            const duplicatedNote = await Note.findOne({
                userId,
                clientId: normalizedClientId,
                isDeleted: false
            }).populate('tags', 'name color');

            if (duplicatedNote) {
                return {
                    statusCode: 200,
                    message: duplicatedNote.type === 'folder' ? '目录已存在' : '笔记已存在',
                    note: duplicatedNote
                };
            }
        }
        throw err;
    }

    if (tags && tags.length > 0) {
        await Tag.updateMany({ _id: { $in: tags } }, { $inc: { count: 1 } });
    }

    if (type === 'note' && note.content) {
        const linkResult = await noteLinkService.syncNoteLinks(userId, note._id, note.content, []);
        note.outlinks = linkResult.outlinks;
        note.unresolvedLinks = linkResult.unresolvedLinks;
        await note.save({ validateBeforeSave: false });
        await noteLinkService.resolveUnresolvedBacklinksOnTitleChange(userId, note);
    }

    return {
        statusCode: 201,
        message: type === 'folder' ? '创建目录成功' : '创建笔记成功',
        note
    };
};

const getNote = async (userId, noteId, options = {}) => {
    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false })
        .populate('tags', 'name color');

    if (!note) {
        throw new AppError('笔记不存在', 404);
    }
    if (options.excludeEncrypted && note.isEncrypted) {
        throw new AppError('个人访问令牌无权访问加密安全箱内容', 403);
    }

    const now = new Date();
    await Note.updateOne(
        { _id: note._id },
        { $set: { lastOpenedAt: now } },
        { timestamps: false }
    );
    note.lastOpenedAt = now;
    return note;
};

const updateNote = async (userId, noteId, body, user, options = {}) => {
    const { saveType, expectedVersion, force, ...rawUpdateData } = body;
    const updateData = { ...rawUpdateData };
    for (const key of BLOCKED_UPDATE_KEYS) {
        delete updateData[key];
    }

    const currentNote = await Note.findOne({ _id: noteId, userId });
    if (!currentNote || currentNote.isDeleted) {
        throw new AppError('笔记不存在', 404);
    }
    if (options.excludeEncrypted && (currentNote.isEncrypted || updateData.isEncrypted !== undefined || updateData.encryptedData !== undefined)) {
        throw new AppError('个人访问令牌无权访问或修改加密安全箱内容', 403);
    }

    const currentVersion = currentNote.contentVersion || 1;
    const hasExpectedVersion = typeof expectedVersion === 'number' && Number.isFinite(expectedVersion);
    const snapshotEval = evaluateNoteSnapshotChange(currentNote, updateData);
    const clientHasNonContentUpdate = snapshotEval.hasNonContentUpdate;

    if (hasExpectedVersion && !force && currentVersion !== expectedVersion) {
        if (!snapshotEval.isSameSnapshot) {
            return {
                conflict: true,
                serverNote: buildServerNoteSnapshot(currentNote)
            };
        }
        if (!snapshotEval.hasNonContentUpdate) {
            const hydratedNote = await hydrateNoteWithTags(noteId, userId, currentNote);
            return { note: hydratedNote, idempotent: true };
        }
    }

    if (updateData.tags) {
        const newTags = updateData.tags.filter(tag => !currentNote.tags.includes(tag));
        const removedTags = currentNote.tags.filter(tag => !updateData.tags.includes(tag.toString()));
        if (newTags.length > 0) {
            await Tag.updateMany({ _id: { $in: newTags } }, { $inc: { count: 1 } });
        }
        if (removedTags.length > 0) {
            await Tag.updateMany({ _id: { $in: removedTags } }, { $inc: { count: -1 } });
        }
    }

    if (currentNote.type === 'note' && updateData.content !== undefined) {
        const linkResult = await noteLinkService.syncNoteLinks(
            userId,
            noteId,
            updateData.content,
            currentNote.outlinks || []
        );
        updateData.outlinks = linkResult.outlinks;
        updateData.unresolvedLinks = linkResult.unresolvedLinks;
    }

    if (currentNote.type === 'note' && updateData.isEncrypted === false && currentNote.encryptedData && updateData.content === undefined) {
        throw new AppError('解除加密笔记需先解锁并提交解密正文', 400);
    }

    let folderDescendantIds = [];
    if (currentNote.type === 'folder' && updateData.isEncrypted !== undefined) {
        folderDescendantIds = await findDescendantIds([noteId], userId);
        if (folderDescendantIds.length > 0) {
            if (Boolean(updateData.isEncrypted)) {
                await Note.updateMany(
                    {
                        _id: { $in: folderDescendantIds },
                        userId,
                        $or: [{ type: 'folder' }, { encryptedData: { $nin: [null, ''] } }]
                    },
                    { isEncrypted: true }
                );
            } else {
                await Note.updateMany(
                    {
                        _id: { $in: folderDescendantIds },
                        userId,
                        $or: [{ encryptedData: null }, { encryptedData: '' }]
                    },
                    { isEncrypted: false }
                );
            }
        }
    }

    if (updateData.isEncrypted === true) {
        const targetIds = currentNote.type === 'folder' ? [noteId, ...folderDescendantIds] : [noteId];
        await Promise.all([
            NoteChunk.deleteMany({ userId, noteId: { $in: targetIds } }),
            NoteHistory.deleteMany({ userId, noteId: { $in: targetIds }, isEncrypted: { $ne: true } })
        ]);
        invalidateUserSemanticCache(userId);
        invalidateUserVectorCache(userId);
    }

    const {
        nextTitle,
        nextContent,
        nextIsEncrypted,
        nextEncryptedData,
        hasContentChange,
        isSameSnapshot
    } = snapshotEval;

    const updateFilter = { _id: noteId, userId, isDeleted: false };
    if (hasExpectedVersion && !force && !isSameSnapshot) {
        updateFilter.$or = expectedVersion === 1
            ? [{ contentVersion: 1 }, { contentVersion: { $exists: false } }, { contentVersion: null }]
            : [{ contentVersion: expectedVersion }];
    }

    const atomicUpdate = { $set: updateData };
    if (hasContentChange) {
        atomicUpdate.$set.contentUpdatedAt = new Date();
        atomicUpdate.$set.contentHash = computeNoteContentHash({
            title: nextTitle,
            content: nextContent,
            isEncrypted: nextIsEncrypted,
            encryptedData: nextEncryptedData
        });
        if (hasExpectedVersion && !force) {
            atomicUpdate.$set.contentVersion = expectedVersion + 1;
        } else if ((typeof currentNote.$isDefault === 'function' && currentNote.$isDefault('contentVersion')) || typeof currentNote.contentVersion !== 'number') {
            atomicUpdate.$set.contentVersion = 2;
        } else {
            atomicUpdate.$inc = { contentVersion: 1 };
        }
    }

    const note = await Note.findOneAndUpdate(
        updateFilter,
        atomicUpdate,
        { new: true, runValidators: true }
    ).populate('tags', 'name color');

    if (!note) {
        const latestNote = await Note.findOne({ _id: noteId, userId });
        if (!latestNote || latestNote.isDeleted) {
            throw new AppError('笔记不存在', 404);
        }
        const latestEval = evaluateNoteSnapshotChange(latestNote, updateData);
        if (!force && latestEval.isSameSnapshot && !clientHasNonContentUpdate) {
            const hydratedLatest = await hydrateNoteWithTags(noteId, userId, latestNote);
            return { note: hydratedLatest, idempotent: true };
        }
        return {
            conflict: true,
            serverNote: buildServerNoteSnapshot(latestNote)
        };
    }

    if (currentNote.type === 'note' && updateData.title && updateData.title.trim() !== currentNote.title.trim()) {
        await noteLinkService.rewriteBacklinksOnTitleRename(
            userId,
            note._id,
            currentNote.title,
            updateData.title
        );
        await noteLinkService.resolveUnresolvedBacklinksOnTitleChange(userId, note);
        invalidateUserSemanticCache(userId);
    }

    if (note.type === 'note' && (updateData.content !== undefined || updateData.title !== undefined || updateData.encryptedData !== undefined)) {
        await recordNoteHistorySnapshot({ note, userId, saveType });
    }

    const shouldReindex = note.type === 'note' && (updateData.content !== undefined || updateData.title !== undefined);
    if (shouldReindex && user) {
        indexSingleNote(note._id, user).catch(err => {
            console.warn('[NoteMutationService] 更新后异步索引失败:', err.message);
        });
    }

    return { note, idempotent: false };
};

const toggleStarred = async (userId, noteId, isStarred, options = {}) => {
    if (options.excludeEncrypted) {
        const target = await Note.findOne({ _id: noteId, userId, isDeleted: false }).select('isEncrypted');
        if (!target) {
            throw new AppError('笔记不存在', 404);
        }
        if (target.isEncrypted) {
            throw new AppError('个人访问令牌无权操作加密安全箱内容', 403);
        }
    }
    const note = await Note.findOneAndUpdate(
        { _id: noteId, userId, isDeleted: false },
        { isStarred: Boolean(isStarred), updatedAt: new Date() },
        { new: true, runValidators: true }
    ).populate('tags', 'name color');

    if (!note) {
        throw new AppError('笔记不存在', 404);
    }
    return note;
};

// 级联软删除：仅匹配活跃节点防重复扣减反链/标签计数
const deleteNote = async (userId, noteId) => {
    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false });
    if (!note) {
        throw new AppError('笔记或目录不存在', 404);
    }

    const idsToDelete = [note._id];
    if (note.type === 'folder') {
        const descendantIds = await findDescendantIds([note._id], userId, false);
        idsToDelete.push(...descendantIds);
    }

    const affectedDocs = note.type === 'folder'
        ? await Note.find({ _id: { $in: idsToDelete }, userId, isDeleted: false }).select('_id type tags outlinks').lean()
        : [note];

    await Note.updateMany(
        { _id: { $in: idsToDelete }, userId },
        { isDeleted: true, deletedAt: new Date(), updatedAt: new Date() }
    );

    const tagDecCounts = new Map();
    for (const doc of affectedDocs) {
        if (Array.isArray(doc.tags)) {
            for (const tId of doc.tags) {
                const key = String(tId);
                tagDecCounts.set(key, (tagDecCounts.get(key) || 0) + 1);
            }
        }
    }
    for (const [tagId, dec] of tagDecCounts.entries()) {
        await Tag.updateMany({ _id: tagId }, { $inc: { count: -dec } });
    }

    for (const doc of affectedDocs) {
        if (doc.type === 'note' && Array.isArray(doc.outlinks) && doc.outlinks.length > 0) {
            await noteLinkService.handleNoteDeletion(userId, doc.outlinks);
        }
    }

    idsToDelete.forEach(id => clearNoteIndex(id, userId).catch(err => {
        console.warn('[NoteMutationService] 软删清理向量索引失败:', err.message);
    }));

    return { type: note.type };
};

const restoreNote = async (userId, noteId, user) => {
    const note = await Note.findOne({ _id: noteId, userId, isDeleted: true });
    if (!note) {
        throw new AppError('笔记或目录不存在', 404);
    }

    let resetParent = false;
    if (note.parentId) {
        const parentFolder = await Note.findOne({ _id: note.parentId, userId, isDeleted: false });
        if (!parentFolder) resetParent = true;
    }

    const idsToRestore = [note._id];
    if (note.type === 'folder') {
        const descendantIds = await findDescendantIds([note._id], userId, true);
        idsToRestore.push(...descendantIds);
    }

    await Note.updateMany(
        { _id: { $in: idsToRestore }, userId },
        { isDeleted: false, deletedAt: null, updatedAt: new Date() }
    );

    if (resetParent) {
        await Note.updateOne({ _id: note._id, userId }, { parentId: null });
    }

    const restoredDocs = note.type === 'folder'
        ? await Note.find({ _id: { $in: idsToRestore }, userId }).select('_id type tags outlinks isEncrypted').lean()
        : [note];

    const tagIncCounts = new Map();
    for (const doc of restoredDocs) {
        if (Array.isArray(doc.tags)) {
            for (const tId of doc.tags) {
                const key = String(tId);
                tagIncCounts.set(key, (tagIncCounts.get(key) || 0) + 1);
            }
        }
        if (doc.type === 'note') {
            await noteLinkService.handleNoteRestore(userId, doc.outlinks);
            if (!doc.isEncrypted && user) {
                indexSingleNote(doc._id, user).catch(err => {
                    console.warn('[NoteMutationService] 恢复后重建向量索引失败:', err.message);
                });
            }
        }
    }
    for (const [tagId, inc] of tagIncCounts.entries()) {
        await Tag.updateMany({ _id: tagId }, { $inc: { count: inc } });
    }

    invalidateUserSemanticCache(userId);
    invalidateUserVectorCache(userId);

    return await Note.findById(note._id).populate('tags', 'name color');
};

const moveNote = async (userId, noteId, body, options = {}) => {
    const { targetParentId = null, notebookId, orderedSiblingIds } = body;
    const note = await Note.findOne({ _id: noteId, userId, isDeleted: false });
    if (!note) {
        throw new AppError('笔记或目录不存在', 404);
    }
    if (options.excludeEncrypted && note.isEncrypted) {
        throw new AppError('个人访问令牌无权移动加密安全箱内容', 403);
    }

    const safeParentId = targetParentId && targetParentId !== 'null' && targetParentId !== 'root' ? targetParentId : null;
    let targetParent = null;

    if (safeParentId) {
        if (safeParentId === noteId) {
            throw new AppError('不能将目录移动到自身内部', 400);
        }

        targetParent = await Note.findOne({ _id: safeParentId, userId, isDeleted: false });
        if (!targetParent) {
            throw new AppError('目标父目录不存在', 404);
        }
        if (options.excludeEncrypted && targetParent.isEncrypted) {
            throw new AppError('个人访问令牌无权移动至加密安全箱目录', 403);
        }
        if (targetParent.type !== 'folder') {
            throw new AppError('目标父节点必须是目录', 400);
        }

        if (note.type === 'folder') {
            const descendantIds = await findDescendantIds([note._id], userId, false);
            if (descendantIds.some(id => id.toString() === safeParentId.toString())) {
                throw new AppError('不能将目录移动到自身的子目录中', 400);
            }
        }
    }

    if (Array.isArray(orderedSiblingIds) && orderedSiblingIds.length > 0) {
        const bulkOps = orderedSiblingIds.map((id, index) => ({
            updateOne: {
                filter: { _id: id, userId },
                update: {
                    $set: {
                        order: index,
                        updatedAt: new Date(),
                        ...(id.toString() === noteId.toString() ? { parentId: safeParentId } : {})
                    }
                }
            }
        }));
        await Note.bulkWrite(bulkOps);
    }

    const effectiveNotebookId = targetParent
        ? targetParent.notebookId.toString()
        : (notebookId ? notebookId.toString() : null);

    const updateFields = {
        parentId: safeParentId,
        updatedAt: new Date()
    };

    if (effectiveNotebookId && effectiveNotebookId !== note.notebookId.toString()) {
        // 跨笔记本移动必须校验目标笔记本归属，并同步迁移所有受影响笔记的 RAG NoteChunk
        const targetNb = await Notebook.findOne({ _id: effectiveNotebookId, userId, isDeleted: false }).select('_id isEncrypted');
        if (!targetNb) {
            throw new AppError('目标笔记本不存在或无权访问', 404);
        }
        if (options.excludeEncrypted && targetNb.isEncrypted) {
            throw new AppError('个人访问令牌无权移动至加密安全箱笔记本', 403);
        }

        updateFields.notebookId = effectiveNotebookId;
        const movedIds = [note._id];
        if (note.type === 'folder') {
            const descendantIds = await findDescendantIds([note._id], userId, false);
            movedIds.push(...descendantIds);
            await Note.updateMany(
                { _id: { $in: descendantIds }, userId },
                { notebookId: effectiveNotebookId, updatedAt: new Date() }
            );
        }
        await NoteChunk.updateMany(
            { noteId: { $in: movedIds }, userId },
            { notebookId: effectiveNotebookId }
        );
        invalidateUserSemanticCache(userId);
        invalidateUserVectorCache(userId);
    }

    const updatedNote = await Note.findOneAndUpdate(
        { _id: noteId, userId },
        updateFields,
        { new: true }
    );

    return {
        note: updatedNote,
        targetNotebookId: effectiveNotebookId || note.notebookId.toString()
    };
};

module.exports = {
    findDescendantIds,
    evaluateNoteSnapshotChange,
    createNote,
    getNote,
    updateNote,
    toggleStarred,
    deleteNote,
    restoreNote,
    moveNote
};
