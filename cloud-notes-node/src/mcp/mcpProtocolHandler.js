const { searchHybridKnowledge } = require('../services/hybridSearchService');
const noteGraphContextService = require('../services/noteGraphContextService');
const quickNoteService = require('../services/quickNoteService');
const {
    MCP_SERVER_INFO,
    SUPPORTED_PROTOCOL_VERSIONS,
    MCP_TOOL_MAP,
    MCP_RESOURCES,
    MCP_RESOURCE_TEMPLATES,
    listPublicTools
} = require('./mcpToolDefinitions');

const JSON_RPC_VERSION = '2.0';

const buildJsonRpcResult = (id, result) => ({
    jsonrpc: JSON_RPC_VERSION,
    id,
    result
});

const buildJsonRpcError = (id, code, message, data) => ({
    jsonrpc: JSON_RPC_VERSION,
    id: id !== undefined ? id : null,
    error: data !== undefined ? { code, message, data } : { code, message }
});

const hasRequiredScope = (authContext, scope) => {
    if (!scope) return true;
    if (!authContext || authContext.type !== 'pat') return true;
    const scopes = authContext.scopes;
    if (scopes instanceof Set) {
        return scopes.has(scope);
    }
    if (Array.isArray(scopes)) {
        return scopes.includes(scope);
    }
    return false;
};

const formatGraphMarkdown = graphData => {
    const { note, outlinks, backlinks } = graphData;
    const lines = [
        `# ${note.title}`,
        '',
        `- noteId: \`${note.id}\``,
        `- 笔记本: ${note.notebookName}`,
        `- 出链: ${outlinks.length} 篇 · 反链: ${backlinks.length} 篇`,
        '',
        note.content || '（正文为空）'
    ];

    if (outlinks.length > 0) {
        lines.push('', '## 出链关联笔记 (1-hop Outlinks)');
        outlinks.forEach(item => {
            lines.push(`- [[${item.title}]] (\`${item.id}\` · ${item.notebookName}): ${item.summary || '暂无摘要'}`);
        });
    }

    if (backlinks.length > 0) {
        lines.push('', '## 反向引用笔记 (1-hop Backlinks)');
        backlinks.forEach(item => {
            lines.push(`- [[${item.title}]] (\`${item.id}\` · ${item.notebookName}): ${item.snippet || '暂无引用上下文'}`);
        });
    }

    if (note.unresolvedLinks.length > 0) {
        lines.push('', `## 尚未创建的双链占位: ${note.unresolvedLinks.map(t => `[[${t}]]`).join('、')}`);
    }

    return lines.join('\n');
};

const executeToolCall = async ({ toolName, args, user, authContext }) => {
    const toolDef = MCP_TOOL_MAP.get(toolName);
    if (!toolDef) {
        return {
            protocolError: { code: -32602, message: `未知工具: ${toolName}` }
        };
    }

    if (!hasRequiredScope(authContext, toolDef.requiredScope)) {
        return {
            toolResult: {
                isError: true,
                content: [{
                    type: 'text',
                    text: `当前个人访问令牌缺少权限范围「${toolDef.requiredScope}」，请在云笔记「个人设置 → 账号安全」重新签发包含该权限的令牌。`
                }]
            }
        };
    }

    // MCP 通道统一实施零知识安全箱硬隔离，绝不暴露或写入密文笔记
    const safeOptions = { excludeEncrypted: true };
    const safeArgs = args && typeof args === 'object' ? args : {};

    try {
        if (toolName === 'search_notes') {
            const query = typeof safeArgs.query === 'string' ? safeArgs.query.trim() : '';
            if (!query) {
                return {
                    toolResult: {
                        isError: true,
                        content: [{ type: 'text', text: '参数 query 不能为空' }]
                    }
                };
            }

            const scope = {};
            if (typeof safeArgs.notebook === 'string' && safeArgs.notebook.trim()) {
                const nb = await noteGraphContextService.resolveAccessibleNotebook(
                    user._id,
                    { notebook: safeArgs.notebook.trim() },
                    safeOptions
                );
                scope.notebookId = nb._id.toString();
            }

            const limit = Math.max(1, Math.min(10, Number(safeArgs.limit) || 5));
            const citations = await searchHybridKnowledge({ query, user, scope });
            const sliced = citations.slice(0, limit);

            const formatted = sliced.length === 0
                ? '未在非加密云笔记中检索到与该问题相关的片段。'
                : sliced.map((c, idx) => (
                    `[${idx + 1}] 《${c.noteTitle}》(noteId: ${c.noteId} | 笔记本: ${c.notebookName} | 路径: ${c.headerPath} | 相似度: ${(c.similarity * 100).toFixed(1)}%)\n${c.content}`
                )).join('\n\n---\n\n');

            return {
                toolResult: {
                    content: [{ type: 'text', text: formatted }],
                    structuredContent: {
                        query,
                        total: sliced.length,
                        results: sliced.map(c => ({
                            noteId: String(c.noteId),
                            noteTitle: c.noteTitle,
                            notebookName: c.notebookName,
                            headerPath: c.headerPath,
                            similarity: c.similarity,
                            content: c.content
                        }))
                    }
                }
            };
        }

        if (toolName === 'get_note_with_graph') {
            const noteId = typeof safeArgs.noteId === 'string' ? safeArgs.noteId.trim() : '';
            const graphData = await noteGraphContextService.getNoteWithGraph(user._id, noteId, safeOptions);
            return {
                toolResult: {
                    content: [{ type: 'text', text: formatGraphMarkdown(graphData) }],
                    structuredContent: graphData
                }
            };
        }

        if (toolName === 'list_notebooks') {
            const notebooks = await noteGraphContextService.listAccessibleNotebooksAndFolders(user._id, safeOptions);
            const summaryLines = notebooks.map(nb => {
                const folderText = nb.folders.length > 0
                    ? ` | 目录: ${nb.folders.map(f => f.name).join(', ')}`
                    : '';
                return `- ${nb.name}${nb.isDefault ? '（默认）' : ''} (id: \`${nb.id}\`, ${nb.noteCount} 篇笔记${folderText})`;
            });
            return {
                toolResult: {
                    content: [{ type: 'text', text: summaryLines.join('\n') || '暂无非加密笔记本' }],
                    structuredContent: { notebooks }
                }
            };
        }

        if (toolName === 'create_or_append_note') {
            const result = await noteGraphContextService.createOrAppendNote(
                user._id,
                user,
                {
                    notebook: safeArgs.notebook,
                    notebookId: safeArgs.notebookId,
                    folder: safeArgs.folder,
                    title: safeArgs.title,
                    content: safeArgs.content,
                    mode: safeArgs.mode || 'append',
                    clientId: safeArgs.clientId
                },
                safeOptions
            );
            const actionLabel = result.action === 'created'
                ? '已新建笔记'
                : (result.action === 'overwritten' ? '已覆盖更新笔记' : '已追加内容至笔记');
            const folderSuffix = result.folder ? ` / ${result.folder.name}` : '';
            return {
                toolResult: {
                    content: [{
                        type: 'text',
                        text: `${actionLabel}《${result.note.title}》（noteId: ${result.note._id}，位置：${result.notebook.name}${folderSuffix}）`
                    }],
                    structuredContent: {
                        action: result.action,
                        noteId: result.note._id.toString(),
                        title: result.note.title,
                        notebook: result.notebook,
                        folder: result.folder
                    }
                }
            };
        }

        if (toolName === 'push_quick_memo') {
            const content = typeof safeArgs.content === 'string' ? safeArgs.content.trim() : '';
            if (!content) {
                return {
                    toolResult: {
                        isError: true,
                        content: [{ type: 'text', text: '参数 content 不能为空' }]
                    }
                };
            }
            const storageType = safeArgs.storageType === 'temp' ? 'temp' : 'permanent';
            const res = await quickNoteService.createTextMemo(user._id, {
                content,
                storageType,
                clientId: safeArgs.clientId
            });
            const memoId = res.data?.item?._id?.toString() || res.data?._id?.toString() || '';
            return {
                toolResult: {
                    content: [{
                        type: 'text',
                        text: `已写入云笔记随心记（${storageType === 'temp' ? '临时 20 分钟' : '永久保留'}，id: ${memoId}）`
                    }],
                    structuredContent: {
                        id: memoId,
                        storageType
                    }
                }
            };
        }

        return {
            protocolError: { code: -32602, message: `不支持的工具: ${toolName}` }
        };
    } catch (err) {
        return {
            toolResult: {
                isError: true,
                content: [{ type: 'text', text: err?.message || 'MCP 工具执行失败' }]
            }
        };
    }
};

const handleResourceRead = async ({ uri, user, authContext }) => {
    if (!hasRequiredScope(authContext, 'notes:read')) {
        return {
            error: { code: -32003, message: '当前访问令牌缺少权限范围 notes:read，无法读取资源' }
        };
    }

    const cleanUri = typeof uri === 'string' ? uri.trim() : '';
    if (cleanUri === 'cloudnotes://notebooks') {
        const notebooks = await noteGraphContextService.listAccessibleNotebooksAndFolders(user._id, { excludeEncrypted: true });
        return {
            result: {
                contents: [{
                    uri: cleanUri,
                    mimeType: 'application/json',
                    text: JSON.stringify({ notebooks }, null, 2)
                }]
            }
        };
    }

    const noteMatch = cleanUri.match(/^cloudnotes:\/\/note\/([a-fA-F0-9]{24})$/);
    if (noteMatch) {
        try {
            const graphData = await noteGraphContextService.getNoteWithGraph(user._id, noteMatch[1], { excludeEncrypted: true });
            return {
                result: {
                    contents: [{
                        uri: cleanUri,
                        mimeType: 'text/markdown',
                        text: formatGraphMarkdown(graphData)
                    }]
                }
            };
        } catch (err) {
            return {
                error: { code: -32004, message: err?.message || '读取笔记资源失败' }
            };
        }
    }

    return {
        error: { code: -32602, message: `不支持的资源 URI: ${cleanUri}` }
    };
};

/**
 * 处理单条 MCP Streamable HTTP JSON-RPC 2.0 消息
 */
const handleSingleJsonRpcMessage = async ({ message, user, authContext }) => {
    if (!message || typeof message !== 'object' || message.jsonrpc !== JSON_RPC_VERSION || typeof message.method !== 'string') {
        return {
            statusCode: 400,
            payload: buildJsonRpcError(message?.id ?? null, -32600, '无效的 JSON-RPC 2.0 请求')
        };
    }

    const { id, method, params } = message;
    const isNotification = id === undefined || id === null;

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
        return { statusCode: 202, payload: null };
    }

    if (method === 'initialize') {
        const requestedVersion = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
        const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVersion)
            ? requestedVersion
            : SUPPORTED_PROTOCOL_VERSIONS[1];
        return {
            statusCode: 200,
            payload: buildJsonRpcResult(id, {
                protocolVersion,
                capabilities: {
                    tools: { listChanged: false },
                    resources: { subscribe: false, listChanged: false }
                },
                serverInfo: MCP_SERVER_INFO,
                instructions: '囧人云笔记第一方知识库 MCP 服务：提供 1024 维语义检索、双链图谱上下文读取、结构化笔记写入与随心记沉淀；服务端自动硬隔离加密安全箱。'
            })
        };
    }

    if (method === 'ping') {
        return { statusCode: 200, payload: buildJsonRpcResult(id, {}) };
    }

    if (method === 'tools/list') {
        return {
            statusCode: 200,
            payload: buildJsonRpcResult(id, { tools: listPublicTools() })
        };
    }

    if (method === 'tools/call') {
        const toolName = typeof params?.name === 'string' ? params.name.trim() : '';
        if (!toolName) {
            return {
                statusCode: 200,
                payload: buildJsonRpcError(id, -32602, '缺少工具名称 params.name')
            };
        }
        const outcome = await executeToolCall({
            toolName,
            args: params?.arguments,
            user,
            authContext
        });
        if (outcome.protocolError) {
            return {
                statusCode: 200,
                payload: buildJsonRpcError(id, outcome.protocolError.code, outcome.protocolError.message)
            };
        }
        return {
            statusCode: 200,
            payload: buildJsonRpcResult(id, outcome.toolResult)
        };
    }

    if (method === 'resources/list') {
        return {
            statusCode: 200,
            payload: buildJsonRpcResult(id, { resources: MCP_RESOURCES })
        };
    }

    if (method === 'resources/templates/list') {
        return {
            statusCode: 200,
            payload: buildJsonRpcResult(id, { resourceTemplates: MCP_RESOURCE_TEMPLATES })
        };
    }

    if (method === 'resources/read') {
        const res = await handleResourceRead({ uri: params?.uri, user, authContext });
        if (res.error) {
            return {
                statusCode: 200,
                payload: buildJsonRpcError(id, res.error.code, res.error.message)
            };
        }
        return {
            statusCode: 200,
            payload: buildJsonRpcResult(id, res.result)
        };
    }

    if (isNotification) {
        return { statusCode: 202, payload: null };
    }

    return {
        statusCode: 200,
        payload: buildJsonRpcError(id, -32601, `未实现的方法: ${method}`)
    };
};

module.exports = {
    handleSingleJsonRpcMessage,
    formatGraphMarkdown
};
