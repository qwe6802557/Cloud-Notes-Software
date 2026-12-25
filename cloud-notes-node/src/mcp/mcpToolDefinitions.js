const MCP_SERVER_INFO = {
    name: 'cloud-notes-mcp',
    version: '1.0.0'
};

const SUPPORTED_PROTOCOL_VERSIONS = [
    '2025-06-18',
    '2025-03-26',
    '2024-11-05'
];

/**
 * Cloud-Notes 官方第一方 MCP 工具元数据清单（含最小权限 scope 与只读注解）
 */
const MCP_TOOLS = [
    {
        name: 'search_notes',
        title: '语义搜索云笔记',
        description: '使用 1024 维语义向量 + 中英文关键词混合检索用户的非加密云笔记（自动隔离加密安全箱），返回匹配片段与 noteId。',
        requiredScope: 'rag:search',
        annotations: {
            title: '语义搜索云笔记',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false
        },
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: '检索问题或关键词（支持自然语言与技术术语）'
                },
                notebook: {
                    type: 'string',
                    description: '可选：限定检索的笔记本名称或 ID（仅限非加密笔记本）'
                },
                limit: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 10,
                    default: 5,
                    description: '最多返回的结果条数（1-10，默认 5）'
                }
            },
            required: ['query']
        }
    },
    {
        name: 'get_note_with_graph',
        title: '读取笔记正文与双链图谱上下文',
        description: '读取指定非加密笔记完整 Markdown 正文，并返回 1-hop 出链（outlinks 摘要）与反链（backlinks 上下文片段）。',
        requiredScope: 'notes:read',
        annotations: {
            title: '读取笔记与双链上下文',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false
        },
        inputSchema: {
            type: 'object',
            properties: {
                noteId: {
                    type: 'string',
                    description: '目标笔记 ID（可从 search_notes 返回结果中获取）'
                }
            },
            required: ['noteId']
        }
    },
    {
        name: 'list_notebooks',
        title: '列出笔记本与根目录',
        description: '列出当前用户所有非加密笔记本及其一级文件夹清单（自动过滤加密安全箱）。',
        requiredScope: 'notes:read',
        annotations: {
            title: '列出笔记本与目录',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false
        },
        inputSchema: {
            type: 'object',
            properties: {}
        }
    },
    {
        name: 'create_or_append_note',
        title: '创建或追加云笔记',
        description: '在指定非加密笔记本与可选目录下创建新笔记，或向同名笔记末尾追加工作复盘/架构记录（自动同步双链与 1024 维语义索引）。',
        requiredScope: 'notes:write',
        annotations: {
            title: '创建或追加云笔记',
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false
        },
        inputSchema: {
            type: 'object',
            properties: {
                notebook: {
                    type: 'string',
                    description: '可选：目标笔记本名称或 ID（留空写入默认非加密笔记本）'
                },
                folder: {
                    type: 'string',
                    description: '可选：目标文件夹名称（如「云笔记」「AI智能助手」，不存在时自动创建）'
                },
                title: {
                    type: 'string',
                    description: '笔记标题'
                },
                content: {
                    type: 'string',
                    description: 'Markdown 正文内容'
                },
                mode: {
                    type: 'string',
                    enum: ['append', 'create', 'overwrite'],
                    default: 'append',
                    description: '写入模式：append（同名追加，默认）、create（总是新建）、overwrite（同名覆盖）'
                },
                clientId: {
                    type: 'string',
                    description: '可选：幂等键，避免重试产生重复笔记'
                }
            },
            required: ['title', 'content']
        }
    },
    {
        name: 'push_quick_memo',
        title: '写入云笔记随心记',
        description: '将简短灵感、代码结论或待办快速写入云笔记「随心记」（默认永久保留）。',
        requiredScope: 'quicknotes:write',
        annotations: {
            title: '写入云笔记随心记',
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false
        },
        inputSchema: {
            type: 'object',
            properties: {
                content: {
                    type: 'string',
                    description: '随心记正文内容'
                },
                storageType: {
                    type: 'string',
                    enum: ['permanent', 'temp'],
                    default: 'permanent',
                    description: '存储分区：permanent（永久保留，默认）或 temp（20 分钟自动清理）'
                },
                clientId: {
                    type: 'string',
                    description: '可选：客户端幂等键'
                }
            },
            required: ['content']
        }
    }
];

const MCP_TOOL_MAP = new Map(MCP_TOOLS.map(tool => [tool.name, tool]));

const listPublicTools = () => MCP_TOOLS.map(({ requiredScope: _ignored, ...publicTool }) => publicTool);

const MCP_RESOURCES = [
    {
        uri: 'cloudnotes://notebooks',
        name: '云笔记笔记本与目录清单',
        description: '当前用户所有非加密笔记本及其一级文件夹结构（JSON）',
        mimeType: 'application/json'
    }
];

const MCP_RESOURCE_TEMPLATES = [
    {
        uriTemplate: 'cloudnotes://note/{noteId}',
        name: '单篇云笔记与 1-hop 双链上下文',
        description: '按 noteId 读取非加密笔记正文及其出链摘要与反链引用',
        mimeType: 'text/markdown'
    }
];

module.exports = {
    MCP_SERVER_INFO,
    SUPPORTED_PROTOCOL_VERSIONS,
    MCP_TOOLS,
    MCP_TOOL_MAP,
    MCP_RESOURCES,
    MCP_RESOURCE_TEMPLATES,
    listPublicTools
};
