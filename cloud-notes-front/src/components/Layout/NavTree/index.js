import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { Empty, Modal, Tree } from 'antd';
import {
    DownloadOutlined,
    FileMarkdownOutlined,
    FolderAddOutlined,
    FolderOutlined,
    LeftOutlined,
    RightOutlined
} from '@ant-design/icons';
import NavTreeHeader from './NavTreeHeader';
import NavTreeNodeRow from './components/NavTreeNodeRow';
import NavTreeFlatList from './components/NavTreeFlatList';
import NavTreeDialogs from './components/NavTreeDialogs';
import { useNavTreeData } from './hooks/useNavTreeData';
import { useNavTreeOperations } from './hooks/useNavTreeOperations';
import { useNavTreeDragDrop } from './hooks/useNavTreeDragDrop';
import './index.less';

const NavTree = forwardRef(({
    collapsed,
    setCollapsed,
    selectedNotebook,
    setSelectedNotebook,
    selectedNote,
    setSelectedNote,
    canChangeSelection,
    savedNote,
    syncVersion,
    onViewChange
}, ref) => {
    const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, node: null });
    const [modal, contextHolder] = Modal.useModal();

    const {
        notebooks,
        sortedNotebooks,
        viewType,
        setViewType,
        treeData,
        setTreeData,
        displayedTreeData,
        flatListNotes,
        expandedKeys,
        setExpandedKeys,
        autoExpandParent,
        setAutoExpandParent,
        searchTerm,
        setSearchTerm,
        searchLoading,
        loading,
        treeScrollContainerRef,
        cardStateMapRef,
        loadNotebooks,
        onLoadData,
        loadNotebookTree,
        refreshNotebookTree,
        loadSystemListView
    } = useNavTreeData({
        selectedNotebook,
        setSelectedNotebook,
        selectedNote,
        savedNote,
        syncVersion
    });

    const {
        dialogState,
        setDialogState,
        dialogSubmitting,
        moveFolderTree,
        decryptModalVisible,
        setDecryptModalVisible,
        decryptTargetNotebook,
        decryptInputPin,
        setDecryptInputPin,
        decryptLoading,
        decryptError,
        setDecryptError,
        executeMoveNode,
        triggerCreate,
        triggerRename,
        triggerMove,
        handleToggleEncrypt,
        handleToggleNotebookEncrypt,
        handleConfirmDecryptNotebook,
        handleDelete,
        handleToggleStar,
        handleRestore,
        handlePermanentDelete,
        handleEmptyTrash,
        handleExportCurrentNotebook,
        handleDialogSubmit
    } = useNavTreeOperations({
        modal,
        notebooks,
        selectedNotebook,
        setSelectedNotebook,
        selectedNote,
        setSelectedNote,
        viewType,
        setViewType,
        flatListNotes,
        setTreeData,
        setExpandedKeys,
        loadNotebooks,
        loadNotebookTree,
        refreshNotebookTree,
        loadSystemListView,
        setContextMenu
    });

    const {
        draggingKey,
        draggingNodeRef,
        isOverRootDropZone,
        hoveredDropNodeKey,
        setHoveredDropNodeKey,
        isExternalDragOver,
        handleDragStart,
        handleDragEnd,
        handleDragEnter,
        handleDragLeave,
        handleAllowDrop,
        handleDrop,
        handleRootDropZoneDragOver,
        handleRootDropZoneDragLeave,
        handleRootDropZoneDrop,
        handleContainerDragEnter,
        handleContainerDragOver,
        handleContainerDragLeave,
        handleContainerDrop,
        handleNodeExternalDrop
    } = useNavTreeDragDrop({
        selectedNotebook,
        notebooks,
        treeData,
        setTreeData,
        expandedKeys,
        setExpandedKeys,
        executeMoveNode,
        loadNotebookTree,
        setSelectedNote
    });

    useImperativeHandle(ref, () => ({
        triggerCreateNote: () => triggerCreate('createNote', null)
    }), [triggerCreate]);

    useEffect(() => {
        if (!contextMenu.visible) return undefined;
        const handleClickOutside = () => setContextMenu(prev => ({ ...prev, visible: false }));
        window.addEventListener('click', handleClickOutside);
        return () => window.removeEventListener('click', handleClickOutside);
    }, [contextMenu.visible]);

    const handleExpand = useCallback(expanded => {
        setExpandedKeys(expanded);
        setAutoExpandParent(false);
    }, [setAutoExpandParent, setExpandedKeys]);

    const handleSelect = useCallback(async (keys, info) => {
        if (!keys || keys.length === 0) return;
        const targetKey = keys[0];
        const node = info.node;

        if (node.isFolder) {
            setAutoExpandParent(false);
            if (expandedKeys.includes(targetKey)) {
                setExpandedKeys(prev => prev.filter(k => k !== targetKey));
            } else {
                setExpandedKeys(prev => [...prev, targetKey]);
                if (node.children === undefined) {
                    await onLoadData(node);
                }
            }
            return;
        }

        if (canChangeSelection) {
            const canLeave = await canChangeSelection();
            if (!canLeave) return;
        }
        if (node?.title) {
            window.dispatchEvent(new CustomEvent('cloud-note-title-updated', {
                detail: { id: targetKey, title: node.title }
            }));
        }
        // 已前置完成脏态离开确认，透传 skipConfirm 防止上层弹出二次重复确认框
        setSelectedNote(targetKey, { skipConfirm: true });
        onViewChange?.('notes');
    }, [canChangeSelection, expandedKeys, onLoadData, onViewChange, setAutoExpandParent, setExpandedKeys, setSelectedNote]);

    const handleSelectFlatNote = useCallback(async noteId => {
        if (canChangeSelection) {
            const canLeave = await canChangeSelection();
            if (!canLeave) return;
        }
        setSelectedNote(noteId, { skipConfirm: true });
    }, [canChangeSelection, setSelectedNote]);

    const handleViewTypeChange = useCallback(async key => {
        if (canChangeSelection) {
            const canLeave = await canChangeSelection();
            if (!canLeave) return;
        }

        if (treeScrollContainerRef.current) {
            if (!cardStateMapRef.current[viewType]) {
                cardStateMapRef.current[viewType] = {};
            }
            cardStateMapRef.current[viewType].scrollTop = treeScrollContainerRef.current.scrollTop;
            if (viewType === 'all') {
                cardStateMapRef.current.all.expandedKeys = expandedKeys;
                cardStateMapRef.current.all.treeData = treeData;
            }
        }

        setViewType(key);
        onViewChange?.(key === 'stash' ? 'stash' : key === 'graph' ? 'graph' : 'notes');

        requestAnimationFrame(() => {
            if (treeScrollContainerRef.current && cardStateMapRef.current[key]?.scrollTop !== undefined) {
                treeScrollContainerRef.current.scrollTop = cardStateMapRef.current[key].scrollTop;
            }
        });
    }, [canChangeSelection, cardStateMapRef, expandedKeys, onViewChange, setViewType, treeData, treeScrollContainerRef, viewType]);

    const globalCreateMenu = useMemo(() => ({
        items: [
            {
                key: 'new-note',
                icon: <FileMarkdownOutlined />,
                label: '新建 Markdown 笔记',
                onClick: () => triggerCreate('createNote', null)
            },
            {
                key: 'new-folder',
                icon: <FolderAddOutlined />,
                label: '新建顶级目录',
                onClick: () => triggerCreate('createFolder', null)
            },
            { type: 'divider' },
            {
                key: 'new-notebook',
                icon: <FolderOutlined />,
                label: '新建笔记本',
                onClick: () => triggerCreate('createNotebook', null)
            },
            {
                key: 'export-notebook',
                icon: <DownloadOutlined />,
                label: '导出当前笔记本 (ZIP)',
                onClick: handleExportCurrentNotebook
            }
        ]
    }), [handleExportCurrentNotebook, triggerCreate]);

    const renderTreeNodeTitle = useCallback(nodeData => (
        <NavTreeNodeRow
            nodeData={nodeData}
            isSelected={!nodeData.isFolder && selectedNote === nodeData.key}
            isExpanded={expandedKeys.includes(nodeData.key)}
            isExternalDropTarget={hoveredDropNodeKey === nodeData.key}
            onHoverDropNode={key => {
                if (hoveredDropNodeKey !== key) setHoveredDropNodeKey(key);
            }}
            onLeaveDropNode={key => {
                if (hoveredDropNodeKey === key) setHoveredDropNodeKey(null);
            }}
            onExternalDrop={handleNodeExternalDrop}
            onContextMenu={setContextMenu}
            onCreateChild={triggerCreate}
            onToggleStar={handleToggleStar}
            onRename={triggerRename}
            onMove={triggerMove}
            onToggleEncrypt={handleToggleEncrypt}
            onDelete={handleDelete}
        />
    ), [
        expandedKeys,
        handleDelete,
        handleNodeExternalDrop,
        handleToggleEncrypt,
        handleToggleStar,
        hoveredDropNodeKey,
        selectedNote,
        setHoveredDropNodeKey,
        triggerCreate,
        triggerMove,
        triggerRename
    ]);

    return (
        <div className={`nav-tree-sidebar ${collapsed ? 'is-collapsed' : ''}`}>
            {contextHolder}

            <div
                className="collapse-trigger"
                onClick={() => setCollapsed(!collapsed)}
                title={collapsed ? '展开导航' : '收起导航'}
            >
                {collapsed ? <RightOutlined /> : <LeftOutlined />}
            </div>

            {!collapsed && (
                <div className="nav-tree-content">
                    <NavTreeHeader
                        sortedNotebooks={sortedNotebooks}
                        notebooks={notebooks}
                        selectedNotebook={selectedNotebook}
                        onSelectNotebook={setSelectedNotebook}
                        onToggleNotebookEncrypt={handleToggleNotebookEncrypt}
                        globalCreateMenu={globalCreateMenu}
                        searchTerm={searchTerm}
                        onSearchChange={setSearchTerm}
                        viewType={viewType}
                        onViewTypeChange={handleViewTypeChange}
                    />

                    <div
                        className={`tree-scroll-container ${isExternalDragOver ? 'is-external-drag-over' : ''}`}
                        ref={treeScrollContainerRef}
                        onDragEnter={handleContainerDragEnter}
                        onDragOver={handleContainerDragOver}
                        onDragLeave={handleContainerDragLeave}
                        onDrop={handleContainerDrop}
                    >
                        {isExternalDragOver && (
                            <div className="external-drag-hint-banner">
                                <FileMarkdownOutlined style={{ marginRight: 6 }} />
                                释放以导入为 Markdown 笔记
                            </div>
                        )}
                        {viewType === 'all' ? (
                            displayedTreeData.length > 0 ? (
                                <>
                                    <Tree
                                        draggable={!searchTerm.trim()}
                                        allowDrop={handleAllowDrop}
                                        onDragStart={handleDragStart}
                                        onDragEnd={handleDragEnd}
                                        onDragEnter={handleDragEnter}
                                        onDragLeave={handleDragLeave}
                                        onDrop={handleDrop}
                                        loadData={searchTerm.trim() ? undefined : onLoadData}
                                        treeData={displayedTreeData}
                                        showIcon={false}
                                        blockNode
                                        expandedKeys={expandedKeys}
                                        autoExpandParent={autoExpandParent}
                                        onExpand={handleExpand}
                                        onSelect={handleSelect}
                                        selectedKeys={selectedNote ? [selectedNote] : []}
                                        titleRender={renderTreeNodeTitle}
                                        className="custom-nav-tree"
                                    />
                                    {draggingKey && draggingNodeRef.current?.parentId && (
                                        <div
                                            className={`tree-root-dropzone ${isOverRootDropZone ? 'is-drag-over' : ''}`}
                                            onDragOver={handleRootDropZoneDragOver}
                                            onDragLeave={handleRootDropZoneDragLeave}
                                            onDrop={handleRootDropZoneDrop}
                                        >
                                            <span className="dropzone-text">
                                                {isOverRootDropZone ? '松开移至顶级根目录' : '拖拽到此处移出至根目录'}
                                            </span>
                                        </div>
                                    )}
                                </>
                            ) : (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={loading || searchLoading ? '加载中...' : (searchTerm.trim() ? '未找到相关笔记或目录' : '暂无笔记或目录')}
                                    className="tree-empty"
                                />
                            )
                        ) : (
                            <NavTreeFlatList
                                viewType={viewType}
                                flatListNotes={flatListNotes}
                                selectedNote={selectedNote}
                                loading={loading}
                                onSelectNote={handleSelectFlatNote}
                                onToggleStar={handleToggleStar}
                                onRestore={handleRestore}
                                onPermanentDelete={handlePermanentDelete}
                                onEmptyTrash={handleEmptyTrash}
                            />
                        )}
                    </div>
                </div>
            )}

            <NavTreeDialogs
                contextMenu={contextMenu}
                onCloseContextMenu={() => setContextMenu(prev => ({ ...prev, visible: false }))}
                onCreate={triggerCreate}
                onToggleStar={handleToggleStar}
                onRename={triggerRename}
                onMove={triggerMove}
                onDelete={handleDelete}
                dialogState={dialogState}
                setDialogState={setDialogState}
                dialogSubmitting={dialogSubmitting}
                moveFolderTree={moveFolderTree}
                onDialogSubmit={handleDialogSubmit}
                decryptModalVisible={decryptModalVisible}
                decryptTargetNotebook={decryptTargetNotebook}
                decryptInputPin={decryptInputPin}
                setDecryptInputPin={setDecryptInputPin}
                decryptLoading={decryptLoading}
                decryptError={decryptError}
                setDecryptError={setDecryptError}
                onCloseDecryptModal={() => {
                    setDecryptModalVisible(false);
                    setDecryptInputPin('');
                    setDecryptError('');
                }}
                onConfirmDecryptNotebook={handleConfirmDecryptNotebook}
            />
        </div>
    );
});

export default NavTree;
