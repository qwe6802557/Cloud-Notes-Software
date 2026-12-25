import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import * as notesApi from '../../../api/notesApi';
import { Note } from '../../../api/types';
import * as cryptoVault from '../../../utils/cryptoVault';
import { weaveBacklinksToText } from '../../../utils/weavingUtils';
import { mobileSearchEngine } from '../../../utils/search/mobileSearchEngine';
import { ConflictEntry, mobileSyncManager } from '../../../utils/storage/mobileSyncManager';
import { parseDisplayTitle } from '../../../utils/noteSnippet';
import { markNotesDataDirty } from '../../../utils/notebookNavigationHelper';
import {
  deleteNoteCache,
  getNoteCache,
  hasPendingMutationsForNote,
  resolveNoteId,
  saveNoteCache,
} from '../../../utils/storage/mobileNotesDB';
import {
  confirmAction,
  getErrorMessage,
  getHttpStatus,
  showNotice,
} from '../../../utils/uiFeedback';
import {
  BacklinkEntry,
  BacklinksState,
  TocItem,
  extractTocItems,
} from '../noteMarkdownHelper';

/**
 * 封装笔记阅读页数据加载、加密正文解密、反向双链回织、回滚同步与删除/移动状态联动
 */
export function useNoteDetail(id?: string) {
  const router = useRouter();
  const [note, setNote] = useState<Note | null>(null);
  const [notebookName, setNotebookName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState(() => mobileSyncManager.getSnapshot().status);
  const [tocList, setTocList] = useState<TocItem[]>([]);
  const [backlinksData, setBacklinksData] = useState<BacklinksState>({
    backlinks: [],
    unresolvedMentions: [],
    totalCount: 0,
  });

  const [isVaultUnlocked, setIsVaultUnlocked] = useState(cryptoVault.hasSessionKey());
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [decryptedContent, setDecryptedContent] = useState('');
  const [activeConflict, setActiveConflict] = useState<ConflictEntry | null>(null);
  const [isWeaving, setIsWeaving] = useState(false);

  const parseToc = useCallback((content: string) => {
    const items = extractTocItems(content);
    if (items.length > 0 || !content) {
      setTocList(items);
    }
  }, []);

  useEffect(() => {
    return cryptoVault.subscribeVaultLock(unlocked => {
      setIsVaultUnlocked(unlocked);
    });
  }, []);

  useEffect(() => {
    let active = true;
    const decryptCurrent = async () => {
      if (note?.isEncrypted && note.encryptedData) {
        if (isVaultUnlocked) {
          const pin = cryptoVault.getSessionKey();
          if (pin) {
            try {
              const plain = await cryptoVault.decryptNote(note.encryptedData, pin);
              if (!active) return;
              setDecryptedContent(plain);
              parseToc(plain);
            } catch (err) {
              console.warn('Failed to decrypt note:', err);
            }
          }
        } else {
          setDecryptedContent('');
        }
      }
    };
    void decryptCurrent();
    return () => {
      active = false;
    };
  }, [note?.isEncrypted, note?.encryptedData, isVaultUnlocked, parseToc]);

  const fetchBacklinks = useCallback(async () => {
    if (!id) return;
    const resolvedId = await resolveNoteId(id);
    if (resolvedId.startsWith('local_')) return;
    try {
      const res = await notesApi.getNoteBacklinks(resolvedId);
      const data = res?.data as
        | {
            backlinks?: BacklinkEntry[];
            unresolvedBacklinks?: BacklinkEntry[];
            unresolvedMentions?: BacklinkEntry[];
          }
        | undefined;
      if (data) {
        const backlinks = data.backlinks || [];
        const unresolved = data.unresolvedBacklinks || data.unresolvedMentions || [];
        setBacklinksData({
          backlinks,
          unresolvedMentions: unresolved,
          totalCount: backlinks.length + unresolved.length,
        });
      }
    } catch {}
  }, [id]);

  const fetchNote = useCallback(async () => {
    if (!id) return;
    const resolvedId = await resolveNoteId(id);
    let hasLocalData = false;
    let hasLocalDirtyOrPending = false;

    try {
      const localCache = await getNoteCache(resolvedId);
      const pendingQueue = await hasPendingMutationsForNote(resolvedId);
      const hasConflict = mobileSyncManager.hasConflict(resolvedId);
      hasLocalDirtyOrPending = Boolean(localCache?.isDirty || pendingQueue || hasConflict);

      if (localCache) {
        hasLocalData = true;
        setNote({
          _id: localCache.id,
          title: localCache.title,
          content: localCache.content,
          notebookId: localCache.notebookId || '',
          parentId: localCache.parentId ?? null,
          isEncrypted: Boolean(localCache.isEncrypted),
          encryptedData: localCache.encryptedData ?? undefined,
          contentVersion: localCache.contentVersion,
          updatedAt: localCache.updatedAt,
          userId: '',
          createdAt: localCache.updatedAt,
        });
        parseToc(localCache.content);
        setIsLoading(false);
      }
    } catch {}

    if (resolvedId.startsWith('local_')) {
      if (!hasLocalData) setIsLoading(false);
      return;
    }

    try {
      if (!hasLocalData) setIsLoading(true);
      const res = await notesApi.getNoteDetail(resolvedId);
      if (res.code === 200 && res.data) {
        if (hasLocalDirtyOrPending && hasLocalData) {
          return;
        }
        setNote(res.data);
        parseToc(res.data.content);
        mobileSyncManager.setLastKnownRemoteUpdatedAt(
          res.data._id,
          res.data.updatedAt,
          res.data.isEncrypted ? (res.data.encryptedData ?? '') : res.data.content,
          res.data.contentVersion,
          res.data.title
        );
        await saveNoteCache({
          id: res.data._id,
          title: res.data.title,
          content: res.data.isEncrypted ? '' : res.data.content,
          notebookId: res.data.notebookId,
          parentId: res.data.parentId,
          isEncrypted: Boolean(res.data.isEncrypted),
          encryptedData: res.data.encryptedData ?? null,
          contentVersion: res.data.contentVersion,
          remoteUpdatedAt: res.data.updatedAt,
          updatedAt: res.data.updatedAt,
          lastSavedContent: res.data.isEncrypted ? '' : res.data.content,
          lastSyncedAt: new Date().toISOString(),
          isDirty: false,
        });
      }
    } catch (err: unknown) {
      if (!hasLocalData) {
        Alert.alert('加载失败', getErrorMessage(err, '无法获取笔记内容'));
      }
    } finally {
      setIsLoading(false);
    }
  }, [id, parseToc]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      void fetchNote();
      void fetchBacklinks();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchNote, fetchBacklinks]);

  useEffect(() => {
    if (!id) return undefined;
    let activeResolvedId = id;
    void resolveNoteId(id).then(r => {
      activeResolvedId = r;
      const existing = mobileSyncManager.getConflict(r);
      if (existing) setActiveConflict(existing);
    });

    const unsubSync = mobileSyncManager.subscribe(snapshot => {
      setSyncStatus(snapshot.status);
      const matched =
        snapshot.conflicts?.find(c => c.noteId === activeResolvedId || c.noteId === id) || null;
      setActiveConflict(matched);
    });

    const unsubResolved = mobileSyncManager.subscribeConflictResolved(resolvedId => {
      if (resolvedId === activeResolvedId || resolvedId === id) {
        void fetchNote();
      }
    });

    return () => {
      unsubSync();
      unsubResolved();
    };
  }, [id, fetchNote]);

  useEffect(() => {
    const nbId = note?.notebookId;
    if (!nbId) return undefined;
    let active = true;
    void notesApi
      .getNotebooks()
      .then(res => {
        if (!active || res.code !== 200) return;
        const matched = (res.data || []).find(nb => nb._id === nbId);
        if (matched?.name || matched?.title) {
          setNotebookName(parseDisplayTitle(matched.name || matched.title).title);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [note?.notebookId]);

  const executeWeaveBacklinks = useCallback(
    async (
      targets: BacklinkEntry[],
      emptyMsg: string,
      successTitle: string,
      successMsg: (count: number) => string
    ) => {
      if (!id || !note || targets.length === 0) return;
      if (note.isEncrypted && (!isVaultUnlocked || !cryptoVault.hasSessionKey())) {
        setShowVaultModal(true);
        Alert.alert('需要解锁', '私密笔记需先解锁安全箱后才能回织反向双链');
        return;
      }

      try {
        setIsWeaving(true);
        const baseContent = note.isEncrypted ? decryptedContent : note.content || '';
        const { newContent, addedCount } = weaveBacklinksToText(baseContent, targets);
        if (addedCount === 0) {
          Alert.alert('提示', emptyMsg);
          return;
        }

        if (note.isEncrypted) {
          const sessionPin = cryptoVault.getSessionKey();
          const sessionSalt = cryptoVault.getSessionSalt();
          if (!sessionPin || !sessionSalt) {
            setShowVaultModal(true);
            Alert.alert('需要解锁', '私密笔记需先解锁安全箱后才能回织反向双链');
            return;
          }
          const encryptedData = await cryptoVault.encryptNote(newContent, sessionPin, sessionSalt);
          const updateRes = await notesApi.updateNote(id, {
            content: '',
            isEncrypted: true,
            encryptedData,
          });
          setDecryptedContent(newContent);
          if (updateRes.code === 200 && updateRes.data) {
            setNote(updateRes.data);
          } else {
            setNote(prev => (prev ? { ...prev, encryptedData } : prev));
          }
          parseToc(newContent);
        } else {
          const updateRes = await notesApi.updateNote(id, { content: newContent });
          if (updateRes.code === 200 && updateRes.data) {
            setNote(updateRes.data);
            parseToc(updateRes.data.content);
          } else {
            setNote(prev => (prev ? { ...prev, content: newContent } : prev));
            parseToc(newContent);
          }
        }

        await fetchBacklinks();
        Alert.alert(successTitle, successMsg(addedCount));
      } catch (err: unknown) {
        Alert.alert('回织失败', getErrorMessage(err, '网络连接异常'));
      } finally {
        setIsWeaving(false);
      }
    },
    [id, note, isVaultUnlocked, decryptedContent, parseToc, fetchBacklinks]
  );

  const handleWeaveBacklink = useCallback(
    async (item: BacklinkEntry) => {
      await executeWeaveBacklinks(
        [item],
        '当前笔记正文已包含该反向双链',
        '回织成功',
        () => `已在文末专区成功回织《${item.title}》反向双链`
      );
    },
    [executeWeaveBacklinks]
  );

  const handleWeaveAllBacklinks = useCallback(
    async (items: BacklinkEntry[]) => {
      await executeWeaveBacklinks(
        items,
        '所有反向双链已全部存在于当前正文中',
        '全部回织完成',
        count => `已在文末成功回织 ${count} 处反向双链`
      );
    },
    [executeWeaveBacklinks]
  );

  const handleDeleteNote = useCallback(() => {
    const executeDelete = async () => {
      try {
        if (!id) return;
        const targetId = note?._id || (await resolveNoteId(id));
        let queuedOffline = false;
        if (targetId.startsWith('local_')) {
          await mobileSyncManager.queueOfflineAction(targetId, 'delete');
          await deleteNoteCache(targetId);
          queuedOffline = true;
        } else {
          try {
            await notesApi.deleteNote(targetId);
            await deleteNoteCache(targetId);
          } catch (err: unknown) {
            if (!getHttpStatus(err)) {
              await mobileSyncManager.queueOfflineAction(targetId, 'delete');
              await deleteNoteCache(targetId);
              queuedOffline = true;
            } else {
              throw err;
            }
          }
        }
        mobileSearchEngine.removeDocument(targetId);
        markNotesDataDirty();
        showNotice(
          queuedOffline ? '已加入离线队列' : '已删除',
          queuedOffline ? '当前离线，删除操作已加入队列' : '笔记已成功删除'
        );
        router.back();
      } catch (err: unknown) {
        showNotice('删除失败', getErrorMessage(err));
      }
    };

    confirmAction('删除确认', '确定要将这篇笔记移入回收站吗？', executeDelete);
  }, [id, note, router]);

  const handleToggleStar = useCallback(async () => {
    if (!note) return;
    const nextStatus = !note.isStarred;
    setNote({ ...note, isStarred: nextStatus });
    try {
      await notesApi.updateNoteStarred(note._id, nextStatus);
      markNotesDataDirty();
    } catch (err: unknown) {
      if (!getHttpStatus(err)) {
        await mobileSyncManager.queueOfflineAction(note._id, 'star', { isStarred: nextStatus });
        markNotesDataDirty();
      } else {
        setNote({ ...note, isStarred: !nextStatus });
      }
    }
  }, [note]);

  const handleMoveSuccess = useCallback(
    (targetNotebookId: string, targetParentId: string | null) => {
      setNote(prev =>
        prev ? { ...prev, notebookId: targetNotebookId, parentId: targetParentId } : prev
      );
      if (note?._id) {
        void saveNoteCache({
          id: note._id,
          title: note.title,
          content: note.isEncrypted ? '' : note.content,
          notebookId: targetNotebookId,
          parentId: targetParentId,
          isEncrypted: Boolean(note.isEncrypted),
          encryptedData: note.encryptedData ?? null,
          updatedAt: new Date().toISOString(),
        });
      }
      markNotesDataDirty();
      Alert.alert('提示', '笔记已成功移动');
    },
    [note]
  );

  // 回滚历史版本后同步刷新 TOC、本地缓存、同步基准版本与列表脏标记
  const handleRollbackSuccess = useCallback(
    async (updatedNote: Note) => {
      setNote(updatedNote);
      const savedUpdatedAt = updatedNote.updatedAt || new Date().toISOString();
      if (!updatedNote.isEncrypted) {
        parseToc(updatedNote.content || '');
        mobileSearchEngine.upsertDocument({
          id: updatedNote._id,
          title: updatedNote.title,
          snippet: updatedNote.content || '',
          notebookId: updatedNote.notebookId,
          updatedAt: savedUpdatedAt,
        });
      }
      mobileSyncManager.setLastKnownRemoteUpdatedAt(
        updatedNote._id,
        savedUpdatedAt,
        updatedNote.isEncrypted ? (updatedNote.encryptedData ?? '') : updatedNote.content,
        updatedNote.contentVersion,
        updatedNote.title
      );
      await saveNoteCache({
        id: updatedNote._id,
        title: updatedNote.title,
        content: updatedNote.isEncrypted ? '' : updatedNote.content,
        notebookId: updatedNote.notebookId,
        parentId: updatedNote.parentId,
        isEncrypted: Boolean(updatedNote.isEncrypted),
        encryptedData: updatedNote.encryptedData ?? null,
        contentVersion: updatedNote.contentVersion,
        remoteUpdatedAt: savedUpdatedAt,
        updatedAt: savedUpdatedAt,
        lastSavedContent: updatedNote.isEncrypted ? '' : updatedNote.content,
        lastSyncedAt: new Date().toISOString(),
        isDirty: false,
      });
      markNotesDataDirty();
    },
    [parseToc]
  );

  const handleExecuteCreateWikiNote = useCallback(
    async (targetTitle: string, onClosePeek: () => void) => {
      try {
        let targetNbId = note ? note.notebookId : undefined;
        if (!targetNbId) {
          const nbRes = await notesApi.getNotebooks();
          targetNbId = nbRes?.data?.[0]?._id;
        }
        if (!targetNbId) {
          Alert.alert('提示', '未找到可用的笔记本，请先创建笔记本');
          return;
        }
        const createRes = await notesApi.createNote({
          title: targetTitle,
          content: '',
          notebookId: targetNbId,
        });
        if (createRes?.code === 200 && createRes.data) {
          markNotesDataDirty();
          onClosePeek();
          router.push({
            pathname: '/note/edit',
            params: { id: createRes.data._id },
          });
        } else {
          throw new Error(createRes?.message || '创建失败');
        }
      } catch (err: unknown) {
        Alert.alert('创建失败', getErrorMessage(err, '网络连接异常'));
      }
    },
    [note, router]
  );

  return {
    note,
    notebookName,
    isLoading,
    syncStatus,
    tocList,
    backlinksData,
    isVaultUnlocked,
    showVaultModal,
    setShowVaultModal,
    decryptedContent,
    activeConflict,
    isWeaving,
    fetchNote,
    handleWeaveBacklink,
    handleWeaveAllBacklinks,
    handleDeleteNote,
    handleToggleStar,
    handleMoveSuccess,
    handleRollbackSuccess,
    handleExecuteCreateWikiNote,
  };
}
