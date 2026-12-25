import React, { useCallback, useMemo, useState } from 'react';
import { message } from 'antd';
import {
    CopyOutlined,
    DeleteOutlined,
    DownloadOutlined,
    ExportOutlined,
    EyeOutlined,
    FileAddOutlined,
    PlusCircleOutlined,
    SaveOutlined
} from '@ant-design/icons';
import {
    deleteQuickMemo,
    deleteQuickMemoFolder,
    downloadQuickMemoFolder,
    extendQuickMemo,
    promoteQuickMemo,
    promoteQuickMemoFolder
} from '@/api/quickNotes';
import { resolveAssetUrl } from '@/utils/env';
import {
    extractSafeUrls,
    getMemoId,
    mergeQuickMemoDelta,
    parseSafeHttpUrl
} from '@/utils/quickMemoHelper';
import { copyMemoTextWithToast } from '../utils/memoFileMeta';

/**
 * 随心记单项/整文件夹生命周期操作与右键上下文菜单 Hook
 */
export function useQuickMemoActions({
    setItems,
    setPreviewItem,
    setConvertTarget,
    fetchFullList
}) {
    const [contextMenu, setContextMenu] = useState({ open: false, x: 0, y: 0, item: null });

    const handleItemExpired = useCallback(expiredId => {
        setItems(prev => prev.filter(it => getMemoId(it) !== expiredId));
        setPreviewItem(curr => (curr && getMemoId(curr) === expiredId ? null : curr));
    }, [setItems, setPreviewItem]);

    const handleTogglePreview = useCallback(item => {
        const id = getMemoId(item);
        setPreviewItem(curr => (curr && getMemoId(curr) === id ? null : item));
    }, [setPreviewItem]);

    const handleDownloadItem = useCallback(item => {
        const att = item?.attachment;
        const targetUrl = resolveAssetUrl(att?.url);
        if (!targetUrl) return;
        const link = document.createElement('a');
        link.href = targetUrl;
        link.download = att?.originalName || att?.filename || 'download';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }, []);

    const handleOpenSafeLink = useCallback(rawUrl => {
        const parsed = parseSafeHttpUrl(rawUrl);
        if (!parsed) {
            message.warning('仅支持打开 http/https 安全外链');
            return;
        }
        window.open(parsed.url, '_blank', 'noopener,noreferrer');
    }, []);

    const handlePromoteItem = useCallback(async item => {
        const id = getMemoId(item);
        try {
            const updated = await promoteQuickMemo(id);
            message.success('已转为永久保留');
            if (updated) {
                setItems(prev => mergeQuickMemoDelta(prev, { items: [updated] }));
                setPreviewItem(curr => (curr && getMemoId(curr) === id ? updated : curr));
            }
            fetchFullList({ silent: true });
        } catch {
            message.error('转为永久失败');
        }
    }, [fetchFullList, setItems, setPreviewItem]);

    const handleExtendItem = useCallback(async item => {
        const id = getMemoId(item);
        try {
            const updated = await extendQuickMemo(id);
            message.success('已延长临时有效期 20 分钟');
            if (updated) {
                setItems(prev => mergeQuickMemoDelta(prev, { items: [updated] }));
                setPreviewItem(curr => (curr && getMemoId(curr) === id ? updated : curr));
            }
        } catch {
            message.error('延长有效期失败');
        }
    }, [setItems, setPreviewItem]);

    const handleDeleteItem = useCallback(async item => {
        const id = getMemoId(item);
        try {
            await deleteQuickMemo(id);
            message.success('已删除');
            setItems(prev => prev.filter(it => getMemoId(it) !== id));
            setPreviewItem(curr => (curr && getMemoId(curr) === id ? null : curr));
        } catch {
            message.error('删除失败');
        }
    }, [setItems, setPreviewItem]);

    const handleDownloadFolder = useCallback(async folder => {
        const targetFolderPath = folder.fullPath || folder.topLevelFolder;
        const hide = message.loading(`正在打包下载文件夹「${folder.name}」...`, 0);
        try {
            const res = await downloadQuickMemoFolder(targetFolderPath, folder.storageType);
            hide();
            const blob = res?.data instanceof Blob
                ? res.data
                : (res instanceof Blob ? res : new Blob([res]));
            const blobUrl = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = `${folder.name}.zip`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(blobUrl);
            message.success(`文件夹「${folder.name}」打包下载已启动`);
        } catch {
            hide();
            message.error('打包下载文件夹失败，请稍后重试');
        }
    }, []);

    const handlePromoteFolder = useCallback(async folder => {
        const targetFolderPath = folder.fullPath || folder.topLevelFolder;
        try {
            await promoteQuickMemoFolder(targetFolderPath);
            message.success(`文件夹「${folder.name}」已全部转为永久保留`);
            fetchFullList({ silent: true });
        } catch {
            message.error('整目录转永久失败');
        }
    }, [fetchFullList]);

    const handleDeleteFolder = useCallback(async folder => {
        const targetFolderPath = folder.fullPath || folder.topLevelFolder;
        try {
            await deleteQuickMemoFolder(targetFolderPath, folder.storageType);
            message.success(`文件夹「${folder.name}」已彻底删除`);
            fetchFullList({ silent: true });
        } catch {
            message.error('删除文件夹失败');
        }
    }, [fetchFullList]);

    const handleItemContextMenu = useCallback((e, item) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({ open: true, x: e.clientX, y: e.clientY, item });
    }, []);

    const contextMenuItems = useMemo(() => {
        const item = contextMenu.item;
        if (!item) return [];
        const isTemp = item.storageType === 'temp';
        const att = item.attachment;
        const safeLinks = Array.isArray(item.links) && item.links.length > 0
            ? item.links
            : extractSafeUrls(item.content || '');
        const primaryLink = safeLinks[0]?.url ? parseSafeHttpUrl(safeLinks[0].url)?.url : null;
        const resolvedUrl = att?.url ? resolveAssetUrl(att.url) : '';

        return [
            ...(att ? [
                {
                    key: 'preview',
                    icon: <EyeOutlined />,
                    label: '快速预览',
                    onClick: () => handleTogglePreview(item)
                },
                {
                    key: 'download',
                    icon: <DownloadOutlined />,
                    label: '下载文件',
                    onClick: () => handleDownloadItem(item)
                },
                {
                    key: 'copy-url',
                    icon: <CopyOutlined />,
                    label: '复制附件直链',
                    onClick: () => copyMemoTextWithToast(resolvedUrl, '附件直链已复制')
                }
            ] : [
                {
                    key: 'copy-text',
                    icon: <CopyOutlined />,
                    label: '复制文本内容',
                    onClick: () => copyMemoTextWithToast(item.content || '', '正文已复制')
                },
                ...(primaryLink ? [
                    {
                        key: 'open-link',
                        icon: <ExportOutlined />,
                        label: '在浏览器打开链接',
                        onClick: () => handleOpenSafeLink(primaryLink)
                    }
                ] : [])
            ]),
            { type: 'divider' },
            ...(isTemp ? [
                {
                    key: 'extend',
                    icon: <PlusCircleOutlined />,
                    label: '续期 +20 分钟',
                    onClick: () => handleExtendItem(item)
                },
                {
                    key: 'promote',
                    icon: <SaveOutlined />,
                    label: '转为永久保留',
                    onClick: () => handlePromoteItem(item)
                }
            ] : []),
            {
                key: 'to-note',
                icon: <FileAddOutlined />,
                label: '一键转存为笔记',
                onClick: () => setConvertTarget(item)
            },
            { type: 'divider' },
            {
                key: 'delete',
                icon: <DeleteOutlined />,
                danger: true,
                label: '彻底删除',
                onClick: () => handleDeleteItem(item)
            }
        ];
    }, [
        contextMenu.item,
        handleDeleteItem,
        handleDownloadItem,
        handleExtendItem,
        handleOpenSafeLink,
        handlePromoteItem,
        handleTogglePreview,
        setConvertTarget
    ]);

    return {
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
    };
}
