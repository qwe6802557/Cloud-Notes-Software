export const PAT_SCOPE_OPTIONS = [
    { value: 'quicknotes:write', label: '写入随心记', desc: '接收对话沉淀与 IM /memo 速记' },
    { value: 'quicknotes:read', label: '读取随心记', desc: '查看非加密随心记时间线' },
    { value: 'notes:read', label: '读取笔记', desc: '读取普通笔记本目录与非加密正文' },
    { value: 'notes:write', label: '写入笔记', desc: '创建或更新普通非加密笔记' },
    { value: 'rag:search', label: '语义检索', desc: '执行非加密知识库混合检索' }
];

export const PAT_SCOPE_LABEL_MAP = PAT_SCOPE_OPTIONS.reduce((acc, item) => {
    acc[item.value] = item.label;
    return acc;
}, {});

export const PAT_EXPIRY_OPTIONS = [
    { value: 30, label: '30 天' },
    { value: 90, label: '90 天（推荐）' },
    { value: 365, label: '365 天' },
    { value: 'never', label: '永不过期' }
];

export const DEFAULT_AICHAT_SCOPES = ['quicknotes:write', 'notes:read', 'notes:write', 'rag:search'];
