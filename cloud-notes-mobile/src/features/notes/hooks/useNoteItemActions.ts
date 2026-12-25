import { useCallback, useState } from 'react';
import { useRouter } from 'expo-router';
import * as notesApi from '../../../api/notesApi';
import { ActionSheetItem } from '../../../types/actionSheet';
import {
  NoteContextTarget,
  buildNoteFolderActionItems,
  copyNoteWikiLink,
  deleteNoteOrFolder,
  toggleItemEncryption,
} from '../../../utils/noteContextActions';
import { markNotesDataDirty } from '../../../utils/notebookNavigationHelper';
import { parseDisplayTitle } from '../../../utils/noteSnippet';
import { getErrorMessage, showNotice, triggerHaptic } from '../../../utils/uiFeedback';

export interface NoteActionItem extends NoteContextTarget {
  notebookId?: string;
  parentId?: string | null;
}

export interface NotePromptConfig {
  mode: 'rename' | 'create_folder';
  item: NoteActionItem;
  title: string;
  placeholder: string;
  defaultValue: string;
}

export interface NoteContextSheetState {
  title: string;
  subtitle: string;
  items: ActionSheetItem[];
}

/**
 * 复用笔记/文件夹长按动作面板、移动抽屉、重命名/新建子目录弹窗与加密解锁流程
 */
export function useNoteItemActions({
  fallbackNotebookId,
  resolveSubtitle,
  onToggleStar,
  onReload,
}: {
  fallbackNotebookId?: string | null;
  resolveSubtitle: (item: NoteActionItem) => string;
  onToggleStar: (item: NoteActionItem) => Promise<void>;
  onReload: () => void;
}) {
  const router = useRouter();
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [moveTargetNote, setMoveTargetNote] = useState<NoteActionItem | null>(null);
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [pendingEncryptItem, setPendingEncryptItem] = useState<NoteActionItem | null>(null);
  const [contextSheet, setContextSheet] = useState<NoteContextSheetState | null>(null);
  const [promptConfig, setPromptConfig] = useState<NotePromptConfig | null>(null);

  const handleToggleEncryption = useCallback(
    async (item: NoteActionItem) => {
      await toggleItemEncryption(item, {
        onRequireVaultUnlock: () => {
          setPendingEncryptItem(item);
          setShowVaultModal(true);
        },
        onSuccess: onReload,
      });
    },
    [onReload]
  );

  const handleItemLongPress = useCallback(
    (item: NoteActionItem) => {
      triggerHaptic('light');
      const isFolder = item?.type === 'folder';
      const items = buildNoteFolderActionItems(item, {
        onToggleStar: target => void onToggleStar(target),
        onCopyWikiLink: target => void copyNoteWikiLink(target.title),
        onNewNoteInFolder: folder => {
          const targetId = folder._id || folder.id;
          router.push({
            pathname: '/note/edit',
            params: {
              notebookId: folder.notebookId || fallbackNotebookId || '',
              parentId: targetId || '',
            },
          });
        },
        onNewSubfolder: folder => {
          setPromptConfig({
            mode: 'create_folder',
            item: folder,
            title: '新建子文件夹',
            placeholder: '请输入子文件夹名称',
            defaultValue: '',
          });
        },
        onRename: target => {
          setPromptConfig({
            mode: 'rename',
            item: target,
            title: target.type === 'folder' ? '重命名文件夹' : '重命名笔记',
            placeholder: '请输入新名称',
            defaultValue: target.title || '',
          });
        },
        onMove: target => {
          setMoveTargetNote(target);
          setShowMoveModal(true);
        },
        onToggleEncryption: target => void handleToggleEncryption(target),
        onDelete: target => {
          void deleteNoteOrFolder(target, onReload);
        },
      });

      setContextSheet({
        title: parseDisplayTitle(item?.title).title || (isFolder ? '未命名文件夹' : '无标题笔记'),
        subtitle: resolveSubtitle(item),
        items,
      });
    },
    [fallbackNotebookId, resolveSubtitle, onToggleStar, router, handleToggleEncryption, onReload]
  );

  const handlePromptConfirm = useCallback(
    async (value: string) => {
      if (!promptConfig) return;
      const target = promptConfig.item;
      const targetId = target._id || target.id;
      if (!targetId) return;

      try {
        if (promptConfig.mode === 'rename') {
          await notesApi.updateNote(targetId, { title: value });
        } else {
          await notesApi.createNote({
            title: value,
            content: '',
            type: 'folder',
            notebookId: target.notebookId || fallbackNotebookId || '',
            parentId: targetId,
          });
        }
        markNotesDataDirty();
        onReload();
      } catch (err: unknown) {
        showNotice('操作失败', getErrorMessage(err, '网络异常'));
      }
    },
    [promptConfig, fallbackNotebookId, onReload]
  );

  const handleMoveSuccess = useCallback(() => {
    markNotesDataDirty();
    onReload();
    showNotice('成功', '已移动到新位置');
  }, [onReload]);

  const handleVaultUnlockSuccess = useCallback(() => {
    setShowVaultModal(false);
    if (pendingEncryptItem) {
      void handleToggleEncryption(pendingEncryptItem);
      setPendingEncryptItem(null);
    }
  }, [pendingEncryptItem, handleToggleEncryption]);

  return {
    showMoveModal,
    moveTargetNote,
    closeMoveModal: () => {
      setShowMoveModal(false);
      setMoveTargetNote(null);
    },
    showVaultModal,
    closeVaultModal: () => {
      setShowVaultModal(false);
      setPendingEncryptItem(null);
    },
    contextSheet,
    closeContextSheet: () => setContextSheet(null),
    promptConfig,
    closePrompt: () => setPromptConfig(null),
    handleItemLongPress,
    handlePromptConfirm,
    handleMoveSuccess,
    handleVaultUnlockSuccess,
  };
}
