import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Layout, Modal, message } from 'antd';
import PrimaryIconRail from '../PrimaryIconRail';
import NavTree from '../NavTree';
import NoteEditor from '../Editor';
import DesktopTitleBar from '../DesktopTitleBar';
import syncManager from '@/utils/storage/syncManager';
import { updateNote, createNote } from '@/api/notes';
import { isDesktopMirrorSupported, runLocalMirrorSync } from '@/utils/mirrorSyncClient';
import { getUserInfo, logout } from '@/api/user';
import {
    clearAuth,
    getOwnerUserId,
    getScopedStorageKey,
    getToken,
    getUser,
    getUserId,
    setUser
} from '@/utils/auth';
import { clearAccountSession, ensureCurrentSessionOwnership } from '@/utils/sessionCleanup';
import { navigateToLogin } from '@/utils/env';
import { dismissActiveTooltips } from '@/utils/uiOverlayHelper';
import './index.less';

const DesktopUpdateModal = lazy(() => import('../DesktopUpdateModal'));
const SettingsModal = lazy(() => import('@/components/SettingsModal'));
const AIModelConsoleModal = lazy(() => import('@/components/AIModelConsoleModal'));
const FileStashBoard = lazy(() => import('@/components/FileStashBoard'));
const KnowledgeGraph = lazy(() => import('@/components/KnowledgeGraph'));
const CommandPalette = lazy(() => import('@/components/CommandPalette'));

const LAST_NOTE_KEY = 'cloud_notes_last_active_note_id';
const LAST_NOTEBOOK_KEY = 'cloud_notes_last_active_notebook_id';

const MainLayout = () => {
    const navTreeRef = useRef(null);
    const mountedUserIdRef = useRef(getUserId(getUser()));
    const [collapsed, setCollapsed] = useState(false);
    const [selectedNotebook, setSelectedNotebook] = useState(() => {
        return localStorage.getItem(getScopedStorageKey(LAST_NOTEBOOK_KEY)) || null;
    });
    const [selectedNote, setSelectedNote] = useState(() => {
        return localStorage.getItem(getScopedStorageKey(LAST_NOTE_KEY)) || null;
    });
    const [editorDirty, setEditorDirty] = useState(false);
    const [activeNoteTitle, setActiveNoteTitle] = useState('');
    const [editorSaving, setEditorSaving] = useState(false);
    const [savedNote, setSavedNote] = useState(null);
    const [syncVersion, setSyncVersion] = useState(0);
    const [zenMode, setZenMode] = useState(false);
    const [activeView, setActiveView] = useState('notes'); // 'notes' | 'stash' | 'graph'
    const [stashMounted, setStashMounted] = useState(false);
    const [graphMounted, setGraphMounted] = useState(false);
    const [memoFocusTick, setMemoFocusTick] = useState(0);
    const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [modelConsoleOpen, setModelConsoleOpen] = useState(false);
    const [currentUser, setCurrentUser] = useState(() => getUser());
    const [modal, contextHolder] = Modal.useModal();
    const [appInfo, setAppInfo] = useState(null);
    const [updateInfo, setUpdateInfo] = useState(null);
    const [updateModalOpen, setUpdateModalOpen] = useState(false);
    const [downloadProgress, setDownloadProgress] = useState({ percent: 0, speed: 0, transferred: 0, total: 0 });
    const [downloadStatus, setDownloadStatus] = useState('idle');
    const [updateError, setUpdateError] = useState('');

    useEffect(() => {
        ensureCurrentSessionOwnership();

        const handleStorageSync = e => {
            if (e.key !== 'token' && e.key !== 'cloud_notes_owner_user_id') {
                return;
            }
            if (!getToken()) {
                clearAuth({ preserveOwner: true });
                navigateToLogin();
                return;
            }
            const nextOwnerId = getOwnerUserId();
            if (mountedUserIdRef.current && nextOwnerId && nextOwnerId !== mountedUserIdRef.current) {
                window.location.reload();
            }
        };

        window.addEventListener('storage', handleStorageSync);
        return () => window.removeEventListener('storage', handleStorageSync);
    }, []);

    // 同步后端最新用户角色与资料，确保权限变更或修改资料后实时同步至主轨与管理员入口
    useEffect(() => {
        let mounted = true;
        getUserInfo().then(res => {
            if (!mounted || !res?.user) return;
            setUser(res.user);
            setCurrentUser(res.user);
        }).catch(() => {});

        const handleUserChanged = e => {
            const nextUser = e?.detail || getUser();
            if (nextUser) {
                setCurrentUser(nextUser);
            }
        };
        window.addEventListener('user-info-changed', handleUserChanged);
        return () => {
            mounted = false;
            window.removeEventListener('user-info-changed', handleUserChanged);
        };
    }, []);

    useEffect(() => {
        if (!window.electronAPI?.appInfo?.get) return;
        window.electronAPI.appInfo.get().then(info => {
            if (info) setAppInfo(info);
        }).catch(() => {});
    }, []);

    useEffect(() => {
        if (activeView === 'stash') setStashMounted(true);
        if (activeView === 'graph') setGraphMounted(true);
        dismissActiveTooltips();
    }, [activeView]);

    // 打开任意顶层 Modal 时兜底清理背景残留 Tooltip，彻底防止高层级提示气泡穿透弹窗
    useEffect(() => {
        if (settingsOpen || modelConsoleOpen || commandPaletteOpen || updateModalOpen) {
            dismissActiveTooltips();
        }
    }, [settingsOpen, modelConsoleOpen, commandPaletteOpen, updateModalOpen]);

    // 离线 local_ 临时笔记首次上云重映射为真实 ID 时，同步切换选中笔记与历史指针
    useEffect(() => {
        return syncManager.subscribeNoteEvents(event => {
            if (event.type !== 'remapped' || !event.tempId || !event.realId) return;
            setSelectedNote(prev => {
                if (prev === event.tempId) {
                    localStorage.setItem(getScopedStorageKey(LAST_NOTE_KEY), event.realId);
                    return event.realId;
                }
                return prev;
            });
            setSyncVersion(v => v + 1);
        });
    }, []);

    // 桌面端启用自动镜像时，云端同步完成后防抖触发增量本地镜像
    useEffect(() => {
        if (!isDesktopMirrorSupported()) return undefined;
        let timer = null;
        const unsubscribe = syncManager.subscribeNoteEvents(event => {
            if (event.type !== 'synced' && event.type !== 'resolved') return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(async () => {
                try {
                    const cfg = await window.electronAPI.mirror.getConfig();
                    if (cfg?.enabled && cfg?.autoSync && cfg?.rootDir) {
                        await runLocalMirrorSync({ fullSync: false });
                    }
                } catch {}
            }, 4000);
        });
        return () => {
            if (timer) clearTimeout(timer);
            unsubscribe();
        };
    }, []);

    const handleSaveNote = useCallback(async (noteId, content, meta = {}) => {
        // 若已经由 syncManager 成功保存并传入 note 实体，或已幂等合并且无额外写入需要，绝不发起二次重复写入
        if (meta?.note) {
            setSavedNote(meta.note);
            return { note: meta.note };
        }
        if (meta?.coalesced) {
            return { coalesced: true };
        }
        const result = await updateNote(noteId, {
            content,
            rawContent: content,
            ...meta
        });
        if (result?.note) {
            setSavedNote(result.note);
        }
        return result;
    }, []);

    const confirmLeaveUnsavedNote = useCallback(async () => {
        if (editorSaving) {
            message.warning('笔记正在保存，请稍后再切换');
            return false;
        }

        if (!editorDirty) {
            return true;
        }

        return modal.confirm({
            title: '离开当前笔记？',
            content: '当前笔记有未保存的修改，离开后这些更改将不会被保存。',
            okText: '离开',
            cancelText: '继续编辑',
            okType: 'danger',
            centered: true
        });
    }, [editorDirty, editorSaving, modal]);

    const handleNotebookChange = useCallback(async notebookId => {
        if (notebookId === selectedNotebook) {
            return true;
        }

        if (!await confirmLeaveUnsavedNote()) {
            return false;
        }

        // 切笔记本时立即清理当前笔记残留防抖定时器（若用户确认放弃未保存改动一并清理未落盘队列）
        if (selectedNote) {
            await syncManager.cancelNotePendingSync(selectedNote, { keepQueue: !editorDirty });
        }

        setSelectedNotebook(notebookId);
        setSelectedNote(null);
        setEditorDirty(false);
        const scopedNotebookKey = getScopedStorageKey(LAST_NOTEBOOK_KEY);
        if (notebookId) {
            localStorage.setItem(scopedNotebookKey, notebookId);
        } else {
            localStorage.removeItem(scopedNotebookKey);
        }
        localStorage.removeItem(getScopedStorageKey(LAST_NOTE_KEY));
        return true;
    }, [confirmLeaveUnsavedNote, selectedNotebook, selectedNote, editorDirty]);

    const handleNoteChange = useCallback(async (noteId, options = {}) => {
        if (noteId === selectedNote) {
            return true;
        }

        if (!options.skipConfirm && editorDirty) {
            if (!await confirmLeaveUnsavedNote()) {
                return false;
            }
            if (selectedNote) {
                await syncManager.cancelNotePendingSync(selectedNote);
            }
        } else if (selectedNote) {
            await syncManager.cancelNotePendingSync(selectedNote, { keepQueue: true });
        }

        setSelectedNote(noteId);
        setEditorDirty(false);
        const scopedNoteKey = getScopedStorageKey(LAST_NOTE_KEY);
        if (noteId) {
            localStorage.setItem(scopedNoteKey, noteId);
        } else {
            localStorage.removeItem(scopedNoteKey);
        }
        return true;
    }, [confirmLeaveUnsavedNote, editorDirty, selectedNote]);

    const handleSaveStateChange = useCallback(status => {
        setEditorSaving(Boolean(status?.saving || status?.autoSaving));
    }, []);

    const handleCreateNote = useCallback(async () => {
        if (navTreeRef.current?.triggerCreateNote) {
            navTreeRef.current.triggerCreateNote();
            return;
        }

        if (!selectedNotebook) {
            message.warning('请先选择笔记本');
            return;
        }

        try {
            const res = await createNote({
                title: '无标题笔记',
                content: '',
                notebookId: selectedNotebook,
                type: 'note'
            });
            const newNoteId = res?.note?._id || res?.data?.note?._id || res?._id;
            if (newNoteId) {
                setSelectedNote(newNoteId);
                setSyncVersion(v => v + 1);
            }
        } catch {
            message.error('创建笔记失败');
        }
    }, [selectedNotebook]);

    const handleSync = useCallback(() => {
        setSyncVersion(version => version + 1);
    }, []);

    const handleLogout = useCallback(async () => {
        if (!await confirmLeaveUnsavedNote()) {
            return;
        }

        try {
            await logout();
        } catch {
            // 本地清理优先，确保即便网络异常也能正常退出
        } finally {
            await clearAccountSession();
            navigateToLogin();
        }
    }, [confirmLeaveUnsavedNote]);

    useEffect(() => {
        const handleKeyDown = e => {
            if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')) {
                e.preventDefault();
                setCommandPaletteOpen(prev => !prev);
            }
        };

        const handleCustomToggle = () => setCommandPaletteOpen(prev => !prev);

        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('toggle-command-palette', handleCustomToggle);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('toggle-command-palette', handleCustomToggle);
        };
    }, []);

    const handleCommandSelectNote = useCallback(noteId => {
        handleNoteChange(noteId);
    }, [handleNoteChange]);

    const handleCommandOpenAI = useCallback(() => {
        window.dispatchEvent(new CustomEvent('open-ai-modal'));
    }, []);

    const handleCommandOpenSettings = useCallback(() => {
        dismissActiveTooltips();
        setSettingsOpen(true);
    }, []);

    const handleOpenCommandPalette = useCallback(() => {
        dismissActiveTooltips();
        setCommandPaletteOpen(true);
    }, []);

    const handleOpenSettings = useCallback(() => {
        dismissActiveTooltips();
        setSettingsOpen(true);
    }, []);

    const handleOpenModelConsole = useCallback(() => {
        dismissActiveTooltips();
        setModelConsoleOpen(true);
    }, []);

    const handleOpenUpdateModal = useCallback(() => {
        dismissActiveTooltips();
        setUpdateModalOpen(true);
    }, []);

    const handleOpenMemo = useCallback(() => {
        setActiveView('stash');
        setStashMounted(true);
        setMemoFocusTick(t => t + 1);
    }, []);

    const handleOpenConvertedNote = useCallback(async (noteId, notebookId) => {
        if (!noteId) return;
        if (notebookId && notebookId !== selectedNotebook) {
            if (!await confirmLeaveUnsavedNote()) {
                return;
            }
            if (selectedNote) {
                await syncManager.cancelNotePendingSync(selectedNote, { keepQueue: !editorDirty });
            }
            setSelectedNotebook(notebookId);
            localStorage.setItem(getScopedStorageKey(LAST_NOTEBOOK_KEY), notebookId);
            setSelectedNote(noteId);
            setEditorDirty(false);
            localStorage.setItem(getScopedStorageKey(LAST_NOTE_KEY), noteId);
            setActiveView('notes');
            return;
        }
        setActiveView('notes');
        await handleNoteChange(noteId);
    }, [confirmLeaveUnsavedNote, editorDirty, handleNoteChange, selectedNote, selectedNotebook]);

    
    // Electron 全局系统托盘热键监听与同步状态联动
    useEffect(() => {
        if (!window.electronAPI?.tray?.onQuickNewNote) return;
        const unsubscribe = window.electronAPI.tray.onQuickNewNote(() => {
            handleCreateNote();
        });
        return () => unsubscribe?.();
    }, [handleCreateNote]);

    useEffect(() => {
        if (!window.electronAPI?.tray?.onOpenCommandPalette) return;
        const unsubscribe = window.electronAPI.tray.onOpenCommandPalette(() => {
            setCommandPaletteOpen(true);
        });
        return () => unsubscribe?.();
    }, []);

    useEffect(() => {
        if (!window.electronAPI?.tray?.onOpenMemo) return;
        const unsubscribe = window.electronAPI.tray.onOpenMemo(() => {
            handleOpenMemo();
        });
        return () => unsubscribe?.();
    }, [handleOpenMemo]);

    useEffect(() => {
        if (!window.electronAPI?.tray?.updateSyncStatus) return;
        const unsubscribe = syncManager.subscribe(snapshot => {
            window.electronAPI.tray.updateSyncStatus({
                status: snapshot?.status || 'synced',
                queuedCount: snapshot?.queuedCount || 0
            });
        });
        return () => unsubscribe?.();
    }, []);

    // 监听 Electron 桌面端自动更新调度器生命周期
    useEffect(() => {
        if (!window.electronAPI?.updater) return;

        const unsubs = [
            window.electronAPI.updater.onUpdateAvailable(info => {
                setUpdateInfo(info);
                setDownloadStatus('idle');
                setUpdateError('');
                if (info?.isManual || info?.forceUpdate) {
                    setUpdateModalOpen(true);
                }
            }),
            window.electronAPI.updater.onUpdateNotAvailable(info => {
                if (info?.isManual) {
                    message.info(`当前已是最新版本 (v${info.currentVersion || appInfo?.version || '1.0.0'})`);
                }
            }),
            window.electronAPI.updater.onDownloadProgress(prog => {
                setDownloadProgress(prog);
                setDownloadStatus('downloading');
            }),
            window.electronAPI.updater.onUpdateDownloaded(() => {
                setDownloadStatus('downloaded');
                setUpdateModalOpen(true);
            }),
            window.electronAPI.updater.onError(err => {
                setDownloadStatus('error');
                setUpdateError(err?.message || '更新处理失败');
                if (err?.isManual) {
                    message.error(err?.message || '检查更新失败');
                }
            })
        ];

        return () => {
            unsubs.forEach(fn => fn?.());
        };
    }, [appInfo?.version]);

    const handleStartDownload = useCallback(async () => {
        try {
            setDownloadStatus('downloading');
            setUpdateError('');
            await window.electronAPI?.updater?.download();
        } catch (err) {
            setDownloadStatus('error');
            setUpdateError(err?.message || '下载启动失败');
        }
    }, []);

    const handleInstallUpdate = useCallback(async () => {
        try {
            const res = await window.electronAPI?.updater?.install();
            if (res?.action === 'revealed') {
                message.success('已为您定位到更新压缩包，请关闭应用后解压覆盖运行');
            }
        } catch (err) {
            message.error(err?.message || '安装更新失败');
        }
    }, []);

    const handleCommandToggleZenMode = useCallback(() => {
        setZenMode(prev => !prev);
    }, []);

    return (
        <>
            {contextHolder}
            <div className="main-layout-container">
                <DesktopTitleBar
                    activeNoteTitle={activeNoteTitle}
                    isDirty={editorDirty}
                    updateInfo={updateInfo}
                    downloadStatus={downloadStatus}
                    downloadProgress={downloadProgress}
                    onOpenUpdateModal={handleOpenUpdateModal}
                />
                <Layout hasSider className={`main-layout ${zenMode ? 'is-zen-mode' : ''}`}>
                {!zenMode && (
                    <PrimaryIconRail
                        activeView={activeView}
                        onViewChange={setActiveView}
                        sidebarCollapsed={collapsed}
                        onToggleSidebar={() => setCollapsed(prev => !prev)}
                        onOpenCommandPalette={handleOpenCommandPalette}
                        onOpenSettings={handleOpenSettings}
                        onOpenModelConsole={handleOpenModelConsole}
                        onSync={handleSync}
                        onLogout={handleLogout}
                        currentUser={currentUser}
                    />
                )}
                {activeView === 'notes' && !zenMode && (
                    <NavTree
                        ref={navTreeRef}
                        collapsed={collapsed}
                        setCollapsed={setCollapsed}
                        selectedNotebook={selectedNotebook}
                        setSelectedNotebook={handleNotebookChange}
                        selectedNote={selectedNote}
                        setSelectedNote={handleNoteChange}
                        canChangeSelection={confirmLeaveUnsavedNote}
                        savedNote={savedNote}
                        syncVersion={syncVersion}
                        activeView={activeView}
                        onViewChange={setActiveView}
                    />
                )}
                <Layout.Content className="main-content">
                    <div
                        className="main-view-pane"
                        style={{
                            display: activeView === 'notes' ? 'flex' : 'none',
                            flex: 1,
                            height: '100%',
                            width: '100%',
                            flexDirection: 'column',
                            minWidth: 0,
                            overflow: 'hidden'
                        }}
                    >
                        <NoteEditor
                            selectedNote={selectedNote}
                            selectedNotebook={selectedNotebook}
                            onSelectNote={handleNoteChange}
                            onSave={handleSaveNote}
                            onDirtyChange={setEditorDirty}
                            onSaveStateChange={handleSaveStateChange}
                            onCreateNote={handleCreateNote}
                            zenMode={zenMode}
                            onToggleZenMode={setZenMode}
                            activeView={activeView}
                            onNoteTitleChange={setActiveNoteTitle}
                        />
                    </div>
                    <div
                        className="main-view-pane"
                        style={{
                            display: activeView === 'stash' ? 'flex' : 'none',
                            flex: 1,
                            height: '100%',
                            width: '100%',
                            flexDirection: 'column',
                            minWidth: 0,
                            overflow: 'hidden'
                        }}
                    >
                        {(activeView === 'stash' || stashMounted) && (
                            <Suspense fallback={null}>
                                <FileStashBoard
                                    active={activeView === 'stash'}
                                    activeNotebookId={selectedNotebook}
                                    focusTrigger={memoFocusTick}
                                    onNoteCreated={() => setSyncVersion(v => v + 1)}
                                    onOpenNote={handleOpenConvertedNote}
                                />
                            </Suspense>
                        )}
                    </div>
                    <div
                        className="main-view-pane"
                        style={{
                            display: activeView === 'graph' ? 'flex' : 'none',
                            flex: 1,
                            height: '100%',
                            width: '100%',
                            flexDirection: 'column',
                            minWidth: 0,
                            overflow: 'hidden'
                        }}
                    >
                        {(activeView === 'graph' || graphMounted) && (
                            <Suspense fallback={null}>
                                <KnowledgeGraph
                                    onSelectNote={noteId => {
                                        setActiveView('notes');
                                        handleNoteChange(noteId);
                                    }}
                                />
                            </Suspense>
                        )}
                    </div>
                </Layout.Content>
            </Layout>
            </div>

            <Suspense fallback={null}>
                {commandPaletteOpen && (
                    <CommandPalette
                        open={commandPaletteOpen}
                        onClose={() => setCommandPaletteOpen(false)}
                        onSelectNote={handleCommandSelectNote}
                        onCreateNote={handleCreateNote}
                        onOpenAI={handleCommandOpenAI}
                        onToggleZenMode={handleCommandToggleZenMode}
                        onOpenSettings={handleCommandOpenSettings}
                        onOpenMemo={handleOpenMemo}
                    />
                )}
                {updateModalOpen && (
                    <DesktopUpdateModal
                        open={updateModalOpen}
                        onClose={() => setUpdateModalOpen(false)}
                        appInfo={appInfo}
                        updateInfo={updateInfo}
                        downloadProgress={downloadProgress}
                        downloadStatus={downloadStatus}
                        errorMessage={updateError}
                        onStartDownload={handleStartDownload}
                        onInstall={handleInstallUpdate}
                    />
                )}
                {settingsOpen && (
                    <SettingsModal
                        open={settingsOpen}
                        onClose={() => setSettingsOpen(false)}
                        onCancel={() => setSettingsOpen(false)}
                    />
                )}
                {currentUser?.role === 'admin' && modelConsoleOpen && (
                    <AIModelConsoleModal
                        open={modelConsoleOpen}
                        onClose={() => setModelConsoleOpen(false)}
                    />
                )}
            </Suspense>
        </>
    );
};

export default MainLayout;
