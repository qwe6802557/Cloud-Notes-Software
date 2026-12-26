import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Editor, Viewer } from '@bytemd/react';
import { Alert, Button, Empty, Modal, Spin, message } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';

import 'bytemd/dist/index.css';
import 'highlight.js/styles/github.css';
import 'katex/dist/katex.css';
import './index.less';

import { createNote } from '@/api/notes';
import { getEditorPreferences, setEditorPreferences } from '@/utils/preferences';
import { useNoteTabs } from '@/hooks/useNoteTabs';
import syncManager from '@/utils/storage/syncManager';

import VersionHistoryModal from './VersionHistoryModal';
import SelectionCopyBubble from './SelectionCopyBubble';
import AIFullNoteModal from './AIFullNoteModal';
import EditorContextMenu from './EditorContextMenu';
import DropzoneOverlay from './DropzoneOverlay';
import RightCompanionPanel from './RightCompanionPanel';
import LinkSuggestPopup from './LinkSuggestPopup';
import SlashCommandPopup from './SlashCommandPopup';
import GhostLink from './GhostLink';
import BacklinksPanel from './BacklinksPanel';
import WikiLinkHoverCard from './WikiLinkHoverCard';
import SecondaryNotePane from './SecondaryNotePane';
import NoteTabBar from './NoteTabBar';
import EditorStatusMetrics, { ReadingTimeStat } from './EditorStatusMetrics';
import ConflictResolveModal from './ConflictResolveModal';
import VaultUnlockCard from './VaultUnlockCard';
import NoteToPptModal from './NoteToPptModal';
import FactCheckDiffModal from './FactCheckDiffModal';
import NotePodcastPlayerBar from './NotePodcastPlayerBar';
import PublishToBlogModal from './PublishToBlogModal';
import DispatchErjCodeModal from './DispatchErjCodeModal';

import { basePlugins, createEditorContextPlugin, editorLocale } from './plugins/editorContextPlugin';
import { calculateContentAnalytics } from './utils/editorContentUtils';
import EditorToolbar from './components/EditorToolbar';
import ZenOverlayControls from './components/ZenOverlayControls';
import EditorSaveStatus from './components/EditorSaveStatus';
import ImageGalleryPreview, { buildPreviewGalleryFromTarget } from './components/ImageGalleryPreview';
import { useNoteLifecycleSync } from './hooks/useNoteLifecycleSync';
import { useEditorFileDropAndUpload } from './hooks/useEditorFileDropAndUpload';
import { useEditorExportAndCopy } from './hooks/useEditorExportAndCopy';
import { useWikiLinkNavigation } from './hooks/useWikiLinkNavigation';
import { useEditorShortcutsAndZen } from './hooks/useEditorShortcutsAndZen';
import { useEditorContextMenuActions } from './hooks/useEditorContextMenuActions';
import { useByteMDPortals } from './hooks/useByteMDPortals';
import { useEditorHeavyTools } from './hooks/useEditorHeavyTools';

const NoteEditor = ({
    selectedNote,
    selectedNotebook,
    selectedNotebookName = '',
    onSelectNote,
    onSave,
    onDirtyChange,
    onSaveStateChange,
    onCreateNote,
    zenMode = false,
    onToggleZenMode,
    activeView = 'notes',
    onNoteTitleChange
}) => {
    const [mode, setMode] = useState(() => getEditorPreferences().defaultMode || 'split');
    const [fontFamily, setFontFamily] = useState(() => getEditorPreferences().fontFamily || 'lxgw');
    const [fontSize, setFontSize] = useState(() => getEditorPreferences().fontSize || 'medium');
    const [historyModalVisible, setHistoryModalVisible] = useState(false);
    const [aiModalVisible, setAiModalVisible] = useState(false);
    const [aiModalAction, setAiModalAction] = useState('full_summary');
    const [typographyOpen, setTypographyOpen] = useState(false);
    const [companionOpen, setCompanionOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1360 : true));
    const [companionTab, setCompanionTab] = useState('rag');
    const [ghostLinkEnabled, setGhostLinkEnabled] = useState(true);
    const [showFormatToolbar, setShowFormatToolbar] = useState(false);
    const [conflictModalNoteId, setConflictModalNoteId] = useState(null);
    const [imagePreview, setImagePreview] = useState({ visible: false, current: 0, images: [] });

    const editorContextRef = useRef(null);
    const editorContainerRef = useRef(null);
    const closingNoteIdRef = useRef(null);
    const secondaryPaneRef = useRef(null);

    const openCompanionTab = useCallback(tabKey => {
        setCompanionTab(tabKey);
        setCompanionOpen(true);
    }, []);

    const {
        primaryTabs,
        primaryActiveId,
        secondaryTabs,
        secondaryActiveId,
        activePane,
        setActivePane,
        isSplitViewOpen: splitActive,
        setIsSplitViewOpen: setSplitActive,
        splitPaneRatio,
        setSplitPaneRatio,
        openTab,
        closeTab,
        closeOtherTabs,
        closeTabsToRight,
        makeTabPermanent,
        togglePinTab,
        setTabDirty,
        openInOppositePane,
        moveTabCrossPane,
        swapPanes,
        reorderTabs,
        updateTabTitle,
        remapTabId,
        removeDeletedTab
    } = useNoteTabs({ onActiveNoteChange: onSelectNote });

    const removeDeletedTabRef = useRef(removeDeletedTab);
    removeDeletedTabRef.current = removeDeletedTab;

    const primaryTabsRef = useRef(primaryTabs);
    useEffect(() => {
        primaryTabsRef.current = primaryTabs;
    }, [primaryTabs]);

    const secondaryNoteId = secondaryActiveId;
    const secondaryPinned = Boolean(secondaryTabs.find(t => t.id === secondaryActiveId)?.isPinned);
    const setSecondaryNoteId = useCallback(id => {
        if (id) openTab(id, { pane: 'secondary', forcePermanent: true });
    }, [openTab]);

    const {
        noteTitle,
        content,
        loading,
        saving,
        autoSaving,
        isDirty,
        setIsDirty,
        lastSavedAt,
        saveError,
        isVaultLocked,
        sessionUnlocked,
        activeNoteConflict,
        contentRef,
        handleSaveRef,
        noteContentCacheRef,
        syncContentState,
        syncContentFromEditor,
        replacePlaceholderToken,
        insertTextAtCursor,
        handleChange,
        handleSave,
        handleRollbackSuccess,
        handleLockVault,
        handleUnlockVaultSuccess
    } = useNoteLifecycleSync({
        selectedNote,
        activeView,
        onSave,
        onDirtyChange,
        onSaveStateChange,
        onNoteTitleChange,
        editorContextRef,
        primaryTabsRef,
        updateTabTitle,
        remapTabId,
        removeDeletedTabRef,
        setConflictModalNoteId
    });

    // 同步选中的笔记到主栏标签页（避免关闭动画期间重复打开）
    useEffect(() => {
        if (closingNoteIdRef.current === selectedNote) return;
        if (selectedNote && selectedNote !== primaryActiveId) {
            const cached = noteContentCacheRef.current.get(selectedNote);
            openTab(selectedNote, { title: cached?.title || undefined, pane: 'primary' });
        }
    }, [selectedNote, primaryActiveId, openTab, noteContentCacheRef]);

    useEffect(() => {
        if (selectedNote !== closingNoteIdRef.current) {
            closingNoteIdRef.current = null;
        }
    }, [selectedNote]);

    useEffect(() => {
        if (selectedNote) {
            setTabDirty(selectedNote, isDirty, 'primary');
        }
    }, [selectedNote, isDirty, setTabDirty]);

    const handleTabCloseRequest = useCallback((tabId, pane = 'primary') => {
        const tabs = pane === 'primary' ? primaryTabs : secondaryTabs;
        const targetTab = tabs.find(t => t.id === tabId);
        if (!targetTab) return;

        closingNoteIdRef.current = tabId;

        if (targetTab.isDirty) {
            Modal.confirm({
                title: '关闭未保存标签页？',
                content: `笔记《${targetTab.title || '无标题笔记'}》有未保存的修改，关闭后将丢失这些更改。是否保存后再关闭？`,
                okText: '保存并关闭',
                cancelText: '放弃修改',
                okType: 'primary',
                centered: true,
                onOk: async () => {
                    if (pane === 'primary' && tabId === selectedNote) {
                        await handleSaveRef.current?.();
                    } else if (pane === 'secondary' && tabId === secondaryActiveId) {
                        await secondaryPaneRef.current?.save?.();
                    }
                    closeTab(tabId, pane, true);
                },
                onCancel: async () => {
                    await syncManager.cancelNotePendingSync(tabId);
                    if (pane === 'primary' && tabId === selectedNote) {
                        noteContentCacheRef.current.delete(tabId);
                        setIsDirty(false);
                    }
                    closeTab(tabId, pane, true);
                }
            });
        } else {
            closeTab(tabId, pane, true);
        }
    }, [primaryTabs, secondaryTabs, selectedNote, secondaryActiveId, closeTab, handleSaveRef, noteContentCacheRef, setIsDirty]);

    const {
        isNarrowViewport,
        isDraggingSplitter,
        splitWrapperRef,
        handleSplitterMouseDown,
        handleSplitterDoubleClick
    } = useEditorShortcutsAndZen({
        selectedNote,
        mode,
        setMode,
        setFontFamily,
        setFontSize,
        zenMode,
        onToggleZenMode,
        companionTab,
        setCompanionTab,
        setCompanionOpen,
        setTypographyOpen,
        setAiModalAction,
        setAiModalVisible,
        activePane,
        primaryActiveId,
        secondaryActiveId,
        primaryTabs,
        secondaryTabs,
        openTab,
        handleTabCloseRequest,
        setSplitActive,
        setSplitPaneRatio,
        editorContextRef,
        contentRef,
        handleSaveRef
    });

    const {
        uploadingImage,
        isEditorDragOver,
        imageInputRef,
        handleInsertImageClick,
        handleInsertImageChange,
        handleSmartDroppedFiles,
        handleEditorDragEnter,
        handleEditorDragOver,
        handleEditorDragLeave,
        handleEditorDrop
    } = useEditorFileDropAndUpload({
        selectedNote,
        insertTextAtCursor,
        replacePlaceholderToken
    });

    const resolvedNotebookId = selectedNotebook?._id || selectedNotebook?.id || (typeof selectedNotebook === 'string' ? selectedNotebook : null);
    const resolvedNotebookName = selectedNotebookName || selectedNotebook?.name || '';

    const {
        handleExportMarkdown,
        handleExportHtml,
        handleExportPdf,
        handleExportLongImage,
        handleExportZip,
        handleCopyAll,
        handleShareClick
    } = useEditorExportAndCopy({
        selectedNote,
        noteTitle,
        notebookName: resolvedNotebookName,
        content
    });

    const {
        handleCreateWikiLinkNote,
        handleOpenSplitNote,
        weaveBacklinksToDocument,
        handleInsertAIContent
    } = useWikiLinkNavigation({
        selectedNotebook,
        onSelectNote,
        secondaryPinned,
        setSecondaryNoteId,
        setSplitActive,
        editorContextRef,
        contentRef,
        syncContentFromEditor,
        syncContentState
    });

    const {
        editorContextMenu,
        handleEditorContextMenu,
        handleCloseEditorContextMenu,
        handleEditorCut,
        handleEditorCopy,
        handleEditorPaste,
        handleEditorUndo,
        handleEditorRedo,
        handleEditorSelectAll,
        handleEditorFormat,
        handleEditorInsertTimestamp,
        handleEditorInsertDivider,
        handleEditorAIAction,
        handleEditorCopyImageUrl,
        handleEditorPreviewImage
    } = useEditorContextMenuActions({
        selectedNote,
        editorContextRef,
        syncContentFromEditor,
        insertTextAtCursor,
        setAiModalAction,
        setAiModalVisible,
        setImagePreview
    });

    const { statusAnchorEl, readingTimeAnchorEl, backlinksAnchorEl } = useByteMDPortals({
        editorContainerRef,
        mode,
        selectedNote,
        loading
    });

    const handleTypographyChange = useCallback((key, value) => {
        if (key === 'fontFamily') setFontFamily(value);
        else if (key === 'fontSize') setFontSize(value);
        setEditorPreferences({ [key]: value });
        window.dispatchEvent(new CustomEvent('editor-preferences-changed', { detail: { [key]: value } }));
    }, []);

    const handleSwapPanes = useCallback(() => {
        if (!secondaryActiveId && !primaryActiveId) {
            message.warning('尚未打开任何笔记，无法对调');
            return;
        }
        swapPanes();
        message.success('已对调主副分栏工作区');
    }, [swapPanes, secondaryActiveId, primaryActiveId]);

    const handlePreviewContainerClick = useCallback(event => {
        const gallery = buildPreviewGalleryFromTarget(event.target);
        if (!gallery) return;
        event.preventDefault();
        event.stopPropagation();
        setImagePreview(gallery);
    }, []);

    const handleNavigateCompanionNote = useCallback(targetId => {
        if (openTab) openTab(targetId);
        else onSelectNote?.(targetId);
    }, [openTab, onSelectNote]);

    const handleOpenAIAction = useCallback(key => {
        setAiModalAction(key);
        setAiModalVisible(true);
    }, []);

    const isCurrentNoteEncrypted = Boolean(
        isVaultLocked || noteContentCacheRef.current?.get(selectedNote)?.isEncrypted
    );

    const heavyTools = useEditorHeavyTools({
        selectedNote,
        noteTitle,
        content,
        isEncrypted: isCurrentNoteEncrypted,
        onReplaceFullContent: handleChange
    });

    const contentAnalytics = useMemo(() => calculateContentAnalytics(content), [content]);

    const saveStatusText = useMemo(() => {
        if (saveError) return saveError;
        if (saving) return '正在保存...';
        if (autoSaving) return '正在自动保存...';
        if (isDirty) return '有未保存更改';
        if (uploadingImage) return '图片上传中...';
        return '';
    }, [autoSaving, isDirty, saveError, saving, uploadingImage]);

    const savedTimeText = useMemo(() => {
        return lastSavedAt ? '已保存于 ' + lastSavedAt.toLocaleTimeString() : '';
    }, [lastSavedAt]);

    const editorPlugins = useMemo(
        () => [...basePlugins, createEditorContextPlugin(editorContextRef, handleSmartDroppedFiles)],
        [handleSmartDroppedFiles]
    );

    const toolbarNode = (
        <EditorToolbar
            mode={mode}
            onChangeMode={setMode}
            splitActive={splitActive}
            onToggleSplit={() => setSplitActive(prev => !prev)}
            zenMode={zenMode}
            onToggleZenMode={onToggleZenMode}
            sessionUnlocked={sessionUnlocked}
            onLockVault={handleLockVault}
            onOpenConflict={setConflictModalNoteId}
            selectedNote={selectedNote}
            content={content}
            isDirty={isDirty}
            saving={saving}
            loading={loading}
            uploadingImage={uploadingImage}
            onSave={() => handleSave()}
            typographyOpen={typographyOpen}
            onTypographyOpenChange={setTypographyOpen}
            fontFamily={fontFamily}
            fontSize={fontSize}
            onTypographyChange={handleTypographyChange}
            onOpenHistory={() => setHistoryModalVisible(true)}
            companionOpen={companionOpen}
            onToggleCompanion={() => setCompanionOpen(prev => !prev)}
            ghostLinkEnabled={ghostLinkEnabled}
            onToggleGhostLink={() => setGhostLinkEnabled(prev => !prev)}
            showFormatToolbar={showFormatToolbar}
            onToggleFormatToolbar={() => setShowFormatToolbar(prev => !prev)}
            onInsertImageClick={handleInsertImageClick}
            onCopyAll={handleCopyAll}
            onExportPdf={handleExportPdf}
            onExportLongImage={handleExportLongImage}
            onExportZip={handleExportZip}
            onExportMarkdown={handleExportMarkdown}
            onExportHtml={handleExportHtml}
            onShareClick={handleShareClick}
            onOpenAIAction={handleOpenAIAction}
            onTriggerHeavyTool={heavyTools.handleTriggerHeavyTool}
        />
    );

    const saveStatusNode = (
        <EditorSaveStatus
            saveStatusText={saveStatusText}
            savedTimeText={savedTimeText}
            saveError={saveError}
            selectedNote={selectedNote}
            saving={saving}
            autoSaving={autoSaving}
            uploadingImage={uploadingImage}
            onRetrySave={() => handleSave().catch(() => {})}
        />
    );

    const backlinksNode = (
        <BacklinksPanel
            noteId={selectedNote}
            noteTitle={noteTitle}
            content={content}
            onNavigateNote={onSelectNote}
            onOpenLocalGraph={() => openCompanionTab('graph')}
            onInsertText={insertTextAtCursor}
            onWeaveBacklink={item => weaveBacklinksToDocument([item])}
            onWeaveAllBacklinks={items => weaveBacklinksToDocument(items)}
            onOpenSplitNote={handleOpenSplitNote}
            isPinned={false}
            onTogglePin={() => openCompanionTab('backlinks')}
        />
    );

    const companionIsOverlay = splitActive || isNarrowViewport;

    if ((!selectedNote && !loading) || primaryTabs.length === 0) {
        return (
            <div className={`note-editor ${zenMode ? 'is-zen-mode' : ''}`}>
                {toolbarNode}
                <div className="editor-empty-body">
                    <div className="empty-state">
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="请选择或创建一个笔记开始写作">
                            <Button type="primary" onClick={onCreateNote}>新建笔记</Button>
                        </Empty>
                    </div>
                    <RightCompanionPanel
                        open={companionOpen}
                        activeTab={companionTab}
                        onTabChange={setCompanionTab}
                        onClose={() => setCompanionOpen(false)}
                        isOverlay={isNarrowViewport}
                        noteId={selectedNote}
                        noteTitle={noteTitle}
                        notebookId={resolvedNotebookId}
                        notebookName={resolvedNotebookName}
                        content={content}
                        editorContextRef={editorContextRef}
                        onNavigateNote={handleNavigateCompanionNote}
                    />
                </div>
            </div>
        );
    }

    return (
        <div className={`note-editor ${zenMode ? 'is-zen-mode' : ''} ${zenMode ? `is-zen-${mode}` : ''}`}>
            {zenMode && (
                <ZenOverlayControls
                    mode={mode}
                    onChangeMode={setMode}
                    onExitZen={() => onToggleZenMode?.(false)}
                />
            )}
            <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp"
                multiple
                hidden
                onChange={handleInsertImageChange}
            />

            <div
                className={`editor-content ${splitActive ? 'is-split-active' : ''} ${isDraggingSplitter ? 'is-resizing' : ''}`}
                ref={editorContainerRef}
            >
                <div className="split-workspace-wrapper" ref={splitWrapperRef}>
                    <div
                        className="split-pane primary-split-pane"
                        style={{ width: splitActive ? `${splitPaneRatio}%` : '100%' }}
                    >
                        {!zenMode && (
                            <NoteTabBar
                                tabs={primaryTabs}
                                activeTabId={primaryActiveId || selectedNote}
                                pane="primary"
                                isSplitViewOpen={splitActive}
                                onToggleSplitView={() => setSplitActive(prev => !prev)}
                                onSelectTab={id => {
                                    setActivePane('primary');
                                    openTab(id, { pane: 'primary' });
                                }}
                                onCloseTab={id => handleTabCloseRequest(id, 'primary')}
                                onCloseOtherTabs={id => closeOtherTabs(id, 'primary')}
                                onCloseTabsToRight={id => closeTabsToRight(id, 'primary')}
                                onTogglePinTab={id => togglePinTab(id, 'primary')}
                                onMakeTabPermanent={id => makeTabPermanent(id, 'primary')}
                                onOpenInOppositePane={id => openInOppositePane(id, 'primary')}
                                onReorderTabs={(src, tgt) => reorderTabs(src, tgt, 'primary')}
                                onCrossPaneDrop={moveTabCrossPane}
                                onCreateTab={onCreateNote}
                            />
                        )}
                        {zenMode ? (
                            <div className="zen-top-reveal-group">
                                <div className="zen-hover-trigger" />
                                <div className="zen-toolbar-container">{toolbarNode}</div>
                            </div>
                        ) : (
                            toolbarNode
                        )}
                        {activeNoteConflict && (
                            <Alert
                                type="warning"
                                showIcon
                                icon={<ExclamationCircleOutlined />}
                                className="editor-conflict-banner"
                                message={
                                    <span>
                                        版本冲突待裁决：云端存在更新版本 (v{activeNoteConflict.serverNote?.contentVersion ?? '-'})，本地草稿已安全保留且暂不覆盖云端。
                                    </span>
                                }
                                action={
                                    <Button size="small" type="primary" onClick={() => setConflictModalNoteId(selectedNote)}>
                                        对比裁决
                                    </Button>
                                }
                            />
                        )}
                        <div
                            className="primary-editor-scroll-area"
                            onDragEnter={handleEditorDragEnter}
                            onDragOver={handleEditorDragOver}
                            onDragLeave={handleEditorDragLeave}
                            onDrop={handleEditorDrop}
                            onContextMenu={handleEditorContextMenu}
                        >
                            <DropzoneOverlay visible={isEditorDragOver} />
                            {isVaultLocked && selectedNote ? (
                                <VaultUnlockCard onUnlockSuccess={handleUnlockVaultSuccess} />
                            ) : (
                                <Spin spinning={loading} tip="加载中...">
                                    <div
                                        className={`editor-container editor-container-${mode} font-family-${fontFamily} font-size-${fontSize} ${showFormatToolbar ? 'has-format-toolbar' : 'hide-format-toolbar'}`}
                                        onClick={handlePreviewContainerClick}
                                    >
                                        {mode === 'preview' ? (
                                            <div className="preview-only-wrapper">
                                                <div className="preview-only">
                                                    <Viewer value={content} plugins={basePlugins} />
                                                    {!companionOpen && backlinksNode}
                                                </div>
                                                <div className="bytemd-status preview-status-bar">
                                                    <EditorStatusMetrics
                                                        effectiveWords={contentAnalytics.effectiveWords}
                                                        readingTimeMinutes={contentAnalytics.readingTimeMinutes}
                                                        lines={contentAnalytics.lines}
                                                    />
                                                    <div className="bytemd-status-right">{saveStatusNode}</div>
                                                </div>
                                            </div>
                                        ) : (
                                            <Editor
                                                value={content}
                                                plugins={editorPlugins}
                                                onChange={handleChange}
                                                mode="split"
                                                locale={editorLocale}
                                            />
                                        )}
                                    </div>
                                </Spin>
                            )}
                        </div>
                        <NotePodcastPlayerBar
                            visible={heavyTools.podcastBarOpen}
                            onClose={() => heavyTools.setPodcastBarOpen(false)}
                            noteId={selectedNote}
                            noteTitle={noteTitle}
                            noteContent={content}
                            isEncrypted={isCurrentNoteEncrypted}
                        />
                        <EditorContextMenu
                            open={editorContextMenu.open}
                            x={editorContextMenu.x}
                            y={editorContextMenu.y}
                            onClose={handleCloseEditorContextMenu}
                            selectedText={editorContextMenu.selectedText}
                            targetImg={editorContextMenu.targetImg}
                            onCut={handleEditorCut}
                            onCopy={handleEditorCopy}
                            onPaste={handleEditorPaste}
                            onUndo={handleEditorUndo}
                            onRedo={handleEditorRedo}
                            onSelectAll={handleEditorSelectAll}
                            onFormat={handleEditorFormat}
                            onInsertTimestamp={handleEditorInsertTimestamp}
                            onInsertDivider={handleEditorInsertDivider}
                            onAIAction={handleEditorAIAction}
                            onCopyImageUrl={handleEditorCopyImageUrl}
                            onPreviewImage={handleEditorPreviewImage}
                        />
                    </div>

                    {splitActive && (
                        <>
                            <div
                                className={`split-resizer ${isDraggingSplitter ? 'is-active' : ''}`}
                                onMouseDown={handleSplitterMouseDown}
                                onDoubleClick={handleSplitterDoubleClick}
                                title="拖拽调整分屏宽度，双击复位至 50:50"
                            >
                                <div className="split-resizer-line" />
                                <div className="split-resizer-handle">
                                    <span className="dot" />
                                    <span className="dot" />
                                    <span className="dot" />
                                </div>
                            </div>

                            <div className="split-pane secondary-split-pane" style={{ width: `${100 - splitPaneRatio}%` }}>
                                <SecondaryNotePane
                                    ref={secondaryPaneRef}
                                    noteId={secondaryNoteId}
                                    tabs={secondaryTabs}
                                    activeTabId={secondaryActiveId}
                                    onSelectTab={id => {
                                        setActivePane('secondary');
                                        openTab(id, { pane: 'secondary' });
                                    }}
                                    onCloseTab={id => handleTabCloseRequest(id, 'secondary')}
                                    onCloseOtherTabs={id => closeOtherTabs(id, 'secondary')}
                                    onCloseTabsToRight={id => closeTabsToRight(id, 'secondary')}
                                    onTogglePin={id => togglePinTab(id || secondaryActiveId, 'secondary')}
                                    onMakeTabPermanent={id => makeTabPermanent(id, 'secondary')}
                                    onOpenInOppositePane={id => openInOppositePane(id, 'secondary')}
                                    onReorderTabs={(src, tgt) => reorderTabs(src, tgt, 'secondary')}
                                    onCrossPaneDrop={moveTabCrossPane}
                                    onCreateTab={() => {
                                        createNote({
                                            title: '副屏参考笔记',
                                            content: '',
                                            notebookId: resolvedNotebookId || undefined,
                                            type: 'note'
                                        }).then(res => {
                                            const newId = res?.note?._id || res?.data?.note?._id || res?._id;
                                            if (newId) openTab(newId, { pane: 'secondary', forcePermanent: true });
                                        }).catch(() => {
                                            message.error('创建副屏笔记失败');
                                        });
                                    }}
                                    isPinned={secondaryPinned}
                                    onSwap={handleSwapPanes}
                                    onClose={() => setSplitActive(false)}
                                    onSelectNote={setSecondaryNoteId}
                                    selectedNotebook={selectedNotebook}
                                    onDirtyChange={(tabId, dirty) => setTabDirty(tabId, dirty, 'secondary')}
                                    onOpenConflict={setConflictModalNoteId}
                                />
                            </div>
                        </>
                    )}
                </div>

                {!zenMode && (
                    <RightCompanionPanel
                        open={companionOpen}
                        activeTab={companionTab}
                        onTabChange={setCompanionTab}
                        onClose={() => setCompanionOpen(false)}
                        isOverlay={companionIsOverlay}
                        noteId={selectedNote}
                        noteTitle={noteTitle}
                        notebookId={resolvedNotebookId}
                        notebookName={resolvedNotebookName}
                        content={content}
                        editorContextRef={editorContextRef}
                        onNavigateNote={handleNavigateCompanionNote}
                        onInsertText={insertTextAtCursor}
                        onWeaveBacklink={item => weaveBacklinksToDocument([item])}
                        onWeaveAllBacklinks={items => weaveBacklinksToDocument(items)}
                        onOpenSplitNote={handleOpenSplitNote}
                    />
                )}

                <SelectionCopyBubble containerRef={editorContainerRef} editorContextRef={editorContextRef} />
                <LinkSuggestPopup containerRef={editorContainerRef} editorContextRef={editorContextRef} />
                <SlashCommandPopup
                    containerRef={editorContainerRef}
                    editorContextRef={editorContextRef}
                    noteTitle={noteTitle}
                    onTriggerHeavyTool={heavyTools.handleTriggerHeavyTool}
                />
                <GhostLink
                    containerRef={editorContainerRef}
                    editorContextRef={editorContextRef}
                    noteTitle={noteTitle}
                    noteId={selectedNote}
                    enabled={ghostLinkEnabled}
                />
            </div>

            {readingTimeAnchorEl && createPortal(
                <ReadingTimeStat minutes={contentAnalytics.readingTimeMinutes} />,
                readingTimeAnchorEl
            )}
            {statusAnchorEl && createPortal(saveStatusNode, statusAnchorEl)}
            {backlinksAnchorEl && !companionOpen && createPortal(backlinksNode, backlinksAnchorEl)}

            <VersionHistoryModal
                visible={historyModalVisible}
                onClose={() => setHistoryModalVisible(false)}
                noteId={selectedNote}
                currentNoteTitle={noteTitle}
                currentContent={content}
                onRollbackSuccess={handleRollbackSuccess}
            />

            <AIFullNoteModal
                open={aiModalVisible}
                onClose={() => setAiModalVisible(false)}
                action={aiModalAction}
                noteTitle={noteTitle}
                noteContent={content}
                onInsertContent={handleInsertAIContent}
            />

            <ImageGalleryPreview imagePreview={imagePreview} setImagePreview={setImagePreview} />

            <WikiLinkHoverCard
                onSelectNote={onSelectNote}
                onCreateNote={handleCreateWikiLinkNote}
                onOpenSplitNote={handleOpenSplitNote}
            />

            <ConflictResolveModal
                open={Boolean(conflictModalNoteId)}
                noteId={conflictModalNoteId}
                onClose={() => setConflictModalNoteId(null)}
            />

            <NoteToPptModal
                open={heavyTools.pptModalOpen}
                onClose={() => heavyTools.setPptModalOpen(false)}
                noteId={selectedNote}
                noteTitle={noteTitle}
                noteContent={content}
                isEncrypted={isCurrentNoteEncrypted}
                onInsertCardToTop={heavyTools.handleInsertPptCardToTop}
            />

            <FactCheckDiffModal
                open={heavyTools.factCheckModalOpen}
                onClose={() => heavyTools.setFactCheckModalOpen(false)}
                noteId={selectedNote}
                noteTitle={noteTitle}
                noteContent={content}
                isEncrypted={isCurrentNoteEncrypted}
                onApplyMergedContent={heavyTools.handleApplyFactCheckContent}
            />

            <PublishToBlogModal
                open={heavyTools.blogModalOpen}
                onClose={() => heavyTools.setBlogModalOpen(false)}
                noteId={selectedNote}
                noteTitle={noteTitle}
            />

            <DispatchErjCodeModal
                open={heavyTools.erjCodeModalOpen}
                onClose={() => heavyTools.setErjCodeModalOpen(false)}
                noteId={selectedNote}
                noteTitle={noteTitle}
                notebookName={resolvedNotebookName}
            />
        </div>
    );
};

export default NoteEditor;
