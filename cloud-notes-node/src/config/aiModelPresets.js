// 首次同步常用模型的友好展示信息预置，后续管理员可独立覆盖
const KNOWN_MODEL_PRESETS = {
    'deepseek/deepseek-v4.1-flash-1214': {
        modelName: 'DeepSeek V4.1 Flash 1214',
        supportsVision: true,
        supportsReasoning: true,
        description: '旗舰极速推理与识图，主力首选',
        sortOrder: 8
    },
    'minimax/minimax-m4': {
        modelName: 'MiniMax M4',
        supportsVision: true,
        supportsReasoning: true,
        description: '全能长文创作与多模态深度思考',
        sortOrder: 11
    },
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

module.exports = {
    KNOWN_MODEL_PRESETS,
    formatFallbackModelName,
    getPresetForModel
};
