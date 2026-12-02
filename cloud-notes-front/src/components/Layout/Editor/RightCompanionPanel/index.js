import React from 'react';
import { Button, Empty, Tooltip } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import RAGChatDrawer from '../../RAGChat/RAGChatDrawer';
import BacklinksPanel from '../BacklinksPanel';
import TOCDrawer from '../TOCDrawer';
import KnowledgeGraph from '@/components/KnowledgeGraph';
import './index.less';

const COMPANION_TABS = [
    { key: 'rag', label: 'RAG 问答' },
    { key: 'backlinks', label: '反链双链' },
    { key: 'toc', label: '大纲' },
    { key: 'graph', label: '局部图谱' }
];

/**
 * 编辑器右侧 340px 统一多维伴侣栏
 * 整合 RAG 知识库问答、反链双链、文章大纲与局部知识图谱；
 * 常规宽屏时常驻内嵌，开启双栏分屏或窄屏 (<1280px) 时自动切换为悬浮覆盖层。
 *
 * @param {object} props
 * @param {boolean} props.open 是否展开伴侣栏
 * @param {'rag'|'backlinks'|'toc'|'graph'} props.activeTab 当前激活标签
 * @param {Function} props.onTabChange 切换标签回调
 * @param {Function} props.onClose 收起伴侣栏回调
 * @param {boolean} props.isOverlay 是否以悬浮覆盖模式展示
 * @param {string|null} props.noteId 当前笔记 ID
 * @param {string} props.noteTitle 当前笔记标题
 * @param {string|null} props.notebookId 当前笔记本 ID
 * @param {string} props.notebookName 当前笔记本名称
 * @param {string} props.content 当前笔记正文
 * @param {object} props.editorContextRef ByteMD 编辑器实例引用
 * @param {Function} props.onNavigateNote 跳转指定笔记回调
 * @param {Function} props.onInsertText 光标处插入文本回调
 * @param {Function} props.onWeaveBacklink 编织单条反链回调
 * @param {Function} props.onWeaveAllBacklinks 批量编织反链回调
 * @param {Function} props.onOpenSplitNote 在副屏打开参考笔记回调
 */
const RightCompanionPanel = ({
    open,
    activeTab = 'rag',
    onTabChange,
    onClose,
    isOverlay = false,
    noteId,
    noteTitle,
    notebookId,
    notebookName,
    content,
    editorContextRef,
    onNavigateNote,
    onInsertText,
    onWeaveBacklink,
    onWeaveAllBacklinks,
    onOpenSplitNote
}) => {
    if (!open) {
        return null;
    }

    return (
        <aside
            className={`right-companion-panel ${isOverlay ? 'is-overlay' : 'is-docked'}`}
            aria-label="多维伴侣栏"
        >
            <div className="companion-header">
                <div className="companion-tabs" role="tablist" aria-label="伴侣功能切换">
                    {COMPANION_TABS.map(tab => (
                        <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === tab.key}
                            className={`companion-tab-btn ${activeTab === tab.key ? 'is-active' : ''}`}
                            onClick={() => onTabChange?.(tab.key)}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
                <Tooltip title="收起伴侣栏">
                    <Button
                        type="text"
                        size="small"
                        className="companion-close-btn"
                        aria-label="收起伴侣栏"
                        icon={<CloseOutlined />}
                        onClick={onClose}
                    />
                </Tooltip>
            </div>

            <div className="companion-body">
                {activeTab === 'rag' && (
                    <RAGChatDrawer
                        embedded
                        visible={open && activeTab === 'rag'}
                        onClose={onClose}
                        currentNoteId={noteId}
                        currentNoteTitle={noteTitle}
                        currentNotebookId={notebookId}
                        currentNotebookName={notebookName}
                        onNavigateNote={targetId => {
                            onNavigateNote?.(targetId);
                            if (isOverlay) {
                                onClose?.();
                            }
                        }}
                    />
                )}

                {activeTab === 'backlinks' && (
                    <div className="companion-scroll-pane">
                        {noteId ? (
                            <BacklinksPanel
                                noteId={noteId}
                                noteTitle={noteTitle}
                                content={content}
                                onNavigateNote={onNavigateNote}
                                onOpenLocalGraph={() => onTabChange?.('graph')}
                                onInsertText={onInsertText}
                                onWeaveBacklink={onWeaveBacklink}
                                onWeaveAllBacklinks={onWeaveAllBacklinks}
                                onOpenSplitNote={onOpenSplitNote}
                                isPinned={true}
                                onTogglePin={onClose}
                            />
                        ) : (
                            <div className="companion-empty">
                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择一篇笔记即可查看反向链接与语义关联" />
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'toc' && (
                    <TOCDrawer
                        embedded
                        visible={open && activeTab === 'toc'}
                        onClose={onClose}
                        content={content}
                        editorContextRef={editorContextRef}
                    />
                )}

                {activeTab === 'graph' && (
                    <div className="companion-graph-pane">
                        {noteId ? (
                            <KnowledgeGraph
                                focusNoteId={noteId}
                                isLocalMode={true}
                                onSelectNote={targetId => {
                                    onNavigateNote?.(targetId);
                                    if (isOverlay) {
                                        onClose?.();
                                    }
                                }}
                            />
                        ) : (
                            <div className="companion-empty">
                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择一篇笔记即可查看局部知识关系雷达" />
                            </div>
                        )}
                    </div>
                )}
            </div>
        </aside>
    );
};

export default RightCompanionPanel;
