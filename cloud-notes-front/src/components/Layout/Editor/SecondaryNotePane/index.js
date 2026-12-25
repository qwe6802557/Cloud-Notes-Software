import React, { useState, useEffect, useCallback, useRef, forwardRef, useImperativeHandle } from 'react';
import { Viewer, Editor } from '@bytemd/react';
import gfm from '@bytemd/plugin-gfm';
import gemoji from '@bytemd/plugin-gemoji';
import math from '@bytemd/plugin-math';
import mermaid from '@bytemd/plugin-mermaid';
import breaks from '@bytemd/plugin-breaks';
import selectiveHighlightPlugin from '../plugins/selectiveHighlightPlugin';
import { Spin, Button, Tag, Tooltip, Input, Empty, message } from 'antd';
import {
    FileTextOutlined,
    ClockCircleOutlined,
    PushpinOutlined,
    PushpinFilled,
    SwapOutlined,
    EditOutlined,
    EyeOutlined,
    SaveOutlined,
    CloseOutlined,
    SearchOutlined,
    BookOutlined,
    CheckCircleOutlined,
    LockOutlined
} from '@ant-design/icons';
import zhHans from 'bytemd/locales/zh_Hans.json';
import zhHansMermaid from '@bytemd/plugin-mermaid/locales/zh_Hans.json';
import zhHansGfm from '@bytemd/plugin-gfm/locales/zh_Hans.json';
import zhHansMath from '@bytemd/plugin-math/locales/zh_Hans.json';
import { getNoteDetail, getRecentNotes, suggestNoteLinks } from '@/api/notes';
import syncManager from '@/utils/storage/syncManager';
import { deleteNoteCache } from '@/utils/storage/localNotesDB';
import { prepareNoteSavePayload, decryptNoteInMemory, computeInMemoryContentDigest } from '@/utils/noteCryptoHelper';
import { hasSessionKey, subscribeVaultLock } from '@/utils/cryptoVault';
import lazyImagePlugin from '../plugins/lazyImagePlugin';
import wikiLinkPlugin from '../plugins/wikiLinkPlugin';
import NoteTabBar from '../NoteTabBar';
import './index.less';

const locale = { ...zhHans };

const secondaryPlugins = [
    gfm({ locale: zhHansGfm }),
    selectiveHighlightPlugin(),
    gemoji(),
    math({ locale: zhHansMath }),
    mermaid({ locale: zhHansMermaid }),
    breaks(),
    lazyImagePlugin(),
    wikiLinkPlugin()
];

const SecondaryNotePane = forwardRef(({
    noteId,
    isPinned,
    onTogglePin,
    onSwap,
    onClose,
    onSelectNote,
    selectedNotebook,
    tabs = [],
    activeTabId,
    onSelectTab,
    onCloseTab,
    onCloseOtherTabs,
    onCloseTabsToRight,
    onMakeTabPermanent,
    onOpenInOppositePane,
    onReorderTabs,
    onCrossPaneDrop,
    onCreateTab,
    onDirtyChange,
    onOpenConflict
}, ref) => {
    const [loading, setLoading] = useState(false);
    const [noteData, setNoteData] = useState(null);
    const [viewMode, setViewMode] = useState('preview'); // 'preview' | 'edit'
    const [editContent, setEditContent] = useState('');
    const [saving, setSaving] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const [isVaultLocked, setIsVaultLocked] = useState(false);
    const isDirtyRef = useRef(false);
    isDirtyRef.current = isDirty;
    const savedSnapshotRef = useRef('');
    const fetchSeqRef = useRef(0);

    // 空状态时的快速检索与最近笔记
    const [recentNotes, setRecentNotes] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const searchTimerRef = useRef(null);

    // 格式化时间
    const formatDate = (dateStr) => {
        if (!dateStr) return '';
        const d = new Date(dateStr);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };

    // 统计字数
    const wordCount = (text) => {
        if (!text) return 0;
        const chinese = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
        const words = text.replace(/[\u4e00-\u9fa5]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
        return chinese + words;
    };

    // 加载目标笔记详情（带请求序号防并发竞态，支持端到端加密笔记内存解密）
    const fetchNote = useCallback(async (id) => {
        const reqSeq = ++fetchSeqRef.current;

        if (!id) {
            setNoteData(null);
            setEditContent('');
            savedSnapshotRef.current = '';
            setIsDirty(false);
            setIsVaultLocked(false);
            return;
        }

        setLoading(true);
        try {
            const res = await getNoteDetail(id, { skipErrorToast: true });
            if (reqSeq !== fetchSeqRef.current) return;

            const data = res?.note || res?.data?.note || res?.data || res;
            if (data && (data._id || data.title)) {
                const dec = await decryptNoteInMemory(data);
                if (reqSeq !== fetchSeqRef.current) return;

                setIsVaultLocked(Boolean(dec.locked));
                const resolvedContent = dec.locked ? '' : dec.content;

                setNoteData({ ...data, content: resolvedContent });
                setEditContent(resolvedContent);
                savedSnapshotRef.current = resolvedContent;
                setIsDirty(false);

                const resolvedId = data._id || data.id || id;
                syncManager.setLastKnownRemoteUpdatedAt(
                    resolvedId,
                    data.updatedAt,
                    data.isEncrypted ? (data.encryptedData || '') : (data.content || ''),
                    data.contentVersion,
                    data.title,
                    computeInMemoryContentDigest(resolvedContent)
                );

                if (data._id && data.title) {
                    window.dispatchEvent(
                        new CustomEvent('cloud-note-title-updated', {
                            detail: { id: data._id, title: data.title }
                        })
                    );
                }
            } else {
                message.warning('未能加载到该参考笔记');
            }
        } catch (err) {
            if (reqSeq === fetchSeqRef.current) {
                if (err?.status === 404) {
                    setNoteData(null);
                    setEditContent('');
                    savedSnapshotRef.current = '';
                    setIsDirty(false);
                    setIsVaultLocked(false);
                    deleteNoteCache(id).catch(() => {});
                    window.dispatchEvent(new CustomEvent('note-deleted', { detail: { id } }));
                    message.warning('参考笔记不存在或已失效，已关闭标签');
                } else {
                    console.error('加载参考笔记异常:', err);
                    message.error(err?.message || '加载参考笔记失败');
                }
            }
        } finally {
            if (reqSeq === fetchSeqRef.current) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        fetchNote(noteId);
    }, [noteId, fetchNote]);

    // 将副屏脏状态实时同步给标签页管理 Hook
    useEffect(() => {
        if (noteId && typeof onDirtyChange === 'function') {
            onDirtyChange(noteId, isDirty);
        }
    }, [noteId, isDirty, onDirtyChange]);

    // 监听私密保险箱解锁/锁定切换
    useEffect(() => {
        return subscribeVaultLock(unlocked => {
            if (!noteData?.isEncrypted) return;
            if (!unlocked) {
                setIsVaultLocked(true);
                setViewMode('preview');
            } else if (noteId && !isDirtyRef.current) {
                fetchNote(noteId);
            }
        });
    }, [noteId, noteData?.isEncrypted, fetchNote]);

    // 双栏同篇同步：主栏保存或冲突裁决完成后自动刷新副屏视图
    useEffect(() => {
        return syncManager.subscribeNoteEvents(async event => {
            if (!noteId || event.noteId !== noteId || event.source === 'secondary') return;
            if (event.type !== 'synced' && event.type !== 'resolved') return;
            if (isDirtyRef.current && event.type !== 'resolved') return;

            const incoming = event.note || event.draft;
            if (!incoming) return;
            const dec = await decryptNoteInMemory(incoming);
            setIsVaultLocked(Boolean(dec.locked));
            const nextContent = dec.locked ? '' : dec.content;
            setNoteData(prev => (prev ? { ...prev, ...incoming, content: nextContent } : incoming));
            setEditContent(nextContent);
            savedSnapshotRef.current = nextContent;
            setIsDirty(false);
        });
    }, [noteId]);

    // 当没有指定 noteId 时拉取最近笔记
    const fetchRecent = useCallback(async () => {
        try {
            const res = await getRecentNotes({ limit: 6 });
            const list = res?.notes || res?.data?.notes || [];
            setRecentNotes(list);
        } catch {
            setRecentNotes([]);
        }
    }, []);

    useEffect(() => {
        if (!noteId) {
            fetchRecent();
        }
    }, [noteId, fetchRecent]);

    // 搜索笔记
    const handleSearchChange = (e) => {
        const val = e.target.value;
        setSearchQuery(val);

        if (searchTimerRef.current) {
            clearTimeout(searchTimerRef.current);
        }

        if (!val.trim()) {
            setSearchResults([]);
            setSearching(false);
            return;
        }

        setSearching(true);
        searchTimerRef.current = setTimeout(async () => {
            try {
                const res = await suggestNoteLinks(val.trim());
                const list = res?.data?.suggestions || res?.suggestions || [];
                setSearchResults(list);
            } catch {
                setSearchResults([]);
            } finally {
                setSearching(false);
            }
        }, 260);
    };

    // 保存副栏编辑（统一经由 syncManager + 加密管线，严格遵循 expectedVersion 与 409 显式冲突裁决）
    const handleSave = useCallback(async () => {
        const targetId = noteData?._id || noteData?.id;
        if (!targetId) return;

        if (noteData.isEncrypted && !hasSessionKey()) {
            setIsVaultLocked(true);
            message.warning('私密保险箱当前未解锁，无法加密保存');
            return;
        }

        setSaving(true);
        try {
            const mgrVersion = syncManager.getContentVersion(targetId);
            const authoritativeVersion = noteData.contentVersion != null && mgrVersion != null
                ? Math.max(noteData.contentVersion, mgrVersion)
                : (mgrVersion ?? noteData.contentVersion);
            const prep = await prepareNoteSavePayload({
                title: noteData.title,
                content: editContent,
                isEncrypted: Boolean(noteData.isEncrypted),
                expectedVersion: authoritativeVersion,
                baseUpdatedAt: noteData.updatedAt,
                notebookId: noteData.notebookId?._id || noteData.notebookId || selectedNotebook,
                source: 'secondary'
            });

            if (!prep.ok) {
                message.warning('私密保险箱当前未解锁，无法加密保存');
                return;
            }

            const syncRes = await syncManager.syncNote(targetId, {
                ...prep.payload,
                saveType: 'manual'
            }, { saveType: 'manual' });

            if (syncRes?.conflict) {
                setIsDirty(true);
                message.warning('检测到云端存在更新版本，请在冲突裁决面板确认保留策略');
                onOpenConflict?.(targetId);
                return;
            }

            if (syncRes?.permanentError) {
                message.error('副屏笔记保存被服务端拒绝，请检查权限或刷新');
                return;
            }

            savedSnapshotRef.current = editContent;
            setIsDirty(false);
            setNoteData(prev => ({
                ...prev,
                content: editContent,
                updatedAt: syncRes?.updatedAt || new Date().toISOString(),
                contentVersion: syncRes?.contentVersion ?? prev?.contentVersion
            }));

            if (syncRes?.localOnly) {
                message.info('当前离线，副屏更改已安全保存在本地等待同步');
            } else {
                message.success(`已保存参考笔记《${noteData.title}》`);
            }
        } catch {
            message.error('副屏笔记保存失败');
        } finally {
            setSaving(false);
        }
    }, [noteData, editContent, selectedNotebook, onOpenConflict]);

    useImperativeHandle(ref, () => ({
        save: handleSave
    }), [handleSave]);

    // 快捷键保存（仅在焦点位于副屏容器内时生效，防止截胡主编辑区 Ctrl+S）
    const paneContainerRef = useRef(null);
    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && viewMode === 'edit' && isDirty) {
                if (!paneContainerRef.current?.contains(document.activeElement)) {
                    return;
                }
                e.preventDefault();
                handleSave();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [viewMode, isDirty, handleSave]);

    // 切换模式前如未保存提示
    const handleToggleMode = () => {
        if (viewMode === 'edit') {
            if (isDirty) {
                // 如果有未保存改动，提示或直接同步预览
                setNoteData(prev => ({ ...prev, content: editContent }));
            }
            setViewMode('preview');
        } else {
            setViewMode('edit');
        }
    };

    // 接收从主栏直接拖拽投送到副屏正文空白区域的标签
    const handlePaneDrop = e => {
        if (e.target.closest('.note-tab-bar')) return;
        try {
            const raw = e.dataTransfer.getData('application/json');
            if (raw) {
                const payload = JSON.parse(raw);
                if (payload.sourcePane === 'primary' && onCrossPaneDrop) {
                    e.preventDefault();
                    onCrossPaneDrop({
                        id: payload.id,
                        title: payload.title,
                        notebookId: payload.notebookId,
                        sourcePane: 'primary',
                        sourceIndex: payload.sourceIndex,
                        targetPane: 'secondary',
                        targetIndex: tabs.length
                    });
                }
            }
        } catch {}
    };

    const handlePaneDragOver = e => {
        if (e.target.closest('.note-tab-bar')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    };

    return (
        <div
            ref={paneContainerRef}
            className="secondary-note-pane"
            onDragOver={handlePaneDragOver}
            onDrop={handlePaneDrop}
        >
            <NoteTabBar
                tabs={tabs}
                activeTabId={activeTabId}
                pane="secondary"
                isSplitViewOpen={true}
                onToggleSplitView={onClose}
                onSelectTab={onSelectTab}
                onCloseTab={onCloseTab}
                onCloseOtherTabs={onCloseOtherTabs}
                onCloseTabsToRight={onCloseTabsToRight}
                onTogglePinTab={onTogglePin}
                onMakeTabPermanent={onMakeTabPermanent}
                onOpenInOppositePane={onOpenInOppositePane}
                onReorderTabs={onReorderTabs}
                onCrossPaneDrop={onCrossPaneDrop}
                onCreateTab={onCreateTab}
            />
            {/* 顶部控制栏 */}
            <div className="pane-header">
                <div className="pane-header-left">
                    <FileTextOutlined className="note-icon" />
                    {noteData ? (
                        <>
                            <Tooltip title={noteData.title}>
                                <span className="note-title-text">{noteData.title}</span>
                            </Tooltip>
                            {isDirty && <span className="dirty-badge" title="有未保存修改">•</span>}
                            {noteData.notebookId && (
                                <Tag
                                    className="notebook-pill"
                                    style={{
                                        borderColor: `${noteData.notebookId.color || '#3b82f6'}30`,
                                        backgroundColor: `${noteData.notebookId.color || '#3b82f6'}15`,
                                        color: noteData.notebookId.color || '#3b82f6'
                                    }}
                                >
                                    <BookOutlined style={{ marginRight: 3, fontSize: 11 }} />
                                    {noteData.notebookId.name || '默认笔记本'}
                                </Tag>
                            )}
                        </>
                    ) : (
                        <span className="empty-title-text">副屏参考笔记</span>
                    )}
                </div>

                <div className="pane-header-actions">
                    {noteData && (
                        <>
                            {/* 锁定 / 解锁 */}
                            <Tooltip title={isPinned ? '已锁定此参考笔记（后续正文双链不会覆盖，点击可解锁）' : '锁定此参考笔记（防止后续双链跳转冲掉）'}>
                                <button
                                    type="button"
                                    className={`action-icon-btn pin-btn ${isPinned ? 'is-pinned' : ''}`}
                                    onClick={() => onTogglePin?.(activeTabId)}
                                    aria-label="锁定副屏"
                                >
                                    {isPinned ? <PushpinFilled /> : <PushpinOutlined />}
                                    <span className="btn-label">{isPinned ? '已锁定' : '锁定'}</span>
                                </button>
                            </Tooltip>

                            {/* 左右对调 */}
                            <Tooltip title="与主编辑栏对调 (Swap Panes)">
                                <button
                                    type="button"
                                    className="action-icon-btn swap-btn"
                                    onClick={onSwap}
                                    aria-label="与主栏互换"
                                >
                                    <SwapOutlined />
                                    <span className="btn-label">对调</span>
                                </button>
                            </Tooltip>

                            {/* 编辑 / 阅读 切换 */}
                            <Tooltip title={viewMode === 'preview' ? '切换为就地编辑模式' : '切换为只读参考模式'}>
                                <button
                                    type="button"
                                    className={`action-icon-btn mode-btn ${viewMode === 'edit' ? 'is-editing' : ''}`}
                                    onClick={handleToggleMode}
                                    aria-label="切换编辑预览"
                                >
                                    {viewMode === 'preview' ? <EditOutlined /> : <EyeOutlined />}
                                    <span className="btn-label">{viewMode === 'preview' ? '就地编辑' : '只读参考'}</span>
                                </button>
                            </Tooltip>

                            {/* 编辑模式下的保存按钮 */}
                            {viewMode === 'edit' && (
                                <Button
                                    size="small"
                                    type="primary"
                                    icon={<SaveOutlined />}
                                    loading={saving}
                                    disabled={!isDirty}
                                    onClick={handleSave}
                                    className="save-btn"
                                >
                                    保存
                                </Button>
                            )}
                        </>
                    )}

                    {/* 关闭副栏 */}
                    <Tooltip title="关闭副屏参考">
                        <button
                            type="button"
                            className="action-icon-btn close-btn"
                            onClick={onClose}
                            aria-label="关闭副屏"
                        >
                            <CloseOutlined />
                        </button>
                    </Tooltip>
                </div>
            </div>

            {/* 主内容区域 */}
            <div className="pane-body">
                {loading ? (
                    <div className="pane-loading">
                        <Spin size="default" tip="正在载入参考笔记..." />
                    </div>
                ) : !noteData ? (
                    /* 未选择参考笔记时的选择与搜索面板 */
                    <div className="pane-empty-picker">
                        <div className="picker-hero">
                            <div className="hero-icon">
                                <BookOutlined />
                            </div>
                            <h3>选择一篇笔记作为参考资料</h3>
                            <p className="hero-desc">
                                开启双栏分屏联动写作。您可在下方直接选择笔记，或在左侧正文中按住 <code>Shift/Alt</code> 点击任意 <code>[[双向链接]]</code> 快速载入。
                            </p>
                        </div>

                        <div className="search-bar-wrap">
                            <Input
                                prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
                                placeholder="输入标题快速查找参考笔记..."
                                value={searchQuery}
                                onChange={handleSearchChange}
                                allowClear
                                className="reference-search-input"
                            />
                        </div>

                        {searchQuery.trim() ? (
                            <div className="search-results-list">
                                <div className="section-title">搜索结果 ({searchResults.length})</div>
                                <Spin spinning={searching} size="small">
                                    {searchResults.length === 0 ? (
                                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到匹配笔记" />
                                    ) : (
                                        searchResults.map(item => (
                                            <div
                                                key={item._id}
                                                className="note-pick-item"
                                                onClick={() => onSelectNote?.(item._id)}
                                            >
                                                <div className="item-title">
                                                    <FileTextOutlined className="icon" />
                                                    <span>{item.title}</span>
                                                </div>
                                                {item.snippet && (
                                                    <div className="item-snippet">{item.snippet}</div>
                                                )}
                                            </div>
                                        ))
                                    )}
                                </Spin>
                            </div>
                        ) : (
                            <div className="recent-notes-list">
                                <div className="section-title">最近编辑的笔记</div>
                                {recentNotes.length === 0 ? (
                                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史笔记" />
                                ) : (
                                    <div className="recent-grid">
                                        {recentNotes.map(item => (
                                            <div
                                                key={item._id}
                                                className="note-pick-item"
                                                onClick={() => onSelectNote?.(item._id)}
                                            >
                                                <div className="item-title">
                                                    <FileTextOutlined className="icon" />
                                                    <span>{item.title}</span>
                                                </div>
                                                <div className="item-meta">
                                                    {item.notebookId && (
                                                        <span className="notebook-text">
                                                            {item.notebookId.name || '默认笔记本'}
                                                        </span>
                                                    )}
                                                    <span className="time-text">
                                                        <ClockCircleOutlined style={{ marginRight: 3 }} />
                                                        {formatDate(item.updatedAt)}
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                ) : (
                    /* 已载入笔记内容 */
                    <div className="pane-content-wrap">
                        {isVaultLocked ? (
                            <div className="pane-vault-locked">
                                <LockOutlined className="vault-lock-icon" />
                                <div className="vault-lock-title">端到端加密笔记已锁定</div>
                                <div className="vault-lock-desc">请先在主编辑区输入保险箱 PIN 解锁后查看或编辑内容</div>
                            </div>
                        ) : viewMode === 'preview' ? (
                            <div className="secondary-preview-scroller">
                                <Viewer value={noteData.content || ''} plugins={secondaryPlugins} />
                            </div>
                        ) : (
                            <div className="secondary-editor-wrapper">
                                <Editor
                                    value={editContent}
                                    plugins={secondaryPlugins}
                                    onChange={val => {
                                        setEditContent(val);
                                        setIsDirty(val !== savedSnapshotRef.current);
                                    }}
                                    mode="split"
                                    locale={locale}
                                />
                            </div>
                        )}

                        {/* 副屏底部状态栏 */}
                        <div className="pane-status-bar">
                            <div className="status-left">
                                <span className="word-count">
                                    字数: <strong>{wordCount(viewMode === 'preview' ? (noteData.content || '') : editContent)}</strong>
                                </span>
                                {noteData.updatedAt && (
                                    <span className="update-time">
                                        更新于: {formatDate(noteData.updatedAt)}
                                    </span>
                                )}
                            </div>
                            <div className="status-right">
                                {viewMode === 'preview' ? (
                                    <span className="mode-indicator preview-mode">
                                        <EyeOutlined style={{ marginRight: 4 }} />
                                        只读参考模式
                                    </span>
                                ) : isDirty ? (
                                    <span className="mode-indicator dirty-mode">
                                        <EditOutlined style={{ marginRight: 4 }} />
                                        有未保存修改 (Ctrl+S 保存)
                                    </span>
                                ) : (
                                    <span className="mode-indicator clean-mode">
                                        <CheckCircleOutlined style={{ marginRight: 4, color: '#10b981' }} />
                                        就地编辑已同步
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
});

export default SecondaryNotePane;
