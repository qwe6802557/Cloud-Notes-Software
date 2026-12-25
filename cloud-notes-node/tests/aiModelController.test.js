const { describe, it, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

mongoose.set('bufferCommands', false);

const config = require('../src/config');
const AiModel = require('../src/models/AiModel');
const User = require('../src/models/User');
const { restrictTo } = require('../src/middleware/auth');
const aiModelService = require('../src/services/aiModelService');
const aiService = require('../src/services/aiService');
const embedService = require('../src/services/embedService');
const aiController = require('../src/controllers/aiController');

const origGatewayUrl = config.ai.aichatGatewayUrl;
const origGatewayKey = config.ai.aichatGatewayApiKey;
const origEmbedBaseUrl = config.ai.defaultBaseUrl;
const origEmbedApiKey = config.ai.defaultApiKey;
const origFetch = global.fetch;

const restorers = [];
const stubMethod = (target, key, fn) => {
    const original = target[key];
    target[key] = fn;
    restorers.push(() => {
        target[key] = original;
    });
};

const invokeHandler = (handler, req) => new Promise((resolve) => {
    const res = {
        statusCode: 0,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(data) {
            this.body = data;
            resolve({ res: this, err: null });
            return this;
        }
    };
    handler(req, res, (err) => resolve({ res, err }));
});

const createInMemoryAiModelStore = (initialDocs = []) => {
    let seq = 1;
    const docs = initialDocs.map(item => wrapDoc({ ...item }));

    function wrapDoc(raw) {
        const doc = {
            _id: raw._id || new mongoose.Types.ObjectId(),
            modelId: raw.modelId,
            modelName: raw.modelName,
            providerName: raw.providerName || 'system',
            category: raw.category || 'chat',
            supportsVision: Boolean(raw.supportsVision),
            supportsReasoning: Boolean(raw.supportsReasoning),
            description: raw.description || '',
            isActive: raw.isActive !== undefined ? Boolean(raw.isActive) : true,
            isDefault: Boolean(raw.isDefault),
            sortOrder: raw.sortOrder !== undefined ? raw.sortOrder : 100,
            upstreamAvailable: raw.upstreamAvailable !== undefined ? Boolean(raw.upstreamAvailable) : true,
            source: raw.source || 'aichat',
            lastSyncedAt: raw.lastSyncedAt || null,
            lastLatencyMs: raw.lastLatencyMs ?? null,
            lastTestedAt: raw.lastTestedAt || null,
            lastTestStatus: raw.lastTestStatus || 'idle',
            lastTestError: raw.lastTestError || '',
            createdAt: raw.createdAt || new Date(Date.now() + seq++),
            updatedAt: raw.updatedAt || new Date(),
            async save() {
                this.updatedAt = new Date();
                const idx = docs.findIndex(d => String(d._id) === String(this._id));
                if (idx >= 0) {
                    docs[idx] = this;
                } else {
                    docs.push(this);
                }
                return this;
            }
        };
        return doc;
    }

    const matches = (doc, filter = {}) => {
        return Object.entries(filter).every(([key, cond]) => {
            if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof mongoose.Types.ObjectId)) {
                if ('$ne' in cond) {
                    return String(doc[key]) !== String(cond.$ne);
                }
            }
            if (key === '_id') {
                return String(doc._id) === String(cond);
            }
            return doc[key] === cond;
        });
    };

    const sortDocs = (list, sortSpec = {}) => {
        return [...list].sort((a, b) => {
            for (const [field, dir] of Object.entries(sortSpec)) {
                const av = a[field] instanceof Date ? a[field].getTime() : (a[field] ?? 0);
                const bv = b[field] instanceof Date ? b[field].getTime() : (b[field] ?? 0);
                if (av !== bv) {
                    return (av < bv ? -1 : 1) * (dir >= 0 ? 1 : -1);
                }
            }
            return 0;
        });
    };

    const makeQuery = resultFn => ({
        sort(spec) {
            return Promise.resolve(sortDocs(resultFn(), spec));
        },
        then(onFulfilled, onRejected) {
            return Promise.resolve(resultFn()).then(onFulfilled, onRejected);
        }
    });

    stubMethod(AiModel, 'find', (filter = {}) => makeQuery(() => docs.filter(d => matches(d, filter))));
    stubMethod(AiModel, 'findOne', (filter = {}) => {
        const listFn = () => docs.filter(d => matches(d, filter));
        return {
            sort(spec) {
                return Promise.resolve(sortDocs(listFn(), spec)[0] || null);
            },
            then(onFulfilled, onRejected) {
                return Promise.resolve(listFn()[0] || null).then(onFulfilled, onRejected);
            }
        };
    });
    stubMethod(AiModel, 'findById', async id => docs.find(d => String(d._id) === String(id)) || null);
    stubMethod(AiModel, 'create', async payload => {
        const doc = wrapDoc(payload);
        docs.push(doc);
        return doc;
    });
    stubMethod(AiModel, 'updateMany', async (filter = {}, update = {}) => {
        const setPayload = update.$set || {};
        for (const doc of docs) {
            if (matches(doc, filter)) {
                Object.assign(doc, setPayload);
            }
        }
        return { acknowledged: true };
    });

    return docs;
};

describe('AI 模型同步与管理员控制台后端单元测试', () => {
    afterEach(() => {
        while (restorers.length > 0) {
            restorers.pop()();
        }
        global.fetch = origFetch;
        config.ai.aichatGatewayUrl = origGatewayUrl;
        config.ai.aichatGatewayApiKey = origGatewayKey;
        config.ai.defaultBaseUrl = origEmbedBaseUrl;
        config.ai.defaultApiKey = origEmbedApiKey;
    });

    after(() => {
        config.ai.aichatGatewayUrl = origGatewayUrl;
        config.ai.aichatGatewayApiKey = origGatewayKey;
        config.ai.defaultBaseUrl = origEmbedBaseUrl;
        config.ai.defaultApiKey = origEmbedApiKey;
    });

    it('restrictTo("admin") 拦截非管理员并返回 403，放行管理员', async () => {
        const guard = restrictTo('admin');
        let userErr = null;
        guard({ user: { role: 'user' } }, {}, err => {
            userErr = err || null;
        });
        assert.equal(userErr?.statusCode, 403);

        let adminNextCalled = false;
        let adminErr = null;
        guard({ user: { role: 'admin' } }, {}, err => {
            adminNextCalled = true;
            adminErr = err || null;
        });
        assert.equal(adminNextCalled, true);
        assert.equal(adminErr, null);
    });

    it('syncModelsFromAichat 过滤 alias 条目、保留管理员手工元数据并下线上游已移除模型', async () => {
        config.ai.aichatGatewayUrl = 'http://127.0.0.1:3000/v1';
        config.ai.aichatGatewayApiKey = 'sk-test-gateway';

        const docs = createInMemoryAiModelStore([
            {
                modelId: 'spark-x2.6-4b',
                modelName: '管理员自定义星火名称',
                description: '管理员手工备注',
                providerName: 'old-provider',
                isActive: false,
                isDefault: false,
                sortOrder: 5
            },
            {
                modelId: 'legacy-removed-model',
                modelName: '旧下线模型',
                providerName: 'Legacy',
                isActive: true,
                isDefault: true,
                sortOrder: 1
            }
        ]);

        global.fetch = async url => {
            assert.equal(url, 'http://127.0.0.1:3000/v1/models');
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    object: 'list',
                    data: [
                        { id: 'spark-x2.6-4b', owned_by: 'iFLYTEK' },
                        { id: 'openrouter/free', owned_by: 'OurFreeModel' },
                        { id: 'deepseek-chat', owned_by: 'alias' },
                        { id: 'gpt-3.5-turbo', owned_by: 'alias' }
                    ]
                })
            };
        };

        const result = await aiModelService.syncModelsFromAichat();
        assert.equal(result.added, 1);
        assert.equal(result.updated, 1);
        assert.equal(result.offline, 1);

        const spark = docs.find(d => d.modelId === 'spark-x2.6-4b');
        assert.equal(spark.modelName, '管理员自定义星火名称');
        assert.equal(spark.description, '管理员手工备注');
        assert.equal(spark.providerName, 'iFLYTEK');
        assert.equal(spark.isActive, false);
        assert.equal(spark.sortOrder, 5);

        const ofm = docs.find(d => d.modelId === 'openrouter/free');
        assert.ok(ofm);
        assert.equal(ofm.isActive, true);
        assert.equal(ofm.isDefault, true);

        const legacy = docs.find(d => d.modelId === 'legacy-removed-model');
        assert.equal(legacy.upstreamAvailable, false);
        assert.equal(legacy.isActive, false);
        assert.equal(legacy.isDefault, false);

        assert.equal(docs.some(d => d.modelId === 'deepseek-chat'), false);
        assert.equal(docs.some(d => d.modelId === 'gpt-3.5-turbo'), false);
    });

    it('setDefaultModel 原子切换默认模型且 updateAdminModel 禁止停用当前默认或启用已下线模型', async () => {
        const docs = createInMemoryAiModelStore([
            { modelId: 'spark-x2.6-4b', modelName: 'Spark', isActive: true, isDefault: true, sortOrder: 10 },
            { modelId: 'glm-4-flash', modelName: 'GLM', isActive: false, isDefault: false, sortOrder: 20 },
            { modelId: 'offline-m', modelName: 'Offline', isActive: false, isDefault: false, upstreamAvailable: false }
        ]);

        const spark = docs[0];
        const glm = docs[1];
        const offline = docs[2];

        await assert.rejects(
            () => aiModelService.updateAdminModel(spark._id, { isActive: false }),
            err => err.statusCode === 400
        );

        await assert.rejects(
            () => aiModelService.updateAdminModel(offline._id, { isActive: true }),
            err => err.statusCode === 400
        );

        const switched = await aiModelService.setDefaultModel(glm._id);
        assert.equal(switched.isDefault, true);
        assert.equal(switched.isActive, true);
        assert.equal(spark.isDefault, false);
    });

    it('resolveAIConfig 隔离系统网关、在用户模型停用时切至默认、且 embedService 优先接入 aichat 网关并支持回退', async () => {
        config.ai.aichatGatewayUrl = 'http://127.0.0.1:3000/v1';
        config.ai.aichatGatewayApiKey = 'sk-gateway-key';
        config.ai.defaultBaseUrl = 'http://38.246.244.21:8080/v1';
        config.ai.defaultApiKey = 'sk-embed-only';

        createInMemoryAiModelStore([
            { modelId: 'spark-x2.6-4b', modelName: 'Spark-X2.6-4B', isActive: true, isDefault: true, sortOrder: 10 },
            { modelId: 'grok-chat-fast', modelName: 'Grok Fast', isActive: false, isDefault: false, sortOrder: 20 }
        ]);

        // 用户历史选用的模型已被管理员停用，应自动回落到管理员指定的默认模型
        const resolvedStale = await aiService.resolveAIConfig({
            aiConfig: { enabled: false, systemModel: 'grok-chat-fast' }
        });
        assert.equal(resolvedStale.isCustom, false);
        assert.equal(resolvedStale.baseUrl, 'http://127.0.0.1:3000/v1');
        assert.equal(resolvedStale.apiKey, 'sk-gateway-key');
        assert.equal(resolvedStale.model, 'spark-x2.6-4b');

        // 用户个人自定义模型优先级高于系统模型
        const resolvedCustom = await aiService.resolveAIConfig({
            aiConfig: {
                enabled: true,
                baseUrl: 'https://custom.example.com/v1/',
                apiKey: 'sk-user-key',
                model: 'my-custom-model'
            }
        });
        assert.equal(resolvedCustom.isCustom, true);
        assert.equal(resolvedCustom.baseUrl, 'https://custom.example.com/v1');
        assert.equal(resolvedCustom.model, 'my-custom-model');

        // 阶段一升级：配置了 aichat 网关时 embedService 优先走网关，未配置时回退默认向量站点
        const gatewayEmbedCfg = embedService.resolveEmbeddingConfig({});
        assert.equal(gatewayEmbedCfg.source, 'aichat');
        assert.equal(gatewayEmbedCfg.baseUrl, 'http://127.0.0.1:3000/v1');
        assert.equal(gatewayEmbedCfg.apiKey, 'sk-gateway-key');

        config.ai.aichatGatewayUrl = '';
        config.ai.aichatGatewayApiKey = '';
        const fallbackEmbedCfg = embedService.resolveEmbeddingConfig({});
        assert.equal(fallbackEmbedCfg.source, 'default');
        assert.equal(fallbackEmbedCfg.baseUrl, 'http://38.246.244.21:8080/v1');
        assert.equal(fallbackEmbedCfg.apiKey, 'sk-embed-only');
    });

    it('全部系统模型停用时 resolveAIConfig 抛出 503，updateAIConfig 拒绝保存已停用模型', async () => {
        config.ai.aichatGatewayUrl = 'http://127.0.0.1:3000/v1';
        config.ai.aichatGatewayApiKey = 'sk-gateway-key';

        createInMemoryAiModelStore([
            { modelId: 'spark-x2.6-4b', modelName: 'Spark', isActive: false, isDefault: false }
        ]);

        await assert.rejects(
            () => aiService.resolveAIConfig({ aiConfig: { enabled: false, systemModel: 'spark-x2.6-4b' } }),
            err => err.statusCode === 503
        );

        const fakeUser = {
            _id: new mongoose.Types.ObjectId(),
            aiConfig: { systemModel: '' },
            async save() { return this; }
        };
        stubMethod(User, 'findById', () => ({
            select: async () => fakeUser
        }));

        const { err } = await invokeHandler(aiController.updateAIConfig, {
            user: { _id: fakeUser._id },
            body: { systemModel: 'spark-x2.6-4b', enabled: false }
        });
        assert.equal(err?.statusCode, 400);
    });

    it('syncModelsFromAichat 透传上游能力元数据、保护手工文案并按预置补全空简介', async () => {
        config.ai.aichatGatewayUrl = 'http://127.0.0.1:3000/v1';
        config.ai.aichatGatewayApiKey = 'sk-gateway-key';

        createInMemoryAiModelStore([
            {
                modelId: 'qwen/qwen4-max',
                modelName: '我的定制千问',
                description: '',
                providerName: 'Qiniu',
                supportsVision: false,
                supportsReasoning: false,
                sortOrder: 3
            },
            {
                modelId: 'deepseek/deepseek-v4-pro',
                modelName: '我的定制 V4 Pro',
                description: '管理员手工说明',
                providerName: 'Qiniu',
                supportsVision: false,
                supportsReasoning: false,
                sortOrder: 4
            }
        ]);

        global.fetch = async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                object: 'list',
                data: [
                    {
                        id: 'z-ai/glm-5.4',
                        owned_by: 'Qiniu',
                        display_name: 'GLM-5.4 (Qiniu)',
                        description: '一段非常长的上游原始说明文本用于验证预设优先级',
                        supports_vision: true,
                        supports_reasoning: true,
                        sort_order: 99
                    },
                    {
                        id: 'qwen/qwen4-max',
                        owned_by: 'Qiniu',
                        supports_vision: false,
                        supports_reasoning: false
                    },
                    {
                        id: 'deepseek/deepseek-v4-pro',
                        owned_by: 'Qiniu',
                        description: '上游新简介',
                        supports_vision: false,
                        supports_reasoning: true
                    }
                ]
            })
        });

        await aiModelService.syncModelsFromAichat();
        const activeResult = await aiModelService.listActiveModels();

        const glm54 = activeResult.models.find(m => m.modelId === 'z-ai/glm-5.4');
        assert.ok(glm54);
        assert.equal(glm54.modelName, 'GLM-5.4 (Qiniu)');
        assert.equal(glm54.supportsVision, true);
        assert.equal(glm54.supportsReasoning, true);
        assert.equal(glm54.description, '思考加视觉，长文理解均衡');
        assert.equal(glm54.sortOrder, 18);

        const qwen4 = activeResult.models.find(m => m.modelId === 'qwen/qwen4-max');
        assert.equal(qwen4.modelName, '我的定制千问');
        assert.equal(qwen4.sortOrder, 3);
        assert.equal(qwen4.description, '旗舰中文写作，综合表现稳');

        const v4Pro = activeResult.models.find(m => m.modelId === 'deepseek/deepseek-v4-pro');
        assert.equal(v4Pro.modelName, '我的定制 V4 Pro');
        assert.equal(v4Pro.description, '管理员手工说明');
        assert.equal(v4Pro.supportsReasoning, true);
    });

    it('testSingleModel 使用 max_tokens=64 并校验 choices 有效结果', async () => {
        config.ai.aichatGatewayUrl = 'http://127.0.0.1:3000/v1';
        config.ai.aichatGatewayApiKey = 'sk-gateway-key';

        const docs = createInMemoryAiModelStore([
            { modelId: 'z-ai/glm-5.4', modelName: 'GLM-5.4 (Qiniu)', isActive: true }
        ]);
        const target = docs[0];

        let capturedBody = null;
        global.fetch = async (_url, init) => {
            capturedBody = JSON.parse(init.body);
            return {
                ok: true,
                status: 200,
                json: async () => ({ choices: [{ message: { content: 'ok' } }] })
            };
        };

        const passed = await aiModelService.testSingleModel(target._id);
        assert.equal(capturedBody.max_tokens, 64);
        assert.equal(passed.lastTestStatus, 'ok');

        global.fetch = async () => ({
            ok: true,
            status: 200,
            json: async () => ({ choices: [] })
        });
        const failed = await aiModelService.testSingleModel(target._id);
        assert.equal(failed.lastTestStatus, 'error');
        assert.match(failed.lastTestError, /choices/);
    });
});
