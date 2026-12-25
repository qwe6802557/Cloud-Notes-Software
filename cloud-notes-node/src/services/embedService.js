const config = require('../config');
const { assertSafeOutboundUrl } = require('../utils/urlSafety');

const EMBED_REQUEST_TIMEOUT_MS = 45000;
const EMBED_BATCH_SIZE = 16;
const EMBED_MAX_RETRIES = 3;
const EMBED_RETRY_BASE_MS = 600;
const LOCAL_EMBEDDING_DIMENSION = 256;
const AICHAT_EMBEDDING_DIMENSION = 1024;
const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * 快速 32 位 FNV-1a 哈希函数
 */
const fnv1a = str => {
    let hash = FNV_OFFSET_BASIS;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, FNV_PRIME);
    }
    return hash >>> 0;
};

/**
 * 本地确定性高维特征哈希嵌入向量生成（支持中英文分词与 n-gram，零外部依赖）
 * @param {string} text 待编码文本
 * @param {number} dimensions 向量维度（默认 256）
 * @returns {number[]} L2 归一化后的浮点向量
 */
const generateLocalEmbedding = (text = '', dimensions = 256) => {
    const vec = new Float64Array(dimensions);
    const normalized = text.toLowerCase().trim();
    if (!normalized) return Array.from(vec);

    const tokens = [];
    const words = normalized.match(/[a-z0-9_-]+/g) || [];
    tokens.push(...words);

    const chineseChars = normalized.replace(/[^\u4e00-\u9fa5]/g, '');
    for (let i = 0; i < chineseChars.length; i++) {
        tokens.push(chineseChars[i]);
        if (i < chineseChars.length - 1) {
            tokens.push(chineseChars.slice(i, i + 2));
        }
    }

    if (tokens.length === 0) return Array.from(vec);

    for (const token of tokens) {
        const h = fnv1a(token);
        const index = h % dimensions;
        const sign = (h & 0x80000000) === 0 ? 1 : -1;
        vec[index] += sign;
    }

    let norm = 0;
    for (let i = 0; i < dimensions; i++) {
        norm += vec[i] * vec[i];
    }
    norm = Math.sqrt(norm);

    if (norm > 0) {
        for (let i = 0; i < dimensions; i++) {
            vec[i] /= norm;
        }
    }

    return Array.from(vec);
};

/**
 * 解析用户向量嵌入模型与鉴权参数（优先级：用户自定义端点 > aichat 统一网关 > 默认环境变量 > 本地 256 维降级）
 */
const resolveEmbeddingConfig = user => {
    if (user?.aiConfig?.enabled && user?.aiConfig?.apiKey && user?.aiConfig?.baseUrl) {
        return {
            apiKey: user.aiConfig.apiKey.trim(),
            baseUrl: user.aiConfig.baseUrl.trim().replace(/\/+$/, ''),
            model: (user.aiConfig.embeddingModel || 'text-embedding-3-small').trim(),
            isCustom: true,
            source: 'custom'
        };
    }

    const gatewayUrl = (config.ai.aichatGatewayUrl || '').trim().replace(/\/+$/, '');
    const gatewayKey = (config.ai.aichatGatewayApiKey || '').trim();
    if (gatewayUrl && gatewayKey) {
        return {
            apiKey: gatewayKey,
            baseUrl: gatewayUrl,
            model: (config.ai.aichatEmbeddingModel || 'BAAI/bge-m3').trim(),
            isCustom: false,
            source: 'aichat'
        };
    }

    const defaultUrl = (config.ai.defaultBaseUrl || '').trim().replace(/\/+$/, '');
    const defaultKey = (config.ai.defaultApiKey || '').trim();
    if (defaultUrl && defaultKey) {
        return {
            apiKey: defaultKey,
            baseUrl: defaultUrl,
            model: (config.ai.defaultEmbeddingModel || 'text-embedding-3-small').trim(),
            isCustom: false,
            source: 'default'
        };
    }

    return {
        apiKey: '',
        baseUrl: '',
        model: 'local-fnv1a-256',
        isCustom: false,
        source: 'local'
    };
};

/**
 * 返回当前有效向量源与预期维度元数据，供前端检测存量切片是否需要重建索引
 */
const getExpectedEmbeddingMeta = user => {
    const resolved = resolveEmbeddingConfig(user);
    if (resolved.source === 'aichat') {
        return {
            source: 'aichat',
            model: resolved.model,
            expectedDimension: AICHAT_EMBEDDING_DIMENSION
        };
    }
    if (resolved.source === 'local') {
        return {
            source: 'local',
            model: resolved.model,
            expectedDimension: LOCAL_EMBEDDING_DIMENSION
        };
    }
    return {
        source: resolved.source,
        model: resolved.model,
        expectedDimension: null
    };
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const isRetryableStatus = status => status === 429 || status >= 500;

const requestRemoteEmbeddingBatch = async ({ endpoint, apiKey, model, inputs }) => {
    let lastError = null;
    for (let attempt = 0; attempt <= EMBED_MAX_RETRIES; attempt++) {
        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model,
                    input: inputs
                }),
                signal: AbortSignal.timeout(EMBED_REQUEST_TIMEOUT_MS)
            });

            if (!response.ok) {
                const err = new Error(`HTTP ${response.status}`);
                err.status = response.status;
                if (isRetryableStatus(response.status) && attempt < EMBED_MAX_RETRIES) {
                    const retryAfter = Number(response.headers?.get?.('retry-after')) || 0;
                    const delayMs = retryAfter > 0 ? Math.min(retryAfter * 1000, 10000) : EMBED_RETRY_BASE_MS * (2 ** attempt);
                    lastError = err;
                    await sleep(delayMs);
                    continue;
                }
                throw err;
            }

            const data = await response.json();
            if (!data?.data || !Array.isArray(data.data) || data.data.length !== inputs.length) {
                throw new Error('远程向量接口返回格式异常');
            }
            return data.data
                .sort((a, b) => a.index - b.index)
                .map(item => item.embedding);
        } catch (err) {
            lastError = err;
            const retryable = !err.status || isRetryableStatus(err.status);
            if (!retryable || attempt >= EMBED_MAX_RETRIES) {
                throw lastError;
            }
            await sleep(EMBED_RETRY_BASE_MS * (2 ** attempt));
        }
    }
    throw lastError || new Error('远程向量请求失败');
};

/**
 * 批量获取文本列表的 Embedding 向量表示（优先远程神经网络向量，异常时按 strictRemote 控制是否降级）
 * @param {string[]} texts 待向量化文本列表
 * @param {object} user 当前操作用户实体
 * @param {object} [options] { strictRemote?: boolean } 为 true 时远端失败直接抛错，避免重建混入 256 维向量
 * @returns {Promise<number[][]>} 向量浮点数组列表
 */
const createEmbeddings = async (texts = [], user, options = {}) => {
    if (!Array.isArray(texts) || texts.length === 0) {
        return [];
    }

    const { strictRemote = false } = options;
    const embedConfig = resolveEmbeddingConfig(user);
    if (embedConfig.apiKey && embedConfig.baseUrl) {
        try {
            const safeBaseUrl = embedConfig.isCustom
                ? await assertSafeOutboundUrl(embedConfig.baseUrl)
                : embedConfig.baseUrl;
            const endpoint = `${safeBaseUrl}/embeddings`;
            const cleanTexts = texts.map(t => (t || '').slice(0, 4000).replace(/\r\n/g, '\n').trim() || ' ');
            const allVectors = [];

            for (let offset = 0; offset < cleanTexts.length; offset += EMBED_BATCH_SIZE) {
                const batch = cleanTexts.slice(offset, offset + EMBED_BATCH_SIZE);
                const vectors = await requestRemoteEmbeddingBatch({
                    endpoint,
                    apiKey: embedConfig.apiKey,
                    model: embedConfig.model,
                    inputs: batch
                });
                allVectors.push(...vectors);
            }

            return allVectors;
        } catch (err) {
            if (strictRemote) {
                throw err;
            }
            console.warn(`[EmbedService] 远程向量请求失败 [${embedConfig.source}] (${err.message})，已降级为本地 256 维特征向量`);
        }
    }

    return texts.map(t => generateLocalEmbedding(t, LOCAL_EMBEDDING_DIMENSION));
};

module.exports = {
    LOCAL_EMBEDDING_DIMENSION,
    AICHAT_EMBEDDING_DIMENSION,
    resolveEmbeddingConfig,
    getExpectedEmbeddingMeta,
    createEmbeddings,
    generateLocalEmbedding
};
