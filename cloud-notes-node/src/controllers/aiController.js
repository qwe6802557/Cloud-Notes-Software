const User = require('../models/User');
const AiModel = require('../models/AiModel');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const {
    resolveAIConfig,
    buildMessages,
    testEndpointConnection
} = require('../services/aiService');
const { listActiveModels } = require('../services/aiModelService');
const { proxyOpenAIChatStream } = require('../services/sseStreamService');
const { validateExternalBaseUrlSyntax } = require('../utils/urlSafety');

const maskApiKey = key => {
    if (!key) return '';
    return key.length > 8 ? `${key.slice(0, 4)}••••••••${key.slice(-4)}` : '••••••••';
};

/**
 * 核心 SSE 流式大模型输出接口
 */
exports.streamAI = asyncHandler(async (req, res) => {
    const { action = 'polish', text, noteTitle = '', customPrompt = '' } = req.body;
    if (!text && !customPrompt) {
        throw new AppError('请输入需要处理的文本或指令', 400);
    }

    const aiConfig = await resolveAIConfig(req.user);
    if (!aiConfig.apiKey || !aiConfig.baseUrl) {
        throw new AppError('AI 引擎配置未就绪，请联系管理员或在设置中配置个人 API Key', 500);
    }

    const messages = buildMessages({ action, text, noteTitle, customPrompt });
    const doneFrame = `data: ${JSON.stringify({ done: true })}\n\n`;

    await proxyOpenAIChatStream({
        res,
        aiConfig,
        messages,
        temperature: 0.7,
        maxTokens: 4096,
        formatDelta: delta => `data: ${JSON.stringify({ delta })}\n\n`,
        formatError: errMsg => `data: ${JSON.stringify({ error: errMsg, done: true })}\n\n`,
        onDoneFrame: doneFrame,
        finalFrames: [doneFrame]
    });
});

/**
 * 获取当前用户的 AI 配置概要（不暴露系统预置默认凭据）
 */
exports.getAIConfig = asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id).select('+aiConfig');
    const userConfig = user?.aiConfig || {};
    const { models: activeModels, defaultModelId } = await listActiveModels();

    const savedSystemModel = (userConfig.systemModel || '').trim();
    const matchedSaved = activeModels.find(item => item.modelId === savedSystemModel);
    const defaultItem = activeModels.find(item => item.modelId === defaultModelId) || activeModels[0] || null;
    const effectiveItem = matchedSaved || defaultItem;

    res.status(200).json({
        code: 200,
        message: '获取 AI 配置成功',
        data: {
            enabled: Boolean(userConfig.enabled),
            baseUrl: userConfig.baseUrl || '',
            apiKey: maskApiKey(userConfig.apiKey),
            hasCustomKey: Boolean(userConfig.apiKey),
            model: userConfig.model || '',
            defaultModel: defaultModelId || '',
            systemModel: effectiveItem ? effectiveItem.modelId : '',
            systemModelName: effectiveItem ? effectiveItem.modelName : ''
        }
    });
});

/**
 * 更新用户个人自定义 AI 模型配置
 */
exports.updateAIConfig = asyncHandler(async (req, res) => {
    const { enabled, baseUrl = '', apiKey = '', model = '', systemModel = '' } = req.body;
    const user = await User.findById(req.user._id).select('+aiConfig');

    if (!user) {
        throw new AppError('用户不存在', 404);
    }

    if (!user.aiConfig) {
        user.aiConfig = {};
    }

    let resolvedSystemModelName = '';
    const nextSystemModel = typeof systemModel === 'string' ? systemModel.trim() : '';
    if (nextSystemModel) {
        const targetModel = await AiModel.findOne({
            modelId: nextSystemModel,
            isActive: true,
            upstreamAvailable: { $ne: false }
        });
        if (!targetModel) {
            throw new AppError('所选系统模型不存在或已被管理员停用，请刷新模型列表后重试', 400);
        }
        user.aiConfig.systemModel = targetModel.modelId;
        resolvedSystemModelName = targetModel.modelName;
    }

    if (enabled !== undefined) {
        user.aiConfig.enabled = Boolean(enabled);
    }
    const cleanBaseUrl = typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
    if (cleanBaseUrl) {
        validateExternalBaseUrlSyntax(cleanBaseUrl);
    }
    user.aiConfig.baseUrl = cleanBaseUrl;
    user.aiConfig.model = (model || '').trim();

    if (apiKey && !apiKey.includes('••••')) {
        user.aiConfig.apiKey = apiKey.trim();
    }

    await user.save();

    const { models: activeModels, defaultModelId } = await listActiveModels();
    const effectiveModelId = user.aiConfig.systemModel || defaultModelId || '';
    if (!resolvedSystemModelName && effectiveModelId) {
        const matched = activeModels.find(item => item.modelId === effectiveModelId);
        resolvedSystemModelName = matched ? matched.modelName : '';
    }

    res.status(200).json({
        code: 200,
        message: 'AI 模型配置保存成功',
        data: {
            enabled: user.aiConfig.enabled,
            baseUrl: user.aiConfig.baseUrl,
            apiKey: maskApiKey(user.aiConfig.apiKey),
            hasCustomKey: Boolean(user.aiConfig.apiKey),
            model: user.aiConfig.model,
            defaultModel: defaultModelId || '',
            systemModel: effectiveModelId,
            systemModelName: resolvedSystemModelName
        }
    });
});

/**
 * 连通性自测（严格隔离自定义端点与系统全局密钥，严禁向外部自定义 URL 注入系统 API Key）
 */
exports.testConnection = asyncHandler(async (req, res) => {
    const requestedBaseUrl = typeof req.body.baseUrl === 'string' ? req.body.baseUrl.trim() : '';
    const requestedModel = typeof req.body.model === 'string' ? req.body.model.trim() : '';
    let apiKey = typeof req.body.apiKey === 'string' ? req.body.apiKey.trim() : '';
    let baseUrl = requestedBaseUrl;
    let model = requestedModel;
    let isCustom = Boolean(requestedBaseUrl || (apiKey && !apiKey.includes('••••')));

    if ((!apiKey || apiKey.includes('••••')) && req.user._id) {
        const user = await User.findById(req.user._id).select('+aiConfig');
        if (user?.aiConfig?.apiKey) {
            apiKey = user.aiConfig.apiKey;
            if (!baseUrl && user.aiConfig.baseUrl) {
                baseUrl = user.aiConfig.baseUrl;
                isCustom = true;
            }
            if (!model && user.aiConfig.model) {
                model = user.aiConfig.model;
            }
        }
    }

    if (requestedBaseUrl && (!apiKey || apiKey.includes('••••'))) {
        throw new AppError('测试自定义端点时请提供个人 API Key', 400);
    }

    if (!baseUrl && !apiKey) {
        const defaultCfg = await resolveAIConfig(req.user);
        baseUrl = defaultCfg.baseUrl;
        apiKey = defaultCfg.apiKey;
        model = model || defaultCfg.model;
        isCustom = Boolean(defaultCfg.isCustom);
    }

    const testRes = await testEndpointConnection({ baseUrl, apiKey, model, isCustom });

    res.status(200).json({
        code: 200,
        message: `连通性测试成功 (耗时: ${testRes.latencyMs}ms)`,
        data: testRes
    });
});
