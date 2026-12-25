const Note = require('../models/Note');
const NoteChunk = require('../models/NoteChunk');
const { splitMarkdownIntoChunks } = require('./chunkService');
const { createEmbeddings, getExpectedEmbeddingMeta } = require('./embedService');
const { invalidateUserSemanticCache } = require('./semanticRelationService');
const { invalidateUserVectorCache } = require('./vectorCacheService');

const invalidateAllUserRagCaches = userId => {
    invalidateUserSemanticCache(userId);
    invalidateUserVectorCache(userId);
};

/**
 * 针对单篇笔记执行增量分块与向量索引同步
 */
const indexSingleNote = async (noteId, user) => {
    const userId = user._id;
    const note = await Note.findOne({ _id: noteId, userId });

    if (!note || note.isDeleted || note.isEncrypted) {
        await NoteChunk.deleteMany({ userId, noteId });
        invalidateAllUserRagCaches(userId);
        return { chunkCount: 0 };
    }

    const chunks = splitMarkdownIntoChunks(note.content, note.title);
    if (chunks.length === 0) {
        await NoteChunk.deleteMany({ userId, noteId });
        invalidateAllUserRagCaches(userId);
        return { chunkCount: 0 };
    }

    // 批量生成该篇切片的稠密向量
    const textsToEmbed = chunks.map(c => `[${c.headerPath}]\n${c.content}`);
    const embeddings = await createEmbeddings(textsToEmbed, user);

    const chunkDocs = chunks.map((c, idx) => ({
        userId,
        noteId: note._id,
        notebookId: note.notebookId || null,
        chunkIndex: c.chunkIndex,
        headerPath: c.headerPath,
        content: c.content,
        embedding: embeddings[idx] || [],
        tokenCount: Math.ceil(c.content.length / 2),
        hash: c.hash
    }));

    await NoteChunk.deleteMany({ userId, noteId });
    if (chunkDocs.length > 0) {
        await NoteChunk.insertMany(chunkDocs, { ordered: true });
    }
    invalidateAllUserRagCaches(userId);

    return { chunkCount: chunkDocs.length };
};

/**
 * 清除指定笔记的所有切片索引
 */
const clearNoteIndex = async (noteId, userId) => {
    await NoteChunk.deleteMany({ userId, noteId });
    invalidateAllUserRagCaches(userId);
};

/**
 * 获取当前用户的知识库切片与索引统计信息（仅统计可检索的非加密笔记，并校验向量维度一致性）
 */
const getIndexStats = async (userId, user = null) => {
    const sampleChunkPromise = typeof NoteChunk.findOne === 'function'
        ? Promise.resolve(NoteChunk.findOne({ userId })).then(q => {
            if (!q) return null;
            const selected = typeof q.select === 'function' ? q.select('embedding') : q;
            return typeof selected.lean === 'function' ? selected.lean() : selected;
        }).catch(() => null)
        : Promise.resolve(null);

    const [totalNotes, distinctIndexedNotes, totalChunks, sampleChunk] = await Promise.all([
        Note.countDocuments({ userId, isDeleted: false, type: 'note', isEncrypted: { $ne: true } }),
        NoteChunk.distinct('noteId', { userId }),
        NoteChunk.countDocuments({ userId }),
        sampleChunkPromise
    ]);

    const vectorDimension = Array.isArray(sampleChunk?.embedding) && sampleChunk.embedding.length > 0
        ? sampleChunk.embedding.length
        : null;
    const expectedMeta = getExpectedEmbeddingMeta(user);
    const expectedDimension = expectedMeta.expectedDimension;
    const needsReindex = Boolean(
        totalChunks > 0 &&
        vectorDimension &&
        expectedDimension &&
        vectorDimension !== expectedDimension
    );

    return {
        totalNotes,
        indexedNotes: distinctIndexedNotes.length,
        totalChunks,
        vectorDimension,
        expectedDimension,
        embeddingSource: expectedMeta.source,
        needsReindex
    };
};

/**
 * 全量重建当前用户的知识库向量索引，并清除已删除或已加密笔记的孤儿切片
 */
const reindexAllNotes = async user => {
    const userId = user._id;
    const notes = await Note.find({ userId, isDeleted: false, type: 'note', isEncrypted: { $ne: true } })
        .select('_id title content notebookId')
        .lean();

    const activeNoteIds = notes.map(n => n._id);
    if (activeNoteIds.length === 0) {
        await NoteChunk.deleteMany({ userId });
    } else {
        await NoteChunk.deleteMany({ userId, noteId: { $nin: activeNoteIds } });
    }

    let totalChunks = 0;
    let indexedNotes = 0;

    for (const note of notes) {
        const chunks = splitMarkdownIntoChunks(note.content, note.title);
        if (chunks.length === 0) {
            await NoteChunk.deleteMany({ userId, noteId: note._id });
            continue;
        }

        const textsToEmbed = chunks.map(c => `[${c.headerPath}]\n${c.content}`);
        const embeddings = await createEmbeddings(textsToEmbed, user);

        const chunkDocs = chunks.map((c, idx) => ({
            userId,
            noteId: note._id,
            notebookId: note.notebookId || null,
            chunkIndex: c.chunkIndex,
            headerPath: c.headerPath,
            content: c.content,
            embedding: embeddings[idx] || [],
            tokenCount: Math.ceil(c.content.length / 2),
            hash: c.hash
        }));

        await NoteChunk.deleteMany({ userId, noteId: note._id });
        if (chunkDocs.length > 0) {
            await NoteChunk.insertMany(chunkDocs, { ordered: true });
            totalChunks += chunkDocs.length;
            indexedNotes++;
        }
    }

    invalidateAllUserRagCaches(userId);

    return {
        totalNotes: notes.length,
        indexedNotes,
        totalChunks
    };
};

module.exports = {
    indexSingleNote,
    clearNoteIndex,
    getIndexStats,
    reindexAllNotes
};
