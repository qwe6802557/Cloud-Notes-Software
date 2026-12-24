const { createEmbeddings } = require('./embedService');
const {
    normalizeToFloat32,
    dotProductNormalized,
    getUserVectorIndex
} = require('./vectorCacheService');

const RRF_K = 60;
const DENSE_WEIGHT = 0.65;
const SPARSE_WEIGHT = 0.35;
const MAX_CONTEXT_CHUNKS = 5;

const zhSegmenter = typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter('zh', { granularity: 'word' })
    : null;

// 提取英文词与中文分词/二元 Bigram，修复无空格中文自然语言查询稀疏路零命中问题
const extractQueryTerms = query => {
    const lower = String(query || '').toLowerCase();
    const terms = new Set();

    const latinTokens = lower.match(/[a-z0-9_-]{2,}/g) || [];
    for (const token of latinTokens) {
        terms.add(token);
    }

    if (zhSegmenter) {
        for (const seg of zhSegmenter.segment(lower)) {
            if (seg.isWordLike) {
                const word = seg.segment.trim();
                if (word.length >= 2) {
                    terms.add(word);
                }
            }
        }
    }

    const zhSequences = lower.match(/[\u4e00-\u9fa5]{2,}/g) || [];
    for (const seq of zhSequences) {
        for (let i = 0; i < seq.length - 1; i++) {
            terms.add(seq.slice(i, i + 2));
        }
    }

    return Array.from(terms);
};

const countSubstringOccurrences = (haystack, needle) => {
    let count = 0;
    let fromIndex = 0;
    while (fromIndex <= haystack.length - needle.length) {
        const hit = haystack.indexOf(needle, fromIndex);
        if (hit === -1) break;
        count += 1;
        fromIndex = hit + needle.length;
    }
    return count;
};

/**
 * 执行向量语义相似度 + 中英文稀疏词双路召回并经由 RRF 融合重排
 * @param {object} params
 * @param {string} params.query 用户提问问题
 * @param {object} params.user 当前用户
 * @param {object} [params.scope] 检索范围 { notebookId, noteId }
 * @returns {Promise<Array>} 最终入选的知识切片及元信息
 */
const searchHybridKnowledge = async ({ query, user, scope = {} }) => {
    const cleanQuery = (query || '').trim();
    if (!cleanQuery) return [];

    const [queryEmbeddings, userIndex] = await Promise.all([
        createEmbeddings([cleanQuery], user),
        getUserVectorIndex(user._id)
    ]);

    const scopeNotebookId = scope.notebookId ? String(scope.notebookId) : '';
    const scopeNoteId = scope.noteId ? String(scope.noteId) : '';
    const candidateChunks = userIndex.chunks.filter(chunk => {
        if (scopeNotebookId && chunk.notebookIdStr !== scopeNotebookId) return false;
        if (scopeNoteId && chunk.noteIdStr !== scopeNoteId) return false;
        return true;
    });

    if (candidateChunks.length === 0) {
        return [];
    }

    const queryVector = normalizeToFloat32(queryEmbeddings[0] || []);
    const denseRanked = [];
    if (queryVector) {
        for (const chunk of candidateChunks) {
            const similarity = dotProductNormalized(queryVector, chunk.vector);
            denseRanked.push({ chunk, similarity });
        }
        denseRanked.sort((a, b) => b.similarity - a.similarity);
    }

    const queryTerms = extractQueryTerms(cleanQuery);
    const sparseRanked = [];
    if (queryTerms.length > 0) {
        for (const chunk of candidateChunks) {
            let score = 0;
            for (const term of queryTerms) {
                const count = countSubstringOccurrences(chunk.searchText, term);
                if (count > 0) {
                    score += count * (term.length >= 3 ? 3 : 2);
                }
            }
            if (score > 0) {
                sparseRanked.push({ chunk, score });
            }
        }
        sparseRanked.sort((a, b) => b.score - a.score);
    }

    const rrfScores = new Map();
    denseRanked.slice(0, 15).forEach((item, index) => {
        const id = item.chunk._id;
        const score = DENSE_WEIGHT / (RRF_K + index + 1);
        rrfScores.set(id, {
            chunk: item.chunk,
            similarity: item.similarity,
            rrf: (rrfScores.get(id)?.rrf || 0) + score
        });
    });

    sparseRanked.slice(0, 15).forEach((item, index) => {
        const id = item.chunk._id;
        const score = SPARSE_WEIGHT / (RRF_K + index + 1);
        const existing = rrfScores.get(id);
        if (existing) {
            existing.rrf += score;
        } else {
            rrfScores.set(id, {
                chunk: item.chunk,
                similarity: 0,
                rrf: score
            });
        }
    });

    const fusedList = Array.from(rrfScores.values())
        .sort((a, b) => b.rrf - a.rrf)
        .slice(0, MAX_CONTEXT_CHUNKS);

    return fusedList.map((item, idx) => {
        const noteMeta = userIndex.noteMetaMap.get(item.chunk.noteIdStr);
        return {
            citationIndex: idx + 1,
            chunkId: item.chunk._id,
            noteId: item.chunk.noteId,
            noteTitle: noteMeta?.title || '未命名笔记',
            notebookName: noteMeta?.notebookName || '默认笔记本',
            headerPath: item.chunk.headerPath,
            content: item.chunk.content,
            similarity: Number(item.similarity.toFixed(4)),
            score: Number(item.rrf.toFixed(6))
        };
    });
};

module.exports = {
    searchHybridKnowledge,
    extractQueryTerms
};
