const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { searchHybridKnowledge } = require('../services/hybridSearchService');
const { getIndexStats, reindexAllNotes, startReindexJob } = require('../services/ragIndexService');
const { resolveAIConfig } = require('../services/aiService');
const { proxyOpenAIChatStream } = require('../services/sseStreamService');
const {
    getRelatedNotesForNote,
    getSemanticGraphEdges
} = require('../services/semanticRelationService');

const ALLOWED_HISTORY_ROLES = new Set(['user', 'assistant']);

// 过滤客户端传入的多轮历史，仅允许 user/assistant 且为有效文本，阻断 system 角色 Prompt 注入
const sanitizeChatHistory = rawHistory => {
    if (!Array.isArray(rawHistory)) return [];
    return rawHistory
        .filter(item => (
            item &&
            ALLOWED_HISTORY_ROLES.has(item.role) &&
            typeof item.content === 'string' &&
            item.content.trim().length > 0
        ))
        .slice(-6)
        .map(item => ({ role: item.role, content: item.content }));
};

const buildRagSystemPrompt = citations => {
    const contextText = citations.length > 0
        ? citations
            .map(c => `[来源 ${c.citationIndex}] 笔记标题：《${c.noteTitle}》 | 路径：${c.headerPath}\n${c.content}`)
            .join('\n\n---\n\n')
        : '（未检索到直接相关的个人笔记片段）';

    return `你是一名严谨、博学且专注的「个人知识库问答助理」。
你的任务是根据下方提供的【用户笔记参考资料】如实回答用户的问题。

规则：
1. 请优先依据参考资料中的事实进行回答，条理清晰、层次分明、使用规范的 Markdown 格式；
2. 当在回答中引用了某个资料片段的观点、事实或数据时，请在对应句子末尾标注角标引用（如 [1]、[2]）；
3. 若提供的参考资料中包含答案，请直接给出专业解答；若参考资料中完全没有提及该问题，请诚实说明“在您的个人笔记中暂未找到相关记录”，并可结合通用知识给出合理建议；
4. 语言风格严谨精练，严禁泛泛而谈的废话。

【用户笔记参考资料】：
${contextText}`;
};

exports.getStats = asyncHandler(async (req, res) => {
    const stats = await getIndexStats(req.user._id, req.user);
    res.status(200).json({
        code: 200,
        message: '获取知识库统计成功',
        data: stats
    });
});

exports.reindex = asyncHandler(async (req, res) => {
    const isAsync = req.query.async === '1' || req.query.async === 'true' || req.body?.async === true;
    if (isAsync) {
        const job = startReindexJob(req.user);
        return res.status(202).json({
            code: 200,
            message: job.started ? '已启动后台全量向量索引重建' : '知识库向量重建任务正在进行中',
            data: {
                async: true,
                ...job
            }
        });
    }

    const result = await reindexAllNotes(req.user);
    return res.status(200).json({
        code: 200,
        message: '知识库全量索引构建完成',
        data: result
    });
});

exports.search = asyncHandler(async (req, res) => {
    const { query, scope } = req.body;
    if (!query) {
        throw new AppError('搜索内容不能为空', 400);
    }
    const citations = await searchHybridKnowledge({
        query,
        user: req.user,
        scope: scope || {}
    });
    res.status(200).json({
        code: 200,
        message: '检索成功',
        data: { citations }
    });
});

exports.streamChat = asyncHandler(async (req, res) => {
    const { question, scope = {}, history = [] } = req.body;
    if (typeof question !== 'string' || !question.trim()) {
        throw new AppError('提问内容不能为空', 400);
    }

    const aiConfig = await resolveAIConfig(req.user);
    if (!aiConfig.apiKey || !aiConfig.baseUrl) {
        throw new AppError('AI 引擎配置未就绪，请联系管理员或在设置中配置个人 API Key', 500);
    }

    const citations = await searchHybridKnowledge({
        query: question,
        user: req.user,
        scope
    });

    const metaPayload = {
        type: 'meta',
        citations: citations.map(c => ({
            citationIndex: c.citationIndex,
            noteId: c.noteId,
            noteTitle: c.noteTitle,
            notebookName: c.notebookName,
            headerPath: c.headerPath,
            snippet: c.content.slice(0, 160),
            similarity: c.similarity
        }))
    };

    const messages = [
        { role: 'system', content: buildRagSystemPrompt(citations) },
        ...sanitizeChatHistory(history),
        { role: 'user', content: question.trim() }
    ];

    await proxyOpenAIChatStream({
        res,
        aiConfig,
        messages,
        temperature: 0.3,
        maxTokens: 4096,
        initialFrame: `data: ${JSON.stringify(metaPayload)}\n\n`,
        formatDelta: text => `data: ${JSON.stringify({ type: 'delta', text })}\n\n`,
        formatError: errMsg => `data: ${JSON.stringify({ type: 'error', error: errMsg })}\n\n`,
        onDoneFrame: `data: ${JSON.stringify({ type: 'done' })}\n\n`,
        finalFrames: ['data: [DONE]\n\n']
    });
});

exports.getRelatedNotes = asyncHandler(async (req, res) => {
    const { noteId } = req.params;
    const topK = parseInt(req.query.topK, 10) || 5;
    const minScore = parseFloat(req.query.minScore) || 0.55;

    if (!noteId) {
        throw new AppError('笔记ID不能为空', 400);
    }

    const list = await getRelatedNotesForNote({
        noteId,
        user: req.user,
        topK,
        minScore
    });

    res.status(200).json({
        code: 200,
        message: '获取语义关联笔记成功',
        data: list
    });
});

exports.getSemanticGraph = asyncHandler(async (req, res) => {
    const threshold = parseFloat(req.query.threshold) || 0.65;
    const edges = await getSemanticGraphEdges({
        user: req.user,
        threshold
    });

    res.status(200).json({
        code: 200,
        message: '获取图谱语义连线成功',
        data: edges
    });
});

exports._sanitizeChatHistory = sanitizeChatHistory;
