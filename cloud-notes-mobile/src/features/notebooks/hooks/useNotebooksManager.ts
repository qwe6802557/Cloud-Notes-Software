import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as notesApi from '../../../api/notesApi';
import { Note, Notebook } from '../../../api/types';
import { Config } from '../../../constants/Config';
import * as cryptoVault from '../../../utils/cryptoVault';
import { ActionSheetItem } from '../../../types/actionSheet';
import {
  confirmAction,
  getErrorMessage,
  showNotice,
  triggerHaptic,
} from '../../../utils/uiFeedback';
import { parseDisplayTitle } from '../../../utils/noteSnippet';
import {
  getNotebooksDataVersion,
  markNotebooksDataDirty,
  markNotebookSelected,
  markNotesDataDirty,
} from '../../../utils/notebookNavigationHelper';

export const DEFAULT_GRID_LIMIT = 4;

export interface NotebookPromptConfig {
  mode: 'create_notebook' | 'rename_notebook' | 'create_folder';
  notebook?: Notebook;
  title: string;
  placeholder: string;
  defaultValue: string;
  confirmLabel: string;
}

export interface NotebookContextSheetState {
  title: string;
  subtitle: string;
  items: ActionSheetItem[];
}

/**
 * 笔记本空间列表、顶层子项拉取与上下文操作管理
 */
export function useNotebooksManager() {
  const router = useRouter();

  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [selectedNotebookId, setSelectedNotebookId] = useState<string | null>(null);
  const [currentItems, setCurrentItems] = useState<Note[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showAllNotebooks, setShowAllNotebooks] = useState(false);

  const hasLoadedOnceRef = useRef(false);
  const lastFetchTimeRef = useRef(0);
  const loadedNotebooksVersionRef = useRef(-1);
  const selectedNbIdRef = useRef<string | null>(null);
  const itemsFetchSeqRef = useRef(0);

  const [showVaultModal, setShowVaultModal] = useState(false);
  const [pendingEncryptNotebook, setPendingEncryptNotebook] = useState<Notebook | null>(null);
  const [contextSheet, setContextSheet] = useState<NotebookContextSheetState | null>(null);
  const [promptConfig, setPromptConfig] = useState<NotebookPromptConfig | null>(null);

  const loadNotebookChildren = useCallback(async (notebookId: string) => {
    const seq = ++itemsFetchSeqRef.current;
    setIsLoadingItems(true);
    try {
      const res = await notesApi.getNotebookNotes(notebookId, { parentId: 'null' });
      if (seq !== itemsFetchSeqRef.current) return;
      setCurrentItems(res.code === 200 && Array.isArray(res.data) ? res.data : []);
    } catch {
      if (seq === itemsFetchSeqRef.current) {
        setCurrentItems([]);
      }
    } finally {
      if (seq === itemsFetchSeqRef.current) {
        setIsLoadingItems(false);
      }
    }
  }, []);

  const loadNotebooks = useCallback(
    async (isRefresh = false) => {
      const isFirstLoad = !hasLoadedOnceRef.current;
      const now = Date.now();
      const currentVersion = getNotebooksDataVersion();
      const hasMutations = currentVersion !== loadedNotebooksVersionRef.current;

      if (!isRefresh && !isFirstLoad && !hasMutations && now - lastFetchTimeRef.current < 30000) {
        return;
      }

      try {
        if (isRefresh) {
          setIsRefreshing(true);
        } else if (isFirstLoad) {
          setIsLoading(true);
        }

        const res = await notesApi.getNotebooks();
        if (res.code === 200 && Array.isArray(res.data)) {
          const sorted = [...res.data].sort((a, b) => {
            const aDef = Boolean(a.isDefault || (a.title || a.name) === '默认笔记本');
            const bDef = Boolean(b.isDefault || (b.title || b.name) === '默认笔记本');
            if (aDef && !bDef) return -1;
            if (!aDef && bDef) return 1;
            return 0;
          });
          setNotebooks(sorted);
          lastFetchTimeRef.current = Date.now();
          loadedNotebooksVersionRef.current = getNotebooksDataVersion();

          const nextSelectedId =
            (selectedNbIdRef.current &&
              sorted.some(nb => nb._id === selectedNbIdRef.current) &&
              selectedNbIdRef.current) ||
            sorted[0]?._id ||
            null;

          if (nextSelectedId) {
            selectedNbIdRef.current = nextSelectedId;
            setSelectedNotebookId(nextSelectedId);
            void loadNotebookChildren(nextSelectedId);
          } else {
            setCurrentItems([]);
          }
        }
      } catch (err: unknown) {
        console.warn('Fetch notebooks failed:', getErrorMessage(err, '网络异常'));
      } finally {
        hasLoadedOnceRef.current = true;
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [loadNotebookChildren]
  );

  useFocusEffect(
    useCallback(() => {
      void loadNotebooks();
    }, [loadNotebooks])
  );

  const handleToggleNotebookEncryption = useCallback(
    async (notebook: Notebook) => {
      const nextStatus = !notebook.isEncrypted;
      if (nextStatus && !cryptoVault.hasSessionKey()) {
        setPendingEncryptNotebook(notebook);
        setShowVaultModal(true);
        return;
      }

      try {
        const res = await notesApi.updateNotebook(notebook._id, { isEncrypted: nextStatus });
        if (res.code === 200) {
          markNotebooksDataDirty();
          showNotice('提示', nextStatus ? '已设为私密笔记本' : '已解除私密保护');
          void loadNotebooks(true);
        } else {
          throw new Error(res.message);
        }
      } catch (err: unknown) {
        showNotice('操作失败', getErrorMessage(err, '网络异常'));
      }
    },
    [loadNotebooks]
  );

  const handleDeleteNotebook = useCallback(
    async (notebook: Notebook) => {
      try {
        const res = await notesApi.deleteNotebook(notebook._id);
        if (res?.code === 200 || res?.data !== undefined) {
          markNotebooksDataDirty();
          markNotesDataDirty();
          showNotice('已删除', '笔记本及所属目录已移入回收站');
          void loadNotebooks(true);
        } else {
          throw new Error(res?.message || '删除失败');
        }
      } catch (err: unknown) {
        showNotice('删除失败', getErrorMessage(err, '默认笔记本不可删除或网络异常'));
      }
    },
    [loadNotebooks]
  );

  const handleNotebookLongPress = useCallback(
    (notebook: Notebook) => {
      triggerHaptic('light');
      const nbTitle = parseDisplayTitle(notebook.title || notebook.name || '笔记本').title;
      const isDefaultNb = Boolean(notebook.isDefault || nbTitle === '默认笔记本');
      const isEncrypted = Boolean(notebook.isEncrypted);

      const items: ActionSheetItem[] = [
        {
          key: 'new-note',
          label: '在此新建笔记',
          icon: 'document-text-outline',
          onPress: () => {
            router.push({
              pathname: '/note/edit',
              params: { notebookId: notebook._id },
            });
          },
        },
        {
          key: 'new-folder',
          label: '在此新建文件夹',
          icon: 'folder-outline',
          onPress: () => {
            setPromptConfig({
              mode: 'create_folder',
              notebook,
              title: '新建文件夹',
              placeholder: '请输入文件夹名称',
              defaultValue: '',
              confirmLabel: '确定',
            });
          },
        },
        {
          key: 'rename',
          label: '重命名笔记本',
          icon: 'create-outline',
          onPress: () => {
            setPromptConfig({
              mode: 'rename_notebook',
              notebook,
              title: '重命名笔记本',
              placeholder: '请输入笔记本名称',
              defaultValue: notebook.title || notebook.name || '',
              confirmLabel: '确定',
            });
          },
        },
        {
          key: 'encrypt',
          label: isEncrypted ? '解除私密保护' : '设为私密笔记本',
          icon: isEncrypted ? 'lock-open-outline' : 'lock-closed-outline',
          onPress: () => void handleToggleNotebookEncryption(notebook),
        },
        {
          key: 'delete',
          label: isDefaultNb ? '默认笔记本不可删除' : '删除笔记本',
          icon: 'trash-outline',
          danger: !isDefaultNb,
          disabled: isDefaultNb,
          dividerBefore: true,
          onPress: () => {
            confirmAction(
              '确认删除笔记本',
              `确定要删除笔记本“${nbTitle}”及其内部笔记吗？`,
              () => handleDeleteNotebook(notebook)
            );
          },
        },
      ];

      setContextSheet({
        title: nbTitle,
        subtitle: `${notebook.noteCount ?? 0} 篇 · ${isDefaultNb ? '默认笔记本' : '笔记本'}`,
        items,
      });
    },
    [handleDeleteNotebook, handleToggleNotebookEncryption, router]
  );

  const handleSelectNotebookCard = useCallback(
    (notebook: Notebook) => {
      if (selectedNotebookId === notebook._id) return;
      selectedNbIdRef.current = notebook._id;
      setSelectedNotebookId(notebook._id);
      void loadNotebookChildren(notebook._id);
    },
    [loadNotebookChildren, selectedNotebookId]
  );

  const handleOpenInWorkspace = useCallback(
    async (notebook: Notebook) => {
      await AsyncStorage.setItem(Config.storageKeys.activeNotebookId, notebook._id);
      const { selectionSeq } = markNotebookSelected(notebook._id);
      router.navigate({
        pathname: '/(tabs)',
        params: {
          notebookId: notebook._id,
          nbSelectSeq: String(selectionSeq),
        },
      });
    },
    [router]
  );

  const handleOpenCreateNotebook = useCallback(() => {
    setPromptConfig({
      mode: 'create_notebook',
      title: '新建笔记本',
      placeholder: '请输入笔记本标题 (如：面试复习、读书笔记)',
      defaultValue: '',
      confirmLabel: '创建',
    });
  }, []);

  const handlePromptConfirm = useCallback(
    async (value: string) => {
      if (!promptConfig) return;
      try {
        if (promptConfig.mode === 'create_notebook') {
          const res = await notesApi.createNotebook({ title: value });
          if (res.code !== 200) {
            throw new Error(res.message || '创建失败');
          }
          markNotebooksDataDirty();
          showNotice('成功', '笔记本创建成功');
        } else if (promptConfig.mode === 'rename_notebook' && promptConfig.notebook) {
          await notesApi.updateNotebook(promptConfig.notebook._id, {
            name: value,
            title: value,
          });
          markNotebooksDataDirty();
        } else if (promptConfig.mode === 'create_folder' && promptConfig.notebook) {
          const nb = promptConfig.notebook;
          await notesApi.createNote({
            title: value,
            content: '',
            type: 'folder',
            notebookId: nb._id,
            parentId: null,
          });
          markNotesDataDirty();
          showNotice(
            '已创建',
            `已在「${parseDisplayTitle(nb.title || nb.name).title}」创建文件夹`
          );
        }
        void loadNotebooks(true);
      } catch (err: unknown) {
        showNotice('操作失败', getErrorMessage(err, '网络异常'));
      }
    },
    [loadNotebooks, promptConfig]
  );

  const selectedNotebook = useMemo(
    () => notebooks.find(nb => nb._id === selectedNotebookId) || notebooks[0] || null,
    [notebooks, selectedNotebookId]
  );

  const visibleNotebooks = useMemo(() => {
    if (showAllNotebooks || notebooks.length <= DEFAULT_GRID_LIMIT) {
      return notebooks;
    }
    const base = notebooks.slice(0, DEFAULT_GRID_LIMIT);
    const selectedIdx = notebooks.findIndex(nb => nb._id === selectedNotebookId);
    if (selectedIdx >= DEFAULT_GRID_LIMIT) {
      return [...notebooks.slice(0, DEFAULT_GRID_LIMIT - 1), notebooks[selectedIdx]];
    }
    return base;
  }, [notebooks, selectedNotebookId, showAllNotebooks]);

  const sortedChildren = useMemo(() => {
    const folders = currentItems.filter(it => it.type === 'folder');
    const docs = currentItems.filter(it => it.type !== 'folder');
    return [...folders, ...docs];
  }, [currentItems]);

  const selectedNbDisplayName = selectedNotebook
    ? parseDisplayTitle(selectedNotebook.title || selectedNotebook.name).title
    : '默认笔记本';

  const handleOpenChildItem = useCallback(
    (item: Note) => {
      if (item.type === 'folder') {
        router.push({
          pathname: '/folder/[id]',
          params: {
            id: item._id,
            title: item.title,
            notebookId: selectedNotebook?._id || '',
            notebookName: selectedNbDisplayName,
          },
        });
        return;
      }
      router.push({
        pathname: '/note/[id]',
        params: { id: item._id },
      });
    },
    [router, selectedNbDisplayName, selectedNotebook?._id]
  );

  const handleCreateFirstNote = useCallback(() => {
    if (!selectedNotebook) return;
    router.push({
      pathname: '/note/edit',
      params: { notebookId: selectedNotebook._id },
    });
  }, [router, selectedNotebook]);

  const handleCloseVaultModal = useCallback(() => {
    setShowVaultModal(false);
    setPendingEncryptNotebook(null);
  }, []);

  const handleVaultUnlocked = useCallback(() => {
    setShowVaultModal(false);
    if (pendingEncryptNotebook) {
      void handleToggleNotebookEncryption(pendingEncryptNotebook);
      setPendingEncryptNotebook(null);
    }
  }, [handleToggleNotebookEncryption, pendingEncryptNotebook]);

  const toggleShowAllNotebooks = useCallback(() => {
    setShowAllNotebooks(prev => !prev);
  }, []);

  return {
    notebooks,
    visibleNotebooks,
    selectedNotebook,
    selectedNbDisplayName,
    sortedChildren,
    isLoading,
    isLoadingItems,
    isRefreshing,
    showAllNotebooks,
    showVaultModal,
    contextSheet,
    promptConfig,
    loadNotebooks,
    handleSelectNotebookCard,
    handleNotebookLongPress,
    handleOpenInWorkspace,
    handleOpenCreateNotebook,
    handleOpenChildItem,
    handleCreateFirstNote,
    handlePromptConfirm,
    handleCloseVaultModal,
    handleVaultUnlocked,
    toggleShowAllNotebooks,
    closeContextSheet: () => setContextSheet(null),
    closePromptModal: () => setPromptConfig(null),
  };
}
