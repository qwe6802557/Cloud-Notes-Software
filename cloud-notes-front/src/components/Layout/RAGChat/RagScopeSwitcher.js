import React from 'react';
import { Tooltip } from 'antd';

/**
 * RAG 知识库问答顶部三段式范围切换器
 * 对齐 Stitch Screen 3：全库 | 当前笔记本 | 单篇
 */
const RagScopeSwitcher = ({
    scopeType = 'all',
    onChange,
    currentNotebookId,
    currentNotebookName,
    currentNoteId,
    currentNoteTitle
}) => {
    const hasNotebook = Boolean(currentNotebookId);
    const hasNote = Boolean(currentNoteId);

    const options = [
        {
            key: 'all',
            label: '全库',
            disabled: false,
            tooltip: '检索个人知识库中的全部已索引笔记'
        },
        {
            key: 'notebook',
            label: '当前笔记本',
            disabled: !hasNotebook,
            tooltip: hasNotebook
                ? `仅检索笔记本「${currentNotebookName || '当前笔记本'}」`
                : '请先在左侧选择一个笔记本'
        },
        {
            key: 'note',
            label: '单篇',
            disabled: !hasNote,
            tooltip: hasNote
                ? `仅检索当前打开的笔记「${currentNoteTitle || '当前笔记'}」`
                : '请先打开一篇笔记'
        }
    ];

    return (
        <div className="rag-scope-switcher-wrap">
            <div className="rag-scope-segmented" role="radiogroup" aria-label="知识库检索范围">
                {options.map(opt => {
                    const isActive = scopeType === opt.key;
                    return (
                        <Tooltip key={opt.key} title={opt.tooltip}>
                            <button
                                type="button"
                                role="radio"
                                aria-checked={isActive}
                                disabled={opt.disabled}
                                className={`scope-seg-item ${isActive ? 'is-active' : ''}`}
                                onClick={() => !opt.disabled && onChange?.(opt.key)}
                            >
                                {opt.label}
                            </button>
                        </Tooltip>
                    );
                })}
            </div>
        </div>
    );
};

export default RagScopeSwitcher;
