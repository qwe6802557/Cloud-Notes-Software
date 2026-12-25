/**
 * syncConflictHandler.js - 显式 409 冲突登记、独立归档副本创建与三策略裁决执行器
 */

import {
    createNote,
    createNotebook,
    getNoteDetail,
    getNotebooks
} from '@/api/notes';
import {
    clearMutationsForNote,
    deleteConflictRecord,
    saveConflictRecord,
    saveNoteCache
} from '../localNotesDB';
import { localSearchEngine } from '../../search/localSearchEngine';
import {
    CONFLICT_NOTEBOOK_NAME,
    normalizeNoteId,
    recomputeManagerStatus,
    refreshManagerQueuedCount,
    resolveMappedNoteId
} from './syncStateStore';

/**
 * 登记显式冲突（保留本地草稿不自动分叉或覆写云端），进入 'conflict' 挂起态等待用户裁决
 */
export async function enterConflictState(manager, {
    noteId,
    title,
    content,
    isEncrypted,
    encryptedData,
    expectedVersion,
    serverNote,
    message,
    epoch = manager.sessionEpoch
}) {
    const resolvedNoteId = resolveMappedNoteId(manager, noteId);
    const encrypted = Boolean(isEncrypted || serverNote?.isEncrypted);
    let resolvedServerNote = serverNote || null;

    if (!resolvedServerNote) {
        try {
            const detailRes = await getNoteDetail(resolvedNoteId, { skipErrorToast: true });
            resolvedServerNote = detailRes?.note || null;
        } catch (fetchErr) {
            console.warn('[SyncManager] Fetch serverNote on 409 warning:', fetchErr);
        }
    }

    if (epoch !== manager.sessionEpoch) {
        return null;
    }

    const conflictRecord = {
        noteId: resolvedNoteId,
        title: title || resolvedServerNote?.title || '无标题笔记',
        localDraft: {
            title: title ?? '',
            content: encrypted ? '' : (content ?? ''),
            isEncrypted: encrypted,
            encryptedData: encryptedData || null,
            updatedAt: new Date().toISOString()
        },
        serverNote: resolvedServerNote,
        isEncrypted: encrypted,
        expectedVersion: expectedVersion ?? manager.getContentVersion(resolvedNoteId),
        serverVersion: resolvedServerNote?.contentVersion ?? null,
        message: message || '检测到云端版本已发生变更，请选择冲突裁决方案',
        detectedAt: new Date().toISOString()
    };

    manager.conflictsMap.set(resolvedNoteId, conflictRecord);
    manager.lastConflictNote = conflictRecord;
    await saveConflictRecord(conflictRecord);

    // 持久化本地脏草稿快照，禁止覆盖为云端版本
    await saveNoteCache({
        id: resolvedNoteId,
        title: conflictRecord.localDraft.title,
        content: conflictRecord.localDraft.content,
        isEncrypted: encrypted,
        encryptedData: conflictRecord.localDraft.encryptedData,
        updatedAt: conflictRecord.localDraft.updatedAt,
        isDirty: true
    });

    if (epoch !== manager.sessionEpoch) {
        return null;
    }

    manager.setStatus('conflict');
    manager.emitNoteEvent({
        type: 'conflict',
        noteId: resolvedNoteId,
        conflict: conflictRecord
    });

    return conflictRecord;
}

const LEGACY_CONFLICT_NOTEBOOK_NAME = '\u26A0\uFE0F 冲突归档';

/**
 * 获取或自动创建专用「冲突归档」笔记本，避免冲突副本污染日常目录
 */
export async function getConflictNotebookId() {
    try {
        const res = await getNotebooks();
        const list = res?.notebooks || res?.data || (Array.isArray(res) ? res : []);
        const existing = list.find(nb => {
            const label = nb.name || nb.title;
            return label === CONFLICT_NOTEBOOK_NAME || label === LEGACY_CONFLICT_NOTEBOOK_NAME;
        });
        if (existing) {
            return existing.id || existing._id;
        }
        const createRes = await createNotebook({
            name: CONFLICT_NOTEBOOK_NAME,
            title: CONFLICT_NOTEBOOK_NAME
        });
        const created = createRes?.notebook || createRes?.data;
        return created?.id || created?._id || '';
    } catch (e) {
        console.warn('[SyncManager] getConflictNotebookId warning:', e);
        return '';
    }
}

/**
 * 仅在用户主动选择「另存冲突副本」时创建独立归档副本，并完整保留加密状态
 */
export async function forkConflictNote({ originalTitle, content, isEncrypted, encryptedData, notebookId }) {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const timeStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    const conflictTitle = `[冲突副本] ${originalTitle || '无标题'}_${timeStamp}`;

    let targetNotebookId = await getConflictNotebookId();
    if (!targetNotebookId) {
        targetNotebookId = notebookId;
    }

    const encrypted = Boolean(isEncrypted);
    const createRes = await createNote({
        title: conflictTitle,
        content: encrypted ? '' : (content ?? ''),
        isEncrypted: encrypted,
        encryptedData: encrypted ? (encryptedData || null) : null,
        notebookId: targetNotebookId
    }, { skipErrorToast: true });

    const createdNote = createRes?.note || createRes;
    const createdId = normalizeNoteId(createdNote);
    if (createdNote && createdId) {
        await saveNoteCache({
            id: createdId,
            title: createdNote.title,
            content: encrypted ? '' : (createdNote.content ?? ''),
            isEncrypted: Boolean(createdNote.isEncrypted ?? encrypted),
            encryptedData: createdNote.encryptedData || encryptedData || null,
            contentVersion: createdNote.contentVersion,
            remoteUpdatedAt: createdNote.updatedAt,
            updatedAt: createdNote.updatedAt,
            lastSavedContent: encrypted ? '' : (createdNote.content ?? ''),
            lastSyncedAt: new Date().toISOString(),
            isDirty: false
        });
    }

    return createdNote;
}

/**
 * 显式裁决冲突：
 * - keep_local: 强制以本地或合并草稿覆盖云端
 * - use_server: 放弃本地草稿并落盘云端最新版本
 * - fork_copy: 将本地草稿另存至「冲突归档」副本，并将原笔记切换回云端版本
 */
export async function resolveConflict(manager, noteId, strategy, resolvedDraft = null) {
    if (!noteId) return { success: false, error: 'Note ID required' };
    const epoch = manager.sessionEpoch;
    const resolvedNoteId = resolveMappedNoteId(manager, noteId);
    const conflict = manager.conflictsMap.get(resolvedNoteId);

    if (strategy === 'keep_local') {
        const draft = resolvedDraft || conflict?.localDraft;
        if (!draft) return { success: false, error: 'Missing local draft for resolution' };

        const res = await manager.syncNote(
            resolvedNoteId,
            {
                title: draft.title,
                content: draft.isEncrypted ? '' : (draft.content ?? ''),
                isEncrypted: Boolean(draft.isEncrypted),
                encryptedData: draft.encryptedData ?? null,
                saveType: 'conflict',
                source: 'conflict-modal'
            },
            { force: true, saveType: 'conflict' }
        );

        if (epoch !== manager.sessionEpoch) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }

        if (res.success) {
            manager.conflictsMap.delete(resolvedNoteId);
            if (manager.lastConflictNote?.noteId === resolvedNoteId) {
                manager.lastConflictNote = manager.getConflicts()[0] || null;
            }
            await deleteConflictRecord(resolvedNoteId);
            await clearMutationsForNote(resolvedNoteId);
            await refreshManagerQueuedCount(manager);
            recomputeManagerStatus(manager);
            manager.emitNoteEvent({
                type: 'resolved',
                strategy: 'keep_local',
                noteId: resolvedNoteId,
                note: res.note,
                draft
            });
        }
        return res;
    }

    let serverNote = conflict?.serverNote || null;
    if (!serverNote) {
        try {
            const remoteRes = await getNoteDetail(resolvedNoteId, { skipErrorToast: true });
            serverNote = remoteRes?.note || null;
        } catch (err) {
            return { success: false, error: err };
        }
    }
    if (epoch !== manager.sessionEpoch) {
        return { success: false, aborted: true, reason: 'session_changed' };
    }
    if (!serverNote) {
        return { success: false, error: '无法获取云端版本' };
    }

    let forkedNote = null;
    if (strategy === 'fork_copy') {
        const draft = resolvedDraft || conflict?.localDraft;
        forkedNote = await forkConflictNote({
            originalTitle: draft?.title || serverNote.title,
            content: draft?.content ?? '',
            isEncrypted: Boolean(draft?.isEncrypted),
            encryptedData: draft?.encryptedData || null,
            notebookId: serverNote.notebookId
        });
        if (epoch !== manager.sessionEpoch) {
            return { success: false, aborted: true, reason: 'session_changed' };
        }
    }

    const serverEncrypted = Boolean(serverNote.isEncrypted);
    const serverSnapshot = serverEncrypted ? (serverNote.encryptedData || '') : (serverNote.content ?? '');

    await saveNoteCache({
        id: resolvedNoteId,
        title: serverNote.title,
        content: serverEncrypted ? '' : (serverNote.content ?? ''),
        isEncrypted: serverEncrypted,
        encryptedData: serverNote.encryptedData || null,
        contentVersion: serverNote.contentVersion,
        remoteUpdatedAt: serverNote.updatedAt,
        updatedAt: serverNote.updatedAt,
        lastSavedContent: serverEncrypted ? '' : (serverNote.content ?? ''),
        lastSyncedAt: new Date().toISOString(),
        isDirty: false
    });

    manager.setLastKnownRemoteUpdatedAt(
        resolvedNoteId,
        serverNote.updatedAt,
        serverSnapshot,
        serverNote.contentVersion,
        serverNote.title,
        null,
        serverNote
    );

    if (!serverEncrypted) {
        localSearchEngine.upsertDocument({
            id: resolvedNoteId,
            title: serverNote.title,
            snippet: serverNote.content ?? '',
            updatedAt: serverNote.updatedAt
        });
    }

    manager.conflictsMap.delete(resolvedNoteId);
    if (manager.lastConflictNote?.noteId === resolvedNoteId) {
        manager.lastConflictNote = manager.getConflicts()[0] || null;
    }
    await deleteConflictRecord(resolvedNoteId);
    await clearMutationsForNote(resolvedNoteId);
    await refreshManagerQueuedCount(manager);
    recomputeManagerStatus(manager);

    manager.emitNoteEvent({
        type: 'resolved',
        strategy,
        noteId: resolvedNoteId,
        note: serverNote,
        forkedNote
    });

    return {
        success: true,
        strategy,
        note: serverNote,
        forkedNote
    };
}
