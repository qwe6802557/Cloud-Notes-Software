import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Editor, Viewer } from '@bytemd/react';
import { Button, Spin, Tag, Tooltip, message } from 'antd';
import {
    BookOutlined,
    CheckCircleOutlined,
    CloseOutlined,
    EditOutlined,
    EyeOutlined,
    FileTextOutlined,
    LockOutlined,
    PushpinFilled,
    PushpinOutlined,
    SaveOutlined,
    SwapOutlined
} from '@ant-design/icons';
import { getNoteDetail, getRecentNotes, suggestNoteLinks } from '@/api/notes';
import syncManager from '@/utils/storage/syncManager';
import { deleteNoteCache } from '@/utils/storage/localNotesDB';
import { computeInMemoryContentDigest, decryptNoteInMemory, prepareNoteSavePayload } from '@/utils/noteCryptoHelper';
import { hasSessionKey, subscribeVaultLock } from '@/utils/cryptoVault';
import { countTextWords, formatDateTime } from '@/utils/formatters';
import { basePlugins, editorLocale } from '../plugins/editorContextPlugin';
import NoteTabBar from '../NoteTabBar';
import SecondaryNotePicker from './SecondaryNotePicker';
import './index.less';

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
    const [viewMode, setViewMode] = useState('preview');
    const [editContent, setEditContent] = useState('');
    const [saving, setSaving] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const [isVaultLocked, setIsVaultLocked] = useState(false);

    const isDirtyRef = useRef(false);
    isDirtyRef.current = isDirty;
    const savedSnapshotRef = useRef('');
    const fetchSeqRef = useRef(0);
    const searchTimerRef = useRef(null);
    const searchSeqRef = useRef(0);
    const paneContainerRef = useRef(null);

    const [recentNotes, setRecentNotes] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [searching, setSearching] = useState(false);

    const fetchNote = useCallback(async id => {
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

    useEffect(() => {
        if (noteId && typeof onDirtyChange === 'function') {
            onDirtyChange(noteId, isDirty);
        }
    }, [noteId, isDirty, onDirtyChange]);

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

    const fetchRecent = useCallback(async () => {
        try {
            const res = await getRecentNotes({ limit: 6 });
            setRecentNotes(res?.notes || res?.data?.notes || []);
        } catch {
            setRecentNotes([]);
        }
    }, []);

    useEffect(() => {
        if (!noteId) fetchRecent();
    }, [noteId, fetchRecent]);

    useEffect(() => () => {
        if (searchTimerRef.current) {
            clearTimeout(searchTimerRef.current);
        }
    }, []);

    const handleSearchChange = e => {
        const val = e.target.value;
        setSearchQuery(val);

        if (searchTimerRef.current) clearTimeout(searchTimerRef.current);

        if (!val.trim()) {
            setSearchResults([]);
            setSearching(false);
            return;
        }

        const seq = ++searchSeqRef.current;
        setSearching(true);
        searchTimerRef.current = setTimeout(async () => {
            try {
                const res = await suggestNoteLinks(val.trim());
                if (seq !== searchSeqRef.current) return;
                setSearchResults(res?.data?.suggestions || res?.suggestions || []);
            } catch {
                if (seq === searchSeqRef.current) setSearchResults([]);
            } finally {
                if (seq === searchSeqRef.current) setSearching(false);
            }
        }, 260);
    };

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

    useImperativeHandle(ref, () => ({ save: handleSave }), [handleSave]);

    useEffect(() => {
        const handleKeyDown = e => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && viewMode === 'edit' && isDirty) {
                if (!paneContainerRef.current?.contains(document.activeElement)) return;
                e.preventDefault();
                handleSave();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [viewMode, isDirty, handleSave]);

    const handleToggleMode = () => {
        if (viewMode === 'edit') {
            if (isDirty) {
                setNoteData(prev => ({ ...prev, content: editContent }));
            }
            setViewMode('preview');
        } else {
            setViewMode('edit');
        }
    };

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

            <div className="pane-body">
                {loading ? (
                    <div className="pane-loading">
                        <Spin size="default" tip="正在载入参考笔记..." />
                    </div>
                ) : !noteData ? (
                    <SecondaryNotePicker
                        searchQuery={searchQuery}
                        onSearchChange={handleSearchChange}
                        searching={searching}
                        searchResults={searchResults}
                        recentNotes={recentNotes}
                        onSelectNote={onSelectNote}
                    />
                ) : (
                    <div className="pane-content-wrap">
                        {isVaultLocked ? (
                            <div className="pane-vault-locked">
                                <LockOutlined className="vault-lock-icon" />
                                <div className="vault-lock-title">端到端加密笔记已锁定</div>
                                <div className="vault-lock-desc">请先在主编辑区输入保险箱 PIN 解锁后查看或编辑内容</div>
                            </div>
                        ) : viewMode === 'preview' ? (
                            <div className="secondary-preview-scroller">
                                <Viewer value={noteData.content || ''} plugins={basePlugins} />
                            </div>
                        ) : (
                            <div className="secondary-editor-wrapper">
                                <Editor
                                    value={editContent}
                                    plugins={basePlugins}
                                    onChange={val => {
                                        setEditContent(val);
                                        setIsDirty(val !== savedSnapshotRef.current);
                                    }}
                                    mode="split"
                                    locale={editorLocale}
                                />
                            </div>
                        )}

                        <div className="pane-status-bar">
                            <div className="status-left">
                                <span className="word-count">
                                    字数: <strong>{countTextWords(viewMode === 'preview' ? (noteData.content || '') : editContent)}</strong>
                                </span>
                                {noteData.updatedAt && (
                                    <span className="update-time">更新于: {formatDateTime(noteData.updatedAt)}</span>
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
