const {
    dotProductNormalized,
    getUserVectorIndex,
    invalidateUserVectorCache
} = require('./vectorCacheService');

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_RELATED_CACHE_ENTRIES = 200;
const MAX_GRAPH_CACHE_ENTRIES = 50;

const relatedCache = new Map();
const graphCache = new Map();

const setBoundedCache = (cache, key, value, maxSize) => {
    if (cache.has(key)) {
        cache.delete(key);
    }
    while (cache.size >= maxSize) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
    }
    cache.set(key, value);
};

// 清除指定用户的语义关系及底层向量索引缓存
const invalidateUserSemanticCache = userId => {
    const prefix = `${String(userId)}_`;
    for (const key of relatedCache.keys()) {
        if (key.startsWith(prefix)) relatedCache.delete(key);
    }
    for (const key of graphCache.keys()) {
        if (key.startsWith(prefix)) graphCache.delete(key);
    }
    invalidateUserVectorCache(userId);
};

/**
 * 获取与指定笔记语义关联度最高的笔记列表
 */
const getRelatedNotesForNote = async ({ noteId, user, topK = 5, minScore = 0.55 }) => {
    const userId = user._id;
    const targetIdStr = String(noteId);
    const cacheKey = `${userId}_${targetIdStr}_${topK}_${minScore}`;
    const cached = relatedCache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return cached.data;
    }

    const userIndex = await getUserVectorIndex(userId);
    const sourceVectors = userIndex.chunks
        .filter(c => c.noteIdStr === targetIdStr && c.vector)
        .slice(0, 5)
        .map(c => c.vector);

    if (sourceVectors.length === 0) {
        return [];
    }

    const noteMaxScoreMap = new Map();
    for (const cand of userIndex.chunks) {
        if (!cand.vector || cand.noteIdStr === targetIdStr) continue;

        let maxSim = 0;
        for (const sVec of sourceVectors) {
            const sim = dotProductNormalized(sVec, cand.vector);
            if (sim > maxSim) maxSim = sim;
        }

        if (maxSim >= minScore) {
            const existing = noteMaxScoreMap.get(cand.noteIdStr);
            if (!existing || maxSim > existing.similarity) {
                noteMaxScoreMap.set(cand.noteIdStr, {
                    noteId: cand.noteIdStr,
                    similarity: maxSim,
                    headerPath: cand.headerPath,
                    snippet: cand.content.replace(/\s+/g, ' ').slice(0, 150)
                });
            }
        }
    }

    const result = Array.from(noteMaxScoreMap.values())
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, topK)
        .map(c => {
            const meta = userIndex.noteMetaMap.get(c.noteId);
            return {
                noteId: c.noteId,
                title: meta?.title || '无标题笔记',
                notebookName: meta?.notebookName || '默认笔记本',
                similarity: Number(c.similarity.toFixed(3)),
                headerPath: c.headerPath,
                snippet: c.snippet,
                updatedAt: meta?.updatedAt
            };
        });

    setBoundedCache(relatedCache, cacheKey, { timestamp: Date.now(), data: result }, MAX_RELATED_CACHE_ENTRIES);
    return result;
};

/**
 * 聚合全库笔记之间的语义强关联边，供给力导向知识图谱渲染
 */
const getSemanticGraphEdges = async ({ user, threshold = 0.65 }) => {
    const userId = user._id;
    const cacheKey = `${userId}_${threshold}`;
    const cached = graphCache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return cached.data;
    }

    const userIndex = await getUserVectorIndex(userId);
    const noteIds = Array.from(userIndex.noteRepVectors.keys());
    const edges = [];

    for (let i = 0; i < noteIds.length; i++) {
        const idA = noteIds[i];
        const vecsA = userIndex.noteRepVectors.get(idA);

        for (let j = i + 1; j < noteIds.length; j++) {
            const idB = noteIds[j];
            const vecsB = userIndex.noteRepVectors.get(idB);

            let maxSim = 0;
            for (const vA of vecsA) {
                for (const vB of vecsB) {
                    const sim = dotProductNormalized(vA, vB);
                    if (sim > maxSim) maxSim = sim;
                }
            }

            if (maxSim >= threshold) {
                edges.push({
                    source: idA,
                    target: idB,
                    similarity: Number(maxSim.toFixed(3))
                });
            }
        }
    }

    setBoundedCache(graphCache, cacheKey, { timestamp: Date.now(), data: edges }, MAX_GRAPH_CACHE_ENTRIES);
    return edges;
};

module.exports = {
    getRelatedNotesForNote,
    getSemanticGraphEdges,
    invalidateUserSemanticCache
};
