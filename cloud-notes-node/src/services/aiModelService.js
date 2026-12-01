const config = require('../config');
const AiModel = require('../models/AiModel');
const AppError = require('../utils/AppError');

// 首次同步常用模型的友好展示信息预置，后续管理员可独立覆盖
const KNOWN_MODEL_PRESETS = {
    'spark-x2.6-4b': {
        modelName: 'Spark-X2.6-4B (轻量开源)',
        supportsVision: false,
        description: '讯飞轻量极速，适合润色问答',
        sortOrder: 10
    },
    'qiniu/conatus-free': {
        modelName: 'Qiniu Conatus Free',
        supportsVision: false,
        supportsReasoning: false,
        description: '七牛免费极速，日常润色问答',
        sortOrder: 12
    },
    'qwen/qwen4-max': {
        modelName: 'Qwen4 Max (Qiniu)',
        supportsVision: false,
        supportsReasoning: false,
        description: '旗舰中文写作，综合表现稳',
        sortOrder: 14
    },
    'deepseek/deepseek-v4-pro': {
        modelName: 'DeepSeek V4 Pro (Qiniu)',
        supportsVision: false,
        supportsReasoning: true,
        description: '深度推理长文，提炼大纲强',
        sortOrder: 16
    },
    'z-ai/glm-5.4': {
        modelName: 'GLM-5.4 (Qiniu)',
        supportsVision: true,
        supportsReasoning: true,
        description: '思考加视觉，长文理解均衡',
        sortOrder: 18
    },
    'openrouter/free': {
        modelName: 'OpenRouter Free (OFM)',
        supportsVision: false,
        description: '免费多模型路由，通用对话',
        sortOrder: 20
    },
    'deepseek/deepseek-v4-flash-vision-exp': {
        modelName: 'DeepSeek V4 Flash Vision',
        supportsVision: true,
        supportsReasoning: false,
        description: '高速多模态，兼顾视觉理解',
        sortOrder: 22
    },
    'kilo-auto/free': {
        modelName: 'Kilo Auto Free',
        supportsVision: false,
        description: '免费自动路由，日常写作辅助',
        sortOrder: 25
    },
    'z-ai/glm-4.5-air-free': {
        modelName: 'GLM-4.5 Air Free',
        supportsVision: false,
        supportsReasoning: false,
        description: '七牛免费轻量，流畅写作辅助',
        sortOrder: 28
    },
    'nvidia/nemotron-3-ultra-550b-a55b0-free': {
        modelName: 'Nemotron 3 Ultra Free',
        supportsVision: false,
        supportsReasoning: true,
        description: '免费超大参数，适合复杂分析',
        sortOrder: 29
    },
    'glm-4-flash': {
        modelName: '智谱 GLM-4-Flash',
        supportsVision: false,
        description: '智谱轻量高速，中文归纳强',
        sortOrder: 30
    },
    'glm-4v-flash': {
        modelName: '智谱 GLM-4V-Flash',
        supportsVision: true,
        description: '智谱多模态，支持图文理解',
        sortOrder: 35
    },
    'gemini-3.8-flash-high': {
        modelName: 'Gemini 3.8 Flash',
        supportsVision: true,
        description: '高速多模态，兼顾推理速度',
        sortOrder: 40
    },
    'grok-chat-fast': {
        modelName: 'Grok Chat Fast',
        supportsVision: false,
        description: '极速响应，适合续写与大纲',
        sortOrder: 50
    },
    'grok-4.3': {
        modelName: 'Grok 4.3',
        supportsVision: true,
        description: '多模态版本，通用推理增强',
        sortOrder: 55
    },
    'grok-4.5': {
        modelName: 'Grok 4.5',
        supportsVision: true,
        description: '进阶对话，长文分析更稳',
        sortOrder: 56
    },
    'grok-4.6': {
        modelName: 'Grok 4.6',
        supportsVision: true,
        description: '高阶推理，兼顾代码创作',
        sortOrder: 57
    },
    'grok-4.7': {
        modelName: 'Grok 4.7',
        supportsVision: true,
        description: '主力长上下文，综合理解强',
        sortOrder: 58
    },
    'grok-build-0.1': {
        modelName: 'Grok Build 0.1',
        supportsVision: false,
        description: '工程专项，适合技术文档',
        sortOrder: 59
    },
    'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B': {
        modelName: 'DeepSeek-R1 蒸馏 7B',
        supportsVision: false,
        supportsReasoning: true,
        description: '推理蒸馏模型，擅长深度提炼',
        sortOrder: 60
    },
    'Qwen/Qwen2.5-Coder-7B-Instruct': {
        modelName: 'Qwen2.5-Coder 7B',
        supportsVision: false,
        description: '代码专项，擅长编程与注释',
        sortOrder: 70
    },
    'Qwen/Qwen2.5-7B-Instruct': {
        modelName: '通义千问 2.5 7B',
        supportsVision: false,
        description: '通义通用对话，中文排版稳',
        sortOrder: 80
    },
    'THUDM/glm-4-9b-chat': {
        modelName: 'GLM-4 9B 开源版',
        supportsVision: false,
        description: '智谱开源 9B，日常总结均衡',
        sortOrder: 90
    }
};

const formatFallbackModelName = modelId => {
    const raw = String(modelId || '').trim();
    if (!raw) return '未命名模型';
    const tail = raw.includes('/') ? raw.split('/').pop() : raw;
    return tail
        .split(/[-_]/)
        .filter(Boolean)
        .map(part => (/^\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)))
        .join(' ');
};

const getPresetForModel = modelId => {
    const preset = KNOWN_MODEL_PRESETS[modelId];
    if (preset) {
        return {
            ...preset,
            supportsVision: Boolean(preset.supportsVision),
            supportsReasoning: Boolean(preset.supportsReasoning)
        };
    }
    return {
        modelName: formatFallbackModelName(modelId),
        supportsVision: /vision|vl|4o|gemini|claude-3|claude-4|grok-4/i.test(modelId),
        supportsReasoning: /reasoner|thinking|deepseek-r1|-r1($|-)|deepseek-v4-pro|glm-5/i.test(modelId),
        description: '',
        sortOrder: 100
    };
};

const serializeAdminModel = doc => ({
    id: String(doc._id),
    modelId: doc.modelId,
    modelName: doc.modelName,
    providerName: doc.providerName || 'system',
    category: doc.category || 'chat',
    supportsVision: Boolean(doc.supportsVision),
    supportsReasoning: Boolean(doc.supportsReasoning),
    description: doc.description || '',
    isActive: Boolean(doc.isActive),
    isDefault: Boolean(doc.isDefault),
    sortOrder: Number.isFinite(doc.sortOrder) ? doc.sortOrder : 100,
    upstreamAvailable: doc.upstreamAvailable !== false,
    source: doc.source || 'aichat',
    lastSyncedAt: doc.lastSyncedAt || null,
    lastLatencyMs: Number.isFinite(doc.lastLatencyMs) ? doc.lastLatencyMs : null,
    lastTestedAt: doc.lastTestedAt || null,
    lastTestStatus: doc.lastTestStatus || 'idle',
    lastTestError: doc.lastTestError || '',
    updatedAt: doc.updatedAt || null
});

const serializeActiveModel = doc => ({
    id: String(doc._id),
    modelId: doc.modelId,
    modelName: doc.modelName,
    providerName: doc.providerName || 'system',
    supportsVision: Boolean(doc.supportsVision),
    supportsReasoning: Boolean(doc.supportsReasoning),
    description: doc.description || '',
    isDefault: Boolean(doc.isDefault),
    sortOrder: Number.isFinite(doc.sortOrder) ? doc.sortOrder : 100,
    lastLatencyMs: Number.isFinite(doc.lastLatencyMs) ? doc.lastLatencyMs : null,
    lastTestStatus: doc.lastTestStatus || 'idle'
});

const requireGatewayConfig = () => {
    const baseUrl = (config.ai.aichatGatewayUrl || '').trim().replace(/\/+$/, '');
    const apiKey = (config.ai.aichatGatewayApiKey || '').trim();
    if (!baseUrl || !apiKey) {
        throw new AppError('未配置 aichat 网关连接参数，请检查 AICHAT_GATEWAY_URL 与 AICHAT_GATEWAY_API_KEY', 500);
    }
    return { baseUrl, apiKey };
};

const extractUpstreamError = (rawText, status) => {
    const text = String(rawText || '').trim();
    if (text) {
        try {
            const parsed = JSON.parse(text);
            const msg = parsed?.error?.message || parsed?.message;
            if (msg) return String(msg).slice(0, 240);
        } catch {
            return text.slice(0, 240);
        }
    }
    return `请求失败 (HTTP ${status})`;
};

// 保证云笔记始终有且仅有一个启用态默认模型，避免未选模型用户的推理失效
const ensureSingleActiveDefault = async () => {
    const activeModels = await AiModel.find({
        isActive: true,
        upstreamAvailable: { $ne: false }
    }).sort({ sortOrder: 1, createdAt: 1 });

    if (activeModels.length === 0) {
        await AiModel.updateMany({ isDefault: true }, { $set: { isDefault: false } });
        return null;
    }

    const currentDefaults = activeModels.filter(item => item.isDefault);
    if (currentDefaults.length === 1) {
        await AiModel.updateMany(
            { _id: { $ne: currentDefaults[0]._id }, isDefault: true },
            { $set: { isDefault: false } }
        );
        return currentDefaults[0];
    }

    const chosen = currentDefaults[0] || activeModels[0];
    await AiModel.updateMany(
        { _id: { $ne: chosen._id }, isDefault: true },
        { $set: { isDefault: false } }
    );
    if (!chosen.isDefault) {
        chosen.isDefault = true;
        await chosen.save();
    }
    return chosen;
};

const syncModelsFromAichat = async () => {
    const gateway = requireGatewayConfig();
    let response;
    try {
        response = await fetch(`${gateway.baseUrl}/models`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${gateway.apiKey}`
            },
            signal: AbortSignal.timeout(15000)
        });
    } catch (err) {
        throw new AppError(`无法连接 aichat 模型网关: ${err.message}`, 502);
    }

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new AppError(`aichat 模型列表拉取失败: ${extractUpstreamError(errText, response.status)}`, 502);
    }

    const payload = await response.json();
    const rawList = Array.isArray(payload?.data) ? payload.data : null;
    if (!rawList) {
        throw new AppError('aichat /v1/models 返回格式异常，缺少 data 数组', 502);
    }

    // 过滤 aichat 兼容别名，仅保留真实可路由的模型实体
    const upstreamModels = [];
    const seenIds = new Set();
    for (const item of rawList) {
        const modelId = typeof item?.id === 'string' ? item.id.trim() : '';
        if (!modelId || item?.owned_by === 'alias' || seenIds.has(modelId)) {
            continue;
        }
        seenIds.add(modelId);
        const parsedOrder = Number(item?.sort_order);
        upstreamModels.push({
            modelId,
            providerName: typeof item.owned_by === 'string' && item.owned_by.trim() ? item.owned_by.trim() : 'system',
            displayName: typeof item?.display_name === 'string' ? item.display_name.trim() : '',
            description: typeof item?.description === 'string' ? item.description.trim() : '',
            supportsVision: typeof item?.supports_vision === 'boolean' ? item.supports_vision : null,
            supportsReasoning: typeof item?.supports_reasoning === 'boolean' ? item.supports_reasoning : null,
            sortOrder: Number.isFinite(parsedOrder) ? Math.trunc(parsedOrder) : null
        });
    }

    const now = new Date();
    const existingDocs = await AiModel.find({});
    const existingMap = new Map(existingDocs.map(doc => [doc.modelId, doc]));

    let added = 0;
    let updated = 0;

    for (const entry of upstreamModels) {
        const existing = existingMap.get(entry.modelId);
        const preset = getPresetForModel(entry.modelId);
        const hasPreset = Boolean(KNOWN_MODEL_PRESETS[entry.modelId]);
        if (!existing) {
            await AiModel.create({
                modelId: entry.modelId,
                modelName: entry.displayName || preset.modelName,
                providerName: entry.providerName,
                category: 'chat',
                supportsVision: entry.supportsVision !== null ? entry.supportsVision : preset.supportsVision,
                supportsReasoning: entry.supportsReasoning !== null ? entry.supportsReasoning : preset.supportsReasoning,
                description: preset.description || entry.description || '',
                isActive: true,
                isDefault: false,
                sortOrder: hasPreset ? preset.sortOrder : (entry.sortOrder !== null ? entry.sortOrder : preset.sortOrder),
                upstreamAvailable: true,
                source: 'aichat',
                lastSyncedAt: now
            });
            added += 1;
        } else {
            existing.providerName = entry.providerName;
            // 同步上游客观能力标识，同时保留管理员手工维护的展示名、排序、启停与非空简介
            if (entry.supportsVision !== null) {
                existing.supportsVision = entry.supportsVision;
            }
            if (entry.supportsReasoning !== null) {
                existing.supportsReasoning = entry.supportsReasoning;
            } else if (preset.supportsReasoning && !existing.supportsReasoning) {
                existing.supportsReasoning = true;
            }
            if (!String(existing.description || '').trim()) {
                existing.description = preset.description || entry.description || '';
            }
            existing.upstreamAvailable = true;
            existing.lastSyncedAt = now;
            await existing.save();
            updated += 1;
        }
    }

    let offline = 0;
    for (const existing of existingDocs) {
        if (existing.source === 'aichat' && !seenIds.has(existing.modelId)) {
            existing.upstreamAvailable = false;
            existing.isActive = false;
            existing.isDefault = false;
            existing.lastSyncedAt = now;
            await existing.save();
            offline += 1;
        }
    }

    await ensureSingleActiveDefault();
    const listData = await listAdminModels({});

    return {
        added,
        updated,
        offline,
        syncedAt: now,
        ...listData
    };
};

const listAdminModels = async ({ status = 'all', keyword = '' } = {}) => {
    const allDocs = await AiModel.find({}).sort({ sortOrder: 1, createdAt: 1 });
    const serializedAll = allDocs.map(serializeAdminModel);

    const activeCount = serializedAll.filter(item => item.isActive && item.upstreamAvailable).length;
    const inactiveCount = serializedAll.length - activeCount;
    const offlineCount = serializedAll.filter(item => !item.upstreamAvailable).length;
    const defaultItem = serializedAll.find(item => item.isDefault && item.isActive && item.upstreamAvailable) || null;
    const latestSync = serializedAll.reduce((latest, item) => {
        if (!item.lastSyncedAt) return latest;
        const ts = new Date(item.lastSyncedAt).getTime();
        return ts > latest ? ts : latest;
    }, 0);

    const trimmedKeyword = String(keyword || '').trim().toLowerCase();
    const filtered = serializedAll.filter(item => {
        if (status === 'active' && !(item.isActive && item.upstreamAvailable)) {
            return false;
        }
        if (status === 'inactive' && (item.isActive && item.upstreamAvailable)) {
            return false;
        }
        if (trimmedKeyword) {
            const haystack = `${item.modelName} ${item.modelId} ${item.providerName}`.toLowerCase();
            if (!haystack.includes(trimmedKeyword)) {
                return false;
            }
        }
        return true;
    });

    return {
        models: filtered,
        stats: {
            total: serializedAll.length,
            active: activeCount,
            inactive: inactiveCount,
            offline: offlineCount,
            defaultModelId: defaultItem ? defaultItem.modelId : '',
            defaultModelName: defaultItem ? defaultItem.modelName : '',
            lastSyncedAt: latestSync ? new Date(latestSync) : null
        }
    };
};

const listActiveModels = async () => {
    const docs = await AiModel.find({
        isActive: true,
        upstreamAvailable: { $ne: false }
    }).sort({ sortOrder: 1, createdAt: 1 });

    const models = docs.map(serializeActiveModel);
    const defaultItem = models.find(item => item.isDefault) || models[0] || null;
    return {
        models,
        defaultModelId: defaultItem ? defaultItem.modelId : ''
    };
};

const resolveActiveSystemModel = async preferredModelId => {
    const candidateId = String(preferredModelId || '').trim();
    if (candidateId) {
        const preferred = await AiModel.findOne({
            modelId: candidateId,
            isActive: true,
            upstreamAvailable: { $ne: false }
        });
        if (preferred) {
            return preferred;
        }
    }

    const defaultDoc = await AiModel.findOne({
        isDefault: true,
        isActive: true,
        upstreamAvailable: { $ne: false }
    }).sort({ sortOrder: 1, createdAt: 1 });
    if (defaultDoc) {
        return defaultDoc;
    }

    const fallbackActive = await AiModel.findOne({
        isActive: true,
        upstreamAvailable: { $ne: false }
    }).sort({ sortOrder: 1, createdAt: 1 });
    if (fallbackActive) {
        return fallbackActive;
    }

    throw new AppError('当前暂无可用系统模型，请联系管理员同步并启用模型', 503);
};

const updateAdminModel = async (id, payload = {}) => {
    const doc = await AiModel.findById(id);
    if (!doc) {
        throw new AppError('模型记录不存在', 404);
    }

    if (payload.isActive === true && doc.upstreamAvailable === false) {
        throw new AppError('该模型上游已下线，无法启用，请重新同步上游列表确认', 400);
    }

    if (payload.isActive === false && doc.isDefault) {
        throw new AppError('请先将其他启用模型设为默认，再停用当前默认模型', 400);
    }

    if (typeof payload.modelName === 'string') {
        const nextName = payload.modelName.trim();
        if (!nextName) {
            throw new AppError('模型展示名称不能为空', 400);
        }
        doc.modelName = nextName;
    }

    if (typeof payload.description === 'string') {
        doc.description = payload.description.trim();
    }

    if (typeof payload.supportsVision === 'boolean') {
        doc.supportsVision = payload.supportsVision;
    }

    if (typeof payload.supportsReasoning === 'boolean') {
        doc.supportsReasoning = payload.supportsReasoning;
    }

    if (payload.sortOrder !== undefined) {
        const order = Number(payload.sortOrder);
        if (!Number.isFinite(order)) {
            throw new AppError('排序权重必须是有效数字', 400);
        }
        doc.sortOrder = Math.trunc(order);
    }

    if (typeof payload.isActive === 'boolean') {
        doc.isActive = payload.isActive;
    }

    await doc.save();
    await ensureSingleActiveDefault();
    const refreshed = await AiModel.findById(doc._id);
    return serializeAdminModel(refreshed || doc);
};

const setDefaultModel = async id => {
    const doc = await AiModel.findById(id);
    if (!doc) {
        throw new AppError('模型记录不存在', 404);
    }
    if (doc.upstreamAvailable === false) {
        throw new AppError('该模型上游已下线，无法设为默认模型', 400);
    }

    await AiModel.updateMany(
        { _id: { $ne: doc._id }, isDefault: true },
        { $set: { isDefault: false } }
    );
    doc.isDefault = true;
    doc.isActive = true;
    await doc.save();

    return serializeAdminModel(doc);
};

const testSingleModel = async id => {
    const doc = await AiModel.findById(id);
    if (!doc) {
        throw new AppError('模型记录不存在', 404);
    }
    if (doc.upstreamAvailable === false) {
        throw new AppError('该模型上游已下线，无法执行连通测试', 400);
    }

    const gateway = requireGatewayConfig();
    const startTime = Date.now();
    try {
        const response = await fetch(`${gateway.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${gateway.apiKey}`
            },
            body: JSON.stringify({
                model: doc.modelId,
                messages: [{ role: 'user', content: 'hi' }],
                max_tokens: 64,
                temperature: 0,
                stream: false
            }),
            signal: AbortSignal.timeout(config.ai.modelTestTimeoutMs)
        });

        const latencyMs = Date.now() - startTime;
        doc.lastLatencyMs = latencyMs;
        doc.lastTestedAt = new Date();

        if (!response.ok) {
            const errText = await response.text().catch(() => '');
            doc.lastTestStatus = 'error';
            doc.lastTestError = extractUpstreamError(errText, response.status);
        } else {
            const payload = await response.json().catch(() => null);
            if (!Array.isArray(payload?.choices) || payload.choices.length === 0) {
                doc.lastTestStatus = 'error';
                doc.lastTestError = '探针响应缺少有效 choices 结果';
            } else {
                doc.lastTestStatus = 'ok';
                doc.lastTestError = '';
            }
        }
    } catch (err) {
        doc.lastLatencyMs = Date.now() - startTime;
        doc.lastTestedAt = new Date();
        doc.lastTestStatus = 'error';
        doc.lastTestError = String(err.message || '探针请求超时或异常').slice(0, 240);
    }

    await doc.save();
    return serializeAdminModel(doc);
};

// 限制并发探测上游，防止瞬间触发 aichat 通道限流或熔断
const testAllModels = async ({ concurrency = 3 } = {}) => {
    const candidates = await AiModel.find({
        upstreamAvailable: { $ne: false }
    }).sort({ sortOrder: 1, createdAt: 1 });

    if (candidates.length === 0) {
        return {
            total: 0,
            successCount: 0,
            failedCount: 0,
            models: []
        };
    }

    const results = new Array(candidates.length);
    let cursor = 0;

    const worker = async () => {
        while (cursor < candidates.length) {
            const currentIndex = cursor;
            cursor += 1;
            const item = candidates[currentIndex];
            results[currentIndex] = await testSingleModel(item._id);
        }
    };

    const workerCount = Math.min(Math.max(1, concurrency), candidates.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    const successCount = results.filter(item => item.lastTestStatus === 'ok').length;
    return {
        total: results.length,
        successCount,
        failedCount: results.length - successCount,
        models: results
    };
};

module.exports = {
    serializeAdminModel,
    serializeActiveModel,
    requireGatewayConfig,
    ensureSingleActiveDefault,
    syncModelsFromAichat,
    listAdminModels,
    listActiveModels,
    resolveActiveSystemModel,
    updateAdminModel,
    setDefaultModel,
    testSingleModel,
    testAllModels
};
