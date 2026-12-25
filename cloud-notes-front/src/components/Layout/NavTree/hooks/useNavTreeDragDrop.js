import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { createNote } from '@/api/notes';
import {
    cloneTreeData,
    computeTreeDropResult,
    extractNodeFromTree,
    isDescendantNode
} from '../utils/treeUtils';

/**
 * NavTree 内部树拖拽排序/跨级移动与外部 .md/.txt 拖拽批量导入 Hook
 */
export function useNavTreeDragDrop({
    selectedNotebook,
    notebooks,
    treeData,
    setTreeData,
    expandedKeys,
    setExpandedKeys,
    executeMoveNode,
    loadNotebookTree,
    setSelectedNote
}) {
    const [draggingKey, setDraggingKey] = useState(null);
    const [isOverRootDropZone, setIsOverRootDropZone] = useState(false);
    const [hoveredDropNodeKey, setHoveredDropNodeKey] = useState(null);
    const [isExternalDragOver, setIsExternalDragOver] = useState(false);

    const draggingNodeRef = useRef(null);
    const dragHoverTimerRef = useRef(null);
    const externalDragCounterRef = useRef(0);

    useEffect(() => () => {
        if (dragHoverTimerRef.current) {
            clearTimeout(dragHoverTimerRef.current);
            dragHoverTimerRef.current = null;
        }
    }, []);

    const handleDragStart = useCallback(({ node }) => {
        setDraggingKey(node.key);
        draggingNodeRef.current = node;
    }, []);

    const handleDragEnd = useCallback(() => {
        setDraggingKey(null);
        draggingNodeRef.current = null;
        setIsOverRootDropZone(false);
        if (dragHoverTimerRef.current) {
            clearTimeout(dragHoverTimerRef.current);
            dragHoverTimerRef.current = null;
        }
    }, []);

    const handleDragEnter = useCallback(({ node }) => {
        if (dragHoverTimerRef.current) {
            clearTimeout(dragHoverTimerRef.current);
            dragHoverTimerRef.current = null;
        }
        if (node.isFolder && !expandedKeys.includes(node.key)) {
            dragHoverTimerRef.current = setTimeout(() => {
                setExpandedKeys(prev => (prev.includes(node.key) ? prev : [...prev, node.key]));
            }, 600);
        }
    }, [expandedKeys, setExpandedKeys]);

    const handleDragLeave = useCallback(() => {
        if (dragHoverTimerRef.current) {
            clearTimeout(dragHoverTimerRef.current);
            dragHoverTimerRef.current = null;
        }
    }, []);

    const handleAllowDrop = useCallback(({ dragNode: dNode, dropNode, dropPosition }) => {
        const drag = dNode || draggingNodeRef.current;
        if (!drag || !dropNode) return true;
        if (drag.key === dropNode.key) return false;
        if (!dropNode.isFolder && dropPosition === 0) return false;
        if (drag.isFolder && isDescendantNode(treeData, drag.key, dropNode.key)) return false;
        return true;
    }, [treeData]);

    const handleDrop = useCallback(async info => {
        if (dragHoverTimerRef.current) {
            clearTimeout(dragHoverTimerRef.current);
            dragHoverTimerRef.current = null;
        }

        const { dragNode, node: dropNode, dropPosition: infoDropPosition, dropToGap } = info;
        if (!dragNode || !dropNode || dragNode.key === dropNode.key) return;

        if (dragNode.isFolder && isDescendantNode(treeData, dragNode.key, dropNode.key)) {
            message.warning('不能将目录移动到自身的子目录中');
            return;
        }

        const dropPos = dropNode.pos.split('-');
        const dropPosition = infoDropPosition - Number(dropPos[dropPos.length - 1]);
        const result = computeTreeDropResult(treeData, {
            dragKey: dragNode.key,
            dropNode,
            dropToGap,
            dropPosition
        });
        if (!result) return;

        setTreeData(result.nextTree);
        if (result.targetParentId) {
            setExpandedKeys(prev => (prev.includes(result.targetParentId) ? prev : [...prev, result.targetParentId]));
        }

        await executeMoveNode(dragNode.key, result.targetParentId, result.orderedSiblingIds);
    }, [treeData, setTreeData, setExpandedKeys, executeMoveNode]);

    const handleRootDropZoneDragOver = useCallback(e => {
        if (!draggingNodeRef.current || !draggingNodeRef.current.parentId) return;
        e.preventDefault();
        setIsOverRootDropZone(true);
    }, []);

    const handleRootDropZoneDragLeave = useCallback(() => {
        setIsOverRootDropZone(false);
    }, []);

    const handleRootDropZoneDrop = useCallback(async e => {
        e.preventDefault();
        e.stopPropagation();
        setIsOverRootDropZone(false);
        const node = draggingNodeRef.current;
        if (!node || !node.parentId) return;

        const data = cloneTreeData(treeData);
        const dragObj = extractNodeFromTree(data, node.key);
        if (dragObj) {
            dragObj.parentId = null;
            data.push(dragObj);
            setTreeData(data);
            await executeMoveNode(node.key, null, data.map(n => n.key));
        }
    }, [treeData, setTreeData, executeMoveNode]);

    const importExternalFiles = useCallback(async (fileList, targetParentId = null) => {
        const files = Array.from(fileList || []).filter(Boolean);
        if (files.length === 0) return;

        const validNoteFiles = files.filter(f => {
            const ext = (f.name || '').split('.').pop().toLowerCase();
            return ['md', 'markdown', 'txt'].includes(ext);
        });

        if (validNoteFiles.length === 0) {
            message.info('目录树仅支持直接导入 .md / .txt 文本笔记文件');
            return;
        }

        const activeNotebook = selectedNotebook || (notebooks.length > 0 ? (notebooks[0].id || notebooks[0]._id) : null);
        if (!activeNotebook) {
            message.warning('请先创建或选择笔记本');
            return;
        }

        const hideLoading = message.loading(`正在批量导入 ${validNoteFiles.length} 篇笔记...`, 0);
        let createdCount = 0;
        let lastCreatedNote = null;

        try {
            for (const file of validNoteFiles) {
                const title = file.name.replace(/\.(md|markdown|txt)$/i, '') || '无标题笔记';
                let content = '';
                try {
                    content = await file.text();
                } catch {
                    content = '';
                }

                const res = await createNote({
                    title,
                    content,
                    notebookId: activeNotebook,
                    type: 'note',
                    parentId: targetParentId && targetParentId !== 'root' ? targetParentId : null
                });

                const createdNote = res?.note || res?.data?.note || res?.data;
                if (createdNote) {
                    lastCreatedNote = createdNote;
                    createdCount += 1;
                }
            }

            message.success(`成功导入 ${createdCount} 篇笔记`);
            await loadNotebookTree(activeNotebook);

            const noteId = lastCreatedNote?.id || lastCreatedNote?._id;
            if (noteId && setSelectedNote) {
                setSelectedNote(noteId);
            }
        } catch (err) {
            message.error(`导入失败: ${err?.message || '网络异常'}`);
        } finally {
            hideLoading();
        }
    }, [selectedNotebook, notebooks, loadNotebookTree, setSelectedNote]);

    const handleContainerDragEnter = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            externalDragCounterRef.current += 1;
            setIsExternalDragOver(true);
        }
    }, []);

    const handleContainerDragOver = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        }
    }, []);

    const handleContainerDragLeave = useCallback(e => {
        if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            externalDragCounterRef.current = Math.max(0, externalDragCounterRef.current - 1);
            if (externalDragCounterRef.current === 0) {
                setIsExternalDragOver(false);
            }
        }
    }, []);

    const handleContainerDrop = useCallback(async e => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        externalDragCounterRef.current = 0;
        setIsExternalDragOver(false);
        setHoveredDropNodeKey(null);
        await importExternalFiles(e.dataTransfer.files, null);
    }, [importExternalFiles]);

    const handleNodeExternalDrop = useCallback(async (files, targetParentId) => {
        // 节点释放后同步归零外层容器拖拽计数，避免后续拖入离开状态错乱
        externalDragCounterRef.current = 0;
        setHoveredDropNodeKey(null);
        setIsExternalDragOver(false);
        await importExternalFiles(files, targetParentId);
    }, [importExternalFiles]);

    return {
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
    };
}
