import { useCallback, useState } from 'react';
import { message } from 'antd';
import {
    createNote,
    createNotebook,
    deleteNote,
    emptyTrash,
    exportNotebookZip,
    getNoteDetail,
    getTargetDestinations,
    moveNoteNode,
    permanentlyDeleteNote,
    restoreNote,
    updateNote,
    updateNoteStarred,
    updateNotebook
} from '@/api/notes';
import { verifyVault } from '@/api/vault';
import { hasSessionKey } from '@/utils/cryptoVault';
import { decryptNoteInMemory, prepareNoteSavePayload } from '@/utils/noteCryptoHelper';
import { deleteNoteCache } from '@/utils/storage/localNotesDB';
import { localSearchEngine } from '@/utils/search/localSearchEngine';
import {
    buildMoveDestinationTree,
    formatTreeData,
    insertNodeToTree,
    removeNodeFromTree,
    updateNodeStarredInTree,
    updateNodeTitleInTree
} from '../utils/treeUtils';

/**
 * NavTree 节点与笔记本业务操作 Hook：新建/重命名/移动/删除/星标/回收站/加密切换/ZIP 导出
 */
export function useNavTreeOperations({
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
}) {
    const [dialogState, setDialogState] = useState({
        open: false,
        type: 'createNote',
        node: null,
        targetParentId: null,
        title: ''
    });
    const [dialogSubmitting, setDialogSubmitting] = useState(false);
    const [moveFolderTree, setMoveFolderTree] = useState([]);

    const [decryptModalVisible, setDecryptModalVisible] = useState(false);
    const [decryptTargetNotebook, setDecryptTargetNotebook] = useState(null);
    const [decryptInputPin, setDecryptInputPin] = useState('');
    const [decryptLoading, setDecryptLoading] = useState(false);
    const [decryptError, setDecryptError] = useState('');

    const executeMoveNode = useCallback(async (nodeKey, targetParentId, targetNotebookIdOrSiblings = selectedNotebook, orderedSiblingIds = []) => {
        let targetNotebookId = selectedNotebook;
        let actualSiblingIds = orderedSiblingIds;
        if (Array.isArray(targetNotebookIdOrSiblings)) {
            actualSiblingIds = targetNotebookIdOrSiblings;
            targetNotebookId = selectedNotebook;
        } else if (targetNotebookIdOrSiblings) {
            targetNotebookId = targetNotebookIdOrSiblings;
        }

        try {
            const res = await moveNoteNode(nodeKey, {
                targetParentId,
                notebookId: targetNotebookId,
                orderedSiblingIds: actualSiblingIds
            });
            const effectiveNbId = res?.targetNotebookId || res?.data?.targetNotebookId || targetNotebookId || selectedNotebook;
            const isCrossNotebook = effectiveNbId && effectiveNbId !== selectedNotebook;

            if (isCrossNotebook) {
                setSelectedNotebook(effectiveNbId);
                if (targetParentId) {
                    setExpandedKeys(prev => Array.from(new Set([...prev, targetParentId])));
                }
                await loadNotebookTree(effectiveNbId, false);
                setSelectedNote(nodeKey);
            } else {
                if (targetParentId) {
                    setExpandedKeys(prev => Array.from(new Set([...prev, targetParentId])));
                }
                await refreshNotebookTree(selectedNotebook, targetParentId);
                setSelectedNote(nodeKey);
            }
        } catch (err) {
            message.error(err?.message || '移动失败');
            await refreshNotebookTree(selectedNotebook);
        }
    }, [selectedNotebook, refreshNotebookTree, setSelectedNotebook, loadNotebookTree, setSelectedNote, setExpandedKeys]);

    const triggerCreate = useCallback((type, parentNode = null) => {
        setContextMenu(prev => ({ ...prev, visible: false }));
        setDialogState({
            open: true,
            type,
            node: parentNode,
            targetParentId: parentNode ? parentNode.key : null,
            title: ''
        });
    }, [setContextMenu]);

    const triggerRename = useCallback(node => {
        setContextMenu(prev => ({ ...prev, visible: false }));
        setDialogState({
            open: true,
            type: 'rename',
            node,
            targetParentId: null,
            title: node.title
        });
    }, [setContextMenu]);

    const triggerMove = useCallback(async node => {
        setContextMenu(prev => ({ ...prev, visible: false }));
        try {
            const res = await getTargetDestinations();
            const destinations = res?.destinations || res?.data?.destinations || [];
            setMoveFolderTree(buildMoveDestinationTree(destinations, node, selectedNotebook));
            setDialogState({
                open: true,
                type: 'move',
                node,
                targetValue: null,
                targetParentId: null,
                targetNotebookId: null,
                title: node.title
            });
        } catch {
            message.error('获取目标位置列表失败');
        }
    }, [selectedNotebook, setContextMenu]);

    const handleToggleEncrypt = useCallback(async nodeData => {
        setContextMenu(prev => ({ ...prev, visible: false }));
        const nextEncrypted = !nodeData.isEncrypted;
        try {
            if (!nodeData.isFolder) {
                if (!hasSessionKey()) {
                    message.warning('请先打开任意私密笔记或解锁安全箱后再切换加密状态');
                    return;
                }
                const detailRes = await getNoteDetail(nodeData.key);
                const noteEntity = detailRes?.note || detailRes;
                if (!noteEntity) {
                    message.error('未能读取笔记内容');
                    return;
                }
                const decrypted = await decryptNoteInMemory(noteEntity);
                if (decrypted.locked || decrypted.decryptError) {
                    message.error('请先解锁安全箱或确认当前密钥可解密该笔记');
                    return;
                }
                const prepared = await prepareNoteSavePayload({
                    title: noteEntity.title,
                    content: decrypted.content,
                    isEncrypted: nextEncrypted
                });
                if (!prepared.ok) {
                    message.warning('请先解锁安全箱');
                    return;
                }
                await updateNote(nodeData.key, {
                    isEncrypted: nextEncrypted,
                    content: prepared.payload.content,
                    encryptedData: prepared.payload.encryptedData
                });
                if (nextEncrypted) {
                    localSearchEngine.removeDocument(nodeData.key);
                }
            } else {
                await updateNote(nodeData.key, { isEncrypted: nextEncrypted });
            }
            message.success(nextEncrypted ? '已将该项设为私密' : '已解除该项私密');
            if (selectedNotebook) loadNotebookTree(selectedNotebook, true);
        } catch {
            message.error('操作私密状态失败');
        }
    }, [loadNotebookTree, selectedNotebook, setContextMenu]);

    const handleToggleNotebookEncrypt = useCallback(async () => {
        const activeNbId = selectedNotebook || (notebooks.length > 0 ? (notebooks[0].id || notebooks[0]._id) : null);
        const activeNb = notebooks.find(n => (n.id || n._id) === activeNbId);
        if (!activeNb) return;

        if (activeNb.isEncrypted) {
            setDecryptTargetNotebook(activeNb);
            setDecryptInputPin('');
            setDecryptError('');
            setDecryptModalVisible(true);
            return;
        }

        try {
            await updateNotebook(activeNbId, { isEncrypted: true });
            message.success('已将当前笔记本设为私密');
            loadNotebooks();
            if (activeNbId) loadNotebookTree(activeNbId, true);
        } catch {
            message.error('设置私密笔记本失败');
        }
    }, [loadNotebookTree, loadNotebooks, notebooks, selectedNotebook]);

    const handleConfirmDecryptNotebook = useCallback(async () => {
        if (!decryptInputPin.trim()) {
            setDecryptError('请输入安全密码');
            return;
        }
        setDecryptLoading(true);
        setDecryptError('');
        try {
            await verifyVault(decryptInputPin.trim());
            const targetId = decryptTargetNotebook.id || decryptTargetNotebook._id;
            await updateNotebook(targetId, { isEncrypted: false });
            message.success('已成功解除当前笔记本私密保护');
            setDecryptModalVisible(false);
            loadNotebooks();
            if (targetId) loadNotebookTree(targetId, true);
        } catch (err) {
            setDecryptError(err.message || '安全密码错误，解除失败');
        } finally {
            setDecryptLoading(false);
        }
    }, [decryptInputPin, decryptTargetNotebook, loadNotebookTree, loadNotebooks]);

    const handleDelete = useCallback(node => {
        setContextMenu(prev => ({ ...prev, visible: false }));
        const isFolder = node.isFolder;
        modal.confirm({
            title: `确认删除${isFolder ? '目录' : '笔记'}？`,
            content: isFolder ? '删除目录将递归把其下所有子目录和笔记移至回收站。' : '删除后可在回收站中找回。',
            okText: '删除',
            cancelText: '取消',
            okType: 'danger',
            centered: true,
            onOk: async () => {
                try {
                    await deleteNote(node.key);
                    message.success('已移至回收站');
                    // 同步关闭已打开的标签页、清理本地快照与离线检索索引
                    deleteNoteCache(node.key).catch(() => {});
                    localSearchEngine.removeDocument(node.key);
                    window.dispatchEvent(new CustomEvent('note-deleted', { detail: { id: node.key } }));
                    if (selectedNote === node.key) {
                        setSelectedNote(null, { skipConfirm: true });
                    }
                    setTreeData(prev => removeNodeFromTree(prev, node.key));
                } catch {
                    message.error('删除失败');
                }
            }
        });
    }, [modal, selectedNote, setContextMenu, setSelectedNote, setTreeData]);

    const handleToggleStar = useCallback(async (node, e) => {
        e?.stopPropagation();
        try {
            const nextStatus = !node.isStarred;
            await updateNoteStarred(node.key, nextStatus);
            message.success(nextStatus ? '已收藏' : '已取消收藏');
            if (viewType === 'all') {
                setTreeData(prev => updateNodeStarredInTree(prev, node.key, nextStatus));
            } else {
                loadSystemListView(viewType);
            }
        } catch {
            message.error('操作失败');
        }
    }, [loadSystemListView, setTreeData, viewType]);

    const handleRestore = useCallback(async noteId => {
        try {
            await restoreNote(noteId);
            message.success('已恢复');
            loadSystemListView('trash');
        } catch {
            message.error('恢复失败');
        }
    }, [loadSystemListView]);

    const handlePermanentDelete = useCallback(item => {
        const noteId = item.id || item._id;
        modal.confirm({
            title: `彻底删除${item.type === 'folder' ? '目录' : '笔记'}？`,
            content: `永久删除「${item.title || '无标题'}」及其历史快照与向量索引后无法恢复。`,
            okText: '彻底删除',
            cancelText: '取消',
            okType: 'danger',
            centered: true,
            onOk: async () => {
                try {
                    await permanentlyDeleteNote(noteId);
                    deleteNoteCache(noteId).catch(() => {});
                    localSearchEngine.removeDocument(noteId);
                    window.dispatchEvent(new CustomEvent('note-deleted', { detail: { id: noteId } }));
                    message.success('已彻底删除');
                    loadSystemListView('trash');
                } catch {
                    message.error('彻底删除失败');
                }
            }
        });
    }, [loadSystemListView, modal]);

    const handleEmptyTrash = useCallback(() => {
        if (flatListNotes.length === 0) return;
        modal.confirm({
            title: '清空回收站？',
            content: `将永久清理全部 ${flatListNotes.length} 项记录及关联快照，操作不可撤销。`,
            okText: '确认清空',
            cancelText: '取消',
            okType: 'danger',
            centered: true,
            onOk: async () => {
                try {
                    const trashIds = flatListNotes.map(item => item.id || item._id).filter(Boolean);
                    await emptyTrash();
                    trashIds.forEach(id => {
                        deleteNoteCache(id).catch(() => {});
                        localSearchEngine.removeDocument(id);
                        window.dispatchEvent(new CustomEvent('note-deleted', { detail: { id } }));
                    });
                    message.success('回收站已清空');
                    loadSystemListView('trash');
                } catch {
                    message.error('清空回收站失败');
                }
            }
        });
    }, [flatListNotes, loadSystemListView, modal]);

    const handleExportCurrentNotebook = useCallback(async () => {
        if (!selectedNotebook) {
            message.warning('请先选择笔记本');
            return;
        }
        try {
            const activeNb = notebooks.find(n => (n.id || n._id) === selectedNotebook);
            const response = await exportNotebookZip(selectedNotebook);
            const blob = new Blob([response.data], { type: 'application/zip' });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${activeNb?.name || 'notebook'}-backup.zip`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.URL.revokeObjectURL(url);
            message.success('笔记本备份导出成功');
        } catch {
            message.error('导出笔记本失败');
        }
    }, [notebooks, selectedNotebook]);

    const handleDialogSubmit = useCallback(async () => {
        const { type, node, targetParentId, title } = dialogState;
        const trimmedTitle = title.trim();
        const finalTitle = trimmedTitle || (type === 'createNote' ? '无标题笔记' : '');

        if (type !== 'move' && !finalTitle) {
            message.warning('请输入名称');
            return;
        }

        setDialogSubmitting(true);
        try {
            if (type === 'createNotebook') {
                const res = await createNotebook({ name: finalTitle });
                message.success('创建笔记本成功');
                await loadNotebooks();
                const newNbId = res?.notebook?._id || res?.data?.notebook?._id || res?._id;
                if (newNbId) setSelectedNotebook(newNbId);
            } else if (type === 'createNote' || type === 'createFolder') {
                const isFolder = type === 'createFolder';
                const parentId = targetParentId && targetParentId !== 'root' ? targetParentId : null;
                const activeNotebook = selectedNotebook || (notebooks.length > 0 ? (notebooks[0].id || notebooks[0]._id) : null);
                if (!activeNotebook) {
                    message.warning('请先创建或选择笔记本');
                    return;
                }

                const res = await createNote({
                    title: finalTitle,
                    content: '',
                    notebookId: activeNotebook,
                    type: isFolder ? 'folder' : 'note',
                    parentId
                });
                message.success(isFolder ? '创建目录成功' : '创建笔记成功');

                if (viewType !== 'all') setViewType('all');

                const createdItem = res?.note || res?.data?.note || res;
                if (createdItem) {
                    const formattedNode = formatTreeData([createdItem])[0];
                    setTreeData(prev => insertNodeToTree(prev, parentId, formattedNode));
                } else {
                    await loadNotebookTree(activeNotebook);
                }

                if (parentId) {
                    setExpandedKeys(prev => Array.from(new Set([...prev, parentId])));
                }
                const newNoteId = res?.note?._id || res?.data?.note?._id || res?._id;
                if (!isFolder && newNoteId) {
                    setSelectedNote(newNoteId);
                }
            } else if (type === 'rename') {
                await updateNote(node.key, { title: finalTitle });
                message.success('重命名成功');
                setTreeData(prev => updateNodeTitleInTree(prev, node.key, finalTitle));
                window.dispatchEvent(new CustomEvent('note-title-updated', {
                    detail: { id: node.key, title: finalTitle }
                }));
                if (!node.isFolder && !node.isEncrypted) {
                    localSearchEngine.upsertDocument({
                        id: node.key,
                        title: finalTitle,
                        updatedAt: new Date().toISOString()
                    });
                }
            } else if (type === 'move') {
                const { targetParentId: moveParentId, targetNotebookId, targetValue } = dialogState;
                if (!targetValue) {
                    message.warning('请选择要移动到的目标位置');
                    return;
                }

                let finalNotebookId = targetNotebookId;
                let finalParentId = moveParentId;
                if (!finalNotebookId) {
                    if (targetValue.startsWith('nb_')) {
                        finalNotebookId = targetValue.replace('nb_', '');
                        finalParentId = null;
                    } else if (targetValue.startsWith('folder_')) {
                        finalParentId = targetValue.replace('folder_', '');
                    }
                }

                await executeMoveNode(node.key, finalParentId, finalNotebookId);
                message.success('移动成功');
            }
            setDialogState({ open: false, type: 'createNote', node: null, targetParentId: null, title: '' });
        } catch (err) {
            message.error(err?.message || '操作失败');
        } finally {
            setDialogSubmitting(false);
        }
    }, [
        dialogState,
        executeMoveNode,
        loadNotebookTree,
        loadNotebooks,
        notebooks,
        selectedNotebook,
        setExpandedKeys,
        setSelectedNote,
        setSelectedNotebook,
        setTreeData,
        setViewType,
        viewType
    ]);

    return {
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
    };
}
