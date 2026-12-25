import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as notesApi from '../../../api/notesApi';
import { Note } from '../../../api/types';
import { Config } from '../../../constants/Config';
import {
  getNoteCache,
  hasPendingMutationsForNote,
  resolveNoteId,
  saveNoteCache,
} from '../../../utils/storage/mobileNotesDB';
import {
  ConflictEntry,
  ConflictStrategy,
  computeInMemoryContentDigest,
  mobileSyncManager,
} from '../../../utils/storage/mobileSyncManager';
import { mobileSearchEngine } from '../../../utils/search/mobileSearchEngine';
import { markNotesDataDirty } from '../../../utils/notebookNavigationHelper';
import * as cryptoVault from '../../../utils/cryptoVault';
import { getErrorMessage, getHttpStatus } from '../../../utils/uiFeedback';

interface StoredDraftPayload {
  title?: string;
  content?: string;
  isEncrypted?: boolean;
  encryptedData?: string;
  notebookId?: string;
  savedAt?: number;
  needsUnlock?: boolean;
}

async function readStoredDraft(draftKey: string): Promise<StoredDraftPayload | null> {
  try {
    const raw = await AsyncStorage.getItem(draftKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraftPayload;
    if (parsed?.isEncrypted && parsed?.encryptedData) {
      if (cryptoVault.hasSessionKey()) {
        const plain = await cryptoVault.decryptNote(
          parsed.encryptedData,
          cryptoVault.getSessionKey()!
        );
        return { ...parsed, content: plain };
      }
      return { ...parsed, needsUnlock: true };
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 管理笔记编辑页本地优先加载、草稿持久化、防抖增量上云、手动保存/新建与冲突回滚同步
 */
export function useNoteEditorSync({
  id,
  initialNotebookId,
  initialParentId,
}: {
  id?: string;
  initialNotebookId?: string;
  initialParentId?: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [notebookId, setNotebookId] = useState(initialNotebookId || '');
  const [isLoading, setIsLoading] = useState(Boolean(id));
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | null>(null);
  const [baseVersion, setBaseVersion] = useState<number | undefined>(undefined);
  const [resolvedNoteId, setResolvedNoteId] = useState(id || '');
  const [isDirty, setIsDirty] = useState(false);
  const [isEncrypted, setIsEncrypted] = useState(false);
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [vaultUnlockTick, setVaultUnlockTick] = useState(0);
  const [activeConflict, setActiveConflict] = useState<ConflictEntry | null>(null);
  const [conflictModalVisible, setConflictModalVisible] = useState(false);

  const isDirtyRef = useRef(false);
  const baseVersionRef = useRef<number | undefined>(undefined);
  const syncSeqRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  useEffect(() => {
    baseVersionRef.current = baseVersion;
  }, [baseVersion]);

  const reloadResolvedLocalCache = useCallback(async (targetNoteId: string) => {
    const resolvedId = await resolveNoteId(targetNoteId);
    const cached = await getNoteCache(resolvedId);
    if (!cached) return;

    let restoredContent = cached.content || '';
    if (cached.isEncrypted && cached.encryptedData) {
      if (cryptoVault.hasSessionKey()) {
        try {
          restoredContent = await cryptoVault.decryptNote(
            cached.encryptedData,
            cryptoVault.getSessionKey()!
          );
        } catch (err) {
          console.warn('Failed to decrypt resolved cache:', err);
        }
      } else {
        setShowVaultModal(true);
      }
    }

    setTitle(cached.title || '');
    setContent(restoredContent);
    setIsEncrypted(Boolean(cached.isEncrypted));
    setBaseUpdatedAt(cached.remoteUpdatedAt || cached.updatedAt || null);
    setBaseVersion(cached.contentVersion);
    baseVersionRef.current = cached.contentVersion;
    setIsDirty(Boolean(cached.isDirty));
    isDirtyRef.current = Boolean(cached.isDirty);
    if (cached.notebookId) setNotebookId(cached.notebookId);
  }, []);

  useEffect(() => {
    const targetId = resolvedNoteId || id;
    if (!targetId) return undefined;

    const unsubscribeSync = mobileSyncManager.subscribe(snapshot => {
      const matched = snapshot.conflicts?.find(c => c.noteId === targetId) || null;
      setActiveConflict(matched);
    });

    const unsubscribeResolved = mobileSyncManager.subscribeConflictResolved(
      (resolvedId, strategy) => {
        if (resolvedId === targetId && strategy !== 'keep_local') {
          void reloadResolvedLocalCache(resolvedId);
        }
      }
    );

    const unsubscribeSynced = mobileSyncManager.subscribeNoteSynced(event => {
      if (!isMountedRef.current || event.noteId !== targetId) return;
      if (event.updatedAt) setBaseUpdatedAt(event.updatedAt);
      if (typeof event.contentVersion === 'number') {
        setBaseVersion(event.contentVersion);
        baseVersionRef.current = event.contentVersion;
      }
    });

    return () => {
      unsubscribeSync();
      unsubscribeResolved();
      unsubscribeSynced();
    };
  }, [id, resolvedNoteId, reloadResolvedLocalCache]);

  // 本地缓存与自动草稿优先上屏，SWR 后台对齐绝不覆盖未同步本地修改
  useEffect(() => {
    let cancelled = false;

    const fetchNote = async () => {
      if (!id) {
        const parsed = await readStoredDraft(`${Config.storageKeys.draftsPrefix}new`);
        if (cancelled) return;
        if (parsed) {
          if (parsed.needsUnlock) {
            setShowVaultModal(true);
          } else {
            if (parsed.title) setTitle(parsed.title);
            if (parsed.content) setContent(parsed.content);
            if (parsed.isEncrypted) setIsEncrypted(true);
            if (parsed.notebookId) setNotebookId(parsed.notebookId);
          }
        }
        setIsLoading(false);
        return;
      }

      const targetId = await resolveNoteId(id);
      if (cancelled) return;
      setResolvedNoteId(targetId);

      let cacheHasDirtyState = false;

      try {
        const localCache = await getNoteCache(targetId);
        const draftPrimary = await readStoredDraft(`${Config.storageKeys.draftsPrefix}${targetId}`);
        const draftFallback =
          targetId !== id
            ? await readStoredDraft(`${Config.storageKeys.draftsPrefix}${id}`)
            : null;
        const draft = draftPrimary || draftFallback;

        const cacheTime = localCache?.updatedAt ? new Date(localCache.updatedAt).getTime() : 0;
        const draftTime = typeof draft?.savedAt === 'number' ? draft.savedAt : 0;
        const hasPendingQueue = await hasPendingMutationsForNote(targetId);
        const hasConflict = mobileSyncManager.hasConflict(targetId);

        if (draft && !draft.needsUnlock && (draftTime > cacheTime || !localCache)) {
          cacheHasDirtyState = true;
          setTitle(draft.title || '');
          setContent(draft.content || '');
          setIsEncrypted(Boolean(draft.isEncrypted ?? localCache?.isEncrypted));
          if (draft.notebookId) setNotebookId(draft.notebookId);
          setBaseUpdatedAt(localCache?.remoteUpdatedAt || localCache?.updatedAt || null);
          setBaseVersion(localCache?.contentVersion);
          baseVersionRef.current = localCache?.contentVersion;
          setIsDirty(true);
          isDirtyRef.current = true;
          setIsLoading(false);
        } else if (draft?.needsUnlock) {
          setShowVaultModal(true);
        } else if (localCache) {
          cacheHasDirtyState = Boolean(localCache.isDirty || hasPendingQueue || hasConflict);
          let localPlainContent = localCache.content || '';
          if (localCache.isEncrypted && localCache.encryptedData) {
            if (cryptoVault.hasSessionKey()) {
              try {
                localPlainContent = await cryptoVault.decryptNote(
                  localCache.encryptedData,
                  cryptoVault.getSessionKey()!
                );
              } catch (err) {
                console.warn('Failed to decrypt local cache:', err);
              }
            } else {
              setShowVaultModal(true);
            }
          }
          if (!cancelled) {
            setTitle(localCache.title || '');
            setContent(localPlainContent);
            setIsEncrypted(Boolean(localCache.isEncrypted));
            if (localCache.notebookId) setNotebookId(localCache.notebookId);
            setBaseUpdatedAt(localCache.remoteUpdatedAt || localCache.updatedAt || null);
            setBaseVersion(localCache.contentVersion);
            baseVersionRef.current = localCache.contentVersion;
            if (cacheHasDirtyState) {
              setIsDirty(true);
              isDirtyRef.current = true;
            }
            setIsLoading(false);
          }
        } else if (hasPendingQueue || hasConflict) {
          cacheHasDirtyState = true;
          isDirtyRef.current = true;
          setIsDirty(true);
        }
      } catch {}

      if (targetId.startsWith('local_') || cancelled) {
        setIsLoading(false);
        return;
      }

      try {
        const res = await notesApi.getNoteDetail(targetId);
        if (cancelled) return;
        if (res.code === 200 && res.data) {
          const remote = res.data;
          const stillHasDirtyEdits =
            cacheHasDirtyState ||
            isDirtyRef.current ||
            (await hasPendingMutationsForNote(targetId)) ||
            mobileSyncManager.hasConflict(targetId);

          if (stillHasDirtyEdits) {
            if (remote.notebookId) setNotebookId(prev => prev || remote.notebookId);
            return;
          }

          setIsEncrypted(Boolean(remote.isEncrypted));
          let noteContent = remote.content || '';
          if (remote.isEncrypted && remote.encryptedData) {
            if (cryptoVault.hasSessionKey()) {
              try {
                noteContent = await cryptoVault.decryptNote(
                  remote.encryptedData,
                  cryptoVault.getSessionKey()!
                );
              } catch (err) {
                console.warn('Failed to decrypt:', err);
              }
            } else {
              setShowVaultModal(true);
            }
          }
          if (cancelled) return;

          mobileSyncManager.setLastKnownRemoteUpdatedAt(
            targetId,
            remote.updatedAt,
            remote.isEncrypted ? (remote.encryptedData ?? '') : noteContent,
            remote.contentVersion,
            remote.title,
            computeInMemoryContentDigest(noteContent)
          );
          setTitle(remote.title || '');
          setContent(noteContent);
          setBaseUpdatedAt(remote.updatedAt || null);
          setBaseVersion(remote.contentVersion);
          baseVersionRef.current = remote.contentVersion;
          setIsDirty(false);
          isDirtyRef.current = false;
          setNotebookId(remote.notebookId);

          await saveNoteCache({
            id: targetId,
            title: remote.title || '',
            content: remote.isEncrypted ? '' : (remote.content || ''),
            notebookId: remote.notebookId,
            parentId: remote.parentId,
            isEncrypted: Boolean(remote.isEncrypted),
            encryptedData: remote.encryptedData ?? null,
            contentVersion: remote.contentVersion,
            remoteUpdatedAt: remote.updatedAt,
            updatedAt: remote.updatedAt,
            lastSavedContent: remote.isEncrypted ? '' : (remote.content || ''),
            lastSyncedAt: new Date().toISOString(),
            isDirty: false,
          });
        }
      } catch {
        // 离线无网时静默依靠本地快照继续编辑
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void fetchNote();
    return () => {
      cancelled = true;
    };
  }, [id, vaultUnlockTick]);

  // 自动保存本地草稿（加密笔记仅写入密文）
  useEffect(() => {
    if (!isDirty) return undefined;
    if (!title && !content) return undefined;
    if (isEncrypted && !cryptoVault.hasSessionKey()) return undefined;

    const timer = setTimeout(async () => {
      try {
        const targetDraftId = resolvedNoteId || id || 'new';
        const draftKey = `${Config.storageKeys.draftsPrefix}${targetDraftId}`;
        if (isEncrypted && cryptoVault.hasSessionKey()) {
          const pin = cryptoVault.getSessionKey()!;
          const salt = cryptoVault.getSessionSalt() || '00'.repeat(16);
          const encryptedData = await cryptoVault.encryptNote(content, pin, salt);
          await AsyncStorage.setItem(
            draftKey,
            JSON.stringify({
              title,
              isEncrypted: true,
              encryptedData,
              notebookId,
              savedAt: Date.now(),
            })
          );
        } else {
          await AsyncStorage.setItem(
            draftKey,
            JSON.stringify({
              title,
              content,
              isEncrypted: false,
              notebookId,
              savedAt: Date.now(),
            })
          );
        }
      } catch {}
    }, 1500);

    return () => clearTimeout(timer);
  }, [isDirty, title, content, notebookId, id, resolvedNoteId, isEncrypted]);

  const dispatchAutoSync = useCallback(
    async (nextTitle: string, nextContent: string, encryptedOverride?: boolean) => {
      if (!id) return;
      const effectiveEncrypted =
        encryptedOverride !== undefined ? encryptedOverride : isEncrypted;
      const seq = ++syncSeqRef.current;

      if (effectiveEncrypted && !cryptoVault.hasSessionKey()) {
        setShowVaultModal(true);
        return;
      }

      const targetId = await resolveNoteId(id);
      if (!isMountedRef.current || seq !== syncSeqRef.current) return;

      let encryptedData: string | null = null;
      if (effectiveEncrypted) {
        const pin = cryptoVault.getSessionKey()!;
        const salt = cryptoVault.getSessionSalt() || '00'.repeat(16);
        encryptedData = await cryptoVault.encryptNote(nextContent, pin, salt);
        if (!isMountedRef.current || seq !== syncSeqRef.current) return;
      }

      const safePlainContent = effectiveEncrypted ? '' : nextContent;
      const contentDigest = computeInMemoryContentDigest(nextContent);
      const latestKnownVer = mobileSyncManager.getLastKnownVersion(targetId) ?? baseVersionRef.current;

      await mobileSyncManager.notifyLocalDirty(targetId, {
        title: nextTitle,
        content: safePlainContent,
        baseUpdatedAt,
        expectedVersion: latestKnownVer,
        notebookId,
        parentId: initialParentId || null,
        isEncrypted: effectiveEncrypted,
        encryptedData,
      });

      if (!isMountedRef.current || seq !== syncSeqRef.current) return;

      mobileSyncManager.scheduleAutoSync(
        targetId,
        {
          title: nextTitle,
          content: safePlainContent,
          baseUpdatedAt,
          expectedVersion: mobileSyncManager.getLastKnownVersion(targetId) ?? latestKnownVer,
          notebookId,
          parentId: initialParentId || null,
          isEncrypted: effectiveEncrypted,
          encryptedData,
          contentDigest,
          onSyncSuccess: syncRes => {
            if (!isMountedRef.current) return;
            markNotesDataDirty();
            if (syncRes?.resolvedId && syncRes.resolvedId !== resolvedNoteId) {
              setResolvedNoteId(syncRes.resolvedId);
            }
            if (seq === syncSeqRef.current) {
              setIsDirty(false);
              isDirtyRef.current = false;
              void AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}${id}`).catch(() => {});
              if (targetId !== id) {
                void AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}${targetId}`).catch(() => {});
              }
            }
            if (syncRes?.updatedAt) setBaseUpdatedAt(syncRes.updatedAt);
            if (typeof syncRes?.contentVersion === 'number') {
              setBaseVersion(syncRes.contentVersion);
              baseVersionRef.current = syncRes.contentVersion;
            }
          },
        },
        1500
      );
    },
    [id, isEncrypted, baseUpdatedAt, notebookId, initialParentId, resolvedNoteId]
  );

  const handleTitleChange = useCallback(
    (newTitle: string) => {
      setTitle(newTitle);
      setIsDirty(true);
      isDirtyRef.current = true;
      void dispatchAutoSync(newTitle, content);
    },
    [content, dispatchAutoSync]
  );

  const handleContentChange = useCallback(
    (newContent: string) => {
      setContent(newContent);
      setIsDirty(true);
      isDirtyRef.current = true;
      void dispatchAutoSync(title, newContent);
    },
    [title, dispatchAutoSync]
  );

  const handleToggleEncryption = useCallback(() => {
    if (!isEncrypted && !cryptoVault.hasSessionKey()) {
      setShowVaultModal(true);
      return;
    }
    const nextEncrypted = !isEncrypted;
    setIsEncrypted(nextEncrypted);
    setIsDirty(true);
    isDirtyRef.current = true;
    void dispatchAutoSync(title, content, nextEncrypted);
  }, [isEncrypted, title, content, dispatchAutoSync]);

  const handlePickImage = useCallback(
    async (onInsertMarkdown: (snippet: string) => void) => {
      try {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('需要权限', '请在系统设置中允许访问相册以上传笔记配图');
          return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          quality: 0.8,
        });
        if (result.canceled || !result.assets?.length) return;

        const asset = result.assets[0];
        setIsUploadingImage(true);
        const res = await notesApi.uploadNoteImage(asset);
        if (res.code === 200 && res.data?.url) {
          onInsertMarkdown(`\n![${asset.fileName || 'image'}](${res.data.url})\n`);
          Alert.alert('上传成功', '图片已插入至当前正文');
        } else {
          throw new Error(res.message || '上传失败');
        }
      } catch (err: unknown) {
        Alert.alert('图片上传错误', getErrorMessage(err, '网络连接异常'));
      } finally {
        setIsUploadingImage(false);
      }
    },
    []
  );

  const handleSave = useCallback(async () => {
    if (isSaving) return;
    if (!title.trim()) {
      Alert.alert('提示', '请输入笔记标题');
      return;
    }

    try {
      setIsSaving(true);
      if (id) {
        syncSeqRef.current += 1;
        const targetId = await resolveNoteId(id);
        let encryptedData: string | null = null;
        if (isEncrypted) {
          if (!cryptoVault.hasSessionKey()) {
            setIsSaving(false);
            setShowVaultModal(true);
            return;
          }
          const pin = cryptoVault.getSessionKey()!;
          const salt = cryptoVault.getSessionSalt() || '00'.repeat(16);
          encryptedData = await cryptoVault.encryptNote(content, pin, salt);
        }

        const contentDigest = computeInMemoryContentDigest(content);
        const authoritativeVersion =
          mobileSyncManager.getLastKnownVersion(targetId) ?? baseVersionRef.current;

        const syncRes = await mobileSyncManager.syncNote(targetId, {
          title: title.trim(),
          content: isEncrypted ? '' : content,
          baseUpdatedAt,
          expectedVersion: authoritativeVersion,
          notebookId,
          parentId: initialParentId || null,
          isEncrypted,
          encryptedData,
          saveType: 'manual',
          contentDigest,
        });

        if (syncRes.conflict) {
          setIsSaving(false);
          setConflictModalVisible(true);
          return;
        }

        if (!syncRes.success && !syncRes.offline) {
          Alert.alert('保存失败', getErrorMessage(syncRes.error, '保存失败，请稍后重试'));
          return;
        }

        if (syncRes.updatedAt) setBaseUpdatedAt(syncRes.updatedAt);
        if (typeof syncRes.contentVersion === 'number') {
          setBaseVersion(syncRes.contentVersion);
          baseVersionRef.current = syncRes.contentVersion;
        }

        setIsDirty(false);
        isDirtyRef.current = false;
        markNotesDataDirty();
        await AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}${id}`);
        if (targetId !== id) {
          await AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}${targetId}`);
        }

        if (syncRes.forked && syncRes.forkedNote) {
          Alert.alert(
            '已生成冲突副本',
            `检测到云端存在并发修改，本地内容已另存为：${syncRes.forkedNote.title}`
          );
        } else if (syncRes.offline) {
          Alert.alert('已离线安全落盘', '当前处于无网络环境，修改已牢固保存在本地并加入重试队列');
        } else {
          Alert.alert('成功', '笔记已保存');
        }
        router.back();
        return;
      }

      let targetNbId = notebookId;
      if (!targetNbId) {
        try {
          const nbRes = await notesApi.getNotebooks();
          if (nbRes.code === 200 && nbRes.data.length > 0) {
            targetNbId = nbRes.data[0]._id;
          }
        } catch {}
      }

      let createEncryptedData: string | null = null;
      if (isEncrypted) {
        if (!cryptoVault.hasSessionKey()) {
          setIsSaving(false);
          setShowVaultModal(true);
          return;
        }
        const pin = cryptoVault.getSessionKey()!;
        const salt = cryptoVault.getSessionSalt() || '00'.repeat(16);
        createEncryptedData = await cryptoVault.encryptNote(content, pin, salt);
      }

      const syncState = mobileSyncManager.getSnapshot();
      if (!syncState.isOnline) {
        await mobileSyncManager.createOfflineNote({
          title: title.trim(),
          content: isEncrypted ? '' : content,
          notebookId: targetNbId,
          parentId: initialParentId || null,
          isEncrypted,
          encryptedData: createEncryptedData,
        });
        setIsDirty(false);
        isDirtyRef.current = false;
        markNotesDataDirty();
        await AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}new`);
        Alert.alert('已离线安全落盘', '当前处于无网络环境，新建笔记已牢固保存在本地并加入重试队列');
        router.back();
        return;
      }

      try {
        const clientId = `mobile_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const res = await notesApi.createNote({
          title: title.trim(),
          content: isEncrypted ? '' : content,
          notebookId: targetNbId,
          parentId: initialParentId || null,
          isEncrypted,
          encryptedData: createEncryptedData,
          clientId,
        });

        if (res.code === 200 && res.data) {
          const created = res.data as Note & { id?: string };
          const newId = created._id || created.id || '';
          if (newId) {
            await saveNoteCache({
              id: newId,
              title: created.title,
              content: created.isEncrypted ? '' : created.content,
              notebookId: created.notebookId,
              parentId: created.parentId,
              isEncrypted: Boolean(created.isEncrypted),
              encryptedData: created.encryptedData ?? createEncryptedData ?? null,
              contentVersion: created.contentVersion,
              remoteUpdatedAt: created.updatedAt,
              updatedAt: created.updatedAt,
              lastSavedContent: created.isEncrypted ? '' : created.content,
              lastSyncedAt: new Date().toISOString(),
              isDirty: false,
            });
            if (!created.isEncrypted) {
              mobileSearchEngine.upsertDocument({
                id: newId,
                title: created.title,
                snippet: created.content || '',
                notebookId: created.notebookId,
                updatedAt: created.updatedAt,
              });
            }
          }
          markNotesDataDirty();
          await AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}new`);
          Alert.alert('成功', '笔记已创建');
          router.back();
        } else {
          throw new Error(res.message || '创建笔记失败');
        }
      } catch (err: unknown) {
        const status = getHttpStatus(err);
        // 明确 4xx 客户端校验错误直接提示用户，严禁伪装成弱网写入离线队列
        if (status && status >= 400 && status < 500) {
          Alert.alert('创建失败', getErrorMessage(err, '创建笔记失败，请检查输入'));
          return;
        }
        await mobileSyncManager.createOfflineNote({
          title: title.trim(),
          content: isEncrypted ? '' : content,
          notebookId: targetNbId,
          parentId: initialParentId || null,
          isEncrypted,
          encryptedData: createEncryptedData,
        });
        setIsDirty(false);
        isDirtyRef.current = false;
        markNotesDataDirty();
        await AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}new`);
        Alert.alert('已离线安全落盘', '网络连接异常，新建笔记已在本地安全落盘，后台将自动重试同步');
        router.back();
      }
    } finally {
      setIsSaving(false);
    }
  }, [isSaving, title, id, isEncrypted, content, baseUpdatedAt, notebookId, initialParentId, router]);

  const handleRollbackSuccess = useCallback(
    (updatedNote: Note) => {
      const rollbackTitle = updatedNote.title || '';
      const rollbackContent = updatedNote.content || '';
      const rollbackId = resolvedNoteId || id!;
      syncSeqRef.current += 1;
      setTitle(rollbackTitle);
      setContent(rollbackContent);
      setIsDirty(false);
      isDirtyRef.current = false;
      if (updatedNote.updatedAt) setBaseUpdatedAt(updatedNote.updatedAt);
      if (typeof updatedNote.contentVersion === 'number') {
        setBaseVersion(updatedNote.contentVersion);
        baseVersionRef.current = updatedNote.contentVersion;
      }
      mobileSyncManager.setLastKnownRemoteUpdatedAt(
        rollbackId,
        updatedNote.updatedAt || new Date().toISOString(),
        updatedNote.isEncrypted ? (updatedNote.encryptedData ?? '') : rollbackContent,
        updatedNote.contentVersion,
        rollbackTitle,
        computeInMemoryContentDigest(rollbackContent)
      );
      markNotesDataDirty();
    },
    [id, resolvedNoteId]
  );

  const handleConflictResolved = useCallback(
    async (strategy: ConflictStrategy) => {
      setConflictModalVisible(false);
      if (strategy === 'keep_local') {
        setIsDirty(false);
        isDirtyRef.current = false;
        if (id) await AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}${id}`);
        if (resolvedNoteId && resolvedNoteId !== id) {
          await AsyncStorage.removeItem(`${Config.storageKeys.draftsPrefix}${resolvedNoteId}`);
        }
      } else if (resolvedNoteId || id) {
        await reloadResolvedLocalCache(resolvedNoteId || id!);
      }
    },
    [id, resolvedNoteId, reloadResolvedLocalCache]
  );

  return {
    title,
    content,
    isLoading,
    isSaving,
    isUploadingImage,
    baseUpdatedAt,
    resolvedNoteId,
    isDirty,
    isEncrypted,
    showVaultModal,
    setShowVaultModal,
    bumpVaultUnlockTick: () => setVaultUnlockTick(v => v + 1),
    activeConflict,
    conflictModalVisible,
    setConflictModalVisible,
    handleTitleChange,
    handleContentChange,
    handleToggleEncryption,
    handlePickImage,
    handleSave,
    handleRollbackSuccess,
    handleConflictResolved,
  };
}
