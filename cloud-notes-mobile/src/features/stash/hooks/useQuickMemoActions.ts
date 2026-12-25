import { MutableRefObject, useCallback, useState } from 'react';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import * as Clipboard from 'expo-clipboard';
import * as quickNotesApi from '../../../api/quickNotesApi';
import {
  QuickMemoItem,
  QuickMemoStorageType,
  resolveQuickMemoUrl,
} from '../../../api/quickNotesApi';
import { Daylight } from '../../../constants/theme';
import { ActionSheetItem } from '../../../types/actionSheet';
import {
  QuickVirtualFolder,
  formatBytes,
  isSafeHttpUrl,
  mergeQuickMemoDelta,
} from '../../../utils/quickNoteHelper';
import {
  confirmAction,
  getErrorMessage,
  showNotice,
  triggerHaptic,
} from '../../../utils/uiFeedback';

export interface StashContextSheetState {
  title: string;
  subtitle: string;
  items: ActionSheetItem[];
}

/**
 * 封装随心记卡片与虚拟文件夹的复制、外链打开、续期、转永久、转笔记及长按上下文菜单动作
 */
export function useQuickMemoActions({
  accentColor,
  serverOffsetRef,
  setItems,
  setCurrentPath,
  setActiveFolderScope,
  loadFullList,
  runDeltaSync,
}: {
  accentColor: string;
  serverOffsetRef: MutableRefObject<number>;
  setItems: React.Dispatch<React.SetStateAction<QuickMemoItem[]>>;
  setCurrentPath: (path: string) => void;
  setActiveFolderScope: (scope: QuickMemoStorageType | null) => void;
  loadFullList: (isRefresh?: boolean) => Promise<void>;
  runDeltaSync: () => Promise<void>;
}) {
  const router = useRouter();
  const [previewItem, setPreviewItem] = useState<QuickMemoItem | null>(null);
  const [convertTarget, setConvertTarget] = useState<QuickMemoItem | null>(null);
  const [contextSheet, setContextSheet] = useState<StashContextSheetState | null>(null);

  const handleCopyItem = useCallback(async (item: QuickMemoItem) => {
    const targetText =
      item.kind === 'image' || item.kind === 'file'
        ? resolveQuickMemoUrl(item.attachment?.url)
        : item.kind === 'link'
        ? item.links?.[0]?.url || item.content
        : item.content;
    if (!targetText) return;
    try {
      await Clipboard.setStringAsync(targetText);
      showNotice('已复制', item.attachment ? '文件直链已存入剪贴板' : '内容已存入剪贴板');
    } catch {
      showNotice('复制内容', targetText);
    }
  }, []);

  const handleOpenSafeLink = useCallback((url?: string) => {
    if (!isSafeHttpUrl(url)) {
      showNotice('链接受限', '仅支持打开安全的 http/https 链接');
      return;
    }
    Linking.openURL(url!).catch(() => {
      showNotice('打开失败', '无法调起系统浏览器');
    });
  }, []);

  const handlePromoteItem = useCallback(
    async (item: QuickMemoItem) => {
      const id = item._id || item.id;
      try {
        const res = await quickNotesApi.promoteQuickMemo(id);
        if (res.code === 200 && res.data) {
          setItems(prev => mergeQuickMemoDelta(prev, { items: [res.data] }, serverOffsetRef.current));
          setPreviewItem(prev => (prev && (prev._id || prev.id) === id ? res.data : prev));
          void runDeltaSync();
        } else {
          throw new Error(res.message);
        }
      } catch (err: unknown) {
        showNotice('操作失败', getErrorMessage(err, '转为永久失败'));
      }
    },
    [serverOffsetRef, setItems, runDeltaSync]
  );

  const handleExtendItem = useCallback(
    async (item: QuickMemoItem) => {
      const id = item._id || item.id;
      try {
        const res = await quickNotesApi.extendQuickMemo(id);
        if (res.code === 200 && res.data) {
          setItems(prev => mergeQuickMemoDelta(prev, { items: [res.data] }, serverOffsetRef.current));
          void runDeltaSync();
        } else {
          throw new Error(res.message);
        }
      } catch (err: unknown) {
        showNotice('操作失败', getErrorMessage(err, '续期失败'));
      }
    },
    [serverOffsetRef, setItems, runDeltaSync]
  );

  const handleDeleteItem = useCallback(
    async (item: QuickMemoItem) => {
      const id = item._id || item.id;
      try {
        await quickNotesApi.deleteQuickMemo(id);
        setItems(prev => prev.filter(x => (x._id || x.id) !== id));
        setPreviewItem(prev => (prev && (prev._id || prev.id) === id ? null : prev));
        void runDeltaSync();
      } catch (err: unknown) {
        showNotice('删除失败', getErrorMessage(err, '网络异常'));
      }
    },
    [setItems, runDeltaSync]
  );

  const handlePressItem = useCallback(
    (item: QuickMemoItem) => {
      if (item.kind === 'image' || item.kind === 'file') {
        setPreviewItem(item);
        return;
      }
      if (item.kind === 'link') {
        const targetUrl = item.links?.[0]?.url || item.content;
        if (isSafeHttpUrl(targetUrl)) {
          handleOpenSafeLink(targetUrl);
        } else {
          void handleCopyItem(item);
        }
        return;
      }
      void handleCopyItem(item);
    },
    [handleOpenSafeLink, handleCopyItem]
  );

  const handleLongPressItem = useCallback(
    (item: QuickMemoItem) => {
      triggerHaptic('light');
      const isTemp = item.storageType === 'temp';
      const hasFile = Boolean(item.attachment?.url);
      const primaryUrl = item.links?.[0]?.url || (item.kind === 'link' ? item.content : '');

      const sheetItems: ActionSheetItem[] = [
        {
          key: 'copy',
          label: hasFile ? '复制文件直链' : item.kind === 'link' ? '复制链接' : '复制正文',
          icon: 'copy-outline',
          onPress: () => void handleCopyItem(item),
        },
      ];

      if (!hasFile && item.content?.trim()) {
        sheetItems.push({
          key: 'view-full',
          label: '查看全文',
          icon: 'expand-outline',
          onPress: () => setPreviewItem(item),
        });
      }

      if (isSafeHttpUrl(primaryUrl)) {
        sheetItems.push({
          key: 'open-link',
          label: '在浏览器打开链接',
          icon: 'open-outline',
          onPress: () => handleOpenSafeLink(primaryUrl),
        });
      }

      if (hasFile) {
        sheetItems.push({
          key: 'download',
          label: '预览 / 下载文件',
          icon: 'download-outline',
          onPress: () => setPreviewItem(item),
        });
      }

      if (isTemp) {
        sheetItems.push(
          {
            key: 'extend',
            label: '续期 +20 分钟',
            icon: 'time-outline',
            color: Daylight.amber,
            onPress: () => void handleExtendItem(item),
          },
          {
            key: 'promote',
            label: '转为永久保留',
            icon: 'bookmark-outline',
            color: Daylight.emerald,
            onPress: () => void handlePromoteItem(item),
          }
        );
      }

      sheetItems.push({
        key: 'to-note',
        label: item.convertedNoteId ? '再次转存为笔记' : '转存为正式笔记',
        icon: 'document-text-outline',
        color: accentColor,
        onPress: () => setConvertTarget(item),
      });

      if (item.convertedNoteId) {
        sheetItems.push({
          key: 'open-note',
          label: '查看已转存笔记',
          icon: 'arrow-forward-circle-outline',
          onPress: () =>
            router.push({ pathname: '/note/[id]', params: { id: item.convertedNoteId! } }),
        });
      }

      sheetItems.push({
        key: 'delete',
        label: '删除此条记录',
        icon: 'trash-outline',
        danger: true,
        dividerBefore: true,
        onPress: () => {
          confirmAction('确认删除', '确定要删除这条随心记吗？', () => handleDeleteItem(item));
        },
      });

      const sheetTitle =
        item.attachment?.originalName ||
        (item.content.length > 26 ? `${item.content.slice(0, 26)}...` : item.content) ||
        '随心记操作';

      setContextSheet({
        title: sheetTitle,
        subtitle: isTemp ? '临时 20 分钟保留' : '永久保留',
        items: sheetItems,
      });
    },
    [
      accentColor,
      router,
      handleCopyItem,
      handleOpenSafeLink,
      handleExtendItem,
      handlePromoteItem,
      handleDeleteItem,
    ]
  );

  const handleFolderLongPress = useCallback(
    (folder: QuickVirtualFolder) => {
      triggerHaptic('light');
      const storageScope = folder.storageType;
      const hasTemp = storageScope === 'temp';

      const sheetItems: ActionSheetItem[] = [
        {
          key: 'enter',
          label: '进入文件夹',
          icon: 'folder-open-outline',
          onPress: () => {
            setCurrentPath(folder.fullPath);
            setActiveFolderScope(folder.storageType);
          },
        },
        {
          key: 'zip',
          label: '打包下载 ZIP',
          icon: 'archive-outline',
          onPress: async () => {
            try {
              const url = await quickNotesApi.getQuickFolderDownloadUrl(
                folder.topLevelFolder,
                storageScope
              );
              Linking.openURL(url).catch(() => showNotice('下载失败', '无法打开打包下载链接'));
            } catch (err: unknown) {
              showNotice('下载失败', getErrorMessage(err, '获取下载链接失败'));
            }
          },
        },
      ];

      if (hasTemp) {
        sheetItems.push({
          key: 'promote-folder',
          label: '整包转为永久',
          icon: 'bookmark-outline',
          color: Daylight.emerald,
          onPress: async () => {
            try {
              await quickNotesApi.promoteQuickFolder(folder.topLevelFolder);
              await runDeltaSync();
            } catch (err: unknown) {
              showNotice('操作失败', getErrorMessage(err, '整包转永久失败'));
            }
          },
        });
      }

      sheetItems.push({
        key: 'delete-folder',
        label: '删除文件夹',
        icon: 'trash-outline',
        danger: true,
        dividerBefore: true,
        onPress: () => {
          confirmAction(
            '确认删除文件夹',
            `确定要彻底删除文件夹「${folder.name}」内 ${folder.items.length} 个文件吗？`,
            async () => {
              try {
                await quickNotesApi.deleteQuickFolder(folder.topLevelFolder, storageScope);
                await loadFullList(true);
              } catch (err: unknown) {
                showNotice('删除失败', getErrorMessage(err, '网络异常'));
              }
            }
          );
        },
      });

      setContextSheet({
        title: folder.name,
        subtitle: `${folder.items.length} 个文件 · ${formatBytes(folder.totalSize)}`,
        items: sheetItems,
      });
    },
    [setCurrentPath, setActiveFolderScope, runDeltaSync, loadFullList]
  );

  return {
    previewItem,
    setPreviewItem,
    convertTarget,
    setConvertTarget,
    contextSheet,
    setContextSheet,
    handleCopyItem,
    handlePromoteItem,
    handlePressItem,
    handleLongPressItem,
    handleFolderLongPress,
  };
}
