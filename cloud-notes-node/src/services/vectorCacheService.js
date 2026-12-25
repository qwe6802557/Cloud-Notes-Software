const Note = require('../models/Note');
const NoteChunk = require('../models/NoteChunk');

const MAX_CACHED_USERS = 32;
const VECTOR_CACHE_TTL_MS = 10 * 60 * 1000;

const userIndexCache = new Map();
const inFlightBuilds = new Map();

const touchLruEntry = (cache, key, value) => {
    if (cache.has(key)) {
        cache.delete(key);
    }
    cache.set(key, value);
};

const normalizeToFloat32 = rawVec => {
    if (!Array.isArray(rawVec) || rawVec.length === 0) {
        return null;
    }
    const len = rawVec.length;
    const vec = new Float32Array(len);
    let normSq = 0;
    for (let i = 0; i < len; i++) {
        const val = Number(rawVec[i]) || 0;
        vec[i] = val;
        normSq += val * val;
    }
    if (normSq === 0) {
        return null;
    }
    const invNorm = 1 / Math.sqrt(normSq);
    for (let i = 0; i < len; i++) {
        vec[i] *= invNorm;
    }
    return vec;
};

// 对已做 L2 归一化的 Float32Array 向量计算点积（等价余弦相似度）
const dotProductNormalized = (vecA, vecB) => {
    if (!vecA || !vecB || vecA.length === 0 || vecA.length !== vecB.length) {
        return 0;
    }
    let sum = 0;
    for (let i = 0; i < vecA.length; i++) {
        sum += vecA[i] * vecB[i];
    }
    return sum;
};

const invalidateUserVectorCache = userId => {
    const key = String(userId);
    userIndexCache.delete(key);
    inFlightBuilds.delete(key);
};

// 构建并缓存用户有效非加密笔记的紧凑 Float32Array 向量索引，内置并发防击穿与稳定分片排序
const buildUserVectorIndex = async (userId, cacheKey) => {
    const activeNotes = await Note.find({
        userId,
        isDeleted: false,
        isEncrypted: { $ne: true },
        type: 'note'
    })
        .select('_id title notebookId updatedAt')
        .populate('notebookId', 'name')
        .lean();

    const noteMetaMap = new Map();
    const activeNoteIds = [];
    for (const n of activeNotes) {
        const idStr = String(n._id);
        activeNoteIds.push(n._id);
        noteMetaMap.set(idStr, {
            _id: n._id,
            title: n.title || '无标题笔记',
            notebookId: n.notebookId?._id ? String(n.notebookId._id) : (n.notebookId ? String(n.notebookId) : ''),
            notebookName: n.notebookId?.name || '默认笔记本',
            updatedAt: n.updatedAt
        });
    }

    if (activeNoteIds.length === 0) {
        const emptyIndex = {
            timestamp: Date.now(),
            chunks: [],
            noteMetaMap,
            noteRepVectors: new Map()
        };
        touchLruEntry(userIndexCache, cacheKey, emptyIndex);
        return emptyIndex;
    }

    const chunkQuery = NoteChunk.find({
        userId,
        noteId: { $in: activeNoteIds }
    });
    const sortedQuery = typeof chunkQuery.sort === 'function'
        ? chunkQuery.sort({ noteId: 1, chunkIndex: 1 })
        : chunkQuery;
    const rawChunks = await sortedQuery
        .select('noteId notebookId chunkIndex headerPath content embedding')
        .lean();

    const chunks = [];
    const noteRepVectors = new Map();

    for (const c of rawChunks) {
        const noteIdStr = String(c.noteId);
        if (!noteMetaMap.has(noteIdStr)) {
            continue;
        }
        const vector = normalizeToFloat32(c.embedding);
        const entry = {
            _id: String(c._id),
            noteId: c.noteId,
            noteIdStr,
            notebookIdStr: c.notebookId ? String(c.notebookId) : noteMetaMap.get(noteIdStr).notebookId,
            headerPath: c.headerPath || '',
            content: c.content || '',
            searchText: `${c.headerPath || ''} ${c.content || ''}`.toLowerCase(),
            vector
        };
        chunks.push(entry);

        if (vector) {
            let repList = noteRepVectors.get(noteIdStr);
            if (!repList) {
                repList = [];
                noteRepVectors.set(noteIdStr, repList);
            }
            if (repList.length < 2) {
                repList.push(vector);
            }
        }
    }

    const index = {
        timestamp: Date.now(),
        chunks,
        noteMetaMap,
        noteRepVectors
    };

    while (userIndexCache.size >= MAX_CACHED_USERS) {
        const oldestKey = userIndexCache.keys().next().value;
        userIndexCache.delete(oldestKey);
    }
    touchLruEntry(userIndexCache, cacheKey, index);
    return index;
};

const getUserVectorIndex = async userId => {
    const cacheKey = String(userId);
    const cached = userIndexCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < VECTOR_CACHE_TTL_MS) {
        touchLruEntry(userIndexCache, cacheKey, cached);
        return cached;
    }

    if (inFlightBuilds.has(cacheKey)) {
        return await inFlightBuilds.get(cacheKey);
    }

    const buildPromise = buildUserVectorIndex(userId, cacheKey)
        .finally(() => {
            if (inFlightBuilds.get(cacheKey) === buildPromise) {
                inFlightBuilds.delete(cacheKey);
            }
        });
    inFlightBuilds.set(cacheKey, buildPromise);
    return await buildPromise;
};

module.exports = {
    normalizeToFloat32,
    dotProductNormalized,
    getUserVectorIndex,
    invalidateUserVectorCache
};
