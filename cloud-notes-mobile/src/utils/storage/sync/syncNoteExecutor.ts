import {
  createNote,
  getNotebooks,
  updateNote,
} from '../../../api/notesApi';
import { Note } from '../../../api/types';
import {
  clearMutationsForNote,
  enqueueMutation,
  getNoteCache,
  OfflineMutation,
  remapLocalNoteId,
  resolveNoteId,
  saveNoteCache,
} from '../mobileNotesDB';
import { mobileSearchEngine } from '../../search/mobileSearchEngine';
import { getHttpStatus } from '../../uiFeedback';
import { recordConflictEntry } from './syncConflictService';
import {
  SyncNoteOptions,
  SyncNoteParams,
  SyncNoteResult,
  SyncRuntimeContext,
} from './syncTypes';

function extractServerNoteFromConflict(error: unknown): Note | null {
  if (!error || typeof error !== 'object') return null;
  const errObj = error as {
    data?: { data?: { serverNote?: Note }; serverNote?: Note };
    response?: { data?: { data?: { serverNote?: Note } } };
  };
  return (
    errObj.data?.data?.serverNote ||
    errObj.data?.serverNote ||
    errObj.response?.data?.data?.serverNote ||
    null
  );
}

/**
 * 将本地临时 local_ 笔记通过幂等 clientId 提升为远端正式文档，并同步重映射本地缓存与索引
 */
export async function promoteLocalNoteCreate(
  ctx: SyncRuntimeContext,
  tempId: string,
  payload: OfflineMutation['payload'],
  clientId?: string
): Promise<{ success: boolean; realId?: string; realNote?: Note }> {
  const cached = await getNoteCache(tempId);
  let targetNbId = payload.notebookId ?? cached?.notebookId;
  if (!targetNbId) {
    const nbRes = await getNotebooks();
    if (nbRes.code === 200 && nbRes.data.length > 0) {
      targetNbId = nbRes.data[0]._id;
    }
  }

  const effectiveEncrypted =
    payload.isEncrypted !== undefined ? Boolean(payload.isEncrypted) : Boolean(cached?.isEncrypted);
  const effectiveEncryptedData =
    payload.encryptedData !== undefined ? payload.encryptedData : (cached?.encryptedData ?? null);
  const effectiveContent = effectiveEncrypted ? '' : (payload.content ?? cached?.content ?? '');

  const createRes = await createNote({
    title: payload.title || cached?.title || '无标题笔记',
    content: effectiveContent,
    notebookId: targetNbId || '',
    parentId: payload.parentId !== undefined ? payload.parentId : (cached?.parentId ?? null),
    isEncrypted: effectiveEncrypted,
    encryptedData: effectiveEncryptedData,
    clientId: clientId || tempId,
  });

  if (createRes?.code !== 200 || !createRes.data) {
    return { success: false };
  }

  const realNote = createRes.data as Note & { id?: string };
  const realId = realNote._id || realNote.id || '';
  if (!realId) {
    return { success: false };
  }

  await remapLocalNoteId(tempId, {
    id: realId,
    title: realNote.title,
    content: realNote.content,
    updatedAt: realNote.updatedAt,
    notebookId: realNote.notebookId,
    parentId: realNote.parentId,
    isEncrypted: realNote.isEncrypted,
    encryptedData: realNote.encryptedData,
    contentVersion: realNote.contentVersion,
  });

  ctx.getRemappedIdsMap().set(tempId, realId);
  ctx.setLastKnownRemoteUpdatedAt(
    realId,
    realNote.updatedAt,
    realNote.isEncrypted ? (realNote.encryptedData ?? '') : realNote.content,
    realNote.contentVersion,
    realNote.title,
    undefined
  );

  mobileSearchEngine.removeDocument(tempId);
  if (!realNote.isEncrypted) {
    mobileSearchEngine.upsertDocument({
      id: realId,
      title: realNote.title,
      snippet: realNote.content,
      notebookId: realNote.notebookId,
      updatedAt: realNote.updatedAt,
    });
  }

  return { success: true, realId, realNote };
}

/**
 * 执行单笔记落盘、幂等合并、离线入队或在线乐观锁上云推送
 */
export async function executeSyncNote(
  ctx: SyncRuntimeContext,
  noteId: string,
  {
    title,
    content,
    baseUpdatedAt,
    expectedVersion,
    notebookId,
    parentId,
    isEncrypted,
    encryptedData,
    force,
    saveType,
    contentDigest,
  }: SyncNoteParams,
  options: SyncNoteOptions = {}
): Promise<SyncNoteResult> {
  const rawResolved = await resolveNoteId(noteId);
  const remappedIdsMap = ctx.getRemappedIdsMap();
  const resolvedId = remappedIdsMap.get(rawResolved) || rawResolved;
  const debounceTimers = ctx.getDebounceTimers();

  [noteId, rawResolved, resolvedId].forEach(key => {
    const timer = debounceTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      debounceTimers.delete(key);
    }
  });

  const safeContent = isEncrypted ? '' : content;
  const currentSnapshot = isEncrypted ? (encryptedData ?? '') : safeContent;
  const normalizedTitle = String(title ?? '').trim();
  const conflictsMap = ctx.getConflictsMap();

  if (!force && conflictsMap.has(resolvedId)) {
    ctx.setStatus('conflict');
    return {
      success: false,
      conflict: true,
      conflictEntry: conflictsMap.get(resolvedId),
      resolvedId,
    };
  }

  const knownVersion = ctx.getLastKnownVersionMap().get(resolvedId);
  const lastSavedTitleMap = ctx.getLastSavedTitleMap();
  const lastSavedContentMap = ctx.getLastSavedContentMap();
  const lastSavedDigestMap = ctx.getLastSavedDigestMap();
  const isSameTitle =
    lastSavedTitleMap.has(resolvedId) && (lastSavedTitleMap.get(resolvedId) ?? '') === normalizedTitle;
  const isSameContent =
    (lastSavedContentMap.has(resolvedId) && lastSavedContentMap.get(resolvedId) === currentSnapshot) ||
    Boolean(contentDigest && lastSavedDigestMap.get(resolvedId) === contentDigest);

  if (
    !force &&
    !options.fromQueue &&
    !resolvedId.startsWith('local_') &&
    ctx.getIsOnline() &&
    typeof knownVersion === 'number' &&
    isSameTitle &&
    isSameContent
  ) {
    const savedUpdatedAt =
      ctx.getLastKnownRemoteUpdatedAtMap().get(resolvedId) || new Date().toISOString();
    await saveNoteCache({
      id: resolvedId,
      title,
      content: safeContent,
      notebookId,
      parentId,
      isEncrypted: Boolean(isEncrypted),
      encryptedData: encryptedData ?? null,
      contentVersion: knownVersion,
      remoteUpdatedAt: savedUpdatedAt,
      updatedAt: savedUpdatedAt,
      lastSavedContent: safeContent,
      lastSyncedAt: new Date().toISOString(),
      isDirty: false,
    });

    await clearMutationsForNote(resolvedId);
    await ctx.refreshQueuedCount();
    ctx.setLastSyncedAt(new Date());
    ctx.setStatus(conflictsMap.size > 0 ? 'conflict' : 'synced');
    ctx.emitNoteSynced({
      noteId: resolvedId,
      updatedAt: savedUpdatedAt,
      contentVersion: knownVersion,
      title,
      coalesced: true,
      saveType: saveType || (options.auto ? 'auto' : 'manual'),
    });
    return {
      success: true,
      localOnly: false,
      coalesced: true,
      resolvedId,
      updatedAt: savedUpdatedAt,
      contentVersion: knownVersion,
    };
  }

  await saveNoteCache({
    id: resolvedId,
    title,
    content: safeContent,
    notebookId,
    parentId,
    isEncrypted: Boolean(isEncrypted),
    encryptedData: encryptedData ?? null,
    updatedAt: new Date().toISOString(),
    isDirty: true,
  });

  if (!isEncrypted) {
    mobileSearchEngine.upsertDocument({
      id: resolvedId,
      title,
      snippet: content,
      notebookId,
      updatedAt: new Date().toISOString(),
    });
  }

  if (!ctx.getIsOnline()) {
    const cached = await getNoteCache(resolvedId);
    const effectiveVersion = ctx.resolveEffectiveExpectedVersion(
      resolvedId,
      expectedVersion,
      cached?.contentVersion,
      { fromQueue: Boolean(options.fromQueue) }
    );
    await enqueueMutation({
      noteId: resolvedId,
      action: 'update',
      payload: {
        title,
        content: safeContent,
        notebookId,
        parentId,
        isEncrypted: Boolean(isEncrypted),
        encryptedData: encryptedData ?? null,
      },
      baseUpdatedAt,
      expectedVersion: effectiveVersion,
    });
    await ctx.refreshQueuedCount();
    ctx.setStatus('offline');
    return { success: true, localOnly: true, offline: true, resolvedId };
  }

  if (resolvedId.startsWith('local_')) {
    try {
      const promoted = await promoteLocalNoteCreate(
        ctx,
        resolvedId,
        {
          title,
          content: safeContent,
          notebookId,
          parentId,
          isEncrypted: Boolean(isEncrypted),
          encryptedData: encryptedData ?? null,
        },
        resolvedId
      );
      if (promoted.success && promoted.realId) {
        remappedIdsMap.set(resolvedId, promoted.realId);
        ctx.setLastKnownRemoteUpdatedAt(
          promoted.realId,
          promoted.realNote?.updatedAt || new Date().toISOString(),
          currentSnapshot,
          promoted.realNote?.contentVersion,
          title,
          contentDigest
        );
        await clearMutationsForNote(resolvedId);
        await clearMutationsForNote(promoted.realId);
        await ctx.refreshQueuedCount();
        ctx.emitNoteSynced({
          noteId: promoted.realId,
          updatedAt: promoted.realNote?.updatedAt,
          contentVersion: promoted.realNote?.contentVersion,
          title,
          saveType: saveType || (options.auto ? 'auto' : 'manual'),
        });
        return {
          success: true,
          localOnly: false,
          resolvedId: promoted.realId,
          updatedAt: promoted.realNote?.updatedAt,
          contentVersion: promoted.realNote?.contentVersion,
        };
      }
      await enqueueMutation({
        noteId: resolvedId,
        action: 'update',
        payload: {
          title,
          content: safeContent,
          notebookId,
          parentId,
          isEncrypted: Boolean(isEncrypted),
          encryptedData: encryptedData ?? null,
        },
        baseUpdatedAt,
      });
      await ctx.refreshQueuedCount();
      return { success: false, localOnly: true, resolvedId };
    } catch (promoteErr: unknown) {
      if (!getHttpStatus(promoteErr)) {
        ctx.setIsOnlineFlag(false);
      }
      await enqueueMutation({
        noteId: resolvedId,
        action: 'update',
        payload: {
          title,
          content: safeContent,
          notebookId,
          parentId,
          isEncrypted: Boolean(isEncrypted),
          encryptedData: encryptedData ?? null,
        },
        baseUpdatedAt,
      });
      await ctx.refreshQueuedCount();
      return {
        success: false,
        localOnly: true,
        offline: !ctx.getIsOnline(),
        resolvedId,
        error: promoteErr,
      };
    }
  }

  ctx.setStatus('syncing');

  let effectiveVersion = ctx.resolveEffectiveExpectedVersion(
    resolvedId,
    expectedVersion,
    undefined,
    { fromQueue: Boolean(options.fromQueue) }
  );
  if (effectiveVersion === undefined) {
    const cached = await getNoteCache(resolvedId);
    effectiveVersion = cached?.contentVersion;
  }

  try {
    const savePayload: {
      title?: string;
      content?: string;
      isEncrypted?: boolean;
      encryptedData?: string | null;
      expectedVersion?: number;
      force?: boolean;
      saveType?: 'manual' | 'auto' | 'rollback' | 'conflict';
    } = {
      title,
      content: safeContent,
    };
    if (isEncrypted !== undefined) savePayload.isEncrypted = isEncrypted;
    if (encryptedData !== undefined) savePayload.encryptedData = encryptedData;
    if (typeof effectiveVersion === 'number' && !force) {
      savePayload.expectedVersion = effectiveVersion;
    }
    if (force) savePayload.force = true;
    if (saveType) {
      savePayload.saveType = saveType;
    } else if (options.auto) {
      savePayload.saveType = 'auto';
    }

    const saveRes = await updateNote(resolvedId, savePayload);
    const savedNote = saveRes?.data;
    const savedUpdatedAt = savedNote?.updatedAt || new Date().toISOString();
    const savedVersion = savedNote?.contentVersion;

    ctx.setLastKnownRemoteUpdatedAt(
      resolvedId,
      savedUpdatedAt,
      currentSnapshot,
      savedVersion,
      title,
      contentDigest
    );

    await saveNoteCache({
      id: resolvedId,
      title,
      content: safeContent,
      notebookId: savedNote?.notebookId ?? notebookId,
      parentId: savedNote?.parentId !== undefined ? savedNote.parentId : parentId,
      isEncrypted: Boolean(isEncrypted),
      encryptedData: encryptedData ?? null,
      contentVersion: savedVersion,
      remoteUpdatedAt: savedUpdatedAt,
      updatedAt: savedUpdatedAt,
      lastSavedContent: safeContent,
      lastSyncedAt: new Date().toISOString(),
      isDirty: false,
    });

    if (conflictsMap.has(resolvedId)) {
      conflictsMap.delete(resolvedId);
      await ctx.persistConflicts();
    }

    await clearMutationsForNote(resolvedId);
    await ctx.refreshQueuedCount();

    ctx.setIsOnlineFlag(true);
    ctx.setLastSyncedAt(new Date());
    ctx.setStatus(conflictsMap.size > 0 ? 'conflict' : 'synced');
    ctx.emitNoteSynced({
      noteId: resolvedId,
      updatedAt: savedUpdatedAt,
      contentVersion: savedVersion,
      title,
      saveType: savePayload.saveType || (options.auto ? 'auto' : 'manual'),
    });
    return {
      success: true,
      localOnly: false,
      resolvedId,
      updatedAt: savedUpdatedAt,
      contentVersion: savedVersion,
    };
  } catch (error: unknown) {
    const httpStatus = getHttpStatus(error);

    if (httpStatus === 409) {
      const serverNote = extractServerNoteFromConflict(error);
      const conflictEntry = await recordConflictEntry(
        ctx,
        resolvedId,
        { title, content, isEncrypted, encryptedData },
        serverNote
      );
      await clearMutationsForNote(resolvedId);
      ctx.setIsOnlineFlag(true);
      await ctx.refreshQueuedCount();
      ctx.setStatus('conflict');
      return {
        success: false,
        conflict: true,
        conflictEntry,
        resolvedId,
        error,
      };
    }

    if (httpStatus && httpStatus >= 400 && httpStatus < 500) {
      ctx.setIsOnlineFlag(true);
      ctx.setStatus(conflictsMap.size > 0 ? 'conflict' : 'synced');
      return { success: false, resolvedId, error };
    }

    console.warn('[MobileSyncManager] Cloud save failed, enqueueing mutation:', error);

    if (!httpStatus) {
      ctx.setIsOnlineFlag(false);
    }
    await enqueueMutation({
      noteId: resolvedId,
      action: 'update',
      payload: {
        title,
        content: safeContent,
        notebookId,
        parentId,
        isEncrypted: Boolean(isEncrypted),
        encryptedData: encryptedData ?? null,
      },
      baseUpdatedAt,
      expectedVersion: effectiveVersion,
    });
    await ctx.refreshQueuedCount();

    ctx.setStatus(!ctx.getIsOnline() ? 'offline' : 'pending');
    return { success: false, localOnly: true, offline: !ctx.getIsOnline(), resolvedId, error };
  }
}
