import {
  createNote,
  createNotebook,
  getNoteDetail,
  getNotebooks,
} from '../../../api/notesApi';
import { Note } from '../../../api/types';
import {
  clearMutationsForNote,
  getNoteCache,
  resolveNoteId,
  saveNoteCache,
} from '../mobileNotesDB';
import { mobileSearchEngine } from '../../search/mobileSearchEngine';
import {
  ConflictEntry,
  ConflictStrategy,
  SyncRuntimeContext,
} from './syncTypes';

const CONFLICT_NOTEBOOK_NAME = '冲突归档';
const LEGACY_CONFLICT_NOTEBOOK_NAME = '\u26A0\uFE0F 冲突归档';

export async function recordConflictEntry(
  ctx: SyncRuntimeContext,
  noteId: string,
  localDraft: {
    title: string;
    content: string;
    isEncrypted?: boolean;
    encryptedData?: string | null;
  },
  serverNotePayload?: Note | null
): Promise<ConflictEntry> {
  let serverNote = serverNotePayload ?? null;
  if (!serverNote) {
    try {
      const remoteRes = await getNoteDetail(noteId);
      serverNote = remoteRes?.data ?? null;
    } catch {}
  }

  const entry: ConflictEntry = {
    noteId,
    title: localDraft.title || serverNote?.title || '未命名笔记',
    localDraft: {
      title: localDraft.title,
      content: localDraft.isEncrypted ? '' : (localDraft.content || ''),
      isEncrypted: Boolean(localDraft.isEncrypted),
      encryptedData: localDraft.encryptedData ?? null,
      updatedAt: new Date().toISOString(),
    },
    serverNote,
    isEncrypted: Boolean(localDraft.isEncrypted || serverNote?.isEncrypted),
    detectedAt: new Date().toISOString(),
  };

  ctx.getConflictsMap().set(noteId, entry);
  await ctx.persistConflicts();
  return entry;
}

/**
 * 获取或自动创建专用「冲突归档」笔记本，避免冲突副本污染日常目录（兼容历史别名）
 */
export async function getConflictNotebookId(): Promise<string> {
  try {
    const res = await getNotebooks();
    const list = Array.isArray(res?.data) ? res.data : [];
    const existing =
      list.find(nb => (nb.name || nb.title) === CONFLICT_NOTEBOOK_NAME) ||
      list.find(nb => (nb.name || nb.title) === LEGACY_CONFLICT_NOTEBOOK_NAME);
    if (existing) {
      return existing._id || '';
    }
    const createRes = await createNotebook({
      title: CONFLICT_NOTEBOOK_NAME,
      name: CONFLICT_NOTEBOOK_NAME,
    });
    const newNb = createRes?.data as (typeof createRes.data & { id?: string }) | undefined;
    return newNb?._id || newNb?.id || '';
  } catch (err) {
    console.warn('[mobileSyncManager] getConflictNotebookId warning:', err);
    return '';
  }
}

/**
 * 非破坏性冲突副本另存（支持私密密文直存，归集入「冲突归档」专区）
 */
export async function forkConflictNote({
  originalTitle,
  content,
  notebookId,
  isEncrypted,
  encryptedData,
}: {
  originalTitle: string;
  content: string;
  notebookId: string;
  isEncrypted?: boolean;
  encryptedData?: string | null;
}): Promise<Note | undefined> {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const timeStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const conflictTitle = `[冲突副本] ${originalTitle || '无标题'}_${timeStamp}`;

  let targetNotebookId = await getConflictNotebookId();
  if (!targetNotebookId) {
    targetNotebookId = notebookId || '';
  }

  const safeContent = isEncrypted ? '' : content;
  const createRes = await createNote({
    title: conflictTitle,
    content: safeContent,
    notebookId: targetNotebookId,
    isEncrypted: Boolean(isEncrypted),
    encryptedData: isEncrypted ? (encryptedData ?? null) : null,
    clientId: `conflict_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  });

  const createdNote = createRes?.data as (Note & { id?: string }) | undefined;
  const noteId = createdNote?._id || createdNote?.id;
  if (createdNote && noteId) {
    await saveNoteCache({
      id: noteId,
      title: createdNote.title,
      content: isEncrypted ? '' : createdNote.content,
      notebookId: createdNote.notebookId,
      isEncrypted: Boolean(createdNote.isEncrypted),
      encryptedData: createdNote.encryptedData ?? null,
      contentVersion: createdNote.contentVersion,
      remoteUpdatedAt: createdNote.updatedAt,
      updatedAt: createdNote.updatedAt,
      lastSavedContent: isEncrypted ? '' : createdNote.content,
      lastSyncedAt: new Date().toISOString(),
      isDirty: false,
    });
  }

  return createdNote;
}

/**
 * 交互式冲突裁决：保留本地覆盖 / 采用云端版本 / 另存冲突副本
 */
export async function resolveNoteConflict(
  ctx: SyncRuntimeContext,
  noteId: string,
  strategy: ConflictStrategy,
  resolvedPayload?: {
    title?: string;
    content?: string;
    isEncrypted?: boolean;
    encryptedData?: string | null;
  }
): Promise<{ success: boolean; forkedNote?: Note | null; resolvedNote?: Note | null; error?: unknown }> {
  const resolvedId = await resolveNoteId(noteId);
  const conflictsMap = ctx.getConflictsMap();
  const conflict = conflictsMap.get(resolvedId);
  const cached = await getNoteCache(resolvedId);

  if (strategy === 'keep_local') {
    const localTitle =
      resolvedPayload?.title ?? conflict?.localDraft?.title ?? cached?.title ?? '无标题笔记';
    const isEncrypted =
      resolvedPayload?.isEncrypted ?? conflict?.localDraft?.isEncrypted ?? cached?.isEncrypted ?? false;
    const encryptedData =
      resolvedPayload?.encryptedData !== undefined
        ? resolvedPayload.encryptedData
        : (conflict?.localDraft?.encryptedData ?? cached?.encryptedData ?? null);
    const localContent = isEncrypted
      ? ''
      : (resolvedPayload?.content ?? conflict?.localDraft?.content ?? cached?.content ?? '');

    const res = await ctx.syncNote(
      resolvedId,
      {
        title: localTitle,
        content: localContent,
        notebookId: conflict?.serverNote?.notebookId ?? cached?.notebookId,
        parentId: conflict?.serverNote?.parentId ?? cached?.parentId,
        isEncrypted,
        encryptedData,
        force: true,
        saveType: 'conflict',
      },
      { silent: false }
    );

    if (!res.success) {
      return { success: false, error: res.error || '强制覆盖云端失败' };
    }

    conflictsMap.delete(resolvedId);
    await ctx.persistConflicts();
    await ctx.refreshQueuedCount();
    ctx.emitConflictResolved(resolvedId, strategy);
    return { success: true };
  }

  let serverNote: Note | null = (conflict?.serverNote as Note | null) ?? null;
  if (!serverNote) {
    try {
      const remoteRes = await getNoteDetail(resolvedId);
      serverNote = remoteRes?.data ?? null;
    } catch (err: unknown) {
      return { success: false, error: err };
    }
  }

  let forkedNote: Note | null = null;
  if (strategy === 'fork_copy') {
    const localTitle =
      resolvedPayload?.title ?? conflict?.localDraft?.title ?? cached?.title ?? serverNote?.title ?? '无标题';
    const isEncrypted =
      resolvedPayload?.isEncrypted ?? conflict?.localDraft?.isEncrypted ?? cached?.isEncrypted ?? false;
    const encryptedData =
      resolvedPayload?.encryptedData !== undefined
        ? resolvedPayload.encryptedData
        : (conflict?.localDraft?.encryptedData ?? cached?.encryptedData ?? null);
    const localContent = isEncrypted
      ? ''
      : (resolvedPayload?.content ?? conflict?.localDraft?.content ?? cached?.content ?? '');

    try {
      forkedNote =
        (await forkConflictNote({
          originalTitle: localTitle,
          content: localContent,
          notebookId: serverNote?.notebookId || cached?.notebookId || '',
          isEncrypted,
          encryptedData,
        })) ?? null;
    } catch (err: unknown) {
      return { success: false, error: err };
    }
  }

  const serverIsEncrypted = Boolean(serverNote?.isEncrypted);
  const serverContent = serverIsEncrypted ? '' : (serverNote?.content || '');
  const serverUpdatedAt = serverNote?.updatedAt || new Date().toISOString();

  await clearMutationsForNote(resolvedId);
  await saveNoteCache({
    id: resolvedId,
    title: serverNote?.title || cached?.title || '无标题笔记',
    content: serverContent,
    notebookId: serverNote?.notebookId ?? cached?.notebookId,
    parentId: serverNote?.parentId !== undefined ? serverNote.parentId : cached?.parentId,
    isEncrypted: serverIsEncrypted,
    encryptedData: serverIsEncrypted ? (serverNote?.encryptedData ?? null) : null,
    contentVersion: serverNote?.contentVersion,
    remoteUpdatedAt: serverUpdatedAt,
    updatedAt: serverUpdatedAt,
    lastSavedContent: serverContent,
    lastSyncedAt: new Date().toISOString(),
    isDirty: false,
  });

  ctx.setLastKnownRemoteUpdatedAt(
    resolvedId,
    serverUpdatedAt,
    serverIsEncrypted ? (serverNote?.encryptedData ?? '') : serverContent,
    typeof serverNote?.contentVersion === 'number' ? serverNote.contentVersion : undefined,
    serverNote?.title || cached?.title || '无标题笔记',
    null
  );

  if (!serverIsEncrypted) {
    mobileSearchEngine.upsertDocument({
      id: resolvedId,
      title: serverNote?.title || '无标题笔记',
      snippet: serverContent,
      notebookId: serverNote?.notebookId,
      updatedAt: serverUpdatedAt,
    });
  } else {
    mobileSearchEngine.removeDocument(resolvedId);
  }

  conflictsMap.delete(resolvedId);
  await ctx.persistConflicts();
  await ctx.refreshQueuedCount();
  ctx.emitConflictResolved(resolvedId, strategy);
  return { success: true, forkedNote, resolvedNote: serverNote };
}
