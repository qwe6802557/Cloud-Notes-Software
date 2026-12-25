const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');

const config = require('../src/config');
const PersonalAccessToken = require('../src/models/PersonalAccessToken');
const User = require('../src/models/User');
const Note = require('../src/models/Note');
const Notebook = require('../src/models/Notebook');
const NoteChunk = require('../src/models/NoteChunk');
const patService = require('../src/services/patService');
const authMiddleware = require('../src/middleware/auth');
const noteMutationService = require('../src/services/noteMutationService');
const embedService = require('../src/services/embedService');
const ragIndexService = require('../src/services/ragIndexService');

const origPatFindOne = PersonalAccessToken.findOne;
const origPatCreate = PersonalAccessToken.create;
const origPatCount = PersonalAccessToken.countDocuments;
const origPatUpdateOne = PersonalAccessToken.updateOne;
const origPatFindOneAndUpdate = PersonalAccessToken.findOneAndUpdate;
const origUserFindById = User.findById;
const origNoteFindOne = Note.findOne;
const origNotebookFindById = Notebook.findById;
const origNoteCount = Note.countDocuments;
const origChunkDistinct = NoteChunk.distinct;
const origChunkCount = NoteChunk.countDocuments;
const origChunkFindOne = NoteChunk.findOne;

const origGatewayUrl = config.ai.aichatGatewayUrl;
const origGatewayKey = config.ai.aichatGatewayApiKey;
const origAichatEmbedModel = config.ai.aichatEmbeddingModel;
const origDefaultApiKey = config.ai.defaultApiKey;
const origDefaultBaseUrl = config.ai.defaultBaseUrl;

afterEach(() => {
    PersonalAccessToken.findOne = origPatFindOne;
    PersonalAccessToken.create = origPatCreate;
    PersonalAccessToken.countDocuments = origPatCount;
    PersonalAccessToken.updateOne = origPatUpdateOne;
    PersonalAccessToken.findOneAndUpdate = origPatFindOneAndUpdate;
    User.findById = origUserFindById;
    Note.findOne = origNoteFindOne;
    Notebook.findById = origNotebookFindById;
    Note.countDocuments = origNoteCount;
    NoteChunk.distinct = origChunkDistinct;
    NoteChunk.countDocuments = origChunkCount;
    NoteChunk.findOne = origChunkFindOne;

    config.ai.aichatGatewayUrl = origGatewayUrl;
    config.ai.aichatGatewayApiKey = origGatewayKey;
    config.ai.aichatEmbeddingModel = origAichatEmbedModel;
    config.ai.defaultApiKey = origDefaultApiKey;
    config.ai.defaultBaseUrl = origDefaultBaseUrl;
});

describe('PAT 个人访问令牌鉴权与安全箱隔离', () => {
    it('签发 PAT 仅返回一次明文，落库仅保存 SHA-256 哈希且校验作用域', async () => {
        const userId = new mongoose.Types.ObjectId();
        let savedRecord = null;

        PersonalAccessToken.countDocuments = async () => 0;
        PersonalAccessToken.create = async doc => {
            savedRecord = {
                _id: new mongoose.Types.ObjectId(),
                ...doc,
                createdAt: new Date()
            };
            return savedRecord;
        };

        const result = await patService.createToken(userId, {
            name: 'ERJ Chat 联动',
            scopes: ['quicknotes:write', 'notes:read', 'quicknotes:write'],
            expiresInDays: 90
        });

        assert.ok(result.token.startsWith('cn_pat_'));
        assert.equal(savedRecord.tokenHash, patService.hashPatToken(result.token));
        assert.notEqual(savedRecord.tokenHash, result.token);
        assert.deepEqual(result.tokenMeta.scopes, ['quicknotes:write', 'notes:read']);
        assert.equal(result.tokenMeta.isActive, true);
        assert.ok(result.tokenMeta.expiresAt);
    });

    it('protect 拒绝通过 URL query 传递 PAT，接受 Bearer PAT 并执行 requireJwtOnly 与 requireScope', async () => {
        const userId = new mongoose.Types.ObjectId();
        const rawToken = `cn_pat_${'a'.repeat(48)}`;
        const tokenHash = patService.hashPatToken(rawToken);

        PersonalAccessToken.findOne = async query => {
            if (query.tokenHash !== tokenHash) return null;
            return {
                _id: new mongoose.Types.ObjectId(),
                userId,
                tokenHash,
                tokenPrefix: 'cn_pat_aaaaaa...aaaa',
                scopes: ['quicknotes:write'],
                isActive: true,
                revokedAt: null,
                expiresAt: new Date(Date.now() + 60000),
                lastUsedAt: null
            };
        };
        PersonalAccessToken.updateOne = async () => ({ acknowledged: true });
        User.findById = async () => ({ _id: userId, username: 'tester', role: 'user', isActive: true });

        const runMiddleware = (fn, req) => new Promise(resolve => {
            fn(req, {}, err => resolve(err || null));
        });

        // 禁止 URL query 传 PAT
        const queryErr = await runMiddleware(authMiddleware.protect, {
            headers: {},
            query: { token: rawToken }
        });
        assert.ok(queryErr);
        assert.equal(queryErr.statusCode, 401);

        // Header Bearer 鉴权通过并挂载 authContext
        const req = { headers: { authorization: `Bearer ${rawToken}` }, query: {}, ip: '127.0.0.1' };
        const protectErr = await runMiddleware(authMiddleware.protect, req);
        assert.equal(protectErr, null);
        assert.equal(req.authContext.type, 'pat');

        // requireJwtOnly 拦截 PAT
        let jwtOnlyErr = null;
        authMiddleware.requireJwtOnly(req, {}, err => { jwtOnlyErr = err; });
        assert.ok(jwtOnlyErr);
        assert.equal(jwtOnlyErr.statusCode, 403);

        // requireScope 放行已授权作用域，拦截未授权作用域
        let passErr = null;
        authMiddleware.requireScope('quicknotes:write')(req, {}, err => { passErr = err || null; });
        assert.equal(passErr, null);

        let denyErr = null;
        authMiddleware.requireScope('notes:write')(req, {}, err => { denyErr = err; });
        assert.ok(denyErr);
        assert.equal(denyErr.statusCode, 403);
    });

    it('PAT 访问或写入加密安全箱笔记与加密笔记本时被硬隔离拦截返回 403', async () => {
        const userId = new mongoose.Types.ObjectId();
        const noteId = new mongoose.Types.ObjectId();
        const encryptedNbId = new mongoose.Types.ObjectId();

        Note.findOne = () => ({
            populate: async () => ({
                _id: noteId,
                userId,
                title: '机密笔记',
                isEncrypted: true,
                encryptedData: 'ciphertext'
            })
        });

        await assert.rejects(
            () => noteMutationService.getNote(userId, noteId, { excludeEncrypted: true }),
            err => err.statusCode === 403
        );

        Notebook.findById = () => ({
            select: async () => ({ _id: encryptedNbId, isEncrypted: true })
        });
        await assert.rejects(
            () => noteMutationService.createNote(
                userId,
                { title: '尝试写入加密本', content: 'body', notebookId: encryptedNbId },
                { excludeEncrypted: true }
            ),
            err => err.statusCode === 403
        );
    });
});

describe('Embedding 切入 aichat 网关与维度一致性检测', () => {
    it('配置 aichat 网关时优先请求 /embeddings 并在上游异常时降级至本地 256 维向量', async () => {
        let receivedAuth = '';
        let receivedModel = '';
        let failMode = false;

        const server = http.createServer((req, res) => {
            if (req.url === '/v1/embeddings' && req.method === 'POST') {
                receivedAuth = req.headers.authorization || '';
                let body = '';
                req.on('data', chunk => { body += chunk; });
                req.on('end', () => {
                    if (failMode) {
                        res.writeHead(502, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: { message: 'upstream down' } }));
                        return;
                    }
                    const parsed = JSON.parse(body);
                    receivedModel = parsed.model;
                    const vec1024 = new Array(1024).fill(0);
                    vec1024[0] = 1;
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        object: 'list',
                        model: parsed.model,
                        data: parsed.input.map((_, index) => ({
                            object: 'embedding',
                            index,
                            embedding: vec1024
                        }))
                    }));
                });
                return;
            }
            res.writeHead(404);
            res.end();
        });

        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        try {
            const port = server.address().port;
            config.ai.aichatGatewayUrl = `http://127.0.0.1:${port}/v1`;
            config.ai.aichatGatewayApiKey = 'sk-gateway-test';
            config.ai.aichatEmbeddingModel = 'BAAI/bge-m3';

            const vectors = await embedService.createEmbeddings(['测试中文语义检索'], null);
            assert.equal(receivedAuth, 'Bearer sk-gateway-test');
            assert.equal(receivedModel, 'BAAI/bge-m3');
            assert.equal(vectors.length, 1);
            assert.equal(vectors[0].length, 1024);

            failMode = true;
            const fallbackVectors = await embedService.createEmbeddings(['降级验证'], null);
            assert.equal(fallbackVectors.length, 1);
            assert.equal(fallbackVectors[0].length, 256);
        } finally {
            server.close();
        }
    });

    it('getIndexStats 在存量切片为 256 维且网关预期为 1024 维时标记 needsReindex=true', async () => {
        config.ai.aichatGatewayUrl = 'http://127.0.0.1:3000/v1';
        config.ai.aichatGatewayApiKey = 'sk-gateway-test';
        config.ai.aichatEmbeddingModel = 'BAAI/bge-m3';

        Note.countDocuments = async () => 5;
        NoteChunk.distinct = async () => ['n1', 'n2'];
        NoteChunk.countDocuments = async () => 8;
        NoteChunk.findOne = () => ({
            select: () => ({
                lean: async () => ({ embedding: new Array(256).fill(0.1) })
            })
        });

        const stats = await ragIndexService.getIndexStats(new mongoose.Types.ObjectId(), null);
        assert.equal(stats.vectorDimension, 256);
        assert.equal(stats.expectedDimension, 1024);
        assert.equal(stats.embeddingSource, 'aichat');
        assert.equal(stats.needsReindex, true);
    });
});
