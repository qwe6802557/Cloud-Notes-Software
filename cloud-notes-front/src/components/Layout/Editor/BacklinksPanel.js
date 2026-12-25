import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getNoteBacklinks } from '@/api/notes';
import { getRelatedNotes } from '@/api/rag';
import {
    DownOutlined,
    UpOutlined,
    ReloadOutlined,
    BookOutlined,
    FileTextOutlined,
    CompassOutlined,
    SplitCellsOutlined,
    PushpinOutlined,
    PlusOutlined,
    FileAddOutlined,
    ClusterOutlined,
    LinkOutlined,
    SearchOutlined
} from '@ant-design/icons';
import { Spin, Tooltip, Tag, message } from 'antd';
import './BacklinksPanel.less';

const formatTime = isoStr => {
    if (!isoStr) return '';
    const date = new Date(isoStr);
    const now = new Date();
    const diff = (now - date) / 1000;

    if (diff < 60) return '刚刚';
    if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
    if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const BacklinksPanel = ({
    noteId,
    noteTitle,
    content = '',
    onNavigateNote,
    onOpenLocalGraph,
    onInsertText,
    onWeaveBacklink,
    onWeaveAllBacklinks,
    onOpenSplitNote,
    isPinned = false,
    onTogglePin
}) => {
    const [loading, setLoading] = useState(false);
    const [semanticLoading, setSemanticLoading] = useState(false);
    const [expanded, setExpanded] = useState(isPinned);
    const [activeTab, setActiveTab] = useState('semantic'); // 'semantic' | 'links' | 'mentions'
    const [data, setData] = useState({
        backlinks: [],
        unresolvedMentions: [],
        totalCount: 0
    });
    const [semanticNotes, setSemanticNotes] = useState([]);
    const backlinkSeqRef = useRef(0);
    const semanticSeqRef = useRef(0);

    const isItemWeaved = useCallback(
        title => {
            if (!content || !title) return false;
            return content.includes(`[[${title}]]`);
        },
        [content]
    );

    // 切换笔记时若未置顶侧栏则默认收起，并重置前一篇旧数据
    useEffect(() => {
        if (!isPinned) {
            setExpanded(false);
        }
        setData({ backlinks: [], unresolvedMentions: [], totalCount: 0 });
        setSemanticNotes([]);
    }, [noteId, isPinned]);

    const fetchBacklinks = useCallback(async () => {
        if (!noteId) return;
        const seq = ++backlinkSeqRef.current;
        setLoading(true);
        try {
            const res = await getNoteBacklinks(noteId, { skipErrorToast: true });
            if (seq !== backlinkSeqRef.current) return;
            const payload = res?.data || res || {};
            setData({
                backlinks: payload.backlinks || [],
                unresolvedMentions: payload.unresolvedBacklinks || payload.unresolvedMentions || [],
                totalCount: payload.totalCount || 0
            });
        } catch {
            if (seq === backlinkSeqRef.current) {
                setData({ backlinks: [], unresolvedMentions: [], totalCount: 0 });
            }
        } finally {
            if (seq === backlinkSeqRef.current) {
                setLoading(false);
            }
        }
    }, [noteId]);

    const fetchSemanticNotes = useCallback(async () => {
        if (!noteId) return;
        const seq = ++semanticSeqRef.current;
        setSemanticLoading(true);
        try {
            const res = await getRelatedNotes(noteId, { topK: 6, minScore: 0.52 }, { skipErrorToast: true });
            if (seq !== semanticSeqRef.current) return;
            const list = res?.data || res || [];
            setSemanticNotes(Array.isArray(list) ? list : []);
        } catch {
            if (seq === semanticSeqRef.current) {
                setSemanticNotes([]);
            }
        } finally {
            if (seq === semanticSeqRef.current) {
                setSemanticLoading(false);
            }
        }
    }, [noteId]);

    const refreshAll = useCallback(() => {
        fetchBacklinks();
        fetchSemanticNotes();
    }, [fetchBacklinks, fetchSemanticNotes]);

    // 仅在面板展开或固定为伴侣侧栏时懒加载，折叠态不发冗余接口
    useEffect(() => {
        if (!noteId || (!expanded && !isPinned)) return;
        refreshAll();
    }, [noteId, expanded, isPinned, refreshAll]);

    if (!noteId) return null;

    const handleInsertWikiLink = (title, e) => {
        e?.stopPropagation();
        if (onInsertText) {
            onInsertText(`[[${title}]]`);
            message.success(`已插入双链 [[${title}]]`);
        }
    };

    const handleAppendReferenceBlock = (item, e) => {
        e?.stopPropagation();
        if (onInsertText) {
            const simText = item.similarity ? ` (匹配度 ${(item.similarity * 100).toFixed(0)}%)` : '';
            const block = `\n\n> **关联参考**：[[${item.title}]]${simText}\n> ${item.snippet ? item.snippet + '...' : ''}\n`;
            onInsertText(block);
            message.success(`已在文档追加《${item.title}》参考引用块`);
        }
    };

    const handleOpenSplit = (targetId, title, e) => {
        e?.stopPropagation();
        if (onOpenSplitNote) {
            onOpenSplitNote(targetId);
        } else {
            window.dispatchEvent(
                new CustomEvent('open-wiki-link-split', {
                    detail: { noteId: targetId, title }
                })
            );
        }
    };

    const renderSnippet = snippet => {
        if (!snippet) return null;
        const normalized = String(snippet)
            .replace(/^#+\s*/gm, '')
            .replace(/\s+/g, ' ')
            .trim();
        const tokenRegex = /==([^=]+)==|\[\[([^[\]\n\r]+)\]\]/g;
        const parts = [];
        let lastIdx = 0;
        let match;

        while ((match = tokenRegex.exec(normalized)) !== null) {
            if (match.index > lastIdx) {
                parts.push(normalized.slice(lastIdx, match.index));
            }
            if (match[1] !== undefined) {
                parts.push(
                    <mark key={`hl-${match.index}`} className="snippet-highlight">
                        {match[1]}
                    </mark>
                );
            } else {
                parts.push(
                    <span key={`wl-${match.index}`} className="snippet-wikilink">
                        [[{match[2]}]]
                    </span>
                );
            }
            lastIdx = tokenRegex.lastIndex;
        }

        if (lastIdx < normalized.length) {
            parts.push(normalized.slice(lastIdx));
        }

        return parts.length > 0 ? parts : normalized;
    };

    const totalSemanticCount = semanticNotes.length;
    const totalExplicitCount = data.backlinks.length;
    const totalMentionsCount = data.unresolvedMentions.length;

    return (
        <div className={`backlinks-panel ${isPinned ? 'is-pinned-sidebar' : expanded ? 'is-expanded' : 'is-collapsed'}`}>
            <div className="panel-header" onClick={() => !isPinned && setExpanded(!expanded)}>
                <div className="header-left">
                    <span className="panel-icon">
                        <LinkOutlined />
                    </span>
                    <span className="panel-title">{isPinned ? '关联与引用' : '双链与关联笔记'}</span>
                </div>

                <div className="header-actions" onClick={e => e.stopPropagation()}>
                    {onTogglePin && (
                        <Tooltip title={isPinned ? '取消侧栏固定，还原至底栏' : '固定为右侧常驻知识伴侣栏'}>
                            <button
                                type="button"
                                className={`action-btn pin-btn ${isPinned ? 'pinned-active' : ''}`}
                                onClick={onTogglePin}
                            >
                                <PushpinOutlined />
                                <span className="btn-text">{isPinned ? '还原底栏' : '固定侧栏'}</span>
                            </button>
                        </Tooltip>
                    )}
                    {onOpenLocalGraph && (
                        <Tooltip title="查看当前笔记局部知识星系">
                            <button
                                type="button"
                                className="action-btn"
                                onClick={() => onOpenLocalGraph(noteId)}
                            >
                                <CompassOutlined />
                                <span className="btn-text">关系图</span>
                            </button>
                        </Tooltip>
                    )}
                    <Tooltip title="刷新知识关联">
                        <button
                            type="button"
                            className="action-btn"
                            disabled={loading || semanticLoading}
                            onClick={refreshAll}
                        >
                            <ReloadOutlined spin={loading || semanticLoading} />
                        </button>
                    </Tooltip>
                    {!isPinned && (
                        <Tooltip title={expanded ? '收起伴侣面板' : '展开伴侣面板'}>
                            <button
                                type="button"
                                className="action-btn toggle-btn"
                                onClick={() => setExpanded(!expanded)}
                            >
                                {expanded ? <UpOutlined /> : <DownOutlined />}
                            </button>
                        </Tooltip>
                    )}
                </div>
            </div>

            {(expanded || isPinned) && (
                <>
                    <div className="companion-tabs-bar" onClick={e => e.stopPropagation()}>
                        <div className="companion-tabs">
                            <button
                                type="button"
                                className={`tab-pill-btn ${activeTab === 'semantic' ? 'active' : ''}`}
                                onClick={() => setActiveTab('semantic')}
                            >
                                <ClusterOutlined className="tab-icon" />
                                <span>语义推荐</span>
                                {totalSemanticCount > 0 && <span className="tab-badge">{totalSemanticCount}</span>}
                            </button>
                            <button
                                type="button"
                                className={`tab-pill-btn ${activeTab === 'links' ? 'active' : ''}`}
                                onClick={() => setActiveTab('links')}
                            >
                                <LinkOutlined className="tab-icon" />
                                <span>引用本文</span>
                                {totalExplicitCount > 0 && <span className="tab-badge">{totalExplicitCount}</span>}
                            </button>
                            <button
                                type="button"
                                className={`tab-pill-btn ${activeTab === 'mentions' ? 'active' : ''}`}
                                onClick={() => setActiveTab('mentions')}
                            >
                                <SearchOutlined className="tab-icon" />
                                <span>文本提及</span>
                                {totalMentionsCount > 0 && <span className="tab-badge">{totalMentionsCount}</span>}
                            </button>
                        </div>
                    </div>

                    <div className="panel-body">
                    <Spin spinning={loading || semanticLoading} size="small">
                        {activeTab === 'semantic' && (
                            <div className="semantic-tab-content">
                                {semanticNotes.length === 0 ? (
                                    <div className="empty-backlinks">
                                        <p>暂未发现相关度超过 52% 的语义关联笔记</p>
                                        <span className="tip">笔记保存并建立索引切片后，将在此自动列出内容相近的参考笔记。</span>
                                    </div>
                                ) : (
                                    <div className="links-group">
                                        <div className="group-title">
                                            <span>全库语义强相关推荐 ({semanticNotes.length})</span>
                                            <span className="sub-desc">按语义相似度排序的库内关联笔记</span>
                                        </div>
                                        <div className="links-grid">
                                            {semanticNotes.map(item => (
                                                <div
                                                    key={item.noteId}
                                                    className="backlink-card semantic-card"
                                                    onClick={() => onNavigateNote?.(item.noteId)}
                                                >
                                                    <div className="card-top">
                                                        <div className="note-name">
                                                            <FileTextOutlined className="icon" />
                                                            <span className="name-text">{item.title}</span>
                                                        </div>
                                                        <div className="meta-right">
                                                            {item.similarity && (
                                                                <span className="semantic-similarity-tag" title="向量余弦相似度">
                                                                    <span className="pulse-dot" />
                                                                    匹配 {(item.similarity * 100).toFixed(0)}%
                                                                </span>
                                                            )}
                                                            {item.notebookName && (
                                                                <Tag className="notebook-tag">
                                                                    <BookOutlined style={{ marginRight: 3 }} />
                                                                    {item.notebookName}
                                                                </Tag>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {item.headerPath && (
                                                        <div className="matched-header-path">
                                                            <span>命中章节：{item.headerPath}</span>
                                                        </div>
                                                    )}

                                                    {item.snippet && (
                                                        <div className="card-snippet">
                                                            “{item.snippet}...”
                                                        </div>
                                                    )}

                                                    <div className="card-action-bar" onClick={e => e.stopPropagation()}>
                                                        <Tooltip title="在光标处织入 [[双链]]">
                                                            <button
                                                                type="button"
                                                                className="quick-action-btn"
                                                                onClick={e => handleInsertWikiLink(item.title, e)}
                                                            >
                                                                <PlusOutlined /> 插入双链
                                                            </button>
                                                        </Tooltip>
                                                        <Tooltip title="在正文末尾追加结构化参考卡片">
                                                            <button
                                                                type="button"
                                                                className="quick-action-btn"
                                                                onClick={e => handleAppendReferenceBlock(item, e)}
                                                            >
                                                                <FileAddOutlined /> 追加引用
                                                            </button>
                                                        </Tooltip>
                                                        <Tooltip title="在右侧副屏并排打开参考">
                                                            <button
                                                                type="button"
                                                                className="quick-action-btn"
                                                                onClick={e => handleOpenSplit(item.noteId, item.title, e)}
                                                            >
                                                                <SplitCellsOutlined /> 分屏研读
                                                            </button>
                                                        </Tooltip>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {activeTab === 'links' && (
                            <div className="links-tab-content">
                                {data.backlinks.length === 0 ? (
                                    <div className="empty-backlinks">
                                        <p>当前笔记暂无显式反向链接。</p>
                                        <span className="tip">
                                            在其他任意笔记中键入 <code>[[{noteTitle || '当前笔记'}]]</code>，即可在此自动建立双向互联。
                                        </span>
                                    </div>
                                ) : (
                                    <div className="links-group">
                                        {(() => {
                                            const unweavedBacklinks = data.backlinks.filter(item => !isItemWeaved(item.title));
                                            return (
                                                <div className="group-title-bar">
                                                    <div className="group-title">
                                                        <span>显式引用本文的笔记 ({data.backlinks.length})</span>
                                                    </div>
                                                    {onWeaveAllBacklinks && data.backlinks.length > 0 && (
                                                        unweavedBacklinks.length > 0 ? (
                                                            <button
                                                                type="button"
                                                                className="weave-all-btn"
                                                                onClick={e => {
                                                                    e.stopPropagation();
                                                                    onWeaveAllBacklinks(unweavedBacklinks, e);
                                                                }}
                                                            >
                                                                <LinkOutlined /> 一键回织 ({unweavedBacklinks.length})
                                                            </button>
                                                        ) : (
                                                            <span className="weave-all-done">全部已双向互联</span>
                                                        )
                                                    )}
                                                </div>
                                            );
                                        })()}
                                        <div className="links-grid">
                                            {data.backlinks.map(item => {
                                                const isWeaved = isItemWeaved(item.title);
                                                const rawSnippet = item.snippet || item.contextSnippet || '';
                                                return (
                                                    <div
                                                        key={item._id}
                                                        className="backlink-card"
                                                        onClick={() => onNavigateNote?.(item._id)}
                                                    >
                                                        <div className="card-top">
                                                            <div className="note-name">
                                                                <FileTextOutlined className="icon" />
                                                                <span className="name-text">{item.title}</span>
                                                            </div>
                                                            <div className="meta-right">
                                                                <span className="quiet-meta">
                                                                    {isWeaved && (
                                                                        <>
                                                                            <span className="weaved-indicator">双向</span>
                                                                            <span className="meta-dot">·</span>
                                                                        </>
                                                                    )}
                                                                    <span className="update-time">
                                                                        {formatTime(item.updatedAt)}
                                                                    </span>
                                                                </span>
                                                                <Tooltip title="在副屏并排研读">
                                                                    <button
                                                                        type="button"
                                                                        className="card-hover-split-btn"
                                                                        aria-label="在副屏并排研读"
                                                                        onClick={e => handleOpenSplit(item._id, item.title, e)}
                                                                    >
                                                                        <SplitCellsOutlined />
                                                                    </button>
                                                                </Tooltip>
                                                            </div>
                                                        </div>

                                                        {rawSnippet && (
                                                            <div className="card-snippet">
                                                                {renderSnippet(rawSnippet)}
                                                            </div>
                                                        )}

                                                        {!isWeaved && onWeaveBacklink && (
                                                            <div className="card-action-bar" onClick={e => e.stopPropagation()}>
                                                                <Tooltip title="在本文末尾回织该反向双链">
                                                                    <button
                                                                        type="button"
                                                                        className="quick-action-btn weave-btn"
                                                                        onClick={e => {
                                                                            e.stopPropagation();
                                                                            onWeaveBacklink(item, e);
                                                                        }}
                                                                    >
                                                                        <LinkOutlined /> 回织双链
                                                                    </button>
                                                                </Tooltip>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {activeTab === 'mentions' && (
                            <div className="mentions-tab-content">
                                {data.unresolvedMentions.length === 0 ? (
                                    <div className="empty-backlinks">
                                        <p>当前笔记暂无未建链接提及。</p>
                                        <span className="tip">当其他笔记出现《{noteTitle || '本文'}》标题但未加方括号时将在此聚合。</span>
                                    </div>
                                ) : (
                                    <div className="links-group mentions-group">
                                        <div className="group-title">
                                            未建链接提及 ({data.unresolvedMentions.length})
                                        </div>
                                        <div className="links-grid">
                                            {data.unresolvedMentions.map(item => (
                                                <div
                                                    key={item._id}
                                                    className="backlink-card is-mention"
                                                    onClick={() => onNavigateNote?.(item._id)}
                                                >
                                                    <div className="card-top">
                                                        <div className="note-name">
                                                            <FileTextOutlined className="icon" />
                                                            <span className="name-text">{item.title}</span>
                                                        </div>
                                                        <Tooltip title="转换为正规 [[双链]] 织入">
                                                            <button
                                                                type="button"
                                                                className="quick-action-btn"
                                                                onClick={e => handleInsertWikiLink(item.title, e)}
                                                            >
                                                                <PlusOutlined /> 织入双链
                                                            </button>
                                                        </Tooltip>
                                                    </div>
                                                    {(item.snippet || item.contextSnippet) && (
                                                        <div className="card-snippet">
                                                            {renderSnippet(item.snippet || item.contextSnippet)}
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </Spin>
                </div>
                </>
            )}
        </div>
    );
};

export default BacklinksPanel;
