import request from '@/utils/request';

/**
 * 获取用户当前知识库索引统计
 */
export const getRAGStats = () => {
    return request({
        url: '/ai/rag/stats',
        method: 'get'
    });
};

/**
 * 触发全库笔记构建或重新生成向量索引（默认启用后台异步重建以避免大库超时）
 */
export const triggerReindex = (options = { async: true }) => {
    const useAsync = options?.async !== false;
    return request({
        url: '/ai/rag/reindex',
        method: 'post',
        params: useAsync ? { async: 1 } : undefined,
        data: useAsync ? { async: true } : undefined,
        timeout: useAsync ? 30000 : 300000
    });
};

/**
 * 知识库检索测试
 */
export const searchKnowledge = data => {
    return request({
        url: '/ai/rag/search',
        method: 'post',
        data
    });
};

/**
 * 获取指定笔记的语义强相关推荐笔记
 */
export const getRelatedNotes = (noteId, params = {}, config = {}) => {
    return request({
        url: `/ai/rag/related-notes/${noteId}`,
        method: 'get',
        params,
        ...config
    });
};

/**
 * 获取全库知识图谱语义连线
 */
export const getSemanticGraph = (params = {}) => {
    return request({
        url: '/ai/rag/semantic-graph',
        method: 'get',
        params
    });
};

