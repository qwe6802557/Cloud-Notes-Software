import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { createQuickTextMemo, uploadQuickMemoFile } from '@/api/quickNotes';
import {
    buildLongTextFile,
    createPendingAttachment,
    DEFAULT_TEMP_TTL_MINUTES,
    generateClientId,
    getUtf8ByteLength,
    MAX_TEXT_MEMO_BYTES,
    mergeQuickMemoDelta,
    validateQuickMemoBatch
} from '@/utils/quickMemoHelper';
import { applyFolderPrefix, parseDropItems } from '../utils/dropScanner';

/**
 * 随心记附件暂存、粘贴捕获、容器拖拽、3 并发上传队列与发送失败草稿保全 Hook
 */
export function useQuickMemoUpload({
    active,
    focusTrigger,
    viewMode,
    currentPath,
    composerStorageType,
    setItems,
    scrollToBottom,
    fetchFullList
}) {
    const [composerText, setComposerText] = useState('');
    const [pendingAttachments, setPendingAttachments] = useState([]);
    const [sending, setSending] = useState(false);

    const [uploading, setUploading] = useState(false);
    const [uploadPercent, setUploadPercent] = useState(0);
    const [uploadingFileName, setUploadingFileName] = useState('');
    const [uploadCompletedCount, setUploadCompletedCount] = useState(0);
    const [uploadTotalCount, setUploadTotalCount] = useState(0);
    const [isDragOver, setIsDragOver] = useState(false);

    const fileInputRef = useRef(null);
    const folderInputRef = useRef(null);
    const composerInputRef = useRef(null);
    const dragCounterRef = useRef(0);
    const objectUrlsRef = useRef(new Set());

    useEffect(() => {
        const urls = objectUrlsRef.current;
        return () => {
            urls.forEach(url => URL.revokeObjectURL(url));
            urls.clear();
        };
    }, []);

    useEffect(() => {
        if (active && focusTrigger > 0) {
            const timer = setTimeout(() => composerInputRef.current?.focus(), 60);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [active, focusTrigger]);

    const revokeAttachmentUrl = useCallback(att => {
        if (att?.previewUrl && objectUrlsRef.current.has(att.previewUrl)) {
            URL.revokeObjectURL(att.previewUrl);
            objectUrlsRef.current.delete(att.previewUrl);
        }
    }, []);

    const stageAttachments = useCallback((rawEntries, { fromClipboard = false } = {}) => {
        if (!rawEntries || rawEntries.length === 0) return;

        const created = rawEntries.map(entry => {
            const file = entry?.file || entry;
            const isImg = Boolean(
                (file?.type && file.type.startsWith('image/')) ||
                /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file?.name || '')
            );
            let previewUrl = null;
            if (isImg && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
                previewUrl = URL.createObjectURL(file);
                objectUrlsRef.current.add(previewUrl);
            }
            return createPendingAttachment(file, {
                fromClipboard,
                previewUrl,
                relativePath: entry?.relativePath,
                folderName: entry?.folderName
            });
        });

        setPendingAttachments(prev => {
            const combined = [...prev, ...created];
            const check = validateQuickMemoBatch(combined);
            if (!check.ok) {
                created.forEach(revokeAttachmentUrl);
                message.error(check.error);
                return prev;
            }
            return combined;
        });

        setTimeout(() => composerInputRef.current?.focus(), 30);
    }, [revokeAttachmentUrl]);

    const convertLongTextToAttachment = useCallback(rawText => {
        if (!rawText) return;
        stageAttachments([buildLongTextFile(rawText)]);
        setComposerText('');
        message.info('文本超过 200KB，已自动转为 .txt 文件待发送');
    }, [stageAttachments]);

    useEffect(() => {
        if (!active) return undefined;

        const handleGlobalPaste = e => {
            const target = e.target;
            if (target === composerInputRef.current) return;
            if (target?.closest?.('.ant-modal, input, textarea, [contenteditable="true"]')) return;

            const clipItems = Array.from(e.clipboardData?.items || []);
            const files = clipItems
                .filter(it => it.kind === 'file')
                .map(it => it.getAsFile())
                .filter(Boolean);

            if (files.length > 0) {
                e.preventDefault();
                stageAttachments(files, { fromClipboard: true });
                return;
            }

            const pastedText = e.clipboardData?.getData('text/plain') || '';
            if (pastedText && getUtf8ByteLength(pastedText) > MAX_TEXT_MEMO_BYTES) {
                e.preventDefault();
                convertLongTextToAttachment(pastedText);
            }
        };

        window.addEventListener('paste', handleGlobalPaste);
        return () => window.removeEventListener('paste', handleGlobalPaste);
    }, [active, convertLongTextToAttachment, stageAttachments]);

    const handleRemoveAttachment = useCallback(uid => {
        setPendingAttachments(prev => {
            const target = prev.find(it => it.uid === uid);
            if (target) revokeAttachmentUrl(target);
            return prev.filter(it => it.uid !== uid);
        });
    }, [revokeAttachmentUrl]);

    const handleClearAttachments = useCallback(() => {
        setPendingAttachments(prev => {
            prev.forEach(revokeAttachmentUrl);
            return [];
        });
    }, [revokeAttachmentUrl]);

    const runUploadQueue = useCallback(async (uploadItems, storageType, captionText = '') => {
        if (!uploadItems || uploadItems.length === 0) {
            return { uploadedCount: 0, failedEntries: [] };
        }

        const check = validateQuickMemoBatch(uploadItems);
        if (!check.ok) {
            message.error(check.error);
            return { uploadedCount: 0, failedEntries: uploadItems };
        }

        const totalSize = check.totalSize;
        setUploading(true);
        setUploadTotalCount(uploadItems.length);
        setUploadCompletedCount(0);
        setUploadPercent(0);

        const batchExpireAt = storageType === 'temp'
            ? new Date(Date.now() + DEFAULT_TEMP_TTL_MINUTES * 60 * 1000).toISOString()
            : null;

        const CONCURRENCY = 3;
        let currentIndex = 0;
        let finishedCount = 0;
        const fileLoadedMap = new Map();
        const uploadedMemos = [];
        const failedEntries = [];

        const handleProgress = (fileIdx, progressEvent) => {
            fileLoadedMap.set(fileIdx, progressEvent.loaded || 0);
            let totalLoaded = 0;
            fileLoadedMap.forEach(v => {
                totalLoaded += v;
            });
            const pct = totalSize > 0
                ? Math.round((totalLoaded * 100) / totalSize)
                : Math.round((finishedCount * 100) / uploadItems.length);
            setUploadPercent(Math.min(99, pct));
        };

        const worker = async () => {
            while (currentIndex < uploadItems.length) {
                const index = currentIndex;
                currentIndex += 1;
                const entry = uploadItems[index];
                const file = entry.file || entry;
                const displayPath = entry.relativePath || entry.name || file.name;
                setUploadingFileName(displayPath);

                const formData = new FormData();
                formData.append('file', file);
                formData.append('originalName', entry.name || file.name);
                formData.append('storageType', storageType);
                formData.append('ttlMinutes', String(DEFAULT_TEMP_TTL_MINUTES));
                formData.append('clientId', generateClientId('qmf'));
                if (entry.relativePath) formData.append('relativePath', entry.relativePath);
                if (entry.folderName) formData.append('folderName', entry.folderName);
                if (batchExpireAt) formData.append('batchExpireAt', batchExpireAt);
                if (captionText && uploadItems.length === 1 && index === 0) {
                    formData.append('content', captionText);
                }

                try {
                    const created = await uploadQuickMemoFile(formData, e => handleProgress(index, e));
                    if (created) uploadedMemos.push(created);
                    else failedEntries.push(entry);
                    finishedCount += 1;
                    setUploadCompletedCount(finishedCount);
                } catch {
                    failedEntries.push(entry);
                }
            }
        };

        const workers = [];
        for (let i = 0; i < Math.min(CONCURRENCY, uploadItems.length); i += 1) {
            workers.push(worker());
        }
        await Promise.all(workers);

        setUploadPercent(100);
        setTimeout(() => {
            setUploading(false);
            setUploadPercent(0);
            setUploadingFileName('');
        }, 400);

        if (uploadedMemos.length > 0) {
            setItems(prev => mergeQuickMemoDelta(prev, { items: uploadedMemos }));
            scrollToBottom('smooth');
            fetchFullList({ silent: true });

            if (uploadItems.length === 1) {
                message.success(
                    storageType === 'temp'
                        ? `已发送至临时随心记（${DEFAULT_TEMP_TTL_MINUTES}分钟后自动销毁）`
                        : '已发送并永久保存'
                );
            } else {
                message.success(`批量发送完成：成功 ${uploadedMemos.length}/${uploadItems.length} 个文件`);
            }
        }

        return { uploadedCount: uploadedMemos.length, failedEntries };
    }, [fetchFullList, scrollToBottom, setItems]);

    const handleSend = useCallback(async () => {
        if (sending || uploading) return;
        const trimmed = composerText.trim();
        const hasText = Boolean(trimmed);
        const hasAttachments = pendingAttachments.length > 0;
        if (!hasText && !hasAttachments) return;

        const isOverTextLimit = hasText && getUtf8ByteLength(composerText) > MAX_TEXT_MEMO_BYTES;

        if (isOverTextLimit && !hasAttachments) {
            const rawDraft = composerText;
            const txtAttachment = createPendingAttachment(buildLongTextFile(rawDraft));
            const check = validateQuickMemoBatch([txtAttachment]);
            if (!check.ok) {
                message.error(check.error);
                return;
            }
            message.info('文本超过 200KB，已自动转为 .txt 文件发送');
            const res = await runUploadQueue([txtAttachment], composerStorageType);
            if (res.uploadedCount > 0) {
                setComposerText('');
            }
            return;
        }

        if (hasAttachments) {
            const rawDraft = composerText;
            const prevAttachments = [...pendingAttachments];
            const extraTxtAttachment = isOverTextLimit
                ? createPendingAttachment(buildLongTextFile(rawDraft))
                : null;
            const batchSnapshot = extraTxtAttachment
                ? [...prevAttachments, extraTxtAttachment]
                : prevAttachments;
            const captionForSingle = !isOverTextLimit && batchSnapshot.length === 1 && hasText ? rawDraft : '';
            const separateText = !isOverTextLimit && batchSnapshot.length > 1 && hasText ? rawDraft : '';

            let separateTextSucceeded = !separateText;
            if (separateText) {
                try {
                    const createdText = await createQuickTextMemo({
                        content: separateText,
                        storageType: composerStorageType,
                        ttlMinutes: DEFAULT_TEMP_TTL_MINUTES,
                        clientId: generateClientId('qmt')
                    });
                    if (createdText) {
                        separateTextSucceeded = true;
                        setItems(prev => mergeQuickMemoDelta(prev, { items: [createdText] }));
                    }
                } catch {}
            }

            const uploadRes = await runUploadQueue(batchSnapshot, composerStorageType, captionForSingle);

            // 仅清理已成功发送的附件与文案；全失败时完整保全用户输入便于直接重试
            const failedSet = new Set(uploadRes.failedEntries);
            prevAttachments.forEach(att => {
                if (!failedSet.has(att)) {
                    revokeAttachmentUrl(att);
                }
            });
            const remainingAttachments = prevAttachments.filter(att => failedSet.has(att));
            setPendingAttachments(remainingAttachments);

            if (uploadRes.uploadedCount > 0 || (separateText && separateTextSucceeded)) {
                setComposerText('');
            }
            return;
        }

        setSending(true);
        try {
            const created = await createQuickTextMemo({
                content: composerText,
                storageType: composerStorageType,
                ttlMinutes: DEFAULT_TEMP_TTL_MINUTES,
                clientId: generateClientId('qmt')
            });
            setComposerText('');
            if (created) {
                setItems(prev => mergeQuickMemoDelta(prev, { items: [created] }));
                scrollToBottom('smooth');
            }
            fetchFullList({ silent: true });
        } catch {
            // error toasted by interceptor
        } finally {
            setSending(false);
        }
    }, [
        composerStorageType,
        composerText,
        fetchFullList,
        pendingAttachments,
        revokeAttachmentUrl,
        runUploadQueue,
        scrollToBottom,
        sending,
        setItems,
        uploading
    ]);

    const handleContainerDragEnter = useCallback(e => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragCounterRef.current += 1;
        setIsDragOver(true);
    }, []);

    const handleContainerDragOver = useCallback(e => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    }, []);

    const handleContainerDragLeave = useCallback(e => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) setIsDragOver(false);
    }, []);

    const handleContainerDrop = useCallback(async e => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current = 0;
        setIsDragOver(false);

        if (uploading) {
            message.warning('当前已有上传任务正在进行中，请稍候');
            return;
        }

        try {
            const dropped = await parseDropItems(e.dataTransfer);
            if (!dropped || dropped.length === 0) {
                message.warning('未检测到可上传的文件或文件夹');
                return;
            }
            const normalized = viewMode === 'folder' && currentPath
                ? applyFolderPrefix(dropped, currentPath)
                : dropped;
            await runUploadQueue(normalized, composerStorageType);
        } catch {
            message.error('解析拖拽内容失败，请重试');
        }
    }, [composerStorageType, currentPath, runUploadQueue, uploading, viewMode]);

    const handleFileInputChange = useCallback(async e => {
        const selectedFiles = Array.from(e.target.files || []);
        e.target.value = '';
        if (selectedFiles.length === 0) return;

        const uploadItems = selectedFiles.map(file => ({
            file,
            relativePath: viewMode === 'folder' && currentPath ? `${currentPath}/${file.name}` : file.name,
            folderName: viewMode === 'folder' && currentPath ? currentPath.split('/')[0] : ''
        }));
        await runUploadQueue(uploadItems, composerStorageType);
    }, [composerStorageType, currentPath, runUploadQueue, viewMode]);

    const handleFolderInputChange = useCallback(async e => {
        const selectedFiles = Array.from(e.target.files || []);
        e.target.value = '';
        if (selectedFiles.length === 0) return;

        const uploadItems = selectedFiles.map(file => {
            const rawRel = file.webkitRelativePath || file.name;
            const fullRel = viewMode === 'folder' && currentPath ? `${currentPath}/${rawRel}` : rawRel;
            const topFolder = fullRel.includes('/') ? fullRel.split('/')[0] : '';
            return { file, relativePath: fullRel, folderName: topFolder };
        });
        await runUploadQueue(uploadItems, composerStorageType);
    }, [composerStorageType, currentPath, runUploadQueue, viewMode]);

    return {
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
    };
}
