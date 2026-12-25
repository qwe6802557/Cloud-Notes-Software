import { MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as quickNotesApi from '../../../api/quickNotesApi';
import { QuickMemoItem, QuickMemoStorageType } from '../../../api/quickNotesApi';
import {
  MAX_TEXT_MEMO_BYTES,
  buildLongTextFilename,
  computeKeyboardOverlap,
  createQuickClientId,
  formatBytes,
  getUtf8ByteLength,
  mergeQuickMemoDelta,
} from '../../../utils/quickNoteHelper';
import { getErrorMessage, showNotice } from '../../../utils/uiFeedback';

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export interface PendingLongText {
  filename: string;
  content: string;
  bytes: number;
}

interface BatchUploadItem {
  uri: string;
  name: string;
  type: string;
  size?: number;
  file?: File;
  relativePath?: string;
  folderName?: string;
}

interface WebFileInputElement {
  setAttribute: (name: string, value: string) => void;
  click: () => void;
}

interface WebFileChangeEvent {
  target: {
    files: ArrayLike<File> | null;
    value: string;
  };
}

/**
 * 管理随心记底部输入坞、>200KB 长文本转 .txt、多模态附件批量上传与 Android 软键盘补偿
 */
export function useQuickMemoComposer({
  currentPath,
  serverOffsetRef,
  shouldScrollToBottomRef,
  isNearBottomRef,
  setItems,
  runDeltaSync,
  scrollStreamToTop,
}: {
  currentPath: string;
  serverOffsetRef: MutableRefObject<number>;
  shouldScrollToBottomRef: MutableRefObject<boolean>;
  isNearBottomRef: MutableRefObject<boolean>;
  setItems: React.Dispatch<React.SetStateAction<QuickMemoItem[]>>;
  runDeltaSync: () => Promise<void>;
  scrollStreamToTop: (animated?: boolean) => void;
}) {
  const [isSending, setIsSending] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [pendingLongText, setPendingLongText] = useState<PendingLongText | null>(null);
  const [sendStorageType, setSendStorageType] = useState<QuickMemoStorageType>('temp');
  const [androidKeyboardPadding, setAndroidKeyboardPadding] = useState(0);

  const [showAttachSheet, setShowAttachSheet] = useState(false);
  const [showFolderNameModal, setShowFolderNameModal] = useState(false);
  const [isBatchUploading, setIsBatchUploading] = useState(false);
  const [batchCurrentIndex, setBatchCurrentIndex] = useState(0);
  const [batchTotalCount, setBatchTotalCount] = useState(0);
  const [currentUploadingName, setCurrentUploadingName] = useState('');

  const rootContainerRef = useRef<View>(null);
  const activeKeyboardScreenYRef = useRef<number | null>(null);
  const composerInputRef = useRef<TextInput>(null);
  const webFolderInputRef = useRef<WebFileInputElement | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web' && webFolderInputRef.current) {
      webFolderInputRef.current.setAttribute('webkitdirectory', '');
      webFolderInputRef.current.setAttribute('directory', '');
    }
  }, []);

  const measureAndSyncKeyboardPadding = useCallback(() => {
    if (Platform.OS !== 'android') return;
    const screenY = activeKeyboardScreenYRef.current;
    if (!screenY || screenY <= 0) {
      setAndroidKeyboardPadding(0);
      return;
    }
    rootContainerRef.current?.measureInWindow((_x, y, _w, h) => {
      const overlap = computeKeyboardOverlap(y + h, screenY);
      setAndroidKeyboardPadding(prev => (Math.abs(prev - overlap) >= 1 ? overlap : prev));
    });
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;

    const showSub = Keyboard.addListener('keyboardDidShow', e => {
      activeKeyboardScreenYRef.current = e.endCoordinates?.screenY || 0;
      requestAnimationFrame(() => {
        measureAndSyncKeyboardPadding();
        if (isNearBottomRef.current) {
          scrollStreamToTop(true);
        }
      });
    });

    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      activeKeyboardScreenYRef.current = null;
      setAndroidKeyboardPadding(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [measureAndSyncKeyboardPadding, isNearBottomRef, scrollStreamToTop]);

  const handleRootContainerLayout = useCallback(() => {
    if (Platform.OS === 'android' && activeKeyboardScreenYRef.current !== null) {
      measureAndSyncKeyboardPadding();
    }
  }, [measureAndSyncKeyboardPadding]);

  const stageLongTextAsTxt = useCallback((fullText: string) => {
    const filename = buildLongTextFilename(fullText);
    const bytes = getUtf8ByteLength(fullText);
    setPendingLongText({ filename, content: fullText, bytes });
    setComposerText('');
    showNotice(
      '已转为 .txt 文件',
      `文本超过 200KB（${formatBytes(bytes)}），已转为待发文件「${filename}」，确认保存时长后点击发送`
    );
  }, []);

  const handleComposerTextChange = useCallback(
    (nextText: string) => {
      if (nextText && getUtf8ByteLength(nextText) > MAX_TEXT_MEMO_BYTES) {
        stageLongTextAsTxt(nextText);
        return;
      }
      setComposerText(nextText);
    },
    [stageLongTextAsTxt]
  );

  const handleSendText = useCallback(async () => {
    const trimmed = composerText.trim();
    if ((!trimmed && !pendingLongText) || isSending) return;

    const targetLongText =
      pendingLongText ||
      (trimmed && getUtf8ByteLength(trimmed) > MAX_TEXT_MEMO_BYTES
        ? {
            filename: buildLongTextFilename(trimmed),
            content: trimmed,
            bytes: getUtf8ByteLength(trimmed),
          }
        : null);

    if (targetLongText) {
      setIsSending(true);
      let tempFileUri: string | null = null;
      try {
        let uploadPayload: {
          uri: string;
          name: string;
          originalName: string;
          type: string;
          size: number;
          file?: File;
        };

        if (Platform.OS === 'web') {
          const txtFile = new File([targetLongText.content], targetLongText.filename, {
            type: 'text/plain;charset=utf-8',
          });
          uploadPayload = {
            uri: '',
            name: targetLongText.filename,
            originalName: targetLongText.filename,
            type: 'text/plain',
            size: targetLongText.bytes,
            file: txtFile,
          };
        } else {
          const cacheDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
          if (!cacheDir) throw new Error('无法获取本地缓存目录');
          tempFileUri = `${cacheDir}qm_${Date.now()}.txt`;
          await FileSystem.writeAsStringAsync(tempFileUri, targetLongText.content, {
            encoding: FileSystem.EncodingType.UTF8,
          });
          uploadPayload = {
            uri: tempFileUri,
            name: targetLongText.filename,
            originalName: targetLongText.filename,
            type: 'text/plain',
            size: targetLongText.bytes,
          };
        }

        const res = await quickNotesApi.uploadQuickFile(uploadPayload, {
          storageType: sendStorageType,
          ttlMinutes: sendStorageType === 'temp' ? 20 : undefined,
          content: pendingLongText && trimmed ? trimmed : undefined,
          clientId: createQuickClientId('txtfile'),
        });

        if ((res.code === 200 || res.code === 201) && res.data) {
          shouldScrollToBottomRef.current = true;
          setPendingLongText(null);
          setComposerText('');
          setItems(prev =>
            mergeQuickMemoDelta(prev, { items: [res.data] }, serverOffsetRef.current)
          );
          void runDeltaSync();
          scrollStreamToTop(true);
        } else {
          throw new Error(res.message || '发送失败');
        }
      } catch (err: unknown) {
        showNotice('发送失败', getErrorMessage(err));
      } finally {
        if (tempFileUri) {
          void FileSystem.deleteAsync(tempFileUri, { idempotent: true });
        }
        setIsSending(false);
      }
      return;
    }

    setIsSending(true);
    try {
      const res = await quickNotesApi.createQuickText({
        content: trimmed,
        storageType: sendStorageType,
        ttlMinutes: sendStorageType === 'temp' ? 20 : undefined,
        clientId: createQuickClientId('txt'),
      });
      if ((res.code === 200 || res.code === 201) && res.data) {
        shouldScrollToBottomRef.current = true;
        setComposerText('');
        setItems(prev => mergeQuickMemoDelta(prev, { items: [res.data] }, serverOffsetRef.current));
        void runDeltaSync();
        scrollStreamToTop(true);
      } else {
        throw new Error(res.message || '发送失败');
      }
    } catch (err: unknown) {
      showNotice('发送失败', getErrorMessage(err));
    } finally {
      setIsSending(false);
    }
  }, [
    composerText,
    pendingLongText,
    isSending,
    sendStorageType,
    shouldScrollToBottomRef,
    serverOffsetRef,
    setItems,
    runDeltaSync,
    scrollStreamToTop,
  ]);

  const handlePasteClipboard = useCallback(async () => {
    try {
      const clipText = await Clipboard.getStringAsync();
      const cleaned = (clipText || '').trim();
      if (!cleaned) {
        showNotice('剪贴板为空', '请先复制文字或链接后再粘贴');
        return;
      }
      const combined = composerText ? `${composerText}\n${cleaned}` : cleaned;
      if (getUtf8ByteLength(combined) > MAX_TEXT_MEMO_BYTES) {
        stageLongTextAsTxt(combined);
        return;
      }
      setComposerText(combined);
      composerInputRef.current?.focus();
    } catch {
      showNotice('读取失败', '无法读取当前剪贴板内容');
    }
  }, [composerText, stageLongTextAsTxt]);

  const uploadBatchFiles = useCallback(
    async (batch: BatchUploadItem[]) => {
      if (batch.length === 0) return;
      const oversized = batch.find(f => f.size && f.size > MAX_UPLOAD_BYTES);
      if (oversized) {
        showNotice('文件过大', `「${oversized.name}」超过 100MB 限制`);
        return;
      }

      setIsBatchUploading(true);
      setBatchTotalCount(batch.length);
      setBatchCurrentIndex(0);

      const batchExpireAt =
        sendStorageType === 'temp'
          ? new Date(Date.now() + 20 * 60 * 1000).toISOString()
          : undefined;

      let successCount = 0;
      let failCount = 0;

      for (let i = 0; i < batch.length; i += 1) {
        const fileItem = batch[i];
        setBatchCurrentIndex(i + 1);
        setCurrentUploadingName(fileItem.name);
        try {
          await quickNotesApi.uploadQuickFile(
            {
              uri: fileItem.uri,
              name: fileItem.name,
              type: fileItem.type,
              file: fileItem.file,
              relativePath: fileItem.relativePath,
              folderName: fileItem.folderName,
              originalName: fileItem.name,
            },
            {
              storageType: sendStorageType,
              ttlMinutes: sendStorageType === 'temp' ? 20 : undefined,
              batchExpireAt,
              clientId: createQuickClientId('file'),
            }
          );
          successCount += 1;
        } catch (err: unknown) {
          console.warn(`Upload failed (${fileItem.name}):`, getErrorMessage(err));
          failCount += 1;
        }
      }

      setIsBatchUploading(false);
      shouldScrollToBottomRef.current = true;
      await runDeltaSync();
      scrollStreamToTop(true);

      if (failCount > 0) {
        showNotice('批量上传完成', `成功 ${successCount} 个，失败 ${failCount} 个`);
      }
    },
    [sendStorageType, shouldScrollToBottomRef, runDeltaSync, scrollStreamToTop]
  );

  const handlePickFromLibrary = useCallback(async () => {
    setShowAttachSheet(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: false,
        quality: 1,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0] as ImagePicker.ImagePickerAsset & { file?: File };
      if (asset.fileSize && asset.fileSize > MAX_UPLOAD_BYTES) {
        showNotice('上传失败', '文件超过 100MB 限制');
        return;
      }
      const fileName = asset.fileName || `memo_${Date.now()}.jpg`;
      const relPath = currentPath ? `${currentPath}/${fileName}` : undefined;
      await uploadBatchFiles([
        {
          uri: asset.uri,
          name: fileName,
          type: asset.mimeType || 'image/jpeg',
          size: asset.fileSize,
          file: asset.file,
          relativePath: relPath,
          folderName: currentPath ? currentPath.split('/')[0] : undefined,
        },
      ]);
    } catch (err: unknown) {
      showNotice('上传失败', getErrorMessage(err, '选取媒体失败'));
    }
  }, [currentPath, uploadBatchFiles]);

  const handlePickFromDocuments = useCallback(async () => {
    setShowAttachSheet(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0] as DocumentPicker.DocumentPickerAsset & { file?: File };
      if (asset.size && asset.size > MAX_UPLOAD_BYTES) {
        showNotice('上传失败', '文件超过 100MB 限制');
        return;
      }
      const relPath = currentPath ? `${currentPath}/${asset.name}` : undefined;
      await uploadBatchFiles([
        {
          uri: asset.uri,
          name: asset.name,
          type: asset.mimeType || 'application/octet-stream',
          size: asset.size,
          file: asset.file,
          relativePath: relPath,
          folderName: currentPath ? currentPath.split('/')[0] : undefined,
        },
      ]);
    } catch (err: unknown) {
      showNotice('上传失败', getErrorMessage(err, '选取文件失败'));
    }
  }, [currentPath, uploadBatchFiles]);

  const handlePickFolder = useCallback(() => {
    setShowAttachSheet(false);
    if (Platform.OS === 'web') {
      webFolderInputRef.current?.click();
    } else {
      setShowFolderNameModal(true);
    }
  }, []);

  const handleWebFolderInputChange = useCallback(
    async (e: WebFileChangeEvent) => {
      const selectedFiles = Array.from(e.target.files || []) as (File & {
        webkitRelativePath?: string;
      })[];
      e.target.value = '';
      if (selectedFiles.length === 0) return;

      const batch = selectedFiles.map(file => {
        const rawRel = file.webkitRelativePath || file.name;
        const fullRel = currentPath ? `${currentPath}/${rawRel}` : rawRel;
        const topFolder = fullRel.includes('/') ? fullRel.split('/')[0] : undefined;
        return {
          uri: '',
          name: file.name,
          type: file.type || 'application/octet-stream',
          size: file.size,
          file,
          relativePath: fullRel,
          folderName: topFolder,
        };
      });

      await uploadBatchFiles(batch);
    },
    [currentPath, uploadBatchFiles]
  );

  const handleNativeFolderConfirm = useCallback(
    async (folderName: string) => {
      try {
        const result = await DocumentPicker.getDocumentAsync({
          type: '*/*',
          copyToCacheDirectory: true,
          multiple: true,
        });
        if (result.canceled || !result.assets?.length) return;

        const batch = result.assets.map(rawAsset => {
          const asset = rawAsset as DocumentPicker.DocumentPickerAsset & { file?: File };
          const fullRel = currentPath
            ? `${currentPath}/${folderName}/${asset.name}`
            : `${folderName}/${asset.name}`;
          return {
            uri: asset.uri,
            name: asset.name,
            type: asset.mimeType || 'application/octet-stream',
            size: asset.size,
            file: asset.file,
            relativePath: fullRel,
            folderName: fullRel.split('/')[0],
          };
        });

        await uploadBatchFiles(batch);
      } catch (err: unknown) {
        showNotice('选取失败', getErrorMessage(err, '文件夹选取异常'));
      }
    },
    [currentPath, uploadBatchFiles]
  );

  return {
    rootContainerRef,
    composerInputRef,
    webFolderInputRef,
    isSending,
    composerText,
    pendingLongText,
    setPendingLongText,
    sendStorageType,
    setSendStorageType,
    androidKeyboardPadding,
    showAttachSheet,
    setShowAttachSheet,
    showFolderNameModal,
    setShowFolderNameModal,
    isBatchUploading,
    batchCurrentIndex,
    batchTotalCount,
    currentUploadingName,
    handleRootContainerLayout,
    handleComposerTextChange,
    handleSendText,
    handlePasteClipboard,
    handlePickFromLibrary,
    handlePickFromDocuments,
    handlePickFolder,
    handleWebFolderInputChange,
    handleNativeFolderConfirm,
  };
}
