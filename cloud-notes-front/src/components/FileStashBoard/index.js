import React, { useEffect, useMemo, useState } from 'react';
import { Empty, Progress } from 'antd';
import { CloudUploadOutlined, VerticalAlignBottomOutlined } from '@ant-design/icons';
import ContextMenu from '@/components/ContextMenu';
import { getMemoId, isMemoVisualImage, mergeQuickMemoDelta } from '@/utils/quickMemoHelper';
import FilePreviewPanel from './FilePreviewPanel';
import QuickMemoCard from './QuickMemoCard';
import QuickMemoComposer from './QuickMemoComposer';
import ConvertToNoteModal from './ConvertToNoteModal';
import FolderExplorerView from './FolderExplorerView';
import StashControlHeader from './StashControlHeader';
import { copyMemoTextWithToast } from './utils/memoFileMeta';
import { useQuickMemoSync } from './hooks/useQuickMemoSync';
import { useQuickMemoUpload } from './hooks/useQuickMemoUpload';
import { useQuickMemoActions } from './hooks/useQuickMemoActions';
import './index.less';

export default function FileStashBoard({
    active = true,
    activeNotebookId = null,
    focusTrigger = 0,
    onNoteCreated,
    onOpenNote
}) {
    const [storageFilter, setStorageFilter] = useState('all');
    const [kindFilter, setKindFilter] = useState('all');
    const [viewMode, setViewMode] = useState('timeline');
    const [currentPath, setCurrentPath] = useState('');
    const [composerStorageType, setComposerStorageType] = useState('temp');

    const [previewItem, setPreviewItem] = useState(null);
    const [renderedPreviewItem, setRenderedPreviewItem] = useState(null);
    const [isFullScreen, setIsFullScreen] = useState(false);
    const [convertTarget, setConvertTarget] = useState(null);

    useEffect(() => {
        if (previewItem) {
            setRenderedPreviewItem(previewItem);
            return undefined;
        }
        setIsFullScreen(false);
        const timer = setTimeout(() => setRenderedPreviewItem(null), 320);
        return () => clearTimeout(timer);
    }, [previewItem]);

    const {
        items,
        setItems,
        counts,
        quota,
        clockOffsetMs,
        loading,
        hasNewBelow,
        setHasNewBelow,
        feedScrollRef,
        isNearBottom,
        scrollToBottom,
        fetchFullList
    } = useQuickMemoSync({ active, setPreviewItem });

    const {
        composerText,
        setComposerText,
        pendingAttachments,
        sending,
        uploading,
        uploadPercent,
        uploadingFileName,
        uploadCompletedCount,
        uploadTotalCount,
        isDragOver,
        fileInputRef,
        folderInputRef,
        composerInputRef,
        stageAttachments,
        convertLongTextToAttachment,
        handleRemoveAttachment,
        handleClearAttachments,
        handleSend,
        handleContainerDragEnter,
        handleContainerDragOver,
        handleContainerDragLeave,
        handleContainerDrop,
        handleFileInputChange,
        handleFolderInputChange
    } = useQuickMemoUpload({
        active,
        focusTrigger,
        viewMode,
        currentPath,
        composerStorageType,
        setItems,
        scrollToBottom,
        fetchFullList
    });

    const {
        contextMenu,
        setContextMenu,
        contextMenuItems,
        handleItemExpired,
        handleTogglePreview,
        handleDownloadItem,
        handleOpenSafeLink,
        handlePromoteItem,
        handleExtendItem,
        handleDeleteItem,
        handleDownloadFolder,
        handlePromoteFolder,
        handleDeleteFolder,
        handleItemContextMenu
    } = useQuickMemoActions({
        setItems,
        setPreviewItem,
        setConvertTarget,
        fetchFullList
    });

    const handleStorageFilterChange = val => {
        setStorageFilter(val);
        if (val === 'temp' || val === 'permanent') {
            setComposerStorageType(val);
        }
        setCurrentPath('');
    };

    const filteredItems = useMemo(() => {
        return items.filter(item => {
            if (storageFilter !== 'all' && item.storageType !== storageFilter) return false;
            if (kindFilter === 'text_link') {
                return !item.attachment && (item.kind === 'text' || item.kind === 'link');
            }
            if (kindFilter === 'image') return isMemoVisualImage(item);
            if (kindFilter === 'file') return Boolean(item.attachment) && !isMemoVisualImage(item);
            return true;
        });
    }, [items, storageFilter, kindFilter]);

    const folderItems = useMemo(() => {
        return items.filter(item => {
            if (!item.attachment) return false;
            if (storageFilter !== 'all' && item.storageType !== storageFilter) return false;
            return true;
        });
    }, [items, storageFilter]);

    const activePreviewItem = previewItem || renderedPreviewItem;
    const previewItemId = previewItem ? getMemoId(previewItem) : null;

    return (
        <div
            className="file-stash-board"
            onDragEnter={handleContainerDragEnter}
            onDragOver={handleContainerDragOver}
            onDragLeave={handleContainerDragLeave}
            onDrop={handleContainerDrop}
        >
            <div className={`stash-main-pane ${previewItem ? 'with-preview' : ''}`}>
                <input
                    type="file"
                    ref={fileInputRef}
                    style={{ display: 'none' }}
                    multiple
                    onChange={handleFileInputChange}
                />
                <input
                    type="file"
                    ref={folderInputRef}
                    style={{ display: 'none' }}
                    webkitdirectory=""
                    directory=""
                    multiple
                    onChange={handleFolderInputChange}
                />

                {isDragOver && (
                    <div className="memo-drop-overlay">
                        <div className="drop-overlay-card">
                            <div className="drop-overlay-icon">
                                <CloudUploadOutlined />
                            </div>
                            <div className="drop-overlay-title">释放以发送至随心记</div>
                            <div className="drop-overlay-sub">
                                支持多文件、图片与完整文件夹 · 当前模式：
                                <span className={composerStorageType === 'temp' ? 'is-temp' : 'is-perm'}>
                                    {composerStorageType === 'temp' ? '临时 (20分钟)' : '永久保留'}
                                </span>
                            </div>
                        </div>
                    </div>
                )}

                <StashControlHeader
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                    storageFilter={storageFilter}
                    onStorageFilterChange={handleStorageFilterChange}
                    kindFilter={kindFilter}
                    onKindFilterChange={setKindFilter}
                    counts={counts}
                    quota={quota}
                    loading={loading}
                    onRefresh={() => fetchFullList({ scrollBottom: viewMode === 'timeline' })}
                />

                {uploading && (
                    <div className="upload-progress-card">
                        <div className="progress-info-col">
                            <div className="progress-status-row">
                                <span className="status-label">
                                    正在传输：{uploadCompletedCount} / {uploadTotalCount} 个文件
                                </span>
                                <span className="status-percent">{uploadPercent}%</span>
                            </div>
                            <span className="progress-filename" title={uploadingFileName}>
                                {uploadingFileName}
                            </span>
                        </div>
                        <Progress percent={uploadPercent} size="small" status="active" />
                    </div>
                )}

                <div
                    ref={feedScrollRef}
                    className="memo-feed-scroll"
                    onScroll={() => {
                        if (hasNewBelow && isNearBottom()) {
                            setHasNewBelow(false);
                        }
                    }}
                >
                    {loading && items.length === 0 ? (
                        <div className="memo-skeleton-list" aria-busy="true">
                            {[1, 2, 3].map(n => (
                                <div key={n} className="memo-skeleton-card">
                                    <div className="skeleton-line short" />
                                    <div className="skeleton-line long" />
                                    <div className="skeleton-line medium" />
                                </div>
                            ))}
                        </div>
                    ) : viewMode === 'folder' ? (
                        <FolderExplorerView
                            items={folderItems}
                            currentPath={currentPath}
                            onPathChange={setCurrentPath}
                            previewFileId={previewItemId}
                            clockOffsetMs={clockOffsetMs}
                            onExpired={handleItemExpired}
                            onPreview={handleTogglePreview}
                            onDownload={handleDownloadItem}
                            onCopyLink={copyMemoTextWithToast}
                            onPromoteItem={handlePromoteItem}
                            onConvertToNote={setConvertTarget}
                            onDeleteItem={handleDeleteItem}
                            onDownloadFolder={handleDownloadFolder}
                            onPromoteFolder={handlePromoteFolder}
                            onDeleteFolder={handleDeleteFolder}
                        />
                    ) : filteredItems.length === 0 ? (
                        <div className="stash-empty-wrapper">
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={
                                    <span className="empty-desc-text">
                                        暂无匹配的随心记内容，可在下方输入文字/链接、Ctrl+V 粘贴截图或拖拽文件发送
                                    </span>
                                }
                            />
                        </div>
                    ) : (
                        <div className="memo-timeline-list">
                            {filteredItems.map(item => (
                                <QuickMemoCard
                                    key={getMemoId(item)}
                                    item={item}
                                    isPreviewing={previewItemId === getMemoId(item)}
                                    clockOffsetMs={clockOffsetMs}
                                    onExpired={handleItemExpired}
                                    onPreview={handleTogglePreview}
                                    onDownload={handleDownloadItem}
                                    onCopyText={val => copyMemoTextWithToast(val, '内容已复制')}
                                    onCopyLink={copyMemoTextWithToast}
                                    onOpenLink={handleOpenSafeLink}
                                    onExtend={handleExtendItem}
                                    onPromote={handlePromoteItem}
                                    onConvertToNote={setConvertTarget}
                                    onOpenNote={noteId => onOpenNote?.(noteId)}
                                    onDelete={handleDeleteItem}
                                    onOpenFolder={folderName => {
                                        setViewMode('folder');
                                        setCurrentPath(folderName);
                                    }}
                                    onContextMenu={handleItemContextMenu}
                                />
                            ))}
                        </div>
                    )}
                </div>

                {hasNewBelow && viewMode === 'timeline' && (
                    <button
                        type="button"
                        className="scroll-bottom-pill"
                        onClick={() => scrollToBottom('smooth')}
                    >
                        <VerticalAlignBottomOutlined />
                        <span>有新随心记到达</span>
                    </button>
                )}

                <QuickMemoComposer
                    storageType={composerStorageType}
                    onStorageTypeChange={setComposerStorageType}
                    text={composerText}
                    onTextChange={setComposerText}
                    pendingAttachments={pendingAttachments}
                    onRemoveAttachment={handleRemoveAttachment}
                    onClearAttachments={handleClearAttachments}
                    onSend={handleSend}
                    onPickFiles={() => fileInputRef.current?.click()}
                    onPickFolder={() => folderInputRef.current?.click()}
                    onPasteFiles={files => stageAttachments(files, { fromClipboard: true })}
                    onConvertLongTextToFile={convertLongTextToAttachment}
                    uploading={uploading}
                    sending={sending}
                    inputRef={composerInputRef}
                />
            </div>

            <div className={`stash-preview-drawer ${previewItem ? 'is-open' : ''} ${isFullScreen ? 'is-fullscreen' : ''}`}>
                {activePreviewItem && (
                    <FilePreviewPanel
                        file={activePreviewItem}
                        onClose={() => {
                            setIsFullScreen(false);
                            setPreviewItem(null);
                        }}
                        isFullScreen={isFullScreen}
                        onToggleFullScreen={() => setIsFullScreen(prev => !prev)}
                        onPromote={handlePromoteItem}
                        onConvertToNote={setConvertTarget}
                        clockOffsetMs={clockOffsetMs}
                    />
                )}
            </div>

            <ContextMenu
                open={contextMenu.open}
                x={contextMenu.x}
                y={contextMenu.y}
                onClose={() => setContextMenu(prev => ({ ...prev, open: false }))}
                items={contextMenuItems}
            />

            <ConvertToNoteModal
                open={Boolean(convertTarget)}
                memo={convertTarget}
                defaultNotebookId={activeNotebookId}
                onClose={() => setConvertTarget(null)}
                onConverted={(res, opts) => {
                    const updatedMemo = res?.memo;
                    const createdNote = res?.note;
                    const noteId = createdNote?._id || createdNote?.id || updatedMemo?.convertedNoteId;
                    const targetNbId = createdNote?.notebookId?._id || createdNote?.notebookId;

                    if (updatedMemo) {
                        setItems(prev => mergeQuickMemoDelta(prev, { items: [updatedMemo] }));
                    }
                    onNoteCreated?.(noteId, targetNbId);
                    if (opts?.openAfterSave && noteId) {
                        onOpenNote?.(noteId, targetNbId);
                    }
                }}
            />
        </div>
    );
}
