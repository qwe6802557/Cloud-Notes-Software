const mongoose = require('mongoose');
const Note = require('../models/Note');
const NoteChunk = require('../models/NoteChunk');
const { splitMarkdownIntoChunks } = require('./chunkService');
const { createEmbeddings, getExpectedEmbeddingMeta } = require('./embedService');
const { invalidateUserSemanticCache } = require('./semanticRelationService');
const { invalidateUserVectorCache } = require('./vectorCacheService');

const REINDEX_CONCURRENCY = 3;
const reindexJobs = new Map();

const getReindexJobStatus = userId => {
    const key = String(userId || '');
    const job = reindexJobs.get(key);
    return job ? { ...job } : null;
};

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

const toMatchObjectId = value => {
    if (!value) return value;
    if (value instanceof mongoose.Types.ObjectId) return value;
    if (typeof value === 'string' && mongoose.Types.ObjectId.isValid(value)) {
        return new mongoose.Types.ObjectId(value);
    }
    return value;
};

/**
 * 统计当前用户全部切片的向量维度分布（优先使用 MongoDB 聚合，测试 Mock 环境下安全回退 findOne）
 */
const inspectVectorDimensions = async userId => {
    if (typeof NoteChunk.aggregate === 'function') {
        try {
            const matchUserId = toMatchObjectId(userId);
            const groups = await NoteChunk.aggregate([
                { $match: { userId: matchUserId } },
                {
                    $group: {
                        _id: { $size: { $ifNull: ['$embedding', []] } },
                        count: { $sum: 1 }
                    }
                }
            ]);
            if (Array.isArray(groups) && groups.length > 0) {
                const dims = groups
                    .map(g => ({ dim: Number(g._id) || 0, count: Number(g.count) || 0 }))
                    .filter(g => g.dim > 0)
                    .sort((a, b) => a.dim - b.dim);
                return dims;
            }
        } catch {}
    }

    if (typeof NoteChunk.findOne === 'function') {
        try {
            const q = NoteChunk.findOne({ userId });
            const selected = q && typeof q.select === 'function' ? q.select('embedding') : q;
            const sampleChunk = selected && typeof selected.lean === 'function'
                ? await selected.lean()
                : await selected;
            const dim = Array.isArray(sampleChunk?.embedding) ? sampleChunk.embedding.length : 0;
            return dim > 0 ? [{ dim, count: 1 }] : [];
        } catch {}
    }

    return [];
};

/**
 * 获取当前用户的知识库切片与索引统计信息（仅统计可检索的非加密笔记，并校验全库向量维度一致性）
 */
const getIndexStats = async (userId, user = null) => {
    const [totalNotes, distinctIndexedNotes, totalChunks, dimGroups] = await Promise.all([
        Note.countDocuments({ userId, isDeleted: false, type: 'note', isEncrypted: { $ne: true } }),
        NoteChunk.distinct('noteId', { userId }),
        NoteChunk.countDocuments({ userId }),
        inspectVectorDimensions(userId)
    ]);

    const expectedMeta = getExpectedEmbeddingMeta(user);
    const expectedDimension = expectedMeta.expectedDimension;
    const mismatchedGroup = expectedDimension
        ? dimGroups.find(g => g.dim !== expectedDimension)
        : null;
    const primaryDim = mismatchedGroup
        ? mismatchedGroup.dim
        : (dimGroups[0]?.dim || null);

    const needsReindex = Boolean(
        totalChunks > 0 &&
        expectedDimension &&
        (mismatchedGroup || (primaryDim && primaryDim !== expectedDimension))
    );

    return {
        totalNotes,
        indexedNotes: distinctIndexedNotes.length,
        totalChunks,
        vectorDimension: primaryDim,
        expectedDimension,
        embeddingSource: expectedMeta.source,
        needsReindex,
        reindexStatus: getReindexJobStatus(userId)
    };
};

/**
 * 判断单篇笔记现有切片是否已与目标维度及内容哈希完全一致（用于断点续跑跳过）
 */
const isNoteAlreadyUpToDate = async (userId, noteId, chunks, expectedDimension) => {
    if (!expectedDimension || typeof NoteChunk.aggregate !== 'function') {
        return false;
    }
    try {
        const existing = await NoteChunk.aggregate([
            { $match: { userId: toMatchObjectId(userId), noteId: toMatchObjectId(noteId) } },
            {
                $project: {
                    chunkIndex: 1,
                    hash: 1,
                    dim: { $size: { $ifNull: ['$embedding', []] } }
                }
            },
            { $sort: { chunkIndex: 1 } }
        ]);
        if (!Array.isArray(existing) || existing.length !== chunks.length) {
            return false;
        }
        for (let i = 0; i < chunks.length; i++) {
            if (existing[i].dim !== expectedDimension || existing[i].hash !== chunks[i].hash) {
                return false;
            }
        }
        return true;
    } catch {
        return false;
    }
};

/**
 * 全量重建当前用户的知识库向量索引（支持有界并发、严格防维度混写与哈希+维度断点续跑）
 */
const reindexAllNotes = async (user, { onProgress } = {}) => {
    const userId = user._id;
    const expectedMeta = getExpectedEmbeddingMeta(user);
    const strictRemote = expectedMeta.source !== 'local';
    const notes = await Note.find({ userId, isDeleted: false, type: 'note', isEncrypted: { $ne: true } })
        .select('_id title content notebookId')
        .lean();

    const activeNoteIds = notes.map(n => n._id);
    if (activeNoteIds.length === 0) {
        await NoteChunk.deleteMany({ userId });
    } else {
        await NoteChunk.deleteMany({ userId, noteId: { $nin: activeNoteIds } });
    }

    let processedNotes = 0;
    let indexedNotes = 0;
    let skippedNotes = 0;
    let failedNotes = 0;
    let totalChunks = 0;
    let lastError = null;
    let cursor = 0;

    const emitProgress = () => {
        if (typeof onProgress === 'function') {
            onProgress({
                totalNotes: notes.length,
                processedNotes,
                indexedNotes,
                skippedNotes,
                failedNotes,
                totalChunks,
                lastError
            });
        }
    };

    emitProgress();

    const worker = async () => {
        while (cursor < notes.length) {
            const note = notes[cursor++];
            try {
                const chunks = splitMarkdownIntoChunks(note.content, note.title);
                if (chunks.length === 0) {
                    await NoteChunk.deleteMany({ userId, noteId: note._id });
                    continue;
                }

                const upToDate = await isNoteAlreadyUpToDate(
                    userId,
                    note._id,
                    chunks,
                    expectedMeta.expectedDimension
                );
                if (upToDate) {
                    indexedNotes++;
                    skippedNotes++;
                    totalChunks += chunks.length;
                    continue;
                }

                const textsToEmbed = chunks.map(c => `[${c.headerPath}]\n${c.content}`);
                const embeddings = await createEmbeddings(textsToEmbed, user, { strictRemote });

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
            } catch (err) {
                failedNotes++;
                lastError = err?.message || '向量重建失败';
                console.warn(`[RAGReindex] 笔记 ${note._id} 向量重建失败: ${lastError}`);
            } finally {
                processedNotes++;
                emitProgress();
            }
        }
    };

    const workerCount = Math.min(REINDEX_CONCURRENCY, Math.max(notes.length, 1));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    invalidateAllUserRagCaches(userId);

    return {
        totalNotes: notes.length,
        indexedNotes,
        skippedNotes,
        failedNotes,
        totalChunks,
        lastError
    };
};

/**
 * 启动单用户去重后台全量重建任务，供长耗时存量迁移免超时轮询
 */
const startReindexJob = user => {
    const key = String(user._id);
    const existing = reindexJobs.get(key);
    if (existing?.running) {
        return { started: false, status: { ...existing } };
    }

    const jobState = {
        running: true,
        totalNotes: 0,
        processedNotes: 0,
        indexedNotes: 0,
        skippedNotes: 0,
        failedNotes: 0,
        totalChunks: 0,
        lastError: null,
        startedAt: new Date().toISOString(),
        finishedAt: null
    };
    reindexJobs.set(key, jobState);

    reindexAllNotes(user, {
        onProgress: progress => {
            Object.assign(jobState, progress);
        }
    })
        .then(result => {
            Object.assign(jobState, result, {
                running: false,
                finishedAt: new Date().toISOString()
            });
        })
        .catch(err => {
            Object.assign(jobState, {
                running: false,
                lastError: err?.message || '知识库重建异常中止',
                finishedAt: new Date().toISOString()
            });
        });

    return { started: true, status: { ...jobState } };
};

module.exports = {
    indexSingleNote,
    clearNoteIndex,
    getIndexStats,
    reindexAllNotes,
    startReindexJob,
    getReindexJobStatus
};
