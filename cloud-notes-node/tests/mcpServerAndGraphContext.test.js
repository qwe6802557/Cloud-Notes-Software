const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const Note = require('../src/models/Note');
const Notebook = require('../src/models/Notebook');
const noteLinkService = require('../src/services/noteLinkService');
const noteMutationService = require('../src/services/noteMutationService');
const notebookService = require('../src/services/notebookService');
const quickNoteService = require('../src/services/quickNoteService');
const noteGraphContextService = require('../src/services/noteGraphContextService');
const { handleSingleJsonRpcMessage } = require('../src/mcp/mcpProtocolHandler');

const originals = {
    noteFind: Note.find,
    noteFindOne: Note.findOne,
    notebookFindOne: Notebook.findOne,
    getNote: noteMutationService.getNote,
    createNote: noteMutationService.createNote,
    updateNote: noteMutationService.updateNote,
    getBacklinks: noteLinkService.getBacklinksWithContext,
    getUserNotebooks: notebookService.getUserNotebooks,
    createTextMemo: quickNoteService.createTextMemo,
    getNoteWithGraph: noteGraphContextService.getNoteWithGraph,
    createOrAppendNote: noteGraphContextService.createOrAppendNote,
    listAccessibleNotebooksAndFolders: noteGraphContextService.listAccessibleNotebooksAndFolders,
    resolveAccessibleNotebook: noteGraphContextService.resolveAccessibleNotebook
};

afterEach(() => {
    Note.find = originals.noteFind;
    Note.findOne = originals.noteFindOne;
    Notebook.findOne = originals.notebookFindOne;
    noteMutationService.getNote = originals.getNote;
    noteMutationService.createNote = originals.createNote;
    noteMutationService.updateNote = originals.updateNote;
    noteLinkService.getBacklinksWithContext = originals.getBacklinks;
    notebookService.getUserNotebooks = originals.getUserNotebooks;
    quickNoteService.createTextMemo = originals.createTextMemo;
    noteGraphContextService.getNoteWithGraph = originals.getNoteWithGraph;
    noteGraphContextService.createOrAppendNote = originals.createOrAppendNote;
    noteGraphContextService.listAccessibleNotebooksAndFolders = originals.listAccessibleNotebooksAndFolders;
    noteGraphContextService.resolveAccessibleNotebook = originals.resolveAccessibleNotebook;
});

describe('Cloud-Notes 第一方 MCP Server 与双链图谱服务', () => {
    const userId = new mongoose.Types.ObjectId();
    const mockUser = { _id: userId, username: 'mcp_tester' };
    const fullPatAuth = {
        type: 'pat',
        scopes: ['rag:search', 'notes:read', 'notes:write', 'quicknotes:write']
    };

    it('完成 initialize、notifications/initialized 与 tools/list 协议握手并隐藏内部字段', async () => {
        const initRes = await handleSingleJsonRpcMessage({
            message: {
                jsonrpc: '2.0',
                id: 1,
                method: 'initialize',
                params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'erj-code', version: '0.3.3' } }
            },
            user: mockUser,
            authContext: fullPatAuth
        });
        assert.equal(initRes.statusCode, 200);
        assert.equal(initRes.payload.result.protocolVersion, '2025-03-26');
        assert.equal(initRes.payload.result.serverInfo.name, 'cloud-notes-mcp');

        const notifyRes = await handleSingleJsonRpcMessage({
            message: { jsonrpc: '2.0', method: 'notifications/initialized' },
            user: mockUser,
            authContext: fullPatAuth
        });
        assert.equal(notifyRes.statusCode, 202);
        assert.equal(notifyRes.payload, null);

        const listRes = await handleSingleJsonRpcMessage({
            message: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
            user: mockUser,
            authContext: fullPatAuth
        });
        const tools = listRes.payload.result.tools;
        assert.equal(tools.length, 5);
        assert.deepEqual(
            tools.map(t => t.name),
            ['search_notes', 'get_note_with_graph', 'list_notebooks', 'create_or_append_note', 'push_quick_memo']
        );
        assert.equal(tools[0].annotations.readOnlyHint, true);
        assert.equal(tools[3].annotations.readOnlyHint, false);
        assert.equal('requiredScope' in tools[0], false);
    });

    it('PAT 缺少 rag:search 作用域时调用 search_notes 返回清晰权限错误（兼容 Set 与 Array）', async () => {
        const res = await handleSingleJsonRpcMessage({
            message: {
                jsonrpc: '2.0',
                id: 3,
                method: 'tools/call',
                params: { name: 'search_notes', arguments: { query: '架构规范' } }
            },
            user: mockUser,
            authContext: { type: 'pat', scopes: new Set(['notes:read']) }
        });
        assert.equal(res.statusCode, 200);
        assert.equal(res.payload.result.isError, true);
        assert.match(res.payload.result.content[0].text, /rag:search/);
    });

    it('getNoteWithGraph 组装 1-hop 出链摘要与反链上下文，同时强制隔离加密笔记与加密笔记本', async () => {
        const targetId = new mongoose.Types.ObjectId();
        const outlinkOkId = new mongoose.Types.ObjectId();
        const outlinkEncId = new mongoose.Types.ObjectId();
        const nbId = new mongoose.Types.ObjectId();

        noteMutationService.getNote = async (_uid, id, opts) => {
            assert.equal(opts.excludeEncrypted, true);
            return {
                _id: targetId,
                title: '全栈架构规范',
                content: '参考 [[数据库设计]] 与 [[私密密钥]]',
                notebookId: nbId,
                type: 'note',
                outlinks: [outlinkOkId, outlinkEncId],
                unresolvedLinks: ['待办规划'],
                contentVersion: 3,
                updatedAt: new Date('2026-12-25T10:00:00Z')
            };
        };

        Notebook.findOne = () => ({
            select: () => ({
                lean: async () => ({ _id: nbId, name: '工程笔记', isEncrypted: false })
            })
        });

        Note.find = () => ({
            populate: () => ({
                select: () => ({
                    lean: async () => [
                        {
                            _id: outlinkOkId,
                            title: '数据库设计',
                            content: '# PostgreSQL 索引规约\n核心查询必须建立组合索引。',
                            notebookId: { _id: nbId, name: '工程笔记', isEncrypted: false },
                            isEncrypted: false,
                            updatedAt: new Date('2026-12-24T00:00:00Z')
                        },
                        {
                            _id: outlinkEncId,
                            title: '私密密钥',
                            content: 'TOP_SECRET',
                            notebookId: { _id: nbId, name: '加密箱', isEncrypted: true },
                            isEncrypted: true
                        }
                    ]
                })
            })
        });

        noteLinkService.getBacklinksWithContext = async (_uid, _id, opts) => {
            assert.equal(opts.excludeEncrypted, true);
            return {
                backlinks: [{
                    _id: new mongoose.Types.ObjectId(),
                    title: '周报 2026-W52',
                    notebook: { _id: nbId, name: '工程笔记' },
                    snippet: '本周落实了 [[全栈架构规范]] 的 PAT 鉴权改造。'
                }],
                unresolvedBacklinks: []
            };
        };

        const graph = await noteGraphContextService.getNoteWithGraph(userId, targetId.toString(), { excludeEncrypted: true });
        assert.equal(graph.note.title, '全栈架构规范');
        assert.equal(graph.outlinks.length, 1);
        assert.equal(graph.outlinks[0].title, '数据库设计');
        assert.match(graph.outlinks[0].summary, /PostgreSQL 索引规约/);
        assert.equal(graph.backlinks.length, 1);
        assert.equal(graph.backlinks[0].title, '周报 2026-W52');
    });

    it('resolveAccessibleNotebook 拒绝 PAT 访问加密安全箱笔记本（403）', async () => {
        const encNbId = new mongoose.Types.ObjectId();
        Notebook.findOne = () => ({
            lean: async () => ({ _id: encNbId, name: '私密保险箱', isEncrypted: true })
        });

        await assert.rejects(
            () => noteGraphContextService.resolveAccessibleNotebook(userId, { notebook: '私密保险箱' }, { excludeEncrypted: true }),
            err => err.statusCode === 403 && /加密安全箱/.test(err.message)
        );
    });

    it('MCP push_quick_memo 与 resources/list、resources/read 正常响应', async () => {
        const memoId = new mongoose.Types.ObjectId();
        quickNoteService.createTextMemo = async (_uid, body) => {
            assert.equal(body.storageType, 'permanent');
            return { statusCode: 201, data: { item: { _id: memoId } } };
        };

        const callRes = await handleSingleJsonRpcMessage({
            message: {
                jsonrpc: '2.0',
                id: 4,
                method: 'tools/call',
                params: { name: 'push_quick_memo', arguments: { content: 'MCP 随心记测试' } }
            },
            user: mockUser,
            authContext: fullPatAuth
        });
        assert.equal(callRes.payload.result.isError, undefined);
        assert.equal(callRes.payload.result.structuredContent.id, memoId.toString());

        noteGraphContextService.listAccessibleNotebooksAndFolders = async () => [
            { id: 'nb-1', name: '工程笔记', isDefault: true, noteCount: 12, folders: [] }
        ];
        const resList = await handleSingleJsonRpcMessage({
            message: { jsonrpc: '2.0', id: 5, method: 'resources/list' },
            user: mockUser,
            authContext: fullPatAuth
        });
        assert.equal(resList.payload.result.resources[0].uri, 'cloudnotes://notebooks');

        const resRead = await handleSingleJsonRpcMessage({
            message: {
                jsonrpc: '2.0',
                id: 6,
                method: 'resources/read',
                params: { uri: 'cloudnotes://notebooks' }
            },
            user: mockUser,
            authContext: fullPatAuth
        });
        assert.match(resRead.payload.result.contents[0].text, /工程笔记/);
    });
});
